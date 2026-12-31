import crypto from 'node:crypto';
import os from 'node:os';
import { LeaseRegistry, type LeaseEntry } from '@orbisloom/vertecs/core';
import type {
  CollabActor,
  CollabCommandEntry,
  CollabDraggingTransform,
  CollabLease,
  CollabRoomInfo,
  CollabServerFrame,
  CollabSlotStateSummary,
  CollabStatusSnapshot,
  SlotAuditionProposal,
  SlotAuditionProposalSummary,
  SlotPluginBundle,
} from '@orbisloom/studio-protocol';

const ACTOR_COLORS = [
  '#38bdf8', // sky
  '#a78bfa', // violet
  '#34d399', // emerald
  '#fb923c', // orange
  '#f472b6', // pink
  '#facc15', // amber
  '#2dd4bf', // teal
];

function pickColor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) {
    h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return ACTOR_COLORS[h % ACTOR_COLORS.length];
}

function touchKeysOverlap(a: string, b: string): boolean {
  if (a === b) return true;
  return a.startsWith(`${b}.`) || b.startsWith(`${a}.`);
}

/**
 * Derive component-granularity Touch Keys from a Studio CommandBus operation.
 * Ensures concurrent edits to different components on the same entity (e.g. Transform vs Material)
 * merge with ZERO false conflicts!
 */
export function inferTouchKeys(cmd: CollabCommandEntry): string[] {
  if (Array.isArray(cmd.touchKeys) && cmd.touchKeys.length > 0) {
    return cmd.touchKeys;
  }
  const args = cmd.args ?? {};
  const id = typeof args.id === 'string' && args.id.trim() ? args.id.trim() : null;
  switch (cmd.op) {
    case 'world.move':
    case 'world.setTransform':
      return id ? [`entities.${id}.Transform`] : [];
    case 'world.setMaterial':
    case 'world.applyTexture':
      return id ? [`entities.${id}.Material`] : [];
    case 'world.setComponent':
    case 'world.removeComponent': {
      const comp = typeof args.component === 'string' ? args.component : 'Component';
      return id ? [`entities.${id}.${comp}`] : [];
    }
    case 'world.setParent':
      return id ? [`entities.${id}.Hierarchy`] : [];
    case 'world.setVisible':
      return id ? [`entities.${id}.Visibility`] : [];
    case 'world.rename':
      return id ? [`entities.${id}.Meta`] : [];
    case 'world.delete':
    case 'world.setLocked':
      return id ? [`entities.${id}`] : [];
    case 'world.setStyle':
      return ['world.style'];
    case 'world.setCamera':
      return ['world.camera'];
    default:
      return id ? [`entities.${id}`] : [];
  }
}

export interface ConnectedCollabSocket {
  clientId: string;
  actorId: string;
  send: (frame: CollabServerFrame) => void;
}

interface SeqTouchRecord {
  seq: number;
  actorId: string;
  touchKeys: string[];
}

export interface CommandSubmitResult {
  ok: boolean;
  seq: number;
  code?: 'busy' | 'forbidden' | 'concurrent_conflict' | 'error';
  message?: string;
  conflictHolder?: string;
  conflictPath?: string;
}

export interface FileWriteGuardResult {
  ok: boolean;
  statusCode?: 403 | 409;
  message?: string;
  currentRev?: number;
  holderId?: string;
  holderName?: string;
  expiresAt?: number;
}

/**
 * Authoritative Room Coordinator (`orbis-collab-v1`) shared identically by
 * Local Daemon, LAN/Tailscale host rooms, and future Cloud RoomWorkers.
 */
export class CollabService {
  private readonly roomId = `room-${crypto.randomBytes(4).toString('hex')}`;
  private readonly sockets = new Map<string, ConnectedCollabSocket>();
  private readonly actors = new Map<string, CollabActor>();
  private readonly leases = new LeaseRegistry();
  private readonly fileRevs = new Map<string, number>();
  private readonly activeSlots = new Map<string, SlotPluginBundle>();
  private readonly slotProposals = new Map<string, SlotAuditionProposal[]>();
  private readonly activeProposalBySlot = new Map<string, string>();
  private readonly seqLog: SeqTouchRecord[] = [];
  private seq = 0;
  private primaryClientId: string | null = null;
  private hostMode: 'local' | 'lan' = 'local';
  private inviteToken: string | undefined;
  private port = 18420;
  private getLockedPaths: () => readonly string[] = () => [];
  private onStatusChanged?: (snapshot: CollabStatusSnapshot) => void;

