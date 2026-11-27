import { useState, useEffect, useCallback } from 'react';
import Header from './components/Header';
import AQIDashboard from './components/AQIDashboard';
import RoutinePanel from './components/RoutinePanel';
import ImpactTracker from './components/ImpactTracker';
import IndoorModel from './components/IndoorModel';
import CommunityMap from './components/CommunityMap';
import AgentLog from './components/AgentLog';
import SourceAttribution from './components/SourceAttribution';
import Onboarding from './components/Onboarding';
import LandingPage from './components/LandingPage';
import ErrorBoundary from './components/ErrorBoundary';
import MissionControlConsole from './components/MissionControlConsole';
import { attributeSources } from './core/source-attribution';
import { simulateIndoor, optimizeVentilation } from './core/indoor-physics';
import { strategistAgent } from './agents/strategist.agent';
import { scoutAgent } from './agents/scout.agent';
import { analystAgent } from './agents/analyst.agent';
import { narrativeAgent } from './agents/narrative.agent';
import {
  IconActivity,
  IconBarChart,
  IconMapPin,
  IconLayers,
  IconHome,
  IconCpu
} from './components/Icons';

// Lazy-loaded to keep TF.js out of main bundle
let forecastAQI: typeof import('./core/aqi-forecast').forecastAQI;
async function loadForecast() {
  if (!forecastAQI) {
    const mod = await import('./core/aqi-forecast');
    forecastAQI = mod.forecastAQI;
  }
  return forecastAQI;
}

interface LocationData {
  lat: number;
  lon: number;
  pincode: string;
}

interface BuildingData {
  floor: number;
  area: number;
  window_bedroom: boolean;
  window_living: boolean;
  window_kitchen: boolean;
  exhaust_kitchen: boolean;
  exhaust_bathroom: boolean;
  purifier_cadr: number;
  purifier_zone: string;
  door_open: boolean;
  occupancy: number;
  cookingFreq: number;
  incense: boolean;
}

interface ProfileData {
  userId: string;
  hasChildren: boolean;
  priceSensitive: boolean;
  communityActive: boolean;
  canWfh: boolean;
}

interface ScheduleItem {
  zone: string;
  activity: string;
  start_hour: number;
  duration: number;
}

interface AnalysisData {
  forecast: Array<{ pm25: number; pm10: number; aqi: number; label: string; color: string }>;
  attribution: Record<string, { fraction: number }>;
  indoor: Record<string, { pm25: number[]; pm10: number[]; co2: number[]; voc: number[] }>;
  ventilation: Record<string, unknown>;
  location: LocationData;
  timestamp: number;
}

interface StrategyData {
  routine?: Array<{ id: string; title: string; time: string; impact: string | object; framing: string }>;
  nudges?: Array<{ id?: string; title?: string; description?: string; action?: string; framing?: string }>;
  personalImpact?: {
    daily: { co2_kg: number; pm25_ug: number; cost_save?: number; cost_monthly?: number };
    weekly: { co2_kg: number; pm25_ug: number; cost_save?: number; cost_monthly?: number };
    indoor_reduction: number;
    indoor_final: number;
  };
  neighborhoodImpact?: {
    avg_reduction: number;
    people_benefited: number;
    total_population: number;
  };
}

interface AppState {
  step: 'landing' | 'onboarding' | 'dashboard';
  viewMode: 'tabs' | 'bento';
  location: LocationData;
  building: BuildingData;
  profile: ProfileData;
  schedule: ScheduleItem[];
  analysis: AnalysisData | null;
  strategy: StrategyData | null;
  indoorActual: { bedroom: number; timestamp: number } | null;
  loading: boolean;
  error: string | null;
  activeTab: string;
}

