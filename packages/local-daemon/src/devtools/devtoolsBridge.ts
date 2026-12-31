import crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import type {
  CreateMentionRequest,
  DevtoolsGameStatus,
  DevtoolsPulseEntry,
  RuntimeUiSemanticNode,
} from '@orbisloom/studio-protocol';
import type { SurfaceCategory } from '@orbisloom/open-game-protocol/asset-glb';

interface PendingExec {
  resolve: (res: { ok: boolean; data?: unknown; msg?: string; error?: string; code?: string }) => void;
  timer: NodeJS.Timeout;
}

/**
 * Live Companion & OGCP Runtime Bridge (`/ws/devtools`):
 * - Accepts WebSocket connections from live games mounting `@orbisloom/vertecs/devtools`
 * - Surfaces live `CommandBus`, `systems`, `tables`, and `RuntimeUiSemanticNode[]` (`ui.inspect@1`)
 * - Routes `Alt+Shift+Click` / Studio-armed runtime `@Mention` submissions directly into `MentionInboxService`
 */
export class DevtoolsBridge {
  private socket: WebSocket | null = null;
  private status: DevtoolsGameStatus = {
    connected: false,
    appName: null,
    connectedAt: null,
    entityCount: 0,
    systems: [],
    commands: [],
    tables: {},
    recentPulses: [],
  };
  private readonly pending = new Map<string, PendingExec>();
  private readonly onStatusChange?: (status: DevtoolsGameStatus) => void;
  private readonly onRuntimeMention?: (
    req: CreateMentionRequest & { deliverableId?: string; relatedRepoPath?: string },
  ) => void;

  constructor(opts?: {
    onStatusChange?: (status: DevtoolsGameStatus) => void;
    onRuntimeMention?: (
      req: CreateMentionRequest & { deliverableId?: string; relatedRepoPath?: string },
    ) => void;
  }) {
    this.onStatusChange = opts?.onStatusChange;
    this.onRuntimeMention = opts?.onRuntimeMention;
  }

  getStatus(): DevtoolsGameStatus {
    return {
      ...this.status,
      systems: [...this.status.systems],
      commands: [...this.status.commands],
      recentPulses: [...this.status.recentPulses],
    };
  }