  configure(opts: {
    port: number;
    hostMode?: 'local' | 'lan';
    inviteToken?: string;
    getLockedPaths?: () => readonly string[];
    onStatusChanged?: (snapshot: CollabStatusSnapshot) => void;
  }): void {
    this.port = opts.port;
    if (opts.hostMode) this.hostMode = opts.hostMode;
    if (opts.inviteToken !== undefined) this.inviteToken = opts.inviteToken;
    if (opts.getLockedPaths) this.getLockedPaths = opts.getLockedPaths;
    if (opts.onStatusChanged) this.onStatusChanged = opts.onStatusChanged;
  }

  getRoomInfo(): CollabRoomInfo {
    return {
      roomId: this.roomId,
      hostMode: this.hostMode,
      lanUrls: this.discoverLanUrls(),
      inviteToken: this.inviteToken,
      primaryClientId: this.primaryClientId,
      seq: this.seq,
    };
  }

  getCurrentSeq(): number {
    return this.seq;
  }

  getPrimaryClientId(): string | null {
    return this.primaryClientId;
  }

  hasConnectedViewports(): boolean {
    return this.sockets.size > 0;
  }

  enableLanInvite(customToken?: string): CollabRoomInfo {
    this.hostMode = 'lan';
    this.inviteToken = customToken?.trim() || `orbis-${crypto.randomBytes(8).toString('hex')}`;
    this.emitStatusChanged();
    return this.getRoomInfo();
  }

  verifyInviteToken(token: string | undefined): boolean {
    if (!this.inviteToken) return false;
    return Boolean(token && token === this.inviteToken);
  }

  private discoverLanUrls(): string[] {
    const urls: string[] = [];
    const nets = os.networkInterfaces();
    for (const ifaces of Object.values(nets)) {
      if (!ifaces) continue;
      for (const info of ifaces) {
        if (info.family === 'IPv4' && !info.internal) {
          urls.push(`http://${info.address}:${this.port}`);
        }
      }
    }
    return Array.from(new Set(urls));
  }

  // ── Human WebSocket Client Lifecycle & Primary Viewport Election ──

  registerClient(
    clientId: string,
    send: (frame: CollabServerFrame) => void,
    profile?: { actorId?: string; displayName?: string; color?: string; role?: string },
  ): { actor: CollabActor; isPrimaryViewport: boolean } {
    const actorId = profile?.actorId?.trim() || `user:${clientId}`;
    const isPrimary = !this.primaryClientId || !this.sockets.has(this.primaryClientId);
    if (isPrimary) {
      this.primaryClientId = clientId;
    }

    const humanCount = Array.from(this.actors.values()).filter((a) => a.kind === 'human').length;
    const actor: CollabActor = {
      actorId,
      displayName: profile?.displayName?.trim() || (humanCount === 0 ? 'Director' : `Teammate ${humanCount + 1}`),
      kind: 'human',
      color: profile?.color?.trim() || pickColor(actorId),
      role: profile?.role || (isPrimary ? 'host' : 'collaborator'),
      clientId,
      isPrimaryViewport: this.primaryClientId === clientId,
      lastSeenAt: new Date().toISOString(),
    };

    this.sockets.set(clientId, { clientId, actorId, send });
    this.actors.set(actorId, actor);
    this.syncPrimaryFlags();
    this.emitStatusChanged();
    return { actor: this.actors.get(actorId)!, isPrimaryViewport: this.primaryClientId === clientId };
  }

  unregisterClient(clientId: string): void {
    const sock = this.sockets.get(clientId);
    if (!sock) return;
    this.sockets.delete(clientId);
    this.actors.delete(sock.actorId);
    this.leases.releaseByHolder(sock.actorId);

    if (this.primaryClientId === clientId) {
      const next = this.sockets.keys().next();
      this.primaryClientId = next.done ? null : next.value;
    }
    this.syncPrimaryFlags();
    this.emitStatusChanged();
  }

  private syncPrimaryFlags(): void {
    for (const actor of this.actors.values()) {
      if (actor.kind === 'human') {
        actor.isPrimaryViewport = Boolean(actor.clientId && actor.clientId === this.primaryClientId);
      }
    }
  }

  /** Send a `bridge.rpc` frame ONLY to the single elected Primary Viewport (zero duplicate RPCs!). */
  sendRpcToPrimary(frame: Extract<CollabServerFrame, { type: 'bridge.rpc' }>): boolean {
    if (!this.primaryClientId) return false;
    const sock = this.sockets.get(this.primaryClientId);
    if (!sock) return false;
    try {
      sock.send(frame);
      return true;
    } catch {
      return false;
    }
  }

