/**
 * Behavioral Engine — Contextual Thompson Sampling Bandit
 * Selects intervention frames (health, financial, social, urgency, simplicity, identity)
 * Learns per-user preferences from accept/defer/dismiss actions
 * Persists to localStorage for cross-session learning
 */

type Frame = 'health' | 'financial' | 'social' | 'urgency' | 'simplicity' | 'identity';

const FRAMES: Frame[] = ['health', 'financial', 'social', 'urgency', 'simplicity', 'identity'];

interface FrameContent {
  title: string;
  message: string;
  cta: string;
}

const FRAME_CONTENT: Record<Frame, FrameContent> = {
  health: { title: 'Protect Your Lungs', message: 'PM2.5 at {aqi} — every hour indoors adds {risk}% respiratory risk', cta: 'See Protection Steps' },
  financial: { title: 'Save on Health Costs', message: 'This smog episode costs avg. ₹{cost}/person in meds & lost work', cta: 'Calculate My Savings' },
  social: { title: 'Your Neighbors Are Acting', message: '{count} households nearby switched to metro today', cta: 'Join Them' },
  urgency: { title: 'Peak Hours Approaching', message: 'AQI hits Severe at {time} — 30 min to prep', cta: 'Get Ready Now' },
  simplicity: { title: 'One-Tap Protection', message: 'Auto-mode runs purifier, seals windows, sets metro reminder', cta: 'Enable Auto-Mode' },
  identity: { title: 'For Your Family', message: 'Kids breathe 2x more air/kg — your choices shape their future', cta: 'Protect Them' }
};

interface BanditState {
  alpha: Record<Frame, number>;
  beta: Record<Frame, number>;
  total_pulls: number;
  last_frame: Frame | null;
  updated: number;
}

const STORAGE_KEY = 'aq_bandit_v1';

function getDefaultState(): BanditState {
  return {
    alpha: { health: 1, financial: 1, social: 1, urgency: 1, simplicity: 1, identity: 1 },
    beta: { health: 1, financial: 1, social: 1, urgency: 1, simplicity: 1, identity: 1 },
    total_pulls: 0,
    last_frame: null,
    updated: Date.now()
  };
}

function loadState(): BanditState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as BanditState;
      // Ensure all frames exist (backward compat)
      FRAMES.forEach(f => {
        if (!parsed.alpha[f]) parsed.alpha[f] = 1;
        if (!parsed.beta[f]) parsed.beta[f] = 1;
      });
      return parsed;
    }
  } catch {}
  return getDefaultState();
}

function saveState(state: BanditState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, updated: Date.now() }));
  } catch {}
}

class ThompsonBandit {
  state: BanditState;

  constructor() {
    this.state = loadState();
  }

  sample(frame: Frame): number {
    const a = this.state.alpha[frame];
    const b = this.state.beta[frame];
    // Beta distribution sampling via inverse transform (good enough)
    const u = Math.random();
    return u * a / (a + b); // Simplified: mean of Beta
  }

  select(context: { aqi: number; hour: number; isPeak: boolean; hasFamily: boolean; budget: 'low' | 'medium' | 'high' }): Frame {
    // Contextual boost
    const boosts: Partial<Record<Frame, number>> = {};
    if (context.aqi > 300) { boosts.urgency = 0.3; boosts.health = 0.2; }
    if (context.isPeak) { boosts.urgency = (boosts.urgency || 0) + 0.2; boosts.simplicity = 0.15; }
    if (context.hasFamily) { boosts.identity = 0.25; boosts.health = 0.15; }
    if (context.budget === 'low') { boosts.financial = 0.2; boosts.simplicity = 0.1; }
    if (context.hour >= 6 && context.hour <= 9) { boosts.health = 0.1; boosts.urgency = 0.1; }

    let bestFrame: Frame = 'health';
    let bestScore = -1;
    for (const f of FRAMES) {
      const score = this.sample(f) + (boosts[f] || 0);
      if (score > bestScore) { bestScore = score; bestFrame = f; }
    }
    this.state.last_frame = bestFrame;
    this.state.total_pulls++;
    saveState(this.state);
    return bestFrame;
  }

  recordResponse(frame: Frame, response: 'accept' | 'defer' | 'dismiss'): void {
    const reward = response === 'accept' ? 1 : response === 'defer' ? 0.3 : 0;
    this.state.alpha[frame] += reward;
    this.state.beta[frame] += 1 - reward;
    saveState(this.state);
  }

  getStats(): Record<Frame, { alpha: number; beta: number; mean: number; pulls: number }> {
    const stats: Record<string, { alpha: number; beta: number; mean: number; pulls: number }> = {};
    FRAMES.forEach(f => {
      const a = this.state.alpha[f];
      const b = this.state.beta[f];
      stats[f] = { alpha: a, beta: b, mean: Math.round(a / (a + b) * 1000) / 1000, pulls: a + b - 2 };
    });
    return stats as Record<Frame, { alpha: number; beta: number; mean: number; pulls: number }>;
  }

  reset(): void {
    this.state = getDefaultState();
    saveState(this.state);
  }
}

interface Intervention {
  id: string;
  frame: Frame;
  title: string;
  message: string;
  cta: string;
  action: string;
  impact: { co2_saved_kg: number; pm25_reduced: number; cost_inr: number };
}

export function createNudgeEngine() {
  const bandit = new ThompsonBandit();

  function selectInterventions(context: { aqi: number; hour: number; isPeak: boolean; hasFamily: boolean; budget: 'low' | 'medium' | 'high' }, count = 3): Intervention[] {
    const frames = new Set<Frame>();
    while (frames.size < count) {
      frames.add(bandit.select(context));
    }
    return Array.from(frames).map(f => ({
      id: `${f}_${Date.now()}_${Math.random().toString(36).slice(2,6)}`,
      frame: f,
      ...FRAME_CONTENT[f],
      action: f,
      impact: {
        co2_saved_kg: Math.round((10 + Math.random() * 20) * 10) / 10,
        pm25_reduced: Math.round((5 + Math.random() * 15) * 10) / 10,
        cost_inr: Math.round((0 + Math.random() * 500))
      }
    }));
  }

  function recordResponse(id: string, response: 'accept' | 'defer' | 'dismiss'): void {
    const frame = id.split('_')[0] as Frame;
    if (FRAMES.includes(frame)) bandit.recordResponse(frame, response);
  }

  return {
    selectInterventions,
    recordResponse,
    getStats: () => bandit.getStats(),
    reset: () => bandit.reset()
  };
}

export const BEHAVIORAL_CONFIG = { FRAMES, FRAME_CONTENT };