  attachSocket(ws: WebSocket): void {
    if (this.socket && this.socket !== ws) {
      try {
        this.socket.close();
      } catch {
        // ignore
      }
    }
    this.socket = ws;
    this.status = {
      ...this.status,
      connected: true,
      connectedAt: new Date().toISOString(),
    };
    this.onStatusChange?.(this.getStatus());

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as Record<string, unknown>;
        this.handleMessage(msg);
      } catch {
        // ignore malformed frame
      }
    });

    ws.on('close', () => {
      if (this.socket === ws) {
        this.socket = null;
        this.status = {
          connected: false,
          appName: null,
          connectedAt: null,
          entityCount: 0,
          systems: [],
          commands: [],
          tables: {},
          recentPulses: this.status.recentPulses.slice(0, 12),
        };
        for (const [id, p] of this.pending) {
          clearTimeout(p.timer);
          p.resolve({ ok: false, error: 'Live game disconnected' });
          this.pending.delete(id);
        }
        this.onStatusChange?.(this.getStatus());
      }
    });
  }

  private handleMessage(msg: Record<string, unknown>): void {
    if (msg.type === 'devtools.hello' || msg.type === 'devtools.telemetry') {
      this.status = {
        ...this.status,
        connected: true,
        appName: typeof msg.appName === 'string' ? msg.appName : this.status.appName ?? 'Vertecs Game',
        entityCount: typeof msg.entityCount === 'number' ? msg.entityCount : this.status.entityCount,
        systems: Array.isArray(msg.systems)
          ? (msg.systems as DevtoolsGameStatus['systems'])
          : this.status.systems,
        commands: Array.isArray(msg.commands)
          ? (msg.commands as DevtoolsGameStatus['commands'])
          : this.status.commands,
        tables:
          msg.tables && typeof msg.tables === 'object'
            ? (msg.tables as DevtoolsGameStatus['tables'])
            : this.status.tables,
      };
      this.onStatusChange?.(this.getStatus());
      return;
    }

    if (msg.type === 'devtools.pulse') {
      const pulse: DevtoolsPulseEntry = {
        channel: String(msg.channel ?? 'event'),
        summary: String(msg.summary ?? msg.channel ?? 'event'),
        timestamp: typeof msg.timestamp === 'number' ? msg.timestamp : Date.now(),
      };
      this.status = {
        ...this.status,
        recentPulses: [pulse, ...this.status.recentPulses].slice(0, 40),
      };
      this.onStatusChange?.(this.getStatus());
      return;
    }

    if (msg.type === 'devtools.mention.submit') {
      const picked = msg.picked && typeof msg.picked === 'object' ? (msg.picked as Record<string, unknown>) : null;
      const sourceDomain =
        picked?.sourceDomain === 'runtime_ui' ? 'runtime_ui' : 'runtime_3d';
      const label =
        typeof picked?.label === 'string'
          ? picked.label
          : `${this.status.appName ?? 'Live Game'} @ (${Number(msg.normX ?? 0.5).toFixed(2)}, ${Number(msg.normY ?? 0.5).toFixed(2)})`;
      this.onRuntimeMention?.({
        sourceDomain,
        label,
        ...(picked?.pickedUi ? { pickedUi: picked.pickedUi as RuntimeUiSemanticNode } : {}),
        ...(picked?.picked3d
          ? {
              picked3d: picked.picked3d as {
                objectOrEntityId: string;
                meshName?: string;
                surfaceCategory?: SurfaceCategory;
                socketOrBone?: string;
                hitWorld: [number, number, number];
                cameraPose: { position: [number, number, number]; target: [number, number, number]; fov: number };
              },
            }
          : {}),
        ...(picked?.snapshotData && typeof picked.snapshotData === 'object'
          ? { snapshotData: picked.snapshotData as Record<string, unknown> }
          : {}),
        ...(typeof msg.screenshotDataUrl === 'string' ? { screenshotDataUrl: msg.screenshotDataUrl } : {}),
        ...(typeof picked?.deliverableId === 'string' ? { deliverableId: picked.deliverableId } : {}),
        ...(typeof picked?.relatedRepoPath === 'string' ? { relatedRepoPath: picked.relatedRepoPath } : {}),
        userNote: typeof msg.userNote === 'string' ? msg.userNote : '实机拾取目标',
      });
      return;
    }

    if (
      (msg.type === 'devtools.exec.reply' || msg.type === 'devtools.inspect.reply') &&
      typeof msg.requestId === 'string'
    ) {
      const pend = this.pending.get(msg.requestId);
      if (!pend) return;
      this.pending.delete(msg.requestId);
      clearTimeout(pend.timer);
      pend.resolve({
        ok: Boolean(msg.ok),
        data: msg.data,
        msg: typeof msg.msg === 'string' ? msg.msg : undefined,
        code: typeof msg.code === 'string' ? msg.code : undefined,
        error: typeof msg.error === 'string' ? msg.error : undefined,
      });
    }
  }

  private sendRpc(
    type: string,
    payload: Record<string, unknown>,
    timeoutMs = 5000,
  ): Promise<{ ok: boolean; data?: unknown; msg?: string; error?: string; code?: string }> {
    if (!this.socket || this.socket.readyState !== 1) {
      return Promise.resolve({ ok: false, error: 'No live game connected to /ws/devtools' });
    }
    const requestId = `dt_${crypto.randomBytes(4).toString('hex')}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        resolve({ ok: false, error: `Devtools RPC "${type}" timed out after ${timeoutMs}ms` });
      }, timeoutMs);
      this.pending.set(requestId, { resolve, timer });
      this.socket!.send(JSON.stringify({ type, requestId, ...payload }));
    });
  }

  async inspectRuntime(includeUiTree = false): Promise<{ ok: boolean; data?: unknown; error?: string }> {
    return this.sendRpc('devtools.inspect', { includeUiTree });
  }

  async pickRuntimeAt(normX: number, normY: number): Promise<{ ok: boolean; data?: unknown; error?: string }> {
    return this.sendRpc('devtools.pick_at', { normX, normY });
  }

  armRuntimeInspect(enabled: boolean): boolean {
    if (!this.socket || this.socket.readyState !== 1) return false;
    this.socket.send(JSON.stringify({ type: 'devtools.inspect.arm', enabled }));
    return true;
  }

  async execGameCommand(
    op: string,
    args: Record<string, unknown> = {},
    timeoutMs = 5000,
  ): Promise<{ ok: boolean; data?: unknown; msg?: string; error?: string; code?: string }> {
    return this.sendRpc('devtools.exec', { op, args }, timeoutMs);
  }

  patchGameTable(patch: { domainId?: string; table: string; key: string; value: number | string | boolean }): boolean {
    if (!this.socket || this.socket.readyState !== 1) return false;
    this.socket.send(JSON.stringify({ type: 'devtools.table.patch', ...patch }));
    if (this.status.tables[patch.table]) {
      this.status.tables[patch.table][patch.key] = patch.value;
    }
    return true;
  }

  async applySessionOverlay(spec: {
    kind: 'glb' | 'ui-theme' | 'table';
    targetKey: string;
    artifactUrl?: string;
    inlineData?: Record<string, unknown>;
    deliverableId?: string;
    candidateId?: string;
  }): Promise<{ ok: boolean; data?: unknown; error?: string }> {
    return this.sendRpc('devtools.overlay.apply', { ...spec });
  }

  async clearSessionOverlay(targetKey?: string): Promise<{ ok: boolean; data?: unknown; error?: string }> {
    return this.sendRpc('devtools.overlay.clear', targetKey ? { targetKey } : {});
  }
}
