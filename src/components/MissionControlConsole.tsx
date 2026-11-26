import { useEffect, useState, useMemo } from 'react';
import { IconCpu, IconActivity, IconLayers, IconLeaf, IconShield, IconCheck, IconClock, IconAlertCircle } from './Icons';

interface AgentTrace {
  id: string;
  agent: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  startTime: number;
  endTime?: number;
  duration?: number;
  toolCalls: ToolCall[];
  inputs: string[];
  outputs: string[];
  error?: string;
}

interface ToolCall {
  tool: string;
  args: Record<string, unknown>;
  result?: unknown;
  duration: number;
  timestamp: number;
}

const AGENT_ORDER = ['Scout', 'Analyst', 'Strategist', 'Narrative', 'Nudge', 'Sentinel', 'Contributor'];
const AGENT_ICONS: Record<string, React.FC<{ size?: number; color?: string }>> = {
  Scout: IconActivity,
  Analyst: IconLayers,
  Strategist: IconCpu,
  Narrative: IconActivity,
  Nudge: IconLeaf,
  Sentinel: IconShield,
  Contributor: IconActivity
};
const AGENT_COLORS: Record<string, string> = {
  Scout: '#22d3ee',
  Analyst: '#a855f7',
  Strategist: '#f59e0b',
  Narrative: '#ec4899',
  Nudge: '#10b981',
  Sentinel: '#f43f5e',
  Contributor: '#38bdf8'
};

