export type ContextNodeKind =
  | 'asset'
  | 'forge'
  | 'cast'
  | 'entity'
  | 'plugin'
  | 'system'
  | 'component'
  | 'command';

export type ContextRelationKind =
  | 'USES_TEXTURE'
  | 'DRIVEN_BY'
  | 'DERIVED_FROM'
  | 'DEFINES'
  | 'USES_ASSET';

export interface DerivedContextNode {
  id: string;
  label: string;
  kind: ContextNodeKind;
  filePath?: string;
  locked?: boolean;
  meta?: Record<string, unknown>;
}

export interface DerivedContextEdge {
  from: string;
  to: string;
  relation: ContextRelationKind;
  label?: string;
}

export interface DerivedContextDiagnostic {
  severity: 'warn' | 'error' | 'info';
  code: 'missing_blob' | 'orphan_tag' | 'unused_asset' | 'locked_path';
  message: string;
  nodeId?: string;
}

export interface DerivedWorldContext {
  projectId: string;
  projectName: string;
  rev: number;
  generatedAt: string;
  style: string;
  nodes: DerivedContextNode[];
  edges: DerivedContextEdge[];
  diagnostics: DerivedContextDiagnostic[];
  /** Compact AI-first single-glance briefing (<600 tokens for typical projects) */
  aiBriefMarkdown: string;
}
