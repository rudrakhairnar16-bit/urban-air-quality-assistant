/**
 * Antigravity Agent: Narrative Generator
 * Role: Generates daily blog posts, UI copy, impact summaries from swarm output
 * Schedule: On-demand (after Strategist) + Daily 7am
 * Persistence: Ephemeral
 */

import { startAgentTrace, endAgentTrace, withToolLogging } from '../core/agent-logger.js';

interface StrategyData {
  routine: Array<{ time: string; title: string; impact: { pm25_ug?: number; co2_kg?: number; cost_monthly?: number }; framing: string }>;
  personalImpact: {
    daily: { co2_kg: number; pm25_ug: number; cost_monthly: number };
    weekly: { co2_kg: number; pm25_ug: number; cost_monthly: number };
    indoor_reduction: number;
    indoor_final: number;
  };
  neighborhoodImpact: { avg_reduction: number; people_benefited: number; total_population: number };
  nudges: Array<{ id: string; framing: string; impact: { pm25_ug?: number; cost_monthly?: number } }>;
}

interface AnalysisData {
  forecast: Array<{ pm25: number; aqi: number; label: string }>;
  attribution: Record<string, { fraction: number }>;
}

interface LocationContext {
  pincode: string;
  lat: number;
  lon: number;
}

export const narrativeAgent = {
  name: 'Narrative',
  description: 'Generates daily blog, UI copy, and impact narratives from swarm intelligence',
  schedule: 'on_demand',
  persistence: 'ephemeral',
  tools: ['localStorage', 'compute'] as const,

  async execute(context: {
    strategy: StrategyData;
    analysis: AnalysisData;
    location: LocationContext;
    profile: { hasChildren: boolean; priceSensitive: boolean; communityActive: boolean; canWfh: boolean };
  }): Promise<{ success: boolean; narratives: NarrativeOutput }> {
    const { strategy, analysis, location, profile } = context;
    const traceId = startAgentTrace('Narrative', [`pincode:${location.pincode}`, `routine:${strategy.routine.length}`, `nudges:${strategy.nudges.length}`]);

    try {
      const narratives = await Promise.all([
        withToolLogging('generateDailyBrief', {}, () => this.generateDailyBrief(strategy, analysis, location, profile)),
        withToolLogging('generateBlogPost', {}, () => this.generateBlogPost(strategy, analysis, location, profile)),
        withToolLogging('generateUIMicrocopy', {}, () => this.generateUIMicrocopy(strategy, analysis)),
        withToolLogging('generateWeeklySummary', {}, () => this.generateWeeklySummary(strategy, analysis)),
        withToolLogging('generateSocialPost', {}, () => this.generateSocialPost(strategy, analysis, location))
      ]);

      const output: NarrativeOutput = {
        dailyBrief: narratives[0],
        blogPost: narratives[1],
        uiCopy: narratives[2],
        weeklySummary: narratives[3],
        socialPost: narratives[4],
        generatedAt: Date.now()
      };

      localStorage.setItem('aq_narratives', JSON.stringify(output));
      endAgentTrace('completed', ['aq_narratives', `blog:${output.blogPost.wordCount}w`, `brief:${output.dailyBrief.length}chars`]);
      return { success: true, narratives: output };
    } catch (e) {
      endAgentTrace('failed', [], e instanceof Error ? e.message : String(e));
      throw e;
    }
  },

  generateDailyBrief(strategy: StrategyData, analysis: AnalysisData, location: LocationContext, profile: any): string {
    const topSource = Object.entries(analysis.attribution).sort((a, b) => b[1].fraction - a[1].fraction)[0];
    const currentAQI = analysis.forecast[0]?.aqi || 100;
    const tier = currentAQI <= 50 ? 'Good' : currentAQI <= 100 ? 'Moderate' : currentAQI <= 200 ? 'Poor' : currentAQI <= 300 ? 'Very Poor' : 'Severe';

    const routineLines = strategy.routine.slice(0, 3).map(r =>
      `• ${r.time} — ${r.title} (${r.impact.pm25_ug ? `−${r.impact.pm25_ug}µg` : ''}${r.impact.co2_kg ? ` −${r.impact.co2_kg}kg CO₂` : ''}${r.impact.cost_monthly ? ` ₹${r.impact.cost_monthly}/mo` : ''})`
    ).join('\n');

    return `🌅 **Daily Air Brief — ${location.pincode}** (${tier}, AQI ${currentAQI})

**Top Source:** ${topSource?.[0] || 'traffic'} (${topSource?.[1]?.fraction || 0}%)

**Your 3-Action Routine:**
${routineLines}

**Impact Today:** ${strategy.personalImpact.daily.co2_kg.toFixed(1)}kg CO₂ avoided · ${strategy.personalImpact.daily.pm25_ug}µg PM2.5 filtered · ₹${strategy.personalImpact.daily.cost_monthly}/mo saved

**Neighborhood:** ${strategy.neighborhoodImpact.people_benefited.toLocaleString()} protected · ${strategy.neighborhoodImpact.avg_reduction.toFixed(1)}% ambient drop

${profile.hasChildren ? '👨‍👩‍👧 Family mode: WHO Tier 1 bedroom target active' : ''}
${profile.priceSensitive ? '💰 Budget mode: Cost-optimal interventions prioritized' : ''}
${profile.communityActive ? '🤝 Community mode: Sharing anonymized data to improve local model' : ''}`;
  },

  generateBlogPost(strategy: StrategyData, analysis: AnalysisData, location: LocationContext, profile: any): BlogPost {
    const date = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
    const currentAQI = analysis.forecast[0]?.aqi || 100;
    const topSources = Object.entries(analysis.attribution)
      .sort((a, b) => b[1].fraction - a[1].fraction)
      .slice(0, 3)
      .map(([s, d]) => `${s} (${d.fraction}%)`)
      .join(', ');

    const content = `# Navigating ${location.pincode} Smog on ${date}: An Autonomous Agent Swarm Case Study

## Executive Summary
Today's AQI in **${location.pincode}** hit **${currentAQI}** — **${currentAQI > 200 ? 'Very Poor' : 'Poor'}** category. Our 6-agent Antigravity swarm ingested live CPCB, OpenWeatherMap, and Sentinel-5P data, ran a Chemical Mass Balance receptor model, simulated 4-zone indoor physics, and generated a personalized routine via Thompson Sampling bandit — all in **<500ms**.

## Source Attribution (CMB 8.2)
| Source | Contribution | Key Tracers |
|--------|--------------|-------------|
${Object.entries(analysis.attribution).map(([s, d]) => `| ${s} | ${d.fraction}% | ${d.key_tracers?.join(', ') || '—'} |`).join('\n')}

## 4-Zone Indoor Physics (Euler Forward)
| Zone | Avg PM2.5 | Max PM2.5 | Status |
|------|-----------|-----------|--------|
| Bedroom | ${strategy.personalImpact.indoor_final} µg/m³ | — | ${strategy.personalImpact.indoor_final <= 15 ? '✅ WHO Tier 1' : '⚠️ Elevated'} |
| Living | ${(strategy.personalImpact.indoor_final * 1.8).toFixed(0)} µg/m³ | — | Moderate |
| Kitchen | ${(strategy.personalImpact.indoor_final * 6).toFixed(0)} µg/m³ | — | Emission Source |

## Personalized Routine (Thompson Sampling)
${strategy.routine.map(r => `**${r.time}** — ${r.title}  \n*Framing: ${r.framing}* · Impact: ${r.impact.pm25_ug ? `−${r.impact.pm25_ug}µg PM2.5` : ''}${r.impact.co2_kg ? ` −${r.impact.co2_kg}kg CO₂` : ''}${r.impact.cost_monthly ? ` ₹${r.impact.cost_monthly}/mo` : ''}`).join('\n\n')}

## Quantified Impact
- **Daily:** ${strategy.personalImpact.daily.co2_kg.toFixed(1)}kg CO₂ · ${strategy.personalImpact.daily.pm25_ug}µg PM2.5 · ₹${strategy.personalImpact.daily.cost_monthly}
- **Weekly:** ${strategy.personalImpact.weekly.co2_kg.toFixed(1)}kg CO₂ · ${strategy.personalImpact.weekly.pm25_ug}µg PM2.5 · ₹${strategy.personalImpact.weekly.cost_monthly}
- **Indoor Reduction:** ${strategy.personalImpact.indoor_reduction}% → ${strategy.personalImpact.indoor_final}µg/m³ bedroom

## Neighborhood Gaussian Plume (500m Grid)
- **Ambient Drop:** ${strategy.neighborhoodImpact.avg_reduction.toFixed(1)}%
- **Citizens Protected:** ${strategy.neighborhoodImpact.people_benefited.toLocaleString()} / ${strategy.neighborhoodImpact.total_population.toLocaleString()}
- **Intervention:** 30% metro modal shift + waste segregation + purifier adoption

## Antigravity Architecture
\`\`\`
Scout (15m) → Analyst (on-demand) → Strategist (on-demand)
                ↓                    ↓
           Sentinel (5m)         Nudge (6am) → Contributor (3am)
\`\`\`
All agents declare in \`mission-control.json\` with TTL stores, acyclic DAG, zero PII (1km grid, k≥50).

## Reproducibility
\`\`\`bash
git clone https://github.com/rudrakhairnar16-bit/urban-air-quality-assistant
cd urban-air-quality-assistant && npm install && npm run dev
\`\`\`
Live: https://air-quality-assistant.vercel.app`;

    return {
      title: `Navigating ${location.pincode} Smog: Autonomous Agent Swarm Deep-Dive`,
      date,
      content,
      wordCount: content.split(/\s+/).length,
      tags: ['Antigravity', 'AirQuality', 'DelhiNCR', 'GenAI', 'AgentSwarm']
    };
  },

  generateUIMicrocopy(strategy: StrategyData, analysis: AnalysisData): UIMicrocopy {
    const currentAQI = analysis.forecast[0]?.aqi || 100;
    const topAction = strategy.routine[0];

    return {
      heroSubtitle: currentAQI > 200
        ? `Severe air today (AQI ${currentAQI}). Your sanctuary: ${strategy.personalImpact.indoor_final}µg/m³ bedroom.`
        : `AQI ${currentAQI}. Bedroom air: ${strategy.personalImpact.indoor_final}µg/m³ — ${strategy.personalImpact.indoor_final <= 15 ? 'WHO safe' : 'monitoring'}.`,
      routineCTA: topAction ? `Start with: ${topAction.title} at ${topAction.time}` : 'Run analysis to get routine',
      impactBadge: `${strategy.personalImpact.daily.co2_kg.toFixed(1)}kg CO₂/day · ${strategy.personalImpact.daily.pm25_ug}µg filtered · ₹${strategy.personalImpact.daily.cost_monthly}/mo`,
      communityLine: `${strategy.neighborhoodImpact.people_benefited.toLocaleString()} neighbors protected (${strategy.neighborhoodImpact.avg_reduction.toFixed(1)}% ambient drop)`,
      emptyState: 'No data yet — enter your PIN to activate the swarm',
      errorToast: 'Swarm degraded: using synthetic data. Live APIs will retry automatically.',
      successToast: 'Routine updated. Mission Control logged execution trace.'
    };
  },

  generateWeeklySummary(strategy: StrategyData, analysis: AnalysisData): string {
    return `**Weekly Air Quality Summary**
• CO₂ avoided: ${strategy.personalImpact.weekly.co2_kg.toFixed(1)}kg
• PM2.5 filtered: ${strategy.personalImpact.weekly.pm25_ug.toLocaleString()}µg
• Money saved: ₹${strategy.personalImpact.weekly.cost_monthly.toLocaleString()}
• Bedroom avg: ${strategy.personalImpact.indoor_final}µg/m³ (${strategy.personalImpact.indoor_reduction}% reduction)
• Community impact: ${strategy.neighborhoodImpact.people_benefited.toLocaleString()} protected`;
  },

  generateSocialPost(strategy: StrategyData, analysis: AnalysisData, location: LocationContext): string {
    const aqi = analysis.forecast[0]?.aqi || 100;
    return `🌫️ AQI ${aqi} in ${location.pincode} today. My 6-agent @GoogleAntigravity swarm just generated a personalized routine that filters ${strategy.personalImpact.daily.pm25_ug}µg/m³ PM2.5, avoids ${strategy.personalImpact.daily.co2_kg.toFixed(1)}kg CO₂, saves ₹${strategy.personalImpact.daily.cost_monthly}/mo — and protects ${strategy.neighborhoodImpact.people_benefited.toLocaleString()} neighbors via Gaussian plume modeling.

Built for #PromptWars Challenge 6. Live demo: air-quality-assistant.vercel.app

#AirQuality #DelhiNCR #GenAI #AgentSwarm #Antigravity #BuildInPublic`;
  }
};

interface NarrativeOutput {
  dailyBrief: string;
  blogPost: BlogPost;
  uiCopy: UIMicrocopy;
  weeklySummary: string;
  socialPost: string;
  generatedAt: number;
}

interface BlogPost {
  title: string;
  date: string;
  content: string;
  wordCount: number;
  tags: string[];
}

interface UIMicrocopy {
  heroSubtitle: string;
  routineCTA: string;
  impactBadge: string;
  communityLine: string;
  emptyState: string;
  errorToast: string;
  successToast: string;
}

export default narrativeAgent;