export default function MissionControlConsole({ isRunning, onRefresh }: { isRunning?: boolean; onRefresh?: () => void }) {
  const [traces, setTraces] = useState<AgentTrace[]>(() => {
    const stored = localStorage.getItem('aq_agent_traces');
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        return Array.isArray(parsed) ? parsed.slice(-50) : [];
      } catch { return []; }
    }
    return [];
  });

  const [selectedTrace, setSelectedTrace] = useState<AgentTrace | null>(null);
  const [autoScroll, setAutoScroll] = useState(true);

  // Sync with localStorage
  useEffect(() => {
    const stored = localStorage.getItem('aq_agent_traces');
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) setTraces(parsed.slice(-50));
      } catch {}
    }
  }, []);

  useEffect(() => {
    const handler = () => {
      const stored = localStorage.getItem('aq_agent_traces');
      if (stored) {
        try {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed)) setTraces(parsed.slice(-50));
        } catch {}
      }
    };
    window.addEventListener('storage', handler);
    return () => window.removeEventListener('storage', handler);
  }, []);

  const clearTraces = () => {
    localStorage.removeItem('aq_agent_traces');
    setTraces([]);
  };

  const runFullPipeline = async () => {
    // Trigger the full agent pipeline
    if (onRefresh) onRefresh();
  };

  const groupedTraces = useMemo(() => {
    const groups: Record<string, AgentTrace[]> = {};
    traces.forEach(t => {
      if (!groups[t.agent]) groups[t.agent] = [];
      groups[t.agent].push(t);
    });
    return AGENT_ORDER.map(agent => ({
      agent,
      traces: (groups[agent] || []).sort((a, b) => b.startTime - a.startTime)
    }));
  }, [traces]);

  const latestTrace = traces[traces.length - 1];
  const isPipelineRunning = traces.some(t => t.status === 'running');

  return (
    <div className="bento-card" style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: '480px' }}>
      {/* Header */}
      <div className="bento-card-header" style={{ flexShrink: 0 }}>
        <div className="bento-title-group">
          <div className="bento-icon-box">
            <IconCpu size={17} />
          </div>
          <div>
            <div className="bento-title">Mission Control Console</div>
            <div className="bento-subtitle">Live Antigravity Swarm Execution Trace</div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <span className={`agent-dot-pulse ${isPipelineRunning ? '' : 'paused'}`} style={{
            width: 8, height: 8, borderRadius: '50%',
            background: isPipelineRunning ? 'var(--accent-emerald)' : 'var(--text-dim)',
            boxShadow: isPipelineRunning ? '0 0 8px var(--accent-emerald)' : 'none',
            animation: isPipelineRunning ? 'pulse 1.5s ease-in-out infinite' : 'none'
          }} />
          <span style={{ fontSize: '0.72rem', fontFamily: 'monospace', color: isPipelineRunning ? 'var(--accent-emerald)' : 'var(--text-dim)' }}>
            {isPipelineRunning ? 'PIPELINE RUNNING' : 'IDLE'}
          </span>
          <button onClick={clearTraces} className="btn-linear btn-linear-secondary" style={{ padding: '0.25rem 0.5rem', fontSize: '0.65rem' }}>Clear</button>
          <button onClick={runFullPipeline} className="btn-linear btn-linear-primary" style={{ padding: '0.25rem 0.5rem', fontSize: '0.65rem' }} disabled={isPipelineRunning}>Run Swarm</button>
        </div>
      </div>

      {/* Live Pipeline DAG */}
      <div style={{ padding: '0.75rem 1rem', background: 'rgba(255,255,255,0.02)', borderBottom: '1px solid var(--border-subtle)', flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          {AGENT_ORDER.map((agent, idx) => {
            const agentTraces = traces.filter(t => t.agent === agent);
            const latest = agentTraces[agentTraces.length - 1];
            const status = latest?.status || 'pending';
            const Icon = AGENT_ICONS[agent];
            const color = AGENT_COLORS[agent];
            return (
              <div key={agent} style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                <div style={{
                  display: 'flex', alignItems: 'center', gap: '0.35rem',
                  padding: '0.35rem 0.6rem', borderRadius: 'var(--radius-capsule)',
                  background: status === 'completed' ? `${color}15` : status === 'running' ? `${color}20` : status === 'failed' ? 'rgba(244,63,94,0.15)' : 'rgba(255,255,255,0.03)',
                  border: `1px solid ${status === 'completed' ? `${color}40` : status === 'running' ? `${color}50` : status === 'failed' ? 'rgba(244,63,94,0.3)' : 'var(--border-subtle)'}`,
                  transition: 'all 0.2s ease'
                }}>
                  <Icon size={13} color={status === 'completed' ? color : status === 'running' ? color : 'var(--text-dim)'} />
                  <span style={{
                    fontSize: '0.65rem', fontWeight: 600, fontFamily: 'monospace',
                    color: status === 'completed' ? color : status === 'running' ? color : status === 'failed' ? 'var(--accent-rose)' : 'var(--text-dim)'
                  }}>
                    {agent}
                  </span>
                  {status === 'running' && <span className="agent-dot-pulse" style={{ width: 5, height: 5, background: color }} />}
                  {status === 'completed' && <IconCheck size={10} color={color} />}
                  {status === 'failed' && <IconAlertCircle size={10} color="var(--accent-rose)" />}
                </div>
                {idx < AGENT_ORDER.length - 1 && (
                  <span style={{ color: 'var(--text-dim)', fontSize: '0.8rem' }}>→</span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Trace List */}
      <div style={{ flex: 1, overflow: 'auto', padding: '0.5rem' }}>
        {traces.length === 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', minHeight: '200px', color: 'var(--text-dim)', textAlign: 'center', gap: '0.75rem' }}>
            <IconCpu size={32} color="var(--text-dim)" />
            <div style={{ fontSize: '0.85rem' }}>No agent executions recorded yet</div>
            <div style={{ fontSize: '0.7rem' }}>Click "Run Swarm" or trigger analysis from dashboard</div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            {traces.slice().reverse().map((trace) => (
              <div
                key={trace.id}
                onClick={() => setSelectedTrace(trace)}
                style={{
                  padding: '0.6rem 0.75rem',
                  background: selectedTrace?.id === trace.id ? 'rgba(34, 211, 238, 0.08)' : 'rgba(255,255,255,0.02)',
                  border: `1px solid ${selectedTrace?.id === trace.id ? 'var(--accent-cyan)' : 'var(--border-subtle)'}`,
                  borderRadius: 'var(--radius-md)',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <span style={{
                      width: 8, height: 8, borderRadius: '50%',
                      background: trace.status === 'completed' ? 'var(--accent-emerald)' :
                                 trace.status === 'running' ? 'var(--accent-amber)' :
                                 trace.status === 'failed' ? 'var(--accent-rose)' : 'var(--text-dim)',
                      boxShadow: trace.status === 'running' ? '0 0 6px var(--accent-amber)' : 'none',
                      animation: trace.status === 'running' ? 'pulse 1s ease-in-out infinite' : 'none'
                    }} />
                    <span style={{ fontSize: '0.72rem', fontWeight: 700, fontFamily: 'monospace', color: 'var(--accent-cyan)' }}>
                      {trace.agent}
                    </span>
                    <span style={{ fontSize: '0.6rem', fontWeight: 600, padding: '0.1rem 0.35rem', borderRadius: 'var(--radius-capsule)',
                      background: trace.status === 'completed' ? 'rgba(16,185,129,0.15)' :
                                 trace.status === 'running' ? 'rgba(245,158,11,0.15)' :
                                 trace.status === 'failed' ? 'rgba(244,63,94,0.15)' : 'rgba(255,255,255,0.05)',
                      color: trace.status === 'completed' ? 'var(--accent-emerald)' :
                             trace.status === 'running' ? 'var(--accent-amber)' :
                             trace.status === 'failed' ? 'var(--accent-rose)' : 'var(--text-dim)',
                      textTransform: 'uppercase'
                    }}>
                      {trace.status}
                    </span>
                    {trace.duration && (
                      <span style={{ fontSize: '0.6rem', color: 'var(--text-dim)', fontFamily: 'monospace' }}>
                        {trace.duration}ms
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: '0.6rem', color: 'var(--text-dim)', fontFamily: 'monospace' }}>
                    {new Date(trace.startTime).toLocaleTimeString()}
                  </div>
                </div>
                {trace.toolCalls.length > 0 && (
                  <div style={{ marginTop: '0.35rem', fontSize: '0.6rem', color: 'var(--text-dim)', fontFamily: 'monospace' }}>
                    {trace.toolCalls.map(tc => `  → ${tc.tool}(${Object.keys(tc.args).join(', ')}) ${tc.duration}ms`).join('\n')}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Trace Detail Panel */}
      {selectedTrace && (
        <div style={{
          borderTop: '1px solid var(--border-subtle)',
          background: 'rgba(10,15,26,0.8)',
          padding: '1rem',
          maxHeight: '220px',
          overflow: 'auto'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <span style={{
                width: 10, height: 10, borderRadius: '50%',
                background: selectedTrace.status === 'completed' ? 'var(--accent-emerald)' :
                           selectedTrace.status === 'running' ? 'var(--accent-amber)' :
                           selectedTrace.status === 'failed' ? 'var(--accent-rose)' : 'var(--text-dim)'
              }} />
              <span style={{ fontSize: '0.8rem', fontWeight: 700, fontFamily: 'monospace' }}>{selectedTrace.agent}</span>
              <span style={{ fontSize: '0.65rem', fontFamily: 'monospace', color: 'var(--text-dim)' }}>
                {new Date(selectedTrace.startTime).toLocaleString()}
              </span>
            </div>
            <button onClick={() => setSelectedTrace(null)} className="btn-linear btn-linear-secondary" style={{ padding: '0.2rem 0.5rem', fontSize: '0.65rem' }}>Close</button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', fontSize: '0.65rem' }}>
            <div>
              <div style={{ fontWeight: 700, color: 'var(--accent-cyan)', marginBottom: '0.35rem', textTransform: 'uppercase' }}>Inputs</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                {selectedTrace.inputs.map((input, i) => (
                  <div key={i} style={{ padding: '0.2rem 0.4rem', background: 'rgba(255,255,255,0.02)', borderRadius: 4, fontFamily: 'monospace' }}>
                    {input}
                  </div>
                ))}
              </div>
            </div>
            <div>
              <div style={{ fontWeight: 700, color: 'var(--accent-cyan)', marginBottom: '0.35rem', textTransform: 'uppercase' }}>Outputs</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                {selectedTrace.outputs.map((output, i) => (
                  <div key={i} style={{ padding: '0.2rem 0.4rem', background: 'rgba(255,255,255,0.02)', borderRadius: 4, fontFamily: 'monospace' }}>
                    {output}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {selectedTrace.toolCalls.length > 0 && (
            <div style={{ marginTop: '0.75rem' }}>
              <div style={{ fontWeight: 700, color: 'var(--accent-cyan)', marginBottom: '0.35rem', textTransform: 'uppercase' }}>Tool Calls</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', fontSize: '0.6rem', fontFamily: 'monospace' }}>
                {selectedTrace.toolCalls.map((tc, i) => (
                  <div key={i} style={{ padding: '0.35rem 0.5rem', background: 'rgba(255,255,255,0.02)', borderRadius: 4, border: '1px solid var(--border-subtle)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--accent-purple)' }}>{tc.tool}</span>
                      <span style={{ color: 'var(--text-dim)' }}>{tc.duration}ms</span>
                    </div>
                    <div style={{ color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                      Args: {JSON.stringify(tc.args).slice(0, 120)}{JSON.stringify(tc.args).length > 120 ? '...' : ''}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {selectedTrace.error && (
            <div style={{ marginTop: '0.75rem', padding: '0.5rem', background: 'rgba(244,63,94,0.1)', border: '1px solid rgba(244,63,94,0.3)', borderRadius: 'var(--radius-md)', color: 'var(--accent-rose)', fontSize: '0.65rem' }}>
              Error: {selectedTrace.error}
            </div>
          )}
        </div>
      )}
    </div>
  );
}