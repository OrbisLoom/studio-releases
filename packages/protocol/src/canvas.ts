/**
 * `@orbisloom/studio-protocol/canvas`
 *
 * Extends `@orbisloom/open-game-protocol/canvas` (`open-game.canvas/v1`) with OrbisLoom's
 * independent Process Workspace bindings (`~/.orbisloom/workspaces/<slug>/`),
 * Four-Layer Universe Dual-Route Delivery (`shared_vault` L3 vs `game_local` L4),
 * and read-only `Repo Lens` health auditing.
 */
import {
  CANVAS_EDGE_KINDS,
  CANVAS_NODE_KINDS,
  exportToJsonCanvasPreview,
  normalizeCanvasNode,
  normalizeCanvasSnapshot,
  WORKBENCH_CANVAS_MCP_TOOLS,
  type CandidateLifecycleStatus,
  type CanvasCandidateEntry,
  type CanvasEdgeKind,
  type CanvasMutationEnvelope,
  type CanvasNodeKind,
  type SharedCanvasEdge,
  type SharedCanvasNode,
  type SharedCanvasSnapshot,
  type WorkbenchCanvasOp,
} from '@orbisloom/open-game-protocol/canvas';
import type { WorkshopManifest } from '@orbisloom/open-game-protocol/workshop';
import type { BlobRef } from './project.js';

export {
  CANVAS_EDGE_KINDS,
  CANVAS_NODE_KINDS,
  exportToJsonCanvasPreview,
  normalizeCanvasNode,
  normalizeCanvasSnapshot,
  WORKBENCH_CANVAS_MCP_TOOLS,
  type CandidateLifecycleStatus,
  type CanvasCandidateEntry,
  type CanvasEdgeKind,
  type CanvasMutationEnvelope,
  type CanvasNodeKind,
  type SharedCanvasEdge,
  type SharedCanvasNode,
  type SharedCanvasSnapshot,
  type WorkbenchCanvasOp,
  type WorkshopManifest,
};

export type StageLookPreset = 'clay' | 'ink' | 'whitebox' | 'value3';

export interface RepoDeliveryBinding {
  targetRepoId: string;
  /** Four-layer universe route: `shared_vault` -> L3 `game-assets/shared/` + `catalog.json`; `game_local` -> L4 `public/assets/`. */
  deliveryRoute: 'shared_vault' | 'game_local';
  repoRelPath: string;
  manifestAssetId?: string;
  publishedVersion: string;
  publishedSha256: string;
  publishedAt: string;
}

export interface OrbisCanvasExtensions {
  [key: `${string}.${string}`]: unknown;
  'orbisloom.delivery'?: RepoDeliveryBinding;
  'orbisloom.stage'?: {
    preferredLook: StageLookPreset;
    showHumanScale?: boolean;
    showTopology?: boolean;
    previewBlobRef?: BlobRef;
  };
}

export type OrbisCanvasNode = SharedCanvasNode<OrbisCanvasExtensions>;
export type OrbisCanvasEdge = SharedCanvasEdge<OrbisCanvasExtensions>;
export type OrbisCanvasSnapshot = SharedCanvasSnapshot<OrbisCanvasExtensions>;

export interface RepoBindingRecord {
  repoId: string;
  name: string;
  engineKind: 'vertecs' | 'godot' | 'custom';
  /** Stored only inside `~/.orbisloom/workspaces/<slug>/workspace.meta.json`, never transmitted on public wire. */
  localRootPath?: string;
  sharedVaultPath?: string;
}

export interface CanvasWorkspaceSummary {
  slug: string;
  title: string;
  updatedAt: string;
  nodeCount: number;
  edgeCount: number;
  openMentionCount: number;
  repoBindings: Array<Omit<RepoBindingRecord, 'localRootPath' | 'sharedVaultPath'> & { hasBoundPath: boolean }>;
}

export type RepoLensHealth = 'healthy_active' | 'outdated_in_repo' | 'orphan_in_repo' | 'broken_link';

export interface RepoLensItem {
  id: string;
  repoId: string;
  kind: 'asset' | 'domain';
  label: string;
  relativePath: string;
  status: RepoLensHealth;
  sha256?: string;
  linkedCanvasNodeId?: string;
  detail: string;
}

export interface RepoLensReport {
  repoId: string;
  repoName: string;
  scannedAt: string;
  counts: Record<RepoLensHealth, number>;
  items: RepoLensItem[];
}

export interface PublishDeliveryReceipt {
  nodeId: string;
  targetRepoId: string;
  deliveryRoute: 'shared_vault' | 'game_local';
  writtenRelPath: string;
  manifestUpdated: boolean;
  catalogUpdated: boolean;
  sha256: string;
  publishedAt: string;
}