  broadcastFrame(frame: CollabServerFrame, excludeClientId?: string): void {
    for (const [cid, sock] of this.sockets) {
      if (excludeClientId && cid === excludeClientId) continue;
      try {
        sock.send(frame);
      } catch {
        // ignore broken socket; close handler will clean up
      }
    }
  }

  // ── Agent Presence (Built-in Multi-Lane Workers & External MCP Agents) ──

  upsertAgentActor(input: {
    actorId: string;
    displayName?: string;
    role?: string;
    backend?: CollabActor['backend'];
    laneId?: string;
    focusPath?: string;
    activeTurnSummary?: string;
  }): CollabActor {
    const prev = this.actors.get(input.actorId);
    const actor: CollabActor = {
      actorId: input.actorId,
      displayName: input.displayName || prev?.displayName || input.actorId.replace(/^agent:/, 'Agent '),
      kind: 'agent',
      color: prev?.color || pickColor(input.actorId),
      role: input.role ?? prev?.role ?? 'agent',
      backend: input.backend ?? prev?.backend,
      laneId: input.laneId ?? prev?.laneId,
      focusPath: input.focusPath ?? prev?.focusPath,
      activeTurnSummary: input.activeTurnSummary ?? prev?.activeTurnSummary,
      lastSeenAt: new Date().toISOString(),
    };
    this.actors.set(actor.actorId, actor);
    this.emitStatusChanged();
    return actor;
  }

  removeAgentActor(actorId: string): void {
    this.leases.releaseByHolder(actorId);
    if (this.actors.delete(actorId)) {
      this.emitStatusChanged();
    }
  }

  updateHumanPresence(
    clientId: string,
    patch: {
      focusPath?: string;
      selectedEntityId?: string | null;
      cameraPose?: CollabActor['cameraPose'];
      draggingEntity?: CollabDraggingTransform | null;
    },
  ): void {
    const sock = this.sockets.get(clientId);
    if (!sock) return;
    const actor = this.actors.get(sock.actorId);
    if (!actor) return;

    const structuralChanged =
      patch.focusPath !== actor.focusPath || patch.selectedEntityId !== actor.selectedEntityId;

    if (patch.focusPath !== undefined) actor.focusPath = patch.focusPath;
    if (patch.selectedEntityId !== undefined) actor.selectedEntityId = patch.selectedEntityId;
    if (patch.cameraPose !== undefined) actor.cameraPose = patch.cameraPose;
    if (patch.draggingEntity !== undefined) actor.draggingEntity = patch.draggingEntity;
    actor.lastSeenAt = new Date().toISOString();

    // Auto-renew 3s Transform lease while a human is dragging an entity
    if (patch.draggingEntity) {
      this.leases.acquire(`entities.${patch.draggingEntity.entityId}.Transform`, actor.actorId, 3_000);
    }

    // Ephemeral high-frequency broadcast (no disk write, no undo pollution)
    if (patch.draggingEntity !== undefined || patch.cameraPose !== undefined) {
      this.broadcastFrame(
        {
          type: 'presence.ephemeral',
          actorId: actor.actorId,
          displayName: actor.displayName,
          color: actor.color,
          draggingEntity: patch.draggingEntity,
          cameraPose: patch.cameraPose,
        },
        clientId,
      );
    }
    if (structuralChanged) {
      this.emitStatusChanged();
    }
  }

  // ── TTL Soft Leases ──

  acquireLease(
    targetPath: string,
    holderId: string,
    ttlMs = 90_000,
  ): { ok: boolean; lease?: CollabLease; conflict?: CollabLease } {
    const res = this.leases.acquire(targetPath, holderId, ttlMs);
    if (!res.ok && res.conflict) {
      return { ok: false, conflict: this.toCollabLease(res.conflict) };
    }
    this.emitStatusChanged();
    return { ok: true, lease: res.lease ? this.toCollabLease(res.lease) : undefined };
  }

  releaseLease(targetPath: string | undefined, holderId: string): number {
    const released = targetPath
      ? this.leases.release(targetPath, holderId)
        ? 1
        : 0
      : this.leases.releaseByHolder(holderId);
    if (released > 0) this.emitStatusChanged();
    return released;
  }

  checkLeaseConflict(targetPath: string, requesterId: string): CollabLease | null {
    const conflict = this.leases.check(targetPath, requesterId);
    return conflict ? this.toCollabLease(conflict) : null;
  }

  private toCollabLease(entry: LeaseEntry): CollabLease {
    const actor = this.actors.get(entry.holder);
    return {
      targetPath: entry.targetPath,
      holderId: entry.holder,
      holderName: actor?.displayName || entry.holder,
      holderColor: actor?.color || pickColor(entry.holder),
      acquiredAt: entry.acquiredAt,
      expiresAt: entry.expiresAt,
    };
  }

