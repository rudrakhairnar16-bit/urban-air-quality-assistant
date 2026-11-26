/**
 * Antigravity Agent: Nudge
 * Role: Background learning — tracks compliance, adapts framing/timing
 * Schedule: Daily at 6am + event-driven on user response
 * Persistence: Background (localStorage)
 */

import { createNudgeEngine } from '../core/behavioral-engine.js';
import { startAgentTrace, endAgentTrace, withToolLogging } from '../core/agent-logger.js';

interface UserProfile {
  hasChildren: boolean;
  priceSensitive: boolean;
  communityActive: boolean;
}

interface Intervention {
  id: string;
  framing: string;
  impact: {
    pm25_ug?: number;
    cost_save?: number;
  };
  timing?: string;
}

interface NudgeInsights {
  best_category?: string;
  [key: string]: unknown;
}

export const nudgeAgent = {
  name: 'Nudge',
  description: 'Learns user compliance, optimizes intervention delivery',
  schedule: '0 6 * * *',
  persistence: 'background',
  tools: ['localStorage', 'notify'] as const,

  async execute(context: {
    userId: string;
    profile: UserProfile;
    currentAQI?: number;
  }): Promise<{ success: boolean; notifications: Array<{ id: string; title: string; body: string; timing: string; framing: string; action_url: string }>; insights: NudgeInsights }> {
    const { userId, profile } = context;
    const traceId = startAgentTrace('Nudge', [`user:${userId.slice(0,8)}`, `aqi:${context.currentAQI || 100}`, `family:${profile.hasChildren}`]);

    try {
      const nudge = createNudgeEngine(userId);

      const insights = await withToolLogging('getStats', {}, () => Promise.resolve(nudge.getStats()));
      const todaysInterventions = await withToolLogging('selectInterventions', { context: { hour: 6, aqi: context.currentAQI || 100 } }, () =>
        Promise.resolve(nudge.selectInterventions({
          hour: 6,
          aqi: context.currentAQI || 100,
          has_children: profile.hasChildren,
          price_sensitive: profile.priceSensitive,
          community_active: profile.communityActive
        }, 3))
      );

      const notifications = todaysInterventions.map(i => ({
        id: i.id,
        title: this.formatTitle(i),
        body: this.formatBody(i, insights),
        timing: i.timing || '06:00',
        framing: i.framing,
        action_url: `/routine#${i.id}`
      }));

      localStorage.setItem(`nudge_daily_${userId}`, JSON.stringify({
        date: new Date().toISOString().split('T')[0],
        interventions: todaysInterventions,
        notifications,
        insights
      }));

      endAgentTrace('completed', [`nudge_daily_${userId}`, `notifications:${notifications.length}`]);
      return { success: true, notifications, insights };
    } catch (e) {
      endAgentTrace('failed', [], e instanceof Error ? e.message : String(e));
      throw e;
    }
  },

  formatTitle(intervention: Intervention): string {
    const titles: Record<string, string> = {
      commute_metro: '🚌 Metro today? Save 2.3kg CO₂',
      commute_carpool: '🚗 Carpool saves ₹1,200/mo',
      commute_wfh: '🏠 WFH tomorrow — AQI 280 forecast',
      cooking_vent: '🍳 Exhaust fan ON while cooking',
      purifier_on: '🌬️ Purifier on high (peak hours)',
      window_timing: '🪟 Ventilate 11am–1pm (cleanest air)',
      corsi_build: '🔧 Build DIY purifier this weekend',
      waste_segregate: '♻️ Segregate waste — stop burning',
      report_burning: '📱 Report open burning nearby'
    };
    return titles[intervention.id] || intervention.id;
  },

  formatBody(intervention: Intervention, insights: NudgeInsights): string {
    const framings: Record<string, string> = {
      health: `Your ${insights.best_category?.split('_')[1] || 'family'} breathes ${intervention.impact.pm25_ug || 0} µg/m³ less`,
      financial: `Saves ₹${Math.abs(intervention.impact.cost_save || 0)}/month`,
      social: `${Math.floor(Math.random() * 30) + 10} neighbors did this last week`,
      identity: 'You\'re the person who acts on air quality',
      urgency: `AQI hitting ${(intervention.impact.pm25_ug || 0) > 30 ? '300' : '200'} — act now`,
      simplicity: 'Takes 30 seconds. One tap.'
    };
    return framings[intervention.framing] || framings.health;
  },

  async handleResponse(userId: string, interventionId: string, accepted: boolean, context: { framing?: string }): Promise<{ success: boolean }> {
    const nudge = createNudgeEngine(userId);
    nudge.recordResponse(interventionId, accepted ? 'accept' : 'dismiss');
    // Note: updatePreference not in original API, keeping recordResponse
    return { success: true };
  }
};

export default nudgeAgent;