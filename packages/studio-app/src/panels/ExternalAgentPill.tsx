import { CheckCircleIcon, CloseIcon, CopyIcon, FocusIcon, PlugIcon } from '@orbisloom/icons';
import { formatMentionClipboardToken, type OrbisMentionEnvelope } from '@orbisloom/studio-protocol';
import { Badge, Button, cn, IconButton, Input, toast, Tooltip } from '@orbisloom/ui';
import { useState } from 'react';

export function formatMentionTokenWithScreenshot(m: OrbisMentionEnvelope): string {
  const base = formatMentionClipboardToken(m);
  const ctx = (m.extensions?.['orbisloom.context'] ?? {}) as { screenshotPath?: string };
  if (typeof ctx.screenshotPath === 'string' && ctx.screenshotPath.trim()) {
    return `${base} (截图: ${ctx.screenshotPath.trim()})`;
  }
  return base;
}

export interface ExternalAgentPillProps {
  connected: boolean;
  liveGameConnected?: boolean;
  liveGameName?: string;
  mcpUrl: string;
  mentions: OrbisMentionEnvelope[];
  inspectArmed: boolean;
  getScreenshotUrl?: (mentionId: string) => string | null;
  onToggleInspectArm: () => void;
  onOpenLiveGameControl?: () => void;
  onResolveMention: (id: string, summary?: string) => void;
  onDismissMention: (id: string) => void;
  onCreateQuickMention: (note: string) => void;
  onOpenMcpSettings: () => void;
}

const DOMAIN_BADGE_MAP: Record<
  OrbisMentionEnvelope['sourceDomain'],
  { label: string; tone: 'info' | 'ai' | 'success' | 'warning' | 'neutral' }
> = {
  canvas_node: { label: '画布', tone: 'info' },
  stage_3d: { label: '3D 展台', tone: 'ai' },
  stage_ui: { label: 'UI 展台', tone: 'warning' },
  runtime_3d: { label: '实机 3D', tone: 'success' },
  runtime_ui: { label: '实机 UI', tone: 'warning' },
};

