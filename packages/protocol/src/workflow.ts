import type { AssetKind, BlobRef } from './project.js';

export type PortValueType = 'string' | 'number' | 'boolean' | 'image' | 'video' | 'audio' | 'glb' | 'json';

export interface CapabilityPortDef {
  name: string;
  type: PortValueType;
  label?: string;
  required?: boolean;
  defaultValue?: unknown;
  options?: Array<string | number>;
}

export type CapabilityExecutorKind = 'builtin' | 'media' | 'cli';

export interface EditorCapability {
  id: string;
  name: string;
  description: string;
  executor: CapabilityExecutorKind;
  /** Optional CLI command template for executor === 'cli' (requires local Trust Gate approval) */
  command?: string;
  args?: string[];
  inputs: CapabilityPortDef[];
  outputs: CapabilityPortDef[];
  trusted: boolean;
}

export interface PipelineExposedInput {
  key: string;
  label: string;
  type: PortValueType;
  required?: boolean;
  defaultValue?: unknown;
  options?: Array<string | number>;
  placeholder?: string;
}

export interface PipelineNodeDef {
  id: string;
  label: string;
  capabilityId: string;
  /**
   * Input bindings:
   * - `"$input.<key>"` reads from exposed editor inputs
   * - `"$<nodeId>.<port>"` reads from an upstream node output
   * - any other literal value is passed directly
   */
  inputs: Record<string, unknown>;
  /** `manual-gate` pauses execution after this node so a human can review/approve before continuing */
  mode?: 'auto' | 'manual-gate';
}

export type PublishOutputTarget =
  | 'entity.textureBlob'
  | 'entity.modelBlobRef'
  | 'entity.component'
  | 'asset.newVersion';

export interface PipelinePublishRule {
  outputKey: string;
  target: PublishOutputTarget;
  componentKey?: string;
  assetGroupId?: string;
  assetName?: string;
}

export interface PipelinePublishedAction {
  target: PublishOutputTarget;
  outputKey: string;
  entityId?: string;
  componentKey?: string;
  assetId?: string;
  value?: unknown;
}

export interface CustomEditorPipeline {
  id: string;
  name: string;
  description: string;
  targetKind: 'world' | 'entity' | 'asset';
  exposedInputs: PipelineExposedInput[];
  nodes: PipelineNodeDef[];
  outputBindings: Record<string, string>;
  /** Optional automatic rebind rules applied when the pipeline finishes */
  publishOutputs?: PipelinePublishRule[];
  updatedAt: string;
}

export type PipelineRunStatus = 'running' | 'waiting_review' | 'completed' | 'failed' | 'rejected';

export interface PipelineNodeRunState {
  nodeId: string;
  label: string;
  capabilityId: string;
  status: 'pending' | 'running' | 'cached' | 'waiting_review' | 'completed' | 'failed' | 'skipped';
  cacheKey?: string;
  durationMs?: number;
  outputs?: Record<string, unknown>;
  error?: string;
}

export interface PipelineRunRecord {
  runId: string;
  editorId: string;
  editorName: string;
  status: PipelineRunStatus;
  inputs: Record<string, unknown>;
  targetEntityId?: string;
  nodes: PipelineNodeRunState[];
  pausedNodeId?: string;
  finalOutputs: Record<string, unknown>;
  publishedActions?: PipelinePublishedAction[];
  error?: string;
  startedAt: string;
  updatedAt: string;
}

// ── Personal Asset & Workflow Hub (Local Library ~/.orbisloom/library) ───────

export type HubItemKind = 'asset' | 'entity-template' | 'editor-pipeline' | 'script' | 'process';

export interface HubItem {
  id: string;
  name: string;
  description: string;
  kind: HubItemKind;
  assetKind?: AssetKind;
  tags: string[];
  sourceProjectId: string;
  sourceProjectName: string;
  /** Primary CAS blob ref inside Hub library (if binary asset) */
  blobRef: BlobRef | '';
  mimeType: string;
  sizeBytes: number;
  /** Inline JSON/text payload for templates, pipelines, scripts, or gameplay processes */
  payloadText: string;
  targetRelPath: string;
  createdAt: string;
  updatedAt: string;
}

const VALID_HUB_KINDS = new Set<HubItemKind>([
  'asset',
  'entity-template',
  'editor-pipeline',
  'script',
  'process',
]);

export const HUB_ITEM_DEFAULTS: Omit<HubItem, 'id' | 'createdAt' | 'updatedAt'> = {
  name: 'Untitled Item',
  description: '',
  kind: 'asset',
  tags: [],
  sourceProjectId: '',
  sourceProjectName: '',
  blobRef: '',
  mimeType: 'application/octet-stream',
  sizeBytes: 0,
  payloadText: '',
  targetRelPath: '',
};

export function normalizeHubItem(raw: Partial<HubItem> & Record<string, unknown>): HubItem {
  const now = new Date().toISOString();
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `hub_${Date.now().toString(36)}`;
  const kind: HubItemKind =
    typeof raw.kind === 'string' && VALID_HUB_KINDS.has(raw.kind as HubItemKind)
      ? (raw.kind as HubItemKind)
      : HUB_ITEM_DEFAULTS.kind;
  const tags = Array.isArray(raw.tags)
    ? Array.from(new Set(raw.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).map((t) => t.trim())))
    : [];
  const blobRef =
    typeof raw.blobRef === 'string' && /^blob:sha256:[a-f0-9]{64}$/i.test(raw.blobRef)
      ? (raw.blobRef as BlobRef)
      : '';
  const createdAt = typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : now;
  const updatedAt = typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : createdAt;

  return {
    id,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : HUB_ITEM_DEFAULTS.name,
    description: typeof raw.description === 'string' ? raw.description : '',
    kind,
    ...(typeof raw.assetKind === 'string' ? { assetKind: raw.assetKind as AssetKind } : {}),
    tags,
    sourceProjectId: typeof raw.sourceProjectId === 'string' ? raw.sourceProjectId : '',
    sourceProjectName: typeof raw.sourceProjectName === 'string' ? raw.sourceProjectName : '',
    blobRef,
    mimeType: typeof raw.mimeType === 'string' && raw.mimeType ? raw.mimeType : HUB_ITEM_DEFAULTS.mimeType,
    sizeBytes: typeof raw.sizeBytes === 'number' && Number.isFinite(raw.sizeBytes) ? raw.sizeBytes : 0,
    payloadText: typeof raw.payloadText === 'string' ? raw.payloadText : '',
    targetRelPath: typeof raw.targetRelPath === 'string' ? raw.targetRelPath : '',
    createdAt,
    updatedAt,
  };
}
