/**
 * Agent Execution Logger — Records Antigravity swarm execution traces for Mission Control Console
 * Stores in localStorage with 50-entry rolling buffer
 */

interface ToolCall {
  tool: string;
  args: Record<string, unknown>;
  result?: unknown;
  duration: number;
  timestamp: number;
}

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

const MAX_TRACES = 50;
const STORAGE_KEY = 'aq_agent_traces';

let currentTrace: AgentTrace | null = null;

export function startAgentTrace(agent: string, inputs: string[]): string {
  const traceId = `${agent}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  currentTrace = {
    id: traceId,
    agent,
    status: 'running',
    startTime: Date.now(),
    toolCalls: [],
    inputs,
    outputs: []
  };
  return traceId;
}

export function logToolCall(tool: string, args: Record<string, unknown>, result?: unknown): void {
  if (!currentTrace) return;
  const startTime = performance.now();
  const call: ToolCall = {
    tool,
    args,
    result: result !== undefined ? (typeof result === 'object' ? JSON.stringify(result).slice(0, 200) : String(result).slice(0, 200)) : undefined,
    duration: 0, // will be updated on end
    timestamp: Date.now()
  };
  currentTrace.toolCalls.push(call);
}

export function endToolCall(durationMs: number): void {
  if (!currentTrace || currentTrace.toolCalls.length === 0) return;
  const lastCall = currentTrace.toolCalls[currentTrace.toolCalls.length - 1];
  lastCall.duration = durationMs;
}

export function endAgentTrace(status: 'completed' | 'failed', outputs: string[] = [], error?: string): void {
  if (!currentTrace) return;
  currentTrace.status = status;
  currentTrace.endTime = Date.now();
  currentTrace.duration = currentTrace.endTime - currentTrace.startTime;
  currentTrace.outputs = outputs;
  if (error) currentTrace.error = error;

  saveTrace(currentTrace);
  currentTrace = null;
}

function saveTrace(trace: AgentTrace): void {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    const traces: AgentTrace[] = stored ? JSON.parse(stored) : [];
    traces.push(trace);
    if (traces.length > MAX_TRACES) traces.splice(0, traces.length - MAX_TRACES);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(traces));
    // Dispatch event for real-time UI updates
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: JSON.stringify(traces) }));
  } catch (e) {
    console.warn('[AgentLogger] Failed to save trace:', e);
  }
}

export function getTraces(): AgentTrace[] {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored ? JSON.parse(stored) : [];
  } catch { return []; }
}

export function clearTraces(): void {
  localStorage.removeItem(STORAGE_KEY);
}

export function getCurrentTrace(): AgentTrace | null {
  return currentTrace;
}

// Async wrapper for tool calls with automatic timing
export async function withToolLogging<T>(
  tool: string,
  args: Record<string, unknown>,
  fn: () => Promise<T>
): Promise<T> {
  const start = performance.now();
  logToolCall(tool, args);
  try {
    const result = await fn();
    endToolCall(performance.now() - start);
    return result;
  } catch (e) {
    endToolCall(performance.now() - start);
    throw e;
  }
}