/**
 * Antigravity Agent: Analyst
 * Role: Runs forecast, source attribution, indoor physics on demand
 * Trigger: User request or Scout data update
 * Output: Analysis package for Strategist
 */

import { attributeSources, getSourceMitigation } from '../core/source-attribution.js';
import { simulateIndoor, optimizeVentilation } from '../core/indoor-physics.js';
import { startAgentTrace, endAgentTrace, withToolLogging } from '../core/agent-logger.js';

// Lazy-load forecast to keep TF.js out of main bundle
let forecastAQI: typeof import('../core/aqi-forecast').forecastAQI;
async function getForecastAQI() {
  if (!forecastAQI) {
    const mod = await import('../core/aqi-forecast.js');
    forecastAQI = mod.forecastAQI;
  }
  return forecastAQI;
}

interface BuildingParams {
  floor: number;
  area: number;
  window_bedroom: boolean;
  window_living: boolean;
  window_kitchen: boolean;
  exhaust_kitchen: boolean;
  exhaust_bathroom: boolean;
  purifier_cadr?: number;
  purifier_zone?: string;
  door_open: boolean;
  occupancy?: number;
}

interface ScheduleItem {
  zone: string;
  activity: string;
  start_hour: number;
  duration: number;
}

interface HistoryItem {
  pm25: number;
  pm10: number;
  temp: number;
  humidity: number;
  wind_speed: number;
  wind_dir: number;
  pressure: number;
}

interface RawHistoryItem {
  cpcb?: { pm25: number; pm10: number };
  openweather?: {
    list?: Array<{ components: { pm2_5: number; pm10: number } }>;
    main?: { temp: number; humidity: number; pressure: number };
    wind?: { speed: number; deg: number };
  };
  sentinel5p?: unknown;
}

interface AttributionInput {
  pm25: number;
  pm10: number;
  temp: number;
  humidity: number;
  wind_speed: number;
  wind_dir: number;
  hour: number;
  month: number;
  ec?: number;
  oc?: number;
  so4?: number;
  no3?: number;
  nh4?: number;
  k?: number;
  cl?: number;
  ca?: number;
  fe?: number;
}

interface OutdoorData {
  pm25: number;
  pm10: number;
  co2: number;
  voc: number;
}

interface AnalysisResult {
  timestamp: number;
  forecast: Array<{ pm25: number; pm10: number; aqi: number; label: string; color: string }>;
  attribution: Record<string, { fraction: number; confidence: number; key_tracers: string[] }>;
  indoor: unknown;
  ventilation: Record<string, { start: number; end: number; avg_outdoor: number }>;
  mitigations: Record<string, Array<{ action: string; reduction: number; cost: string; time: string }>>;
  location: { lat: number; lon: number; pincode: string };
  confidence: number;
}

