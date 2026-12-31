import { BotIcon, CheckIcon, CopyIcon, TerminalIcon } from '@orbisloom/icons';
import type { AgentSetupSnippet } from '@orbisloom/studio-protocol';
import { Badge, Button, IconButton, InspectorSection, toast, Tooltip } from '@orbisloom/ui';
import { memo, useState } from 'react';

import type { AgentLogEntry, PendingOpInfo } from '../state/studioController';

export interface AgentsTabProps {
  mcpUrl: string;
  snippets: AgentSetupSnippet[];
  logs: AgentLogEntry[];
  isDesktop: boolean;
  pendingOps?: Record<string, PendingOpInfo>;
  onInstallAgent: (tool: 'claude-code' | 'codex' | 'antigravity') => void;
}

export const AgentsTab = memo(function AgentsTab({
  mcpUrl,
  snippets,
  logs,
  isDesktop,
  pendingOps = {},
  onInstallAgent,
}: AgentsTabProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copyText = async (key: string, text: string, label: string) => {
    await navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1500);
    toast.success(`Copied ${label}`);
  };

  return (
    <div className="space-y-2.5">
      <InspectorSection
        title="Local Studio MCP Endpoint"
        collapsible={false}
        actions={
          <Tooltip content={copiedKey === 'url' ? 'Copied!' : 'Copy MCP URL'}>
            <IconButton size="xs" variant="ghost" onClick={() => copyText('url', mcpUrl, 'MCP endpoint')}>
              {copiedKey === 'url' ? <CheckIcon className="text-ol-status-success" /> : <CopyIcon />}
            </IconButton>
          </Tooltip>
        }
      >
        <div className="px-2.5 py-1.5 rounded-ol-6 bg-ol-bg-input border border-ol-border-l1 font-mono text-ol-mono-xs text-ol-text-highlight break-all">
          {mcpUrl}
        </div>
        <p className="text-ol-body-xs text-ol-text-tertiary m-0 leading-relaxed">
          Claude Code, Codex CLI, and Antigravity share the live <code className="font-mono">CommandBus</code>,{' '}
          <code className="font-mono">studio_snapshot</code>, and local Lovart MCP.
        </p>
      </InspectorSection>

      {snippets.map((snippet) => (
        <InspectorSection
          key={snippet.tool}
          title={snippet.displayName}
          defaultOpen={false}
          actions={
            <div className="flex items-center gap-1">
              {isDesktop && (
                <Button
                  size="xs"
                  variant="invert"
                  loading={Boolean(pendingOps[`agent.install:${snippet.tool}`])}
                  onClick={() => onInstallAgent(snippet.tool as 'claude-code' | 'codex' | 'antigravity')}
                >
                  Auto-Install
                </Button>
              )}
              <Tooltip content={copiedKey === snippet.tool ? 'Copied!' : 'Copy snippet'}>
                <IconButton
                  size="xs"
                  variant="ghost"
                  onClick={() => copyText(snippet.tool, snippet.commandSnippet || snippet.jsonSnippet, snippet.displayName)}
                >
                  {copiedKey === snippet.tool ? <CheckIcon className="text-ol-status-success" /> : <CopyIcon />}
                </IconButton>
              </Tooltip>
            </div>
          }
        >
          <div className="text-ol-body-xs text-ol-text-tertiary font-mono truncate">
            {snippet.configPathHint}
          </div>
          {snippet.commandSnippet && (
            <pre className="m-0 p-2 rounded-ol-6 bg-ol-bg-input border border-ol-border-l1 font-mono text-ol-mono-xs text-ol-text-default overflow-x-auto">
              {snippet.commandSnippet}
            </pre>
          )}
          <pre className="m-0 p-2 rounded-ol-6 bg-ol-bg-input border border-ol-border-l1 font-mono text-ol-mono-xs text-ol-text-secondary overflow-x-auto">
            {snippet.jsonSnippet}
          </pre>
        </InspectorSection>
      ))}

      <InspectorSection title="Live MCP Activity" badge={logs.length}>
        {logs.length === 0 ? (
          <div className="py-4 text-center text-ol-body-xs text-ol-text-tertiary flex items-center justify-center gap-1.5">
            <BotIcon size={13} />
            <span>Waiting for Agent MCP tool calls...</span>
          </div>
        ) : (
          <div className="divide-y divide-ol-border-l1">
            {logs.map((entry, idx) => (
              <div key={`${entry.timestamp}-${idx}`} className="py-1.5 flex items-start gap-2">
                <span
                  className={
                    entry.ok
                      ? 'size-1.5 mt-1.5 rounded-full bg-ol-status-success shrink-0'
                      : 'size-1.5 mt-1.5 rounded-full bg-ol-status-danger shrink-0'
                  }
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <TerminalIcon size={11} className="text-ol-icon-tertiary shrink-0" />
                    <span className="font-mono text-ol-mono-xs font-medium text-ol-text-default truncate">
                      {entry.tool}
                    </span>
                    <Badge tone={entry.ok ? 'success' : 'danger'} size="sm">
                      {entry.ok ? 'ok' : 'err'}
                    </Badge>
                  </div>
                  <div className="text-ol-body-xs text-ol-text-secondary truncate mt-0.5">{entry.summary}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </InspectorSection>
    </div>
  );
});