  // ── File Revision & Optimistic Concurrency Guard (`expectedRev`) ──

  getFileRev(relPath: string): number {
    const norm = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
    return this.fileRevs.get(norm) ?? 1;
  }

  guardFileWrite(
    relPath: string,
    opts: { actorId?: string; expectedRev?: number } = {},
  ): FileWriteGuardResult {
    const norm = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
    const actorId = opts.actorId || 'user:local';

    // 1. Hard lockedPaths check
    const locked = this.getLockedPaths();
    if (locked.some((p) => p === norm || p === `file:${norm}`)) {
      return {
        ok: false,
        statusCode: 403,
        message: `Path "${norm}" is hard-locked in lockedPaths.`,
        currentRev: this.getFileRev(norm),
      };
    }

    // 2. Soft TTL lease check
    const conflict = this.checkLeaseConflict(`file:${norm}`, actorId);
    if (conflict) {
      return {
        ok: false,
        statusCode: 409,
        message: `File "${norm}" is currently leased by ${conflict.holderName} (${conflict.holderId}).`,
        currentRev: this.getFileRev(norm),
        holderId: conflict.holderId,
        holderName: conflict.holderName,
        expiresAt: conflict.expiresAt,
      };
    }

    // 3. Optimistic expectedRev check
    const currentRev = this.getFileRev(norm);
    if (typeof opts.expectedRev === 'number' && opts.expectedRev !== currentRev) {
      return {
        ok: false,
        statusCode: 409,
        message: `File "${norm}" revision mismatch: expected rev ${opts.expectedRev}, current rev is ${currentRev}. Re-read before writing.`,
        currentRev,
      };
    }

    return { ok: true, currentRev };
  }

  bumpFileRev(relPath: string): number {
    const norm = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
    const next = (this.fileRevs.get(norm) ?? 1) + 1;
    this.fileRevs.set(norm, next);
    return next;
  }

  // ── Authoritative Component-Granularity Command Sequencing ──

  /** Pre-validate lockedPaths & leases before executing on the Primary Viewport (no broadcast yet). */
  precheckCommands(input: {
    actorId: string;
    baseSeq?: number;
    commands: CollabCommandEntry[];
  }): CommandSubmitResult {
    const touchKeys = Array.from(new Set(input.commands.flatMap(inferTouchKeys)));
    const locked = this.getLockedPaths();
    for (const tk of touchKeys) {
      if (locked.some((lp) => touchKeysOverlap(lp, tk))) {
        return {
          ok: false,
          seq: this.seq,
          code: 'forbidden',
          message: `Path "${tk}" is hard-locked in lockedPaths.`,
          conflictPath: tk,
        };
      }
    }
    for (const tk of touchKeys) {
      const lease = this.checkLeaseConflict(tk, input.actorId);
      if (lease) {
        return {
          ok: false,
          seq: this.seq,
          code: 'busy',
          message: `Path "${tk}" is currently occupied by ${lease.holderName}.`,
          conflictHolder: lease.holderId,
          conflictPath: tk,
        };
      }
    }
    if (typeof input.baseSeq === 'number' && input.baseSeq < this.seq && touchKeys.length > 0) {
      for (const rec of this.seqLog) {
        if (rec.seq <= input.baseSeq || rec.actorId === input.actorId) continue;
        for (const tk of touchKeys) {
          if (rec.touchKeys.some((other) => touchKeysOverlap(other, tk))) {
            return {
              ok: false,
              seq: this.seq,
              code: 'concurrent_conflict',
              message: `Concurrent edit on "${tk}" by ${rec.actorId} at seq ${rec.seq}.`,
              conflictHolder: rec.actorId,
              conflictPath: tk,
            };
          }
        }
      }
    }
    return { ok: true, seq: this.seq };
  }

  submitCommands(input: {
    txId: string;
    actorId: string;
    originClientId?: string;
    baseSeq?: number;
    commands: CollabCommandEntry[];
  }): CommandSubmitResult {
    const check = this.precheckCommands(input);
    if (!check.ok) return check;
    const touchKeys = Array.from(new Set(input.commands.flatMap(inferTouchKeys)));

    // Commit sequence & broadcast delta to all connected viewports (except originClientId)
    this.seq += 1;
    this.seqLog.push({ seq: this.seq, actorId: input.actorId, touchKeys });
    if (this.seqLog.length > 500) {
      this.seqLog.splice(0, this.seqLog.length - 500);
    }

    this.broadcastFrame(
      {
        type: 'command.applied',
        seq: this.seq,
        txId: input.txId,
        actorId: input.actorId,
        originClientId: input.originClientId,
        commands: input.commands,
      },
      input.originClientId,
    );

    return { ok: true, seq: this.seq };
  }