export const analystAgent = {
  name: 'Analyst',
  description: 'Runs forecasting, attribution, indoor modeling on demand',
  schedule: 'on_demand',
  persistence: 'ephemeral',
  tools: ['localStorage', 'compute'] as const,

  async execute(context: {
    building: BuildingParams;
    schedule: ScheduleItem[];
    location: { lat: number; lon: number; pincode: string };
    history?: RawHistoryItem[];
  }): Promise<{ success: boolean; analysis: AnalysisResult }> {
    const { building, schedule, location, history: contextHistory } = context;
    const traceId = startAgentTrace('Analyst', [
      `floor:${building.floor}`, `area:${building.area}m²`, `purifier:${building.purifier_cadr || 0}`,
      `loc:${location.pincode}`, `history:${(contextHistory || JSON.parse(localStorage.getItem('aq_history') || '[]')).length}hrs`
    ]);

    try {
      const storedHistory = contextHistory || JSON.parse(localStorage.getItem('aq_history') || '[]');
      const history = await withToolLogging('prepareHistory', { entries: storedHistory.length }, () => Promise.resolve(this.prepareHistory(storedHistory)));
      const latest = this.getLatest(storedHistory);

      // Forecast first (needed for indoor/ventilation)
      const forecastFn = await getForecastAQI();
      const forecast = await withToolLogging('forecastAQI', { historyHours: history.length }, () => forecastFn(history));
      const outdoor = this.prepareOutdoor(forecast);

      const [attribution, indoor, ventilation] = await Promise.all([
        withToolLogging('attributeSources', { pm25: latest.pm25 }, () => attributeSources(this.prepareAttributionInput(latest))),
        withToolLogging('simulateIndoor', { zones: 4, hours: 24 }, () => simulateIndoor(outdoor, building, schedule)),
        withToolLogging('optimizeVentilation', { zones: 4 }, () => optimizeVentilation(outdoor, building))
      ]);

      const mitigations: Record<string, Array<{ action: string; reduction: number; cost: string; time: string }>> = {};
      Object.keys(attribution).forEach(src => {
        mitigations[src] = getSourceMitigation(src as 'traffic' | 'stubble' | 'industry' | 'dust' | 'waste_burning' | 'secondary', attribution[src].fraction);
      });

      const analysis: AnalysisResult = {
        timestamp: Date.now(),
        forecast,
        attribution,
        indoor,
        ventilation,
        mitigations,
        location,
        confidence: this.calculateConfidence(storedHistory, latest)
      };

      localStorage.setItem('aq_analysis', JSON.stringify(analysis));
      endAgentTrace('completed', ['aq_analysis', `forecast:${forecast.length}h`, `attribution:${Object.keys(attribution).join(',')}`]);
      return { success: true, analysis };
    } catch (e) {
      endAgentTrace('failed', [], e instanceof Error ? e.message : String(e));
      throw e;
    }
  },

  prepareHistory(rawHistory: RawHistoryItem[]): HistoryItem[] {
    if (!rawHistory || rawHistory.length === 0) return this.generateSyntheticHistory();
    return rawHistory.slice(-72).map(h => ({
      pm25: h.cpcb?.pm25 || h.openweather?.list?.[0]?.components?.pm2_5 || 50,
      pm10: h.cpcb?.pm10 || h.openweather?.list?.[0]?.components?.pm10 || 80,
      temp: h.openweather?.main?.temp || 25,
      humidity: h.openweather?.main?.humidity || 60,
      wind_speed: h.openweather?.wind?.speed || 2,
      wind_dir: h.openweather?.wind?.deg || 180,
      pressure: h.openweather?.main?.pressure || 1013
    }));
  },

  generateSyntheticHistory(): HistoryItem[] {
    const now = new Date();
    const history: HistoryItem[] = [];
    for (let i = 71; i >= 0; i--) {
      const hour = (now.getHours() - i + 24) % 24;
      const base = 80 + 40 * Math.sin((hour - 6) * Math.PI / 12);
      history.push({
        pm25: Math.max(10, base + (Math.random() - 0.5) * 20),
        pm10: Math.max(15, base * 1.4 + (Math.random() - 0.5) * 30),
        temp: 22 + 5 * Math.sin((hour - 6) * Math.PI / 12),
        humidity: 50 + 20 * Math.cos((hour - 6) * Math.PI / 12),
        wind_speed: 1 + Math.random() * 3,
        wind_dir: 180 + (Math.random() - 0.5) * 90,
        pressure: 1013 + (Math.random() - 0.5) * 10
      });
    }
    return history;
  },

  getLatest(history: RawHistoryItem[]): AttributionInput {
    const h = history[history.length - 1] || this.generateSyntheticHistory()[0];
    return {
      pm25: h.pm25, pm10: h.pm10, temp: h.temp, humidity: h.humidity,
      wind_speed: h.wind_speed, wind_dir: h.wind_dir,
      hour: new Date().getHours(), month: new Date().getMonth() + 1
    };
  },

  prepareAttributionInput(latest: AttributionInput): AttributionInput {
    return {
      ...latest,
      ec: latest.pm25 * 0.12, oc: latest.pm25 * 0.35,
      so4: latest.pm25 * 0.15, no3: latest.pm25 * 0.1,
      nh4: latest.pm25 * 0.12, k: latest.pm25 * 0.05,
      cl: latest.pm25 * 0.03, ca: latest.pm25 * 0.08,
      fe: latest.pm25 * 0.04
    };
  },

  prepareOutdoor(forecast: Array<{ pm25: number; pm10: number }>): OutdoorData[] {
    return forecast.map(f => ({
      pm25: f.pm25, pm10: f.pm10,
      co2: 420, voc: 10
    }));
  },

  calculateConfidence(history: RawHistoryItem[], latest: AttributionInput): number {
    let conf = 0.7;
    if (history.length >= 72) conf += 0.15;
    if (latest.pm25 > 0) conf += 0.1;
    // sentinel5p check would need raw history
    return Math.min(0.95, conf);
  }
};

export default analystAgent;