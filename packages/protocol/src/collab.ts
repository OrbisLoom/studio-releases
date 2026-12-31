export type AgentBackendId = 'agy' | 'claude' | 'codex' | 'cursor' | 'kimi' | 'custom';

export type CollabActorKind = 'human' | 'agent';

export interface CollabCameraPose {
  position: [number, number, number];
  target: [number, number, number];
}

export interface CollabDraggingTransform {
  entityId: string;
  position: [number, number, number];
  rotation?: [number, number, number];
  scale?: [number, number, number];
}

export interface CollabActor {
  /** Aligns directly with Vertecs `CommandBus.source` (`user:<id>` | `agent:<id>`). */
  actorId: string;
  displayName: string;
  kind: CollabActorKind;
  color: string;
  role?: string;
  backend?: AgentBackendId;
  laneId?: string;
  clientId?: string;
  focusPath?: string;
  selectedEntityId?: string | null;
  cameraPose?: CollabCameraPose;
  draggingEntity?: CollabDraggingTransform | null;
  activeTurnSummary?: string;
  isPrimaryViewport?: boolean;
  lastSeenAt: string;
}

export interface CollabLease {
  targetPath: string;
  holderId: string;
  holderName: string;
  holderColor: string;
  acquiredAt: number;
  expiresAt: number;
}

export interface SlotSwapValidationSummary {
  ok: boolean;
  errors: string[];
  commandConflicts: Array<{ op: string; existingOwner: string }>;
  resourceConflicts: Array<{ resource: string; existingOwner: string }>;
  writeWriteRaces: Array<{
    phaseName: string;
    component: string;
    systemA: string;
    ownerA: string;
    systemB: string;
    ownerB: string;
    message: string;
  }>;
  eventFlowIssues: Array<{
    kind: string;
    system: string;
    relatedSystem?: string;
    eventPath?: string;
    message: string;
  }>;
}

export interface SlotPluginBundle {
  slot: string;
  relPath: string;
  pluginId?: string;
  hash: string;
  code: string;
  durationMs: number;
  updatedAt: string;
  authorId?: string;
  validation?: SlotSwapValidationSummary;
  proposalId?: string;
  proposalLabel?: string;
}

export interface SlotAuditionProposalSummary {
  id: string;
  slot: string;
  label: string;
  authorId: string;
  authorName: string;
  relPath: string;
  hash: string;
  durationMs: number;
  validation?: SlotSwapValidationSummary;
  createdAt: string;
}

export interface SlotAuditionProposal extends SlotAuditionProposalSummary {
  code: string;
  source: string;
}

export interface CollabSlotStateSummary {
  slot: string;
  relPath: string;
  hash: string;
  updatedAt: string;
  activeProposalId?: string;
  proposals: SlotAuditionProposalSummary[];
}

export interface CollabRoomInfo {
  roomId: string;
  hostMode: 'local' | 'lan';
  lanUrls: string[];
  inviteToken?: string;
  primaryClientId: string | null;
  seq: number;
}

export interface CollabStatusSnapshot {
  room: CollabRoomInfo;
  actors: CollabActor[];
  leases: CollabLease[];
  slots: CollabSlotStateSummary[];
}

export interface CollabCommandEntry {
  op: string;
  args: Record<string, unknown>;
  /** Component-granularity touch keys, e.g. `entities.hut.Transform` or `entities.hut.Material`. */
  touchKeys?: string[];
  txId?: string;
}

export type CollabClientFrame =
  | {
      type: 'hello';
      clientId: string;
      token?: string;
      actor?: {
        actorId?: string;
        displayName?: string;
        color?: string;
        role?: string;
      };
    }
  | {
      type: 'presence.update';
      focusPath?: string;
      selectedEntityId?: string | null;
      cameraPose?: CollabCameraPose;
      draggingEntity?: CollabDraggingTransform | null;
    }
  | {
      type: 'lease.acquire';
      targetPath: string;
      ttlMs?: number;
    }
  | {
      type: 'lease.release';
      targetPath?: string;
    }
  | {
      type: 'command.submit';
      txId: string;
      baseSeq: number;
      commands: CollabCommandEntry[];
    }
  | {
      type: 'bridge.rpc.result';
      requestId: string;
      ok: boolean;
      data?: unknown;
      error?: string;
    };

export type CollabServerFrame =
  | {
      type: 'welcome';
      clientId: string;
      actor: CollabActor;
      isPrimaryViewport: boolean;
      status: CollabStatusSnapshot;
    }
  | {
      type: 'presence.snapshot';
      status: CollabStatusSnapshot;
    }
  | {
      type: 'presence.ephemeral';
      actorId: string;
      displayName: string;
      color: string;
      draggingEntity?: CollabDraggingTransform | null;
      cameraPose?: CollabCameraPose;
    }
  | {
      type: 'command.applied';
      seq: number;
      txId: string;
      actorId: string;
      originClientId?: string;
      commands: CollabCommandEntry[];
    }
  | {
      type: 'command.rejected';
      txId: string;
      code: 'busy' | 'forbidden' | 'concurrent_conflict' | 'error';
      message: string;
      currentSeq: number;
      conflictHolder?: string;
      conflictPath?: string;
    }
  | {
      type: 'slot.swapped';
      bundle: SlotPluginBundle;
    }
  | {
      type: 'slot.proposals';
      slot: string;
      activeProposalId?: string;
      proposals: SlotAuditionProposalSummary[];
    }
  | {
      type: 'bridge.rpc';
      requestId: string;
      method: string;
      params?: unknown;
      actorId?: string;
    }
  | {
      type: 'event';
      event: string;
      data: unknown;
    };

/**
 * Derive canonical slot name from a project-relative script path.
 * - `scripts/plugins/<slot>.ts` -> `<slot>` (e.g. `gameplay.fishing`, `presentation.style`)
 * - `scripts/worldPlugin.ts` -> `studio.userScript` (legacy single-file fallback)
 * - `scripts/shared/*` -> `null` (shared contract module, triggers dependent slot rebuilds)
 */
export function derivePluginSlotFromPath(relPath: string): string | null {
  const norm = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
  const m = /^scripts\/plugins\/(.+?)\.(?:[cm]?ts|tsx|[cm]?js|jsx)$/i.exec(norm);
  if (m && m[1]) {
    return m[1].replace(/\//g, '.');
  }
  if (/^scripts\/worldPlugin\.(?:ts|tsx|js|jsx)$/i.test(norm)) {
    return 'studio.userScript';
  }
  return null;
}

export function isSharedScriptPath(relPath: string): boolean {
  const norm = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
  return /^scripts\/shared\//i.test(norm);
}
