export interface StudioCommandRequest {
  op: string;
  args?: Record<string, unknown>;
  source?: string;
}

export interface StudioCommandExecutionResult {
  ok: boolean;
  op: string;
  result?: unknown;
  error?: string;
}

export interface StudioBridgeRpcRequest {
  rpcId: string;
  method: 'inspect' | 'list_commands' | 'exec' | 'snapshot' | 'playtest';
  params?: Record<string, unknown>;
}

export interface StudioBridgeRpcResponse {
  rpcId: string;
  ok: boolean;
  result?: unknown;
  error?: string;
}

export interface AgentSetupSnippet {
  tool: 'claude-code' | 'codex' | 'antigravity';
  displayName: string;
  transport: 'http' | 'stdio';
  configPathHint: string;
  commandSnippet?: string;
  jsonSnippet: string;
}

export interface CompiledScriptResult {
  ok: boolean;
  path: string;
  code?: string;
  hash?: string;
  durationMs: number;
  error?: string;
}

export interface DaemonInfo {
  version: string;
  port: number;
  baseUrl: string;
  mcpHttpUrl: string;
  mcpStdioBin: string;
  storageKind: 'node-fs';
  viewportConnected: boolean;
  activeProjectId: string | null;
  activeProjectName: string | null;
  activeProjectPath: string | null;
}