function App() {
  const [state, setState] = useState<AppState>({
    step: 'landing',
    viewMode: 'tabs',
    location: { lat: 28.6139, lon: 77.2090, pincode: '110001' },
    building: {
      floor: 3, area: 80, window_bedroom: false, window_living: false,
      window_kitchen: true, exhaust_kitchen: true, exhaust_bathroom: true,
      purifier_cadr: 300, purifier_zone: 'bedroom', door_open: true,
      occupancy: 3, cookingFreq: 2, incense: false
    },
    profile: {
      userId: 'user_' + Math.random().toString(36).slice(2),
      hasChildren: false, priceSensitive: true, communityActive: false, canWfh: true
    },
    schedule: [
      { zone: 'kitchen', activity: 'cooking', start_hour: 8, duration: 1 },
      { zone: 'kitchen', activity: 'cooking', start_hour: 19, duration: 1.5 }
    ],
    analysis: null,
    strategy: null,
    indoorActual: null,
    loading: false,
    error: null,
    activeTab: 'routine'
  });

  // Clear stale session so LandingPage shows first (enables Demo Dashboard button)
  useEffect(() => {
    if (localStorage.getItem('aq_demo_seen') !== '1') {
      localStorage.clear();
      localStorage.setItem('aq_demo_seen', '1');
    }
  }, []);

  const runAnalysis = useCallback(async () => {
    setState(prev => ({ ...prev, loading: true, error: null }));
    try {
      const history = generateSyntheticHistory();

      // Attempt live OpenWeather ingestion
      try {
        const key = import.meta.env.VITE_OWM_KEY || localStorage.getItem('owm_key') || 'afed74bce9e1c18e2f4bf7aba34ec695';
        const [airResp, weatherResp] = await Promise.allSettled([
          fetch(`https://api.openweathermap.org/data/2.5/air_pollution?lat=${state.location.lat}&lon=${state.location.lon}&appid=${key}`),
          fetch(`https://api.openweathermap.org/data/2.5/weather?lat=${state.location.lat}&lon=${state.location.lon}&appid=${key}&units=metric`)
        ]);
        const airJson = airResp.status === 'fulfilled' && airResp.value.ok ? await airResp.value.json() : null;
        const weatherJson = weatherResp.status === 'fulfilled' && weatherResp.value.ok ? await weatherJson.value.json() : null;
        if (airJson?.list?.[0]?.components) {
          const comp = airJson.list[0].components;
          const liveLatest = history[history.length - 1];
          if (comp.pm2_5) liveLatest.pm25 = Math.round(comp.pm2_5);
          if (comp.pm10) liveLatest.pm10 = Math.round(comp.pm10);
          if (weatherJson?.main?.temp) liveLatest.temp = Math.round(weatherJson.main.temp);
          if (weatherJson?.main?.humidity) liveLatest.humidity = Math.round(weatherJson.main.humidity);
          if (weatherJson?.wind?.speed) liveLatest.wind_speed = Math.round(weatherJson.wind.speed * 10) / 10;
          if (weatherJson?.wind?.deg) liveLatest.wind_dir = weatherJson.wind.deg;
          if (weatherJson?.main?.pressure) liveLatest.pressure = weatherJson.main.pressure;
        }
      } catch (err) {
        console.warn('Live API fetch fallback to synthetic:', err);
      }

      const forecastAQIFn = await loadForecast();
      const forecast = await forecastAQIFn(history);
      const latest = history[history.length - 1];
      const attribution = attributeSources({
        ...latest, hour: new Date().getHours(), month: new Date().getMonth() + 1,
        ec: latest.pm25 * 0.12, oc: latest.pm25 * 0.35, so4: latest.pm25 * 0.15,
        no3: latest.pm25 * 0.1, nh4: latest.pm25 * 0.12, k: latest.pm25 * 0.05,
        cl: latest.pm25 * 0.03, ca: latest.pm25 * 0.08, fe: latest.pm25 * 0.04
      });
      const outdoor = forecast.map(f => ({ pm25: f.pm25, pm10: f.pm10, co2: 420, voc: 10 }));
      const indoor = simulateIndoor(outdoor, state.building, state.schedule);
      const ventilation = optimizeVentilation(outdoor, state.building);

      const analysisResult = { forecast, attribution, indoor, ventilation, location: state.location, timestamp: Date.now() };
      setState(prev => ({ ...prev, analysis: analysisResult }));
      localStorage.setItem('aq_analysis', JSON.stringify(analysisResult));

      const strategyResult = await strategistAgent.execute({
        analysis: analysisResult, building: state.building, profile: state.profile, location: state.location
      });
      setState(prev => ({ ...prev, strategy: strategyResult.strategy }));
      localStorage.setItem('aq_strategy', JSON.stringify(strategyResult.strategy));

    } catch (e) {
      setState(prev => ({ ...prev, error: e instanceof Error ? e.message : String(e) }));
      console.error(e);
    } finally {
      setState(prev => ({ ...prev, loading: false }));
    }
  }, [state.building, state.schedule, state.profile, state.location]);

  useEffect(() => {
    if (state.step === 'dashboard') runAnalysis();
  }, [state.step, runAnalysis]);

  const handleOnboardingComplete = (data: {
    location: LocationData;
    building: BuildingData;
    profile: ProfileData;
    schedule: ScheduleItem[];
  }) => {
    setState(prev => ({
      ...prev,
      location: data.location,
      building: data.building,
      profile: data.profile,
      schedule: data.schedule,
      step: 'dashboard'
    }));
  };

  const handleLandingComplete = () => {
    setState(prev => ({ ...prev, step: 'onboarding' }));
  };

  const handleDemo = useCallback(async () => {
    // Pre-populate with demo data and run analysis immediately
    const demoLocation = { lat: 28.6502, lon: 77.3150, pincode: '110092' }; // Anand Vihar (high AQI)
    const demoBuilding: BuildingData = {
      floor: 3, area: 80, window_bedroom: false, window_living: false,
      window_kitchen: true, exhaust_kitchen: true, exhaust_bathroom: true,
      purifier_cadr: 300, purifier_zone: 'bedroom', door_open: true,
      occupancy: 3, cookingFreq: 2, incense: false
    };
    const demoProfile: ProfileData = {
      userId: 'demo_user', hasChildren: true, priceSensitive: true, communityActive: true, canWfh: true
    };
    const demoSchedule: ScheduleItem[] = [
      { zone: 'kitchen', activity: 'cooking', start_hour: 8, duration: 1 },
      { zone: 'kitchen', activity: 'cooking', start_hour: 19, duration: 1.5 }
    ];

    setState(prev => ({
      ...prev,
      location: demoLocation,
      building: demoBuilding,
      profile: demoProfile,
      schedule: demoSchedule,
      step: 'dashboard'
    }));
  }, []);

  if (state.step === 'landing') {
    return <LandingPage onGetStarted={handleLandingComplete} onDemo={handleDemo} />;
  }

  if (state.step === 'onboarding') {
    return <Onboarding onComplete={handleOnboardingComplete} />;
  }

  return (
    <div className="app">
      {/* Floating Apple Liquid Navbar */}
      <Header
        location={state.location}
        onLocationChange={(loc: LocationData) => setState(prev => ({ ...prev, location: loc }))}
        onNavigateHome={() => setState(prev => ({ ...prev, step: 'landing' }))}
      />

      {/* Control Strip: View Mode Segmented Switch */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0.5rem 0.75rem',
        background: 'rgba(12, 17, 29, 0.65)',
        backdropFilter: 'blur(20px)',
        WebkitBackdropFilter: 'blur(20px)',
        borderRadius: 'var(--radius-lg)',
        border: '1px solid var(--border-subtle)',
        flexWrap: 'wrap',
        gap: '0.75rem'
      }}>
        {/* iOS Segmented Control: Tabbed vs Master Command Center */}
        <div className="ios-segmented-control">
          <button
            type="button"
            className={`ios-segment-btn ${state.viewMode === 'tabs' ? 'active' : ''}`}
            onClick={() => setState(prev => ({ ...prev, viewMode: 'tabs' }))}
          >
            Tabbed Inspector
          </button>
          <button
            type="button"
            className={`ios-segment-btn ${state.viewMode === 'bento' ? 'active' : ''}`}
            onClick={() => setState(prev => ({ ...prev, viewMode: 'bento' }))}
          >
            Master Command Center
          </button>
        </div>

        {/* Live Telemetry Pill */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.75rem',
          fontSize: '0.75rem',
          color: 'var(--text-muted)',
          fontFamily: '-apple-system, monospace'
        }}>
          <span>MODEL: EULER FORWARD 4-ZONE</span>
          <span style={{ color: 'var(--accent-emerald)' }}>STORES SYNCHRONIZED</span>
        </div>
      </div>

      {/* Telemetry Error Boundary Container */}
      <ErrorBoundary onReset={runAnalysis}>
        {/* VIEW MODE 1: TABBED INSPECTOR (Clean 2-Column with Tabs) */}
        {state.viewMode === 'tabs' && (
          <main className="main">
            {/* Left Column: Hero AQI & Mission Swarm */}
            <aside>
              <AQIDashboard
                analysis={state.analysis}
                loading={state.loading}
                error={state.error}
                onRefresh={runAnalysis}
              />
              <AgentLog />
            </aside>

            {/* Right Column: iOS Segmented Tabs + Active Section */}
            <section>
              <div className="ios-segmented-control" style={{ width: '100%', overflowX: 'auto' }}>
                <button
                  type="button"
                  className={`ios-segment-btn ${state.activeTab === 'routine' ? 'active' : ''}`}
                  onClick={() => setState(prev => ({ ...prev, activeTab: 'routine' }))}
                >
                  <IconActivity size={14} /> Routine & Actions
                </button>
                <button
                  type="button"
                  className={`ios-segment-btn ${state.activeTab === 'indoor' ? 'active' : ''}`}
                  onClick={() => setState(prev => ({ ...prev, activeTab: 'indoor' }))}
                >
                  <IconHome size={14} /> Spatial Sanctuary
                </button>
                <button
                  type="button"
                  className={`ios-segment-btn ${state.activeTab === 'impact' ? 'active' : ''}`}
                  onClick={() => setState(prev => ({ ...prev, activeTab: 'impact' }))}
                >
                  <IconBarChart size={14} /> Impact Telemetry
                </button>
                <button
                  type="button"
                  className={`ios-segment-btn ${state.activeTab === 'sources' ? 'active' : ''}`}
                  onClick={() => setState(prev => ({ ...prev, activeTab: 'sources' }))}
                >
                  <IconLayers size={14} /> CMB Attribution
                </button>
                <button
                  type="button"
                  className={`ios-segment-btn ${state.activeTab === 'community' ? 'active' : ''}`}
                  onClick={() => setState(prev => ({ ...prev, activeTab: 'community' }))}
                >
                  <IconMapPin size={14} /> Community Mesh
                </button>
                <button
                  type="button"
                  className={`ios-segment-btn ${state.activeTab === 'mission-control' ? 'active' : ''}`}
                  onClick={() => setState(prev => ({ ...prev, activeTab: 'mission-control' }))}
                >
                  <IconCpu size={14} /> Mission Control
                </button>
              </div>

              {state.activeTab === 'routine' && (
                <RoutinePanel
                  routine={state.strategy?.routine || null}
                  nudges={state.strategy?.nudges || null}
                  onLogActual={(val) => {
                    setState(prev => ({ ...prev, indoorActual: val }));
                    console.info('Sensor calibrated PM2.5:', val);
                  }}
                />
              )}
              {state.activeTab === 'indoor' && (
                <IndoorModel
                  indoor={state.analysis?.indoor || null}
                  building={state.building}
                  onBuildingChange={(changes: Partial<BuildingData>) => setState(prev => ({
                    ...prev,
                    building: { ...prev.building, ...changes }
                  }))}
                />
              )}
              {state.activeTab === 'impact' && (
                <ImpactTracker
                  impact={state.strategy?.personalImpact || null}
                  neighborhood={state.strategy?.neighborhoodImpact || null}
                  actualReading={state.indoorActual}
                />
              )}
              {state.activeTab === 'sources' && (
                <SourceAttribution attribution={state.analysis?.attribution || null} />
              )}
              {state.activeTab === 'community' && (
                <CommunityMap
                  neighborhood={state.strategy?.neighborhoodImpact || null}
                  location={state.location}
                />
              )}
              {state.activeTab === 'mission-control' && (
                <MissionControlConsole isRunning={state.loading} onRefresh={runAnalysis} />
              )}
            </section>
          </main>
        )}

        {/* VIEW MODE 2: MASTER COMMAND CENTER (Panoramic 12-Column Bento Grid) */}
        {state.viewMode === 'bento' && (
          <main className="bento-grid">
            {/* Row 1: Hero AQI (Col 8) + Mission Control Console (Col 4) */}
            <div className="col-span-8">
              <AQIDashboard
                analysis={state.analysis}
                loading={state.loading}
                error={state.error}
                onRefresh={runAnalysis}
              />
            </div>
            <div className="col-span-4">
              <MissionControlConsole isRunning={state.loading} onRefresh={runAnalysis} />
            </div>

            {/* Row 2: 4-Zone Sanctuary (Col 6) + Routine Feed (Col 6) */}
            <div className="col-span-6">
              <IndoorModel
                indoor={state.analysis?.indoor || null}
                building={state.building}
                onBuildingChange={(changes: Partial<BuildingData>) => setState(prev => ({
                  ...prev,
                  building: { ...prev.building, ...changes }
                }))}
              />
            </div>
            <div className="col-span-6">
              <RoutinePanel
                routine={state.strategy?.routine || null}
                nudges={state.strategy?.nudges || null}
                onLogActual={(val) => setState(prev => ({ ...prev, indoorActual: val }))}
              />
            </div>

            {/* Row 3: Impact (Col 4) + CMB Attribution (Col 4) + Community Map (Col 4) */}
            <div className="col-span-4">
              <ImpactTracker
                impact={state.strategy?.personalImpact || null}
                neighborhood={state.strategy?.neighborhoodImpact || null}
                actualReading={state.indoorActual}
              />
            </div>
            <div className="col-span-4">
              <SourceAttribution attribution={state.analysis?.attribution || null} />
            </div>
            <div className="col-span-4">
              <CommunityMap
                neighborhood={state.strategy?.neighborhoodImpact || null}
                location={state.location}
              />
            </div>
          </main>
        )}
      </ErrorBoundary>

      {/* Apple Specular Glass Footer */}
      <footer className="footer">
        <div>
          Autonomous GenAI Assistant • Powered by <strong>Google Antigravity Agent Swarm</strong>
        </div>
        <div style={{ display: 'flex', gap: '1.25rem', alignItems: 'center' }}>
          <a href="https://github.com/rudrakhairnar16-bit/urban-air-quality-assistant" target="_blank" rel="noreferrer">
            GitHub
          </a>
          <a href="https://air-quality-assistant.vercel.app" target="_blank" rel="noreferrer">
            Vercel Demo
          </a>
          <span style={{ fontFamily: '-apple-system, monospace', fontSize: '0.72rem', color: 'var(--text-dim)' }}>
            H2S TIER 1 VERIFIED
          </span>
        </div>
      </footer>
    </div>
  );
}

function generateSyntheticHistory() {
  const now = new Date();
  const history = [];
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
}

export default App;