export function ExternalAgentPill({
  connected,
  liveGameConnected = false,
  liveGameName,
  mcpUrl,
  mentions,
  inspectArmed,
  getScreenshotUrl,
  onToggleInspectArm,
  onOpenLiveGameControl,
  onResolveMention,
  onDismissMention,
  onCreateQuickMention,
  onOpenMcpSettings,
}: ExternalAgentPillProps) {
  const [open, setOpen] = useState(false);
  const [quickNote, setQuickNote] = useState('');

  const copyText = (text: string, label: string) => {
    void navigator.clipboard?.writeText(text).catch(() => {});
    toast.success(`已复制 ${label}`, text);
  };

  const copyScreenshotImage = async (url: string) => {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const ClipboardItemCtor = (window as unknown as { ClipboardItem?: typeof ClipboardItem }).ClipboardItem;
      if (ClipboardItemCtor && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItemCtor({ [blob.type || 'image/png']: blob })]);
        toast.success('已复制截图到剪贴板', '可直接粘贴到支持图片的对话框');
        return;
      }
      copyText(url, '截图地址');
    } catch {
      toast.warning('复制图片失败，已改为复制带路径引用');
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        data-testid="external-agent-pill"
        className={cn(
          'h-8 px-3 rounded-ol-8 border text-ol-body-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer',
          mentions.length > 0
            ? 'border-ol-border-ai bg-ol-bg-ai-subtle text-ol-text-default'
            : inspectArmed
              ? 'border-ol-border-highlight bg-ol-bg-highlight-subtle text-ol-text-highlight'
              : 'border-ol-border-l1 bg-ol-bg-overlay text-ol-text-default hover:bg-ol-bg-overlay-hover',
        )}
      >
        <span
          className={cn(
            'size-2 rounded-full shrink-0',
            liveGameConnected
              ? 'bg-ol-status-success animate-pulse'
              : connected
                ? 'bg-ol-status-success'
                : 'bg-ol-text-tertiary/50',
          )}
        />
        <span>{inspectArmed ? '拾取目标中' : 'Agent 协同'}</span>
        {liveGameConnected && (
          <Badge tone="success" size="sm">
            实机在线
          </Badge>
        )}
        {mentions.length > 0 && (
          <Badge tone="ai" size="sm">
            {mentions.length}
          </Badge>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-11 z-50 w-[400px] max-w-[calc(100vw-24px)] rounded-ol-12 border border-ol-border-l1 bg-ol-bg-float shadow-ol-300 p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-ol-heading-sm text-ol-text-default flex items-center gap-2">
              <PlugIcon size={15} className="text-ol-text-highlight" />
              <span>Agent 协同收件箱</span>
            </div>
            <div className="flex items-center gap-1">
              <Button
                size="xs"
                variant={inspectArmed ? 'highlight' : 'subtle'}
                leadIcon={<FocusIcon size={13} />}
                onClick={onToggleInspectArm}
              >
                {inspectArmed ? '退出拾取' : '拾取元素'}
              </Button>
              <IconButton size="xs" variant="ghost" aria-label="关闭" onClick={() => setOpen(false)}>
                <CloseIcon size={14} />
              </IconButton>
            </div>
          </div>

          {liveGameConnected && (
            <div className="rounded-ol-8 border border-ol-status-success-border bg-ol-status-success-surface px-3 py-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="size-2 rounded-full bg-ol-status-success shrink-0" />
                <span className="text-ol-body-sm font-medium text-ol-text-default truncate">
                  实机已连接：{liveGameName || 'Vertecs Runtime'}
                </span>
              </div>
              {onOpenLiveGameControl && (
                <Button
                  size="xs"
                  variant="subtle"
                  onClick={() => {
                    setOpen(false);
                    onOpenLiveGameControl();
                  }}
                >
                  打开调试面板
                </Button>
              )}
            </div>
          )}

          <div className="rounded-ol-8 border border-ol-border-l1 bg-ol-bg-overlay px-3 py-2 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-ol-body-xs text-ol-text-tertiary">MCP 服务地址</div>
              <div className="text-ol-mono-sm font-mono text-ol-text-default truncate" title={mcpUrl}>
                {mcpUrl}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Button
                size="xs"
                variant="outline"
                leadIcon={<CopyIcon size={12} />}
                onClick={() => copyText(mcpUrl, 'MCP 地址')}
              >
                复制
              </Button>
              <Button
                size="xs"
                variant="subtle"
                onClick={() => {
                  setOpen(false);
                  onOpenMcpSettings();
                }}
              >
                接入设置
              </Button>
            </div>
          </div>

          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!quickNote.trim()) return;
              onCreateQuickMention(quickNote.trim());
              setQuickNote('');
            }}
          >
            <Input
              size="md"
              value={quickNote}
              onChange={(e) => setQuickNote(e.target.value)}
              placeholder="输入修改说明以生成批注引用…"
            />
            <Button size="md" variant="invert" type="submit" disabled={!quickNote.trim()}>
              添加批注
            </Button>
          </form>

          <div className="space-y-2 max-h-[280px] overflow-y-auto pr-0.5">
            {mentions.length === 0 ? (
              <div className="rounded-ol-8 border border-dashed border-ol-border-l2 py-6 px-4 text-center text-ol-body-sm text-ol-text-secondary">
                暂无待处理批注
              </div>
            ) : (
              mentions.map((m) => {
                const domainMeta = DOMAIN_BADGE_MAP[m.sourceDomain] ?? { label: m.sourceDomain, tone: 'neutral' as const };
                const token = formatMentionTokenWithScreenshot(m);
                const shotUrl = m.evidenceImage ? (getScreenshotUrl?.(m.mentionId) ?? null) : null;
                return (
                  <div
                    key={m.mentionId}
                    className="rounded-ol-8 border border-ol-border-l1 bg-ol-bg-overlay p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Badge tone={domainMeta.tone} size="sm">
                          {domainMeta.label}
                        </Badge>
                        <span className="text-ol-body-sm font-medium text-ol-text-default truncate">
                          {m.target.label}
                        </span>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <Tooltip content="复制引用（含截图路径）">
                          <IconButton
                            size="xs"
                            variant="ghost"
                            aria-label="复制短令牌"
                            onClick={() => copyText(token, '批注引用')}
                          >
                            <CopyIcon size={13} />
                          </IconButton>
                        </Tooltip>
                        <Tooltip content="标记已完成">
                          <IconButton
                            size="xs"
                            variant="ghost"
                            aria-label="标记已解决"
                            onClick={() => onResolveMention(m.mentionId)}
                          >
                            <CheckCircleIcon size={13} />
                          </IconButton>
                        </Tooltip>
                        <Tooltip content="移除">
                          <IconButton
                            size="xs"
                            variant="ghost"
                            aria-label="忽略"
                            onClick={() => onDismissMention(m.mentionId)}
                          >
                            <CloseIcon size={13} />
                          </IconButton>
                        </Tooltip>
                      </div>
                    </div>

                    {shotUrl && (
                      <div className="relative rounded-ol-6 overflow-hidden border border-ol-border-l1 bg-black/40 group">
                        <img
                          src={shotUrl}
                          alt={m.target.label}
                          className="w-full h-[128px] object-cover block"
                          loading="lazy"
                        />
                        <button
                          type="button"
                          onClick={() => void copyScreenshotImage(shotUrl)}
                          className="absolute right-1.5 bottom-1.5 px-2 py-1 rounded-ol-6 bg-black/75 hover:bg-black/90 text-[11px] font-medium text-white border border-white/15 cursor-pointer transition-opacity"
                        >
                          复制截图
                        </button>
                      </div>
                    )}

                    <div
                      onClick={() => copyText(token, '批注引用')}
                      className="text-ol-mono-xs font-mono px-2.5 py-1.5 rounded-ol-6 bg-ol-bg-input text-ol-text-highlight truncate cursor-pointer hover:bg-ol-bg-input-hover"
                      title={token}
                    >
                      {token}
                    </div>

                    {m.userNote && <div className="text-ol-body-sm text-ol-text-secondary">{m.userNote}</div>}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
