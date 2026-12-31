import { CheckIcon, CopyIcon, LoomGraphIcon } from '@orbisloom/icons';
import type { DerivedContextNode, DerivedWorldContext } from '@orbisloom/studio-protocol';
import {
  Badge,
  Button,
  EmptyState,
  SegmentedControl,
  toast,
  useTheme,
} from '@orbisloom/ui';
import { memo, useEffect, useMemo, useState } from 'react';

export interface LoomWorkspaceProps {
  context: DerivedWorldContext | null;
  initialMode?: 'graph' | 'ai-brief';
  onSelectEntity: (entityId: string) => void;
  onOpenCode: () => void;
  onOpenLovart: () => void;
}

export const LoomWorkspace = memo(function LoomWorkspace({
  context,
  initialMode = 'graph',
  onSelectEntity,
  onOpenCode,
  onOpenLovart,
}: LoomWorkspaceProps) {
  const { tokens } = useTheme();
  const [mode, setMode] = useState<'graph' | 'ai-brief'>(initialMode);
  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const nodeColor = (kind: DerivedContextNode['kind']): string => {
    switch (kind) {
      case 'asset':
        return tokens.loomAsset;
      case 'forge':
        return tokens.loomForge;
      case 'cast':
        return tokens.loomCast;
      case 'entity':
        return tokens.loomEntity;
      case 'system':
        return tokens.loomSystem;
      case 'plugin':
        return tokens.loomPlugin;
      default:
        return tokens.textSecondary;
    }
  };

  const layout = useMemo(() => {
    if (!context) return null;
    const leftNodes = context.nodes.filter((n) => n.kind === 'asset' || n.kind === 'forge' || n.kind === 'cast');
    const midNodes = context.nodes.filter((n) => n.kind === 'entity');
    const rightNodes = context.nodes.filter((n) => n.kind === 'system' || n.kind === 'plugin' || n.kind === 'command');

    const colW = 240;
    const rowH = 56;
    const padX = 32;
    const padY = 52;
    const gapX = 108;
    const maxRows = Math.max(leftNodes.length, midNodes.length, rightNodes.length, 3);
    const svgW = padX * 2 + colW * 3 + gapX * 2;
    const svgH = padY + maxRows * rowH + 36;

    const posMap = new Map<string, { x: number; y: number; col: number }>();
    const place = (list: DerivedContextNode[], col: number) => {
      const x = padX + col * (colW + gapX);
      list.forEach((n, idx) => posMap.set(n.id, { x, y: padY + idx * rowH, col }));
    };
    place(leftNodes, 0);
    place(midNodes, 1);
    place(rightNodes, 2);

    const connected = new Set<string>();
    if (focusId) {
      connected.add(focusId);
      for (const e of context.edges) {
        if (e.from === focusId) connected.add(e.to);
        if (e.to === focusId) connected.add(e.from);
      }
    }

    return { leftNodes, midNodes, rightNodes, colW, padX, gapX, svgW, svgH, posMap, connected };
  }, [context, focusId]);

  if (!context || !layout) {
    return (
      <div className="h-full flex items-center justify-center p-8">
        <EmptyState
          icon={<LoomGraphIcon />}
          title="Loom Context Graph"
          description="Waiting for local daemon to derive live project relationships..."
        />
      </div>
    );
  }

  const handleCopy = async () => {
    await navigator.clipboard?.writeText(context.aiBriefMarkdown).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
    toast.success('Copied AI-First WORLD_CONTEXT.md');
  };

  return (
    <div className="h-full flex flex-col min-h-0">
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-ol-border-l1 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-ol-heading-sm text-ol-text-default">Loom Live Context</span>
            <Badge tone="neutral">{context.nodes.length} nodes</Badge>
            <Badge tone="neutral">{context.edges.length} links</Badge>
            <Badge tone={context.diagnostics.length > 0 ? 'warning' : 'success'}>
              {context.diagnostics.length > 0 ? `${context.diagnostics.length} gap(s)` : '0 gaps'}
            </Badge>
          </div>
          <p className="text-ol-body-xs text-ol-text-tertiary m-0 mt-0.5 truncate">
            Auto-derived in &lt;5ms from real project files · synced to <code className="font-mono">.orbis/WORLD_CONTEXT.md</code>
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <SegmentedControl<'graph' | 'ai-brief'>
            size="sm"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'graph', label: 'Visual Loom' },
              { value: 'ai-brief', label: 'AI One-Glance' },
            ]}
          />
          <Button
            size="sm"
            variant="outline"
            leadIcon={copied ? <CheckIcon className="text-ol-status-success" /> : <CopyIcon />}
            onClick={handleCopy}
          >
            {copied ? 'Copied' : 'Copy AI Brief'}
          </Button>
        </div>
      </div>

      {context.diagnostics.length > 0 && (
        <div className="px-4 py-2 border-b border-ol-border-l1 bg-ol-bg-overlay flex flex-wrap gap-1.5 shrink-0">
          {context.diagnostics.map((d, i) => (
            <Badge key={i} tone={d.severity === 'error' ? 'danger' : 'warning'} size="md">
              {d.code}: {d.message}
            </Badge>
          ))}
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-auto p-4">
        {mode === 'ai-brief' ? (
          <div className="max-w-3xl mx-auto space-y-2">
            <div className="text-ol-body-xs text-ol-text-tertiary">
              Exact Markdown served to Claude Code, Codex CLI, and Antigravity via <code className="font-mono">studio_context</code>:
            </div>
            <pre className="m-0 p-4 rounded-ol-12 border border-ol-border-l1 bg-ol-bg-input font-mono text-ol-mono-sm text-ol-text-default whitespace-pre-wrap leading-relaxed">
              {context.aiBriefMarkdown}
            </pre>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-ol-body-xs text-ol-text-tertiary">
              <span>Click any node to highlight 1-hop dependencies and jump directly to its editor.</span>
              {focusId && (
                <Button size="xs" variant="ghost" onClick={() => setFocusId(null)}>
                  Clear Focus
                </Button>
              )}
            </div>

            <div className="rounded-ol-12 border border-ol-border-l1 bg-ol-bg-canvas overflow-auto p-2">
              <svg width={layout.svgW} height={layout.svgH} className="block mx-auto">
                {[
                  { label: `ASSETS · FORGE · CAST (${layout.leftNodes.length})`, col: 0 },
                  { label: `WORLD ENTITIES (${layout.midNodes.length})`, col: 1 },
                  { label: `LOGIC SYSTEMS & PLUGINS (${layout.rightNodes.length})`, col: 2 },
                ].map((h) => (
                  <text
                    key={h.col}
                    x={layout.padX + h.col * (layout.colW + layout.gapX)}
                    y={28}
                    fill={tokens.textTertiary}
                    fontSize={10}
                    fontWeight={600}
                    letterSpacing="0.06em"
                  >
                    {h.label}
                  </text>
                ))}

                {context.edges.map((e, idx) => {
                  const a = layout.posMap.get(e.from);
                  const b = layout.posMap.get(e.to);
                  if (!a || !b) return null;
                  const active = !focusId || e.from === focusId || e.to === focusId;
                  const x1 = a.col <= b.col ? a.x + layout.colW : a.x;
                  const y1 = a.y + 20;
                  const x2 = a.col <= b.col ? b.x : b.x + layout.colW;
                  const y2 = b.y + 20;
                  const cx = (x1 + x2) / 2;
                  const stroke =
                    e.relation === 'DRIVEN_BY'
                      ? tokens.loomSystem
                      : e.relation === 'USES_TEXTURE'
                        ? tokens.loomAsset
                        : tokens.loomEntity;
                  return (
                    <g key={idx}>
                      <path
                        d={`M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`}
                        fill="none"
                        stroke={stroke}
                        strokeWidth={active ? 2 : 1.2}
                        strokeOpacity={active ? 0.88 : 0.14}
                      />
                      {e.label && active && (
                        <text
                          x={cx}
                          y={(y1 + y2) / 2 - 5}
                          fill={stroke}
                          fontSize={10}
                          textAnchor="middle"
                          fontFamily="monospace"
                        >
                          {e.label}
                        </text>
                      )}
                    </g>
                  );
                })}

                {context.nodes.map((node) => {
                  const pos = layout.posMap.get(node.id);
                  if (!pos) return null;
                  const accent = nodeColor(node.kind);
                  const focused = focusId === node.id;
                  const dimmed = Boolean(focusId && !layout.connected.has(node.id));
                  return (
                    <g
                      key={node.id}
                      transform={`translate(${pos.x}, ${pos.y})`}
                      opacity={dimmed ? 0.28 : 1}
                      style={{ cursor: 'pointer' }}
                      onClick={() => {
                        setFocusId(focusId === node.id ? null : node.id);
                        if (node.kind === 'entity') {
                          onSelectEntity(node.id.replace(/^entity:/, ''));
                        } else if (node.kind === 'system' || node.kind === 'plugin') {
                          onOpenCode();
                        } else if (node.kind === 'asset') {
                          onOpenLovart();
                        }
                      }}
                    >
                      <rect
                        width={layout.colW}
                        height={42}
                        rx={8}
                        fill={tokens.bgFloat}
                        stroke={focused ? accent : tokens.borderL2}
                        strokeWidth={focused ? 1.8 : 1}
                      />
                      <rect width={3.5} height={42} rx={2} fill={accent} />
                      <text x={14} y={18} fill={tokens.textDefault} fontSize={12} fontWeight={600}>
                        {node.label.slice(0, 26)}
                      </text>
                      <text x={14} y={33} fill={tokens.textTertiary} fontSize={10} fontFamily="monospace">
                        {`${node.kind}${node.filePath ? ` · ${node.filePath}` : ''}`.slice(0, 32)}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>
        )}
      </div>
    </div>
  );
});
