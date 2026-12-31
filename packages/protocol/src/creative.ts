export * from '@orbisloom/open-game-protocol/core/workspace';
export {
  CREATIVE_CORE_MCP_TOOLS,
  type CreativeMcpToolSpec,
} from '@orbisloom/open-game-protocol/core/mention';
export {
  type CreativeOverlayKind,
  type CreativeProvenanceTag,
  type CreativeSessionOverlaySpec,
} from '@orbisloom/open-game-protocol/core/bridge';

import type {
  CharterCraftLocks,
  CharterRepoBinding,
  CreativeBoardCardLayout,
  CreativeBoardEdge,
  CreativeDeliverableKind,
  CreativeDeliverableStatus,
  CreativeWorkspaceSnapshot,
  ScratchItemDoc,
} from '@orbisloom/open-game-protocol/core';

export interface CreativeWorkspaceInfo {
  slug: string;
  workspaceDir: string;
  codeWorkspacePath: string;
  agentsMdPath: string;
  attachedRepoPath: string | null;
  snapshot: CreativeWorkspaceSnapshot;
}

export interface UpdateCharterRequest {
  title?: string;
  engine?: 'vertecs' | 'godot' | 'other';
  summary?: string;
  pillars?: string[];
  nonGoals?: string[];
  craftLocks?: Partial<CharterCraftLocks>;
  repoBinding?: CharterRepoBinding;
  bodyMarkdown?: string;
}

export interface CreateScratchRequest {
  id?: string;
  title: string;
  scratchKind: ScratchItemDoc['scratchKind'];
  tags?: string[];
  colors?: string[];
  mediaRelPath?: string;
  bodyMarkdown?: string;
  x?: number;
  y?: number;
}

export interface PromoteScratchRequest {
  scratchId: string;
  milestone: string;
  deliverableId?: string;
  title?: string;
  kind: CreativeDeliverableKind;
  workshopId?: string;
  repoTargets?: string[];
  dodItems?: string[];
}

export interface CreateMilestoneRequest {
  id: string;
  title: string;
  order?: number;
  goal?: string;
  exitCriteria?: string[];
}

export interface CreateDeliverableRequest {
  id?: string;
  title: string;
  milestone: string;
  kind: CreativeDeliverableKind;
  status?: CreativeDeliverableStatus;
  dependsOn?: string[];
  workshopId?: string;
  workshopInputs?: Record<string, unknown>;
  repoTargets?: string[];
  dodItems?: string[];
  bodyMarkdown?: string;
  x?: number;
  y?: number;
}

export interface UpdateDeliverableRequest {
  title?: string;
  kind?: CreativeDeliverableKind;
  status?: CreativeDeliverableStatus;
  milestone?: string;
  dependsOn?: string[];
  workshopId?: string;
  workshopInputs?: Record<string, unknown>;
  adoptedCandidateId?: string;
  repoTargets?: string[];
  bodyMarkdown?: string;
}

export interface RejectDeliverableRequest {
  reason: string;
  nextStatus?: 'ready' | 'in_progress';
  createInboxTicket?: boolean;
  screenshotDataUrl?: string;
  targetLabel?: string;
}

export interface SignOffDeliverableResult {
  deliverableId: string;
  status: 'accepted';
  publishedRepoPath?: string;
  routeUsed?: 'shared_vault' | 'game_local' | 'creative_only';
}

export interface UpdateCreativeBoardLayoutRequest {
  viewport?: { panX: number; panY: number; zoom: number };
  cards?: Record<string, CreativeBoardCardLayout>;
  edges?: CreativeBoardEdge[];
}