  // ── Multi-Slot Active Bundles & A/B Audition Proposals ──

  setActiveSlotBundle(bundle: SlotPluginBundle): void {
    this.activeSlots.set(bundle.slot, bundle);
    if (!bundle.proposalId) {
      this.activeProposalBySlot.delete(bundle.slot);
    } else {
      this.activeProposalBySlot.set(bundle.slot, bundle.proposalId);
    }
    this.broadcastFrame({ type: 'slot.swapped', bundle });
    this.emitStatusChanged();
  }

  getActiveSlotBundles(): SlotPluginBundle[] {
    return Array.from(this.activeSlots.values()).sort((a, b) => a.slot.localeCompare(b.slot));
  }

  registerSlotProposal(proposal: SlotAuditionProposal): SlotAuditionProposalSummary[] {
    const list = this.slotProposals.get(proposal.slot) ?? [];
    const filtered = list.filter((p) => p.id !== proposal.id);
    filtered.push(proposal);
    this.slotProposals.set(proposal.slot, filtered);
    const summaries = filtered.map(stripProposalCode);
    this.broadcastFrame({
      type: 'slot.proposals',
      slot: proposal.slot,
      activeProposalId: this.activeProposalBySlot.get(proposal.slot),
      proposals: summaries,
    });
    this.emitStatusChanged();
    return summaries;
  }

  getSlotProposal(slot: string, proposalId: string): SlotAuditionProposal | undefined {
    return (this.slotProposals.get(slot) ?? []).find((p) => p.id === proposalId);
  }

  auditionSlotProposal(slot: string, proposalId: string): SlotPluginBundle | null {
    const proposal = this.getSlotProposal(slot, proposalId);
    if (!proposal) return null;
    const bundle: SlotPluginBundle = {
      slot: proposal.slot,
      relPath: proposal.relPath,
      hash: proposal.hash,
      code: proposal.code,
      durationMs: proposal.durationMs,
      updatedAt: new Date().toISOString(),
      authorId: proposal.authorId,
      validation: proposal.validation,
      proposalId: proposal.id,
      proposalLabel: proposal.label,
    };
    this.setActiveSlotBundle(bundle);
    return bundle;
  }

  clearSlotProposals(slot: string): void {
    this.slotProposals.delete(slot);
    this.activeProposalBySlot.delete(slot);
    this.broadcastFrame({ type: 'slot.proposals', slot, proposals: [] });
    this.emitStatusChanged();
  }

  resetProjectState(): void {
    this.activeSlots.clear();
    this.slotProposals.clear();
    this.activeProposalBySlot.clear();
    this.fileRevs.clear();
    this.seqLog.length = 0;
    this.seq = 0;
    this.leases.clear();
    this.emitStatusChanged();
  }

  // ── Status Snapshot ──

  getStatusSnapshot(): CollabStatusSnapshot {
    const activeLeases = this.leases.list().map((e) => this.toCollabLease(e));
    const slotNames = new Set<string>([
      ...this.activeSlots.keys(),
      ...this.slotProposals.keys(),
    ]);
    const slots: CollabSlotStateSummary[] = Array.from(slotNames)
      .sort()
      .map((slot) => {
        const active = this.activeSlots.get(slot);
        const proposals = (this.slotProposals.get(slot) ?? []).map(stripProposalCode);
        return {
          slot,
          relPath: active?.relPath ?? `scripts/plugins/${slot}.ts`,
          hash: active?.hash ?? '',
          updatedAt: active?.updatedAt ?? '',
          activeProposalId: this.activeProposalBySlot.get(slot),
          proposals,
        };
      });

    return {
      room: this.getRoomInfo(),
      actors: Array.from(this.actors.values()),
      leases: activeLeases,
      slots,
    };
  }

  private emitStatusChanged(): void {
    const snap = this.getStatusSnapshot();
    this.broadcastFrame({ type: 'presence.snapshot', status: snap });
    this.onStatusChanged?.(snap);
  }
}

function stripProposalCode(p: SlotAuditionProposal): SlotAuditionProposalSummary {
  return {
    id: p.id,
    slot: p.slot,
    label: p.label,
    authorId: p.authorId,
    authorName: p.authorName,
    relPath: p.relPath,
    hash: p.hash,
    durationMs: p.durationMs,
    validation: p.validation,
    createdAt: p.createdAt,
  };
}
