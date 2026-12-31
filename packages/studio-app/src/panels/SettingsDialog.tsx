import { PlugIcon, SparklesIcon } from '@orbisloom/icons';
import type {
  AgentSetupSnippet,
  MediaJobRecord,
  MediaModelInfo,
  MediaProviderStatus,
} from '@orbisloom/studio-protocol';
import {
  Dialog,
  DialogBody,
  DialogContent,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@orbisloom/ui';

import type { AgentLogEntry, PendingOpInfo } from '../state/studioController';
import { AgentsTab } from './AgentsTab';
import { LovartTab } from './LovartTab';

export type SettingsModalTab = 'mcp' | 'media';

export interface SettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeTab: SettingsModalTab;
  onTabChange: (tab: SettingsModalTab) => void;
  connected: boolean;
  pendingOps?: Record<string, PendingOpInfo>;
  mediaProvider: MediaProviderStatus;
  mediaModels: MediaModelInfo[];
  mediaJobs: MediaJobRecord[];
  onStartMediaOAuth: () => void;
  onRefreshMedia: () => void;
  onDisconnectMedia: () => void;
  onSaveMediaAkSk: (ak: string, sk: string) => void;
  onGenerateMedia: (opts: {
    kind: 'image' | 'video';
    prompt: string;
    model: string;
    aspectRatio: string;
    useViewportRef: boolean;
  }) => Promise<void>;
  mcpUrl: string;
  agentSnippets: AgentSetupSnippet[];
  agentLogs: AgentLogEntry[];
  isDesktop: boolean;
  onInstallAgent: (tool: 'claude-code' | 'codex' | 'antigravity') => void;
}

export function SettingsDialog({
  open,
  onOpenChange,
  activeTab,
  onTabChange,
  connected,
  pendingOps = {},
  mediaProvider,
  mediaModels,
  mediaJobs,
  onStartMediaOAuth,
  onRefreshMedia,
  onDisconnectMedia,
  onSaveMediaAkSk,
  onGenerateMedia,
  mcpUrl,
  agentSnippets,
  agentLogs,
  isDesktop,
  onInstallAgent,
}: SettingsDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Agent 与媒体服务设置"
        description="配置本地 Coding Agent MCP 连接与媒体生成网关。"
        widthClassName="w-[min(640px,calc(100vw-32px))]"
      >
        <DialogBody className="pt-1 pb-5">
          <Tabs value={activeTab} onValueChange={(v) => onTabChange(v as SettingsModalTab)}>
            <TabsList className="mb-4">
              <TabsTrigger value="mcp" className="flex-1">
                <PlugIcon size={13} />
                <span>外置 Agent MCP 接入</span>
              </TabsTrigger>
              <TabsTrigger value="media" className="flex-1">
                <SparklesIcon size={13} />
                <span>Media Gateway 生图网关</span>
              </TabsTrigger>
            </TabsList>

            <div style={{ scrollbarGutter: 'stable' }} className="h-[min(520px,58vh)] overflow-y-auto pr-1">
              <TabsContent value="mcp" className="m-0 outline-none">
                <AgentsTab
                  mcpUrl={mcpUrl}
                  snippets={agentSnippets}
                  logs={agentLogs}
                  isDesktop={isDesktop}
                  pendingOps={pendingOps}
                  onInstallAgent={onInstallAgent}
                />
              </TabsContent>

              <TabsContent value="media" className="m-0 outline-none">
                <LovartTab
                  status={mediaProvider}
                  models={mediaModels}
                  jobs={mediaJobs}
                  daemonOnline={connected}
                  pendingOps={pendingOps}
                  onStartOAuth={onStartMediaOAuth}
                  onRefresh={onRefreshMedia}
                  onDisconnect={onDisconnectMedia}
                  onSaveAkSk={onSaveMediaAkSk}
                  onGenerate={onGenerateMedia}
                />
              </TabsContent>
            </div>
          </Tabs>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
