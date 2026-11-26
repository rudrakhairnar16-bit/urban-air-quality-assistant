/**
 * Antigravity Agent: Strategist
 * Role: Generates personalized routine + impact simulation from Analyst output
 * Trigger: After Analyst completes
 * Output: Actionable routine with quantified impact per action
 */

import { interventionScenario, neighborhoodImpact, simulateGrid } from '../core/dispersion-sim.js';
import { createNudgeEngine } from '../core/behavioral-engine.js';
import { startAgentTrace, endAgentTrace, withToolLogging } from '../core/agent-logger.js';

interface UserProfile {
  userId: string;
  hasChildren: boolean;
  priceSensitive: boolean;
  communityActive: boolean;
  canWfh: boolean;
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

interface LocationContext {
  lat: number;
  lon: number;
  pincode: string;
}

interface AnalysisData {
  forecast: Array<{ pm25: number; pm10: number; aqi: number; label: string; color: string }>;
  attribution: Record<string, { fraction: number; confidence: number; key_tracers: string[] }>;
  indoor: {
    summary: Record<string, { pm25_avg: number; pm25_max: number }>;
  };
  ventilation: Record<string, { start: number; end: number; avg_outdoor: number }>;
}

interface Intervention {
  id: string;
  category: string;
  framing: string;
  impact: {
    co2_kg?: number;
    pm25_ug?: number;
    cost_monthly?: number;
    cost_save?: number;
  };
}

interface RoutineItem {
  time: string;
  category: string;
  title: string;
  description: string;
  impact: { co2_kg?: number; pm25_ug?: number; cost_monthly?: number; cost_save?: number };
  framing: string;
  relevant: boolean;
  icon: string;
  id?: string;
}

interface StrategyResult {
  timestamp: number;
  routine: RoutineItem[];
  personalImpact: {
    daily: { co2_kg: number; pm25_ug: number; cost_monthly: number; cost_save: number };
    weekly: { co2_kg: number; pm25_ug: number; cost_monthly: number; cost_save: number };
    indoor_reduction: number;
    indoor_final: number;
  };
  neighborhoodImpact: { avg_reduction: number; people_benefited: number; total_population: number };
  nudges: Intervention[];
  insights: Record<string, unknown>;
}

interface Source {
  id: string;
  type: 'line' | 'point' | 'area';
  x: number;
  y: number;
  q: number;
  length?: number;
  angle?: number;
  h?: number;
  area?: number;
}

export const strategistAgent = {
  name: 'Strategist',
  description: 'Generates personalized routine with quantified impact',
  schedule: 'on_demand',
  persistence: 'ephemeral',
  tools: ['localStorage', 'compute'] as const,

  async execute(context: {
    analysis: AnalysisData;
    building: BuildingParams;
    profile: UserProfile;
    location: LocationContext;
  }): Promise<{ success: boolean; strategy: StrategyResult }> {
    const { analysis, building, profile, location } = context;
    const traceId = startAgentTrace('Strategist', [
      `aqi:${analysis.forecast[0]?.aqi || 0}`, `profile:${profile.hasChildren ? 'family' : 'solo'}/${profile.priceSensitive ? 'budget' : 'premium'}`,
      `wfh:${profile.canWfh}`, `community:${profile.communityActive}`
    ]);

    try {
      const nudge = createNudgeEngine(profile.userId);

      const interventions = await withToolLogging('selectInterventions', { contextKeys: ['hour', 'aqi', 'profile'] }, () =>
        Promise.resolve(nudge.selectInterventions({
          hour: new Date().getHours(),
          aqi: analysis.forecast[0]?.aqi || 150,
          has_children: profile.hasChildren,
          price_sensitive: profile.priceSensitive,
          community_active: profile.communityActive
        }, 5))
      );

      const routine = await withToolLogging('buildRoutine', { interventions: interventions.length }, () =>
        Promise.resolve(this.buildRoutine(interventions, analysis, building, profile))
      );
      const neighborhood = await withToolLogging('simulateNeighborhoodImpact', { grid: '10x10' }, () =>
        Promise.resolve(this.simulateNeighborhoodImpact(analysis, interventions, location))
      );
      const personalImpact = await withToolLogging('calculatePersonalImpact', { routineItems: routine.length }, () =>
        Promise.resolve(this.calculatePersonalImpact(routine, analysis, building))
      );

      const result: StrategyResult = {
        timestamp: Date.now(),
        routine,
        personalImpact,
        neighborhoodImpact: neighborhood,
        nudges: interventions,
        insights: nudge.getStats()
      };

      localStorage.setItem('aq_strategy', JSON.stringify(result));
      endAgentTrace('completed', ['aq_strategy', `routine:${routine.length}`, `nudges:${interventions.length}`]);
      return { success: true, strategy: result };
    } catch (e) {
      endAgentTrace('failed', [], e instanceof Error ? e.message : String(e));
      throw e;
    }
  },

  buildRoutine(interventions: Intervention[], analysis: AnalysisData, building: BuildingParams, profile: UserProfile): RoutineItem[] {
    const now = new Date();
    const hour = now.getHours();
    const routine: RoutineItem[] = [];

    // Morning block (6-10)
    if (hour <= 10) {
      routine.push(...this.morningBlock(interventions, analysis, profile));
    }

    // Midday block (10-16)
    routine.push(...this.middayBlock(interventions, analysis, building));

    // Evening block (16-22)
    routine.push(...this.eveningBlock(interventions, analysis, building, profile));

    // Night block (22-6)
    routine.push(...this.nightBlock(interventions, analysis, building));

    return routine.filter(r => r.relevant).map((r, i) => ({ ...r, id: `routine_${i}` }));
  },

  morningBlock(interventions: Intervention[], analysis: AnalysisData, profile: UserProfile): RoutineItem[] {
    const blocks: RoutineItem[] = [];

    const commute = interventions.find(i => i.category === 'transport');
    if (commute) {
      blocks.push({
        time: '06:30–09:30',
        category: 'transport',
        title: this.formatAction(commute, 'commute'),
        description: this.describeCommute(commute, analysis),
        impact: commute.impact,
        framing: commute.framing,
        relevant: true,
        icon: '🚌'
      });
    }

    blocks.push({
      time: '07:00',
      category: 'home',
      title: 'Check forecast & plan ventilation',
      description: `Best window: ${analysis.ventilation.living.start}:00–${analysis.ventilation.living.end}:00 (outdoor avg ${analysis.ventilation.living.avg_outdoor} µg/m³)`,
      impact: { pm25_ug: 20 },
      framing: 'simplicity',
      relevant: true,
      icon: '🪟'
    });

    return blocks;
  },

  middayBlock(interventions: Intervention[], analysis: AnalysisData, building: BuildingParams): RoutineItem[] {
    const blocks: RoutineItem[] = [];

    if (building.purifier_cadr) {
      blocks.push({
        time: '11:00–15:00',
        category: 'home',
        title: 'Run purifier on high (outdoor peak)',
        description: `Indoor PM2.5 projected ${analysis.indoor.summary.living?.pm25_max || 50} µg/m³ without purifier`,
        impact: { pm25_ug: 60 },
        framing: 'health',
        relevant: true,
        icon: '🌬️'
      });
    }

    const cooking = interventions.find(i => i.id === 'cooking_vent' || i.id === 'cooking_induction');
    if (cooking) {
      blocks.push({
        time: '13:00 & 19:00',
        category: 'home',
        title: this.formatAction(cooking, 'cooking'),
        description: cooking.id === 'cooking_vent'
          ? 'Exhaust fan ON + window open 15min during/after cooking'
          : 'Switch to induction for this meal',
        impact: cooking.impact,
        framing: cooking.framing,
        relevant: true,
        icon: '🍳'
      });
    }

    return blocks;
  },

  eveningBlock(interventions: Intervention[], analysis: AnalysisData, building: BuildingParams, profile: UserProfile): RoutineItem[] {
    const blocks: RoutineItem[] = [];

    const wfh = interventions.find(i => i.id === 'commute_wfh');
    if (wfh) {
      blocks.push({
        time: '17:00',
        category: 'transport',
        title: 'Request WFH tomorrow (high AQI forecast)',
        description: `Tomorrow peak: ${analysis.forecast[12]?.label || 'Unhealthy'} (${analysis.forecast[12]?.pm25 || 100} µg/m³)`,
        impact: wfh.impact,
        framing: wfh.framing,
        relevant: profile.canWfh,
        icon: '🏠'
      });
    }

    const waste = interventions.find(i => i.id === 'waste_segregate');
    if (waste) {
      blocks.push({
        time: '20:00',
        category: 'action',
        title: 'Segregate waste + compost wet',
        description: 'Prevents open burning in your area — major PM2.5 source',
        impact: waste.impact,
        framing: waste.framing,
        relevant: true,
        icon: '♻️'
      });
    }

    return blocks;
  },

  nightBlock(interventions: Intervention[], analysis: AnalysisData, building: BuildingParams): RoutineItem[] {
    return [{
      time: '22:00',
      category: 'home',
      title: 'Bedroom purifier + window sealed',
      description: `Projected indoor: ${analysis.indoor.summary.bedroom?.pm25_avg || 25} µg/m³ (WHO target: 15)`,
      impact: { pm25_ug: 40 },
      framing: 'health',
      relevant: true,
      icon: '🛏️'
    }];
  },

  formatAction(intervention: Intervention, _context: string): string {
    const labels: Record<string, string> = {
      commute_metro: 'Take Metro/Bus',
      commute_carpool: 'Carpool (3+)',
      commute_wfh: 'Work From Home',
      cooking_vent: 'Ventilate While Cooking',
      cooking_induction: 'Use Induction',
      purifier_on: 'Run Purifier',
      window_timing: 'Smart Ventilation',
      corsi_build: 'Build Corsi-Rosenthal',
      waste_segregate: 'Segregate Waste',
      report_burning: 'Report Burning'
    };
    return labels[intervention.id] || intervention.id;
  },

  describeCommute(intervention: Intervention, analysis: AnalysisData): string {
    const trafficFrac = analysis.attribution.traffic?.fraction || 30;
    return `Traffic contributes ${trafficFrac}% of your PM2.5. ${intervention.framing === 'financial' ? 'Saves ₹2,400/mo' : 'Reduces exposure 70%'} vs driving.`;
  },

  simulateNeighborhoodImpact(analysis: AnalysisData, interventions: Intervention[], location: LocationContext): { avg_reduction: number; people_benefited: number; total_population: number } {
    const baseSources = this.buildBaseSources(analysis, location);
    const interventionSources = interventionScenario(baseSources, interventions
      .filter(i => i.category === 'transport')
      .map(i => ({
        source_id: 'traffic_main',
        reduction_factor: (i.impact?.pm25_ug || 15) / 100,
        description: i.title || i.id
      })));

    const baseGrid = simulateGrid(baseSources, { wind_speed: 3, wind_dir: 180, stability: 'C' }, location);
    const intvGrid = simulateGrid(interventionSources, { wind_speed: 3, wind_dir: 180, stability: 'C' }, location);

    // Synthetic population grid
    const popGrid = Array(10).fill(0).map(() => Array(10).fill(0).map(() => Math.floor(Math.random() * 50) + 10));

    return neighborhoodImpact(baseGrid, intvGrid, popGrid);
  },

  buildBaseSources(analysis: AnalysisData, location: LocationContext): Source[] {
    const trafficFrac = analysis.attribution.traffic?.fraction || 30;
    const industryFrac = analysis.attribution.industry?.fraction || 20;
    return [
      { id: 'traffic_main', type: 'line', x: 0, y: 0, q: trafficFrac * 2, length: 500, angle: 0, h: 3 },
      { id: 'industry_zone', type: 'point', x: 300, y: 200, q: industryFrac * 5, h: 30 },
      { id: 'area_dust', type: 'area', x: -100, y: -100, q: 50, area: 250000 }
    ];
  },

  calculatePersonalImpact(routine: RoutineItem[], analysis: AnalysisData, building: BuildingParams): StrategyResult['personalImpact'] {
    const total = routine.reduce((sum, r) => {
      if (!r.relevant || !r.impact) return sum;
      const cost = r.impact.cost_monthly !== undefined ? r.impact.cost_monthly : (r.impact.cost_save || 0);
      return {
        co2_kg: sum.co2_kg + (r.impact.co2_kg || 0),
        pm25_ug: sum.pm25_ug + (r.impact.pm25_ug || 0),
        cost_monthly: sum.cost_monthly + cost,
        cost_save: sum.cost_save + cost
      };
    }, { co2_kg: 0, pm25_ug: 0, cost_monthly: 0, cost_save: 0 });

    const indoorBaseline = analysis.indoor?.summary?.bedroom?.pm25_avg || 25;
    const indoorWithActions = Math.max(5, indoorBaseline - total.pm25_ug * 0.3);

    return {
      daily: total,
      weekly: {
        co2_kg: total.co2_kg * 7,
        pm25_ug: total.pm25_ug * 7,
        cost_monthly: total.cost_monthly * 7,
        cost_save: total.cost_save * 7
      },
      indoor_reduction: Math.round((indoorBaseline - indoorWithActions) / indoorBaseline * 100),
      indoor_final: indoorWithActions
    };
  }
};

export default strategistAgent;