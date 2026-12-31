/**
 * `@orbisloom/studio-protocol/inspect`
 *
 * Extends `@orbisloom/open-game-protocol/ogcp` (`AgentMentionEnvelope`, `RuntimeUiSemanticNode`,
 * `WORKBENCH_MENTION_MCP_TOOLS`) with OrbisLoom Studio workspace context & CAS screenshot bindings.
 */
import {
  formatMentionClipboardToken,
  normalizeAgentMentionEnvelope,
  WORKBENCH_MENTION_MCP_TOOLS,
  type AgentMentionEnvelope,
  type MentionSourceDomain,
  type MentionStatus,
  type RepoRelativeTarget,
  type RuntimeUiSemanticNode,
} from '@orbisloom/open-game-protocol/ogcp';
import type { SurfaceCategory } from '@orbisloom/open-game-protocol/asset-glb';
import type { BlobRef } from './project.js';

export {
  formatMentionClipboardToken,
  normalizeAgentMentionEnvelope,
  WORKBENCH_MENTION_MCP_TOOLS,
  type AgentMentionEnvelope,
  type MentionSourceDomain,
  type MentionStatus,
  type RepoRelativeTarget,
  type RuntimeUiSemanticNode,
};

export interface OrbisMentionExtensions {
  [key: `${string}.${string}`]: unknown;
  'orbisloom.context'?: {
    workspaceSlug: string;
    stageLook?: 'clay' | 'ink' | 'whitebox' | 'value3';
    screenshotBlobRef?: BlobRef;
    screenshotPath?: string;
    creativeTicketId?: string;
    goldenTraceLoopId?: string;
  };
}

export type OrbisMentionEnvelope = AgentMentionEnvelope<OrbisMentionExtensions>;

export interface CreateMentionRequest {
  sourceDomain: MentionSourceDomain;
  label: string;
  targetUri?: string;
  subKey?: string;
  userNote?: string;
  relatedRepoTargets?: RepoRelativeTarget[];
  picked3d?: {
    objectOrEntityId: string;
    meshName?: string;
    surfaceCategory?: SurfaceCategory;
    socketOrBone?: string;
    animationClip?: string;
    frameTimeSec?: number;
    hitWorld: [number, number, number];
    hitLocal?: [number, number, number];
    cameraPose: { position: [number, number, number]; target: [number, number, number]; fov: number };
  };
  pickedUi?: RuntimeUiSemanticNode;
  snapshotData?: Record<string, unknown>;
  screenshotDataUrl?: string;
  stageLook?: 'clay' | 'ink' | 'whitebox' | 'value3';
}
