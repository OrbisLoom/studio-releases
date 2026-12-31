import {
  ChevronDownIcon,
  CommandIcon,
  CopyIcon,
  FocusIcon,
  FolderIcon,
  GlobeIcon,
  LayersIcon,
  MoonIcon,
  OrbisMarkIcon,
  PauseIcon,
  PlayIcon,
  PlugIcon,
  PlusIcon,
  RefreshIcon,
  SidebarLeftIcon,
  SlidersIcon,
  SparklesIcon,
  StopIcon,
  SunIcon,
} from '@orbisloom/icons';
import type { StageLookPreset } from '@orbisloom/studio-protocol';
import {
  Badge,
  Button,
  cn,
  CommandPalette,
  type CommandPaletteItem,
  DesktopWindowFrame,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  FloatingToolbar,
  IconButton,
  Input,
  SegmentedControl,
  Spinner,
  ToolbarDivider,
  Tooltip,
  TopActivityBar,
  useTheme,
  WindowControls,
} from '@orbisloom/ui';
import { useEffect, useMemo, useRef, useState } from 'react';

import { CreativeOsCanvas } from './creative/CreativeOsCanvas';
import { CreativeOutlineDrawer } from './creative/CreativeOutlineDrawer';
import { DeliverableDetailDrawer } from './creative/DeliverableDetailDrawer';
import { useDesktopShell } from './hooks/useDesktopShell';
import { useI18n } from './i18n';
import { ExternalAgentPill } from './panels/ExternalAgentPill';
import { SettingsDialog, type SettingsModalTab } from './panels/SettingsDialog';
import { studioController, useStudioSnapshot } from './state/studioController';

export function App() {
  const snap = useStudioSnapshot();
  const { setTheme, resolvedTheme } = useTheme();
  const { locale, setLocale, t } = useI18n();
  const desktop = useDesktopShell(resolvedTheme);
  const viewportHostRef = useRef<HTMLDivElement | null>(null);

  const [showLeftDrawer, setShowLeftDrawer] = useState(true);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [attachRepoOpen, setAttachRepoOpen] = useState(false);
  const [attachRepoPath, setAttachRepoPath] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsModalTab>('mcp');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [stageRejectOpen, setStageRejectOpen] = useState(false);
  const [stageRejectNote, setStageRejectNote] = useState('');
  const latchedRuntimeUrlRef = useRef<{ projectId: string | null; entryUrl: string } | null>(null);

  const isPlaySandbox = snap.inPlayMode;
  const hasPlaySession = snap.playBackgroundRunning || snap.inPlayMode;

  const liveEntryUrl =
    snap.projectRuntime?.kind === 'vite-app' &&
    snap.runtimeStatus?.running &&
    snap.runtimeStatus.url &&
    !snap.runtimeStatus.error
      ? (snap.runtimeStatus.entryUrl ?? `${snap.runtimeStatus.url}${snap.projectRuntime.entryPath ?? '/'}`)
      : null;

  if (!hasPlaySession || snap.projectRuntime?.kind !== 'vite-app') {
    latchedRuntimeUrlRef.current = null;
  } else if (liveEntryUrl) {
    if (
      !latchedRuntimeUrlRef.current ||
      latchedRuntimeUrlRef.current.projectId !== snap.activeProjectId
    ) {
      latchedRuntimeUrlRef.current = {
        projectId: snap.activeProjectId,
        entryUrl: liveEntryUrl,
      };
    }
  }
  const stablePlayIframeUrl = hasPlaySession ? (latchedRuntimeUrlRef.current?.entryUrl ?? liveEntryUrl) : null;

  useEffect(() => {
    const host = viewportHostRef.current;
    if (!host) return;
    return studioController.mountViewport(host);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditing =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key === '`') {
        e.preventDefault();
        if (snap.inPlayMode) {
          studioController.switchToCanvasFromPlay();
        } else {
          studioController.returnToCanvas();
          studioController.enterPlaySandbox();
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key === '\\') {
        e.preventDefault();
        setShowLeftDrawer((v) => !v);
        return;
      }

      if (isEditing) return;

      if (e.key === 'Escape') {
        if (e.defaultPrevented || settingsOpen || paletteOpen || newProjectOpen || attachRepoOpen) return;
        if (snap.inPlayMode) return;
        if (snap.activeStageDeliverableId || snap.activeStageNodeId) {
          studioController.returnToCanvas();
          return;
        }
        if (snap.selectedCreativeId) {
          studioController.selectCreativeItem(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    snap.inPlayMode,
    snap.activeStageDeliverableId,
    snap.activeStageNodeId,
    snap.selectedCreativeId,
    settingsOpen,
    paletteOpen,
    newProjectOpen,
    attachRepoOpen,
  ]);

  const activeStageDeliverable = snap.activeStageDeliverableId
    ? (snap.creativeWorkspace?.snapshot.deliverables.find((d) => d.id === snap.activeStageDeliverableId) ?? null)
    : null;
  const isCanvasViewActive = !activeStageDeliverable && !isPlaySandbox;
  const isExternalGamePlay =
    isPlaySandbox && (snap.projectRuntime?.kind === 'vite-app' || snap.workspaceMode === 'companion-repo');
  // Keep 3D Stage WebGL2 warm-resident for 0ms switching, but suspend its 60fps loop whenever hidden behind 2D Canvas OR behind an external Vite game iframe!
  const is3dStageVisible = Boolean(activeStageDeliverable) || (isPlaySandbox && !isExternalGamePlay);

  useEffect(() => {
    studioController.setViewportSuspended(!is3dStageVisible);
  }, [is3dStageVisible]);

  const activeProjectName =
    snap.creativeWorkspace?.snapshot.charter.title ??
    snap.projects.find((p) => p.id === snap.activeProjectId)?.name ??
    t('app.webPreview');
  const projectBusy = Boolean(snap.pendingOps['project.open'] || snap.pendingOps['project.create']);

  const deliverables = snap.creativeWorkspace?.snapshot.deliverables ?? [];
  const acceptedCount = deliverables.filter((d) => d.status === 'accepted').length;
  const openTicketsCount = (snap.creativeWorkspace?.snapshot.inboxTickets ?? []).filter(
    (tk) => tk.status === 'open',
  ).length;

  const openSettings = (tab: SettingsModalTab = 'mcp') => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  };

  const handleCreateProject = async () => {
    if (!newProjectName.trim()) return;
    await studioController.createProject(newProjectName.trim());
    setNewProjectName('');
    setNewProjectOpen(false);
  };

  const handleAttachRepo = async () => {
    if (!attachRepoPath.trim()) return;
    await studioController.attachRepository(attachRepoPath.trim());
    setAttachRepoOpen(false);
  };

  const handleSwitchToCanvas = () => {
    if (snap.inPlayMode) {
      studioController.switchToCanvasFromPlay();
      return;
    }
    studioController.returnToCanvas();
  };

  const handleOpenOrSwitchToPlay = () => {
    studioController.returnToCanvas();
    studioController.enterPlaySandbox();
  };

  const handleStopPlay = () => {
    studioController.stopBackgroundPlay();
  };

  const commandItems = useMemo<CommandPaletteItem[]>(() => {
    const delivItems: CommandPaletteItem[] = deliverables.map((d) => ({
      id: `deliv-${d.id}`,
      group: '交付项',
      label: d.title,
      description: `${d.milestone} · ${d.status}`,
      icon: <LayersIcon />,
      onSelect: () => {
        studioController.returnToCanvas();
        studioController.selectCreativeItem(`deliverable:${d.id}`);
      },
    }));

    return [
      {
        id: 'focus-charter',
        group: 'Creative OS',
        label: '查看或编辑项目总纲 (CHARTER.md)',
        icon: <SparklesIcon />,
        onSelect: () => {
          studioController.returnToCanvas();
          studioController.selectCreativeItem('charter');
        },
      },
      {
        id: 'focus-agents',
        group: 'Creative OS',
        label: '查看全局上下文概览 (AGENTS.md)',
        icon: <LayersIcon />,
        onSelect: () => {
          studioController.returnToCanvas();
          studioController.selectCreativeItem('agents');
        },
      },
      {
        id: 'copy-code-workspace',
        group: 'Creative OS',
        label: '复制工作区路径 (.code-workspace)',
        icon: <CopyIcon />,
        onSelect: () => studioController.copyCodeWorkspacePath(),
      },
      ...delivItems,
      {
        id: 'attach-repo',
        group: '项目连接',
        label: '关联本地代码库…',
        icon: <FolderIcon />,
        onSelect: () => setAttachRepoOpen(true),
      },
      {
        id: 'open-mcp',
        group: '项目连接',
        label: '外部 Agent 与媒体网关设置',
        icon: <PlugIcon />,
        onSelect: () => openSettings('mcp'),
      },
      {
        id: 'theme-toggle',
        group: '外观与语言',
        label: resolvedTheme === 'dark' ? '切换为浅色主题' : '切换为深色主题',
        icon: resolvedTheme === 'dark' ? <SunIcon /> : <MoonIcon />,
        onSelect: () => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark'),
      },
      {
        id: 'lang-toggle',
        group: '外观与语言',
        label: locale === 'zh-CN' ? 'Switch to English' : '切换为简体中文',
        icon: <GlobeIcon />,
        onSelect: () => setLocale(locale === 'zh-CN' ? 'en-US' : 'zh-CN'),
      },
    ];
  }, [deliverables, resolvedTheme, setTheme, locale, setLocale]);

  const artifactBaseUrl = `${snap.daemonInfo?.baseUrl ?? 'http://127.0.0.1:18420'}/creative-artifacts`;

  return (
    <div className="relative w-full h-full overflow-hidden bg-ol-bg-canvas text-ol-text-default select-none">
      {/* Underlying Single-WebGL 3D Stage & Play Sandbox Host (hidden while Main Creative Canvas or External Repo Play is active) */}
      <div
        ref={viewportHostRef}
        className={cn(
          'fixed inset-0 w-full h-full',
          !is3dStageVisible && 'opacity-0 pointer-events-none',
        )}
      />

      <TopActivityBar active={Object.keys(snap.pendingOps).length > 0} />

      <DesktopWindowFrame
        active={desktop.customChrome && desktop.platform !== 'darwin' && !desktop.maximized && !desktop.fullScreen}
        focused={desktop.focused}
      />

      {desktop.customChrome && (
        <div
          aria-hidden="true"
          onDoubleClick={desktop.toggleMaximize}
          className="fixed top-0 inset-x-0 h-[52px] z-[25] ol-app-drag"
        />
      )}

      {/* ===================================================================== */}
      {/* UNIFIED SINGLE-CANVAS CREATIVE OS TOP BAR                             */}
      {/* ===================================================================== */}
      <header className="fixed top-3 inset-x-3 z-30 grid grid-cols-[1fr_auto_1fr] items-center gap-2.5 pointer-events-none">
        {/* Left Island: Outline Drawer Toggle + Brand + Project/Repo Switcher + Dual-Root Workspace Copy */}
        <div className="justify-self-start flex items-center pointer-events-auto">
          {desktop.customChrome && desktop.platform === 'darwin' && (
            <WindowControls
              platform="darwin"
              maximized={desktop.maximized}
              fullScreen={desktop.fullScreen}
              focused={desktop.focused}
              showMacPreviewLights={desktop.isSimulated}
              labels={{
                minimize: t('window.minimize'),
                maximize: t('window.maximize'),
                restore: t('window.restore'),
                close: t('window.close'),
              }}
              onMinimize={desktop.minimize}
              onToggleMaximize={desktop.toggleMaximize}
              onClose={desktop.close}
            />
          )}

          <FloatingToolbar className="ol-app-no-drag">
            {isCanvasViewActive && (
              <>
                <Tooltip content="切换项目全景侧栏" shortcut="Ctrl+\">
                  <IconButton
                    size="sm"
                    variant="ghost"
                    active={showLeftDrawer}
                    aria-label="切换项目全景侧栏"
                    onClick={() => setShowLeftDrawer((v) => !v)}
                  >
                    <SidebarLeftIcon />
                  </IconButton>
                </Tooltip>
                <ToolbarDivider />
              </>
            )}

            <button
              type="button"
              onClick={handleSwitchToCanvas}
              className="flex items-center gap-2 pl-1 pr-1 py-1 rounded-ol-6 hover:bg-ol-bg-overlay-hover transition-colors cursor-pointer"
              title="回到创作主画布（后台实机保持运行）"
            >
              <OrbisMarkIcon size={18} className="text-ol-text-default shrink-0" />
              <span className="text-ol-heading-xs tracking-wide font-semibold hidden md:inline">
                Creative OS
              </span>
            </button>

            <ToolbarDivider />

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="项目与代码仓"
                  className={cn(
                    'inline-flex items-center justify-between gap-1.5 h-8 max-w-[216px] px-2.5 rounded-ol-8 border border-transparent',
                    'bg-transparent hover:bg-ol-bg-overlay-hover hover:border-ol-border-l1',
                    'text-ol-body-md font-medium transition-colors cursor-pointer outline-none',
                    snap.connected ? 'text-ol-text-default' : 'text-ol-text-secondary',
                  )}
                >
                  <span className="truncate">{activeProjectName}</span>
                  <span className="size-4 shrink-0 inline-flex items-center justify-center text-ol-icon-tertiary">
                    {projectBusy ? <Spinner size="xs" /> : <ChevronDownIcon size={14} />}
                  </span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-[250px]">
                {snap.projects.length > 0 && (
                  <>
                    <DropdownMenuLabel>切换项目</DropdownMenuLabel>
                    {snap.projects.map((p) => {
                      const isCurrent = p.id === snap.activeProjectId;
                      return (
                        <DropdownMenuItem
                          key={p.id}
                          disabled={projectBusy || isCurrent}
                          onSelect={() => void studioController.openProject(p.id)}
                        >
                          <span className="flex items-center justify-between w-full gap-2">
                            <span className="truncate">{p.name}</span>
                            {isCurrent && <span className="size-1.5 rounded-full bg-ol-text-highlight shrink-0" />}
                          </span>
                        </DropdownMenuItem>
                      );
                    })}
                    <DropdownMenuSeparator />
                  </>
                )}
                <DropdownMenuItem
                  icon={<FolderIcon />}
                  disabled={!snap.connected}
                  onSelect={() => setAttachRepoOpen(true)}
                >
                  关联本地代码库…
                </DropdownMenuItem>
                <DropdownMenuItem
                  icon={<CopyIcon />}
                  disabled={!snap.creativeWorkspace}
                  onSelect={() => studioController.copyCodeWorkspacePath()}
                >
                  复制工作区路径 (.code-workspace)
                </DropdownMenuItem>
                <DropdownMenuItem
                  icon={<PlusIcon />}
                  disabled={!snap.connected}
                  onSelect={() => setNewProjectOpen(true)}
                >
                  新建创作空间…
                </DropdownMenuItem>
                {desktop.isDesktop && !desktop.isSimulated && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      icon={<RefreshIcon />}
                      disabled={desktop.updateState?.phase === 'checking' || desktop.updateState?.phase === 'downloading'}
                      onSelect={() => void desktop.checkForUpdates()}
                    >
                      检查客户端更新…{desktop.updateState ? ` (v${desktop.updateState.currentVersion})` : ''}
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </FloatingToolbar>
        </div>

        {/* Center Island: Panorama Status on Canvas OR 3D Deliverable Stage Inspection Bar */}
        {activeStageDeliverable && !isPlaySandbox ? (
          <FloatingToolbar className="justify-self-center pointer-events-auto ol-app-no-drag gap-1.5">
            <Button size="sm" variant="subtle" onClick={() => studioController.returnToCanvas()}>
              返回画布
            </Button>
            <ToolbarDivider />
            <span className="text-ol-body-sm font-semibold text-ol-text-default px-1">
              {activeStageDeliverable.title}
            </span>
            <SegmentedControl<StageLookPreset>
              size="sm"
              value={snap.stageLook}
              onChange={(v) => studioController.setStageLook(v)}
              options={[
                { value: 'clay', label: '粘土' },
                { value: 'ink', label: '墨线' },
                { value: 'whitebox', label: '白模' },
                { value: 'value3', label: '明度' },
              ]}
            />
            <Button
              size="xs"
              variant={snap.stageShowHumanScale ? 'highlight' : 'outline'}
              onClick={() => studioController.toggleStageHumanScale()}
            >
              比例标尺 (1.6m)
            </Button>
            {activeStageDeliverable.adoptedArtifact && (
              <Button
                size="xs"
                variant="outline"
                leadIcon={<PlayIcon size={10} />}
                onClick={() => void studioController.pushDeliverableSessionOverlay(activeStageDeliverable.id)}
              >
                实机预览
              </Button>
            )}
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                setStageRejectNote('');
                setStageRejectOpen(true);
              }}
            >
              退回修改
            </Button>
            {activeStageDeliverable.status !== 'accepted' && (
              <Button
                size="xs"
                variant="invert"
                onClick={() => void studioController.signOffDeliverable(activeStageDeliverable.id)}
              >
                确认定稿
              </Button>
            )}
          </FloatingToolbar>
        ) : !isPlaySandbox ? (
          <FloatingToolbar density="compact" className="justify-self-center pointer-events-auto ol-app-no-drag gap-2 px-3">
            <button
              type="button"
              onClick={() => studioController.selectCreativeItem('charter')}
              className="text-ol-body-xs font-medium text-ol-text-secondary hover:text-ol-text-default cursor-pointer"
            >
              项目总纲
            </button>
            <span className="text-ol-text-tertiary">·</span>
            <span className="text-ol-body-xs font-medium text-ol-text-default">
              已定稿 {acceptedCount} / {deliverables.length}
            </span>
            {openTicketsCount > 0 && (
              <>
                <span className="text-ol-text-tertiary">·</span>
                <Badge size="sm" tone="warning">
                  {openTicketsCount} 条待处理批注
                </Badge>
              </>
            )}
            <ToolbarDivider />
            <Button
              size="xs"
              variant="ghost"
              onClick={() =>
                studioController.selectCreativeItem(
                  snap.selectedCreativeId === 'agents' ? null : 'agents',
                )
              }
            >
              全局上下文
            </Button>
          </FloatingToolbar>
        ) : (
          <FloatingToolbar density="compact" className="justify-self-center pointer-events-auto ol-app-no-drag gap-2 px-3">
            <Button
              size="xs"
              variant={snap.inspectArmed ? 'highlight' : 'subtle'}
              leadIcon={<FocusIcon size={12} />}
              onClick={() => void studioController.toggleLiveGameInspectArm()}
            >
              {snap.inspectArmed ? '请点击游戏画面目标…' : '拾取画面批注'}
            </Button>
            <span className="text-[11px] text-ol-text-tertiary hidden xl:inline">
              Ctrl + Alt + 左键
            </span>
            <ToolbarDivider />
            <Tooltip
              content={
                snap.gameAutoHmr
                  ? '当前为自动热更新：代码变动时立即刷新实机画面'
                  : '当前为手动热更新：代码变动时不打断游戏，由你点击按钮后再更新'
              }
            >
              <Button
                size="xs"
                variant={snap.gameAutoHmr ? 'subtle' : 'outline'}
                onClick={() => studioController.toggleGameAutoHmr()}
              >
                {snap.gameAutoHmr ? '自动热更：开' : '自动热更：关'}
              </Button>
            </Tooltip>
            {!snap.gameAutoHmr && snap.gamePendingUpdates > 0 && (
              <Tooltip
                content={
                  snap.gamePendingFiles.length > 0
                    ? `待应用改动：${snap.gamePendingFiles.slice(0, 4).join(', ')}`
                    : '检测到新代码或资源改动，点击保存当前进度并更新实机'
                }
              >
                <Button
                  size="xs"
                  variant="highlight"
                  leadIcon={<RefreshIcon size={12} />}
                  onClick={() => studioController.applyPendingGameHotUpdate()}
                >
                  有新更新 ({snap.gamePendingUpdates}) · 点击热更
                </Button>
              </Tooltip>
            )}
          </FloatingToolbar>
        )}

        {/* Right Island: External Agent Connection + Live Game Review + Settings */}
        <div className="justify-self-end flex items-center gap-2 pointer-events-auto">
          <FloatingToolbar className="ol-app-no-drag">
            {desktop.updateState?.phase === 'downloading' && desktop.updateState.availableVersion && (
              <>
                <Tooltip content="正在后台静默下载客户端更新，不会打断当前创作与实机运行">
                  <span className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-ol-6 bg-ol-bg-overlay text-ol-text-secondary text-ol-body-xs">
                    <Spinner size="xs" />
                    <span>
                      下载 v{desktop.updateState.availableVersion}
                      {typeof desktop.updateState.downloadPercent === 'number'
                        ? ` (${desktop.updateState.downloadPercent}%)`
                        : ''}
                    </span>
                  </span>
                </Tooltip>
                <ToolbarDivider />
              </>
            )}

            {(desktop.updateState?.phase === 'ready' || desktop.updateState?.phase === 'applying') &&
              desktop.updateState.availableVersion && (
                <>
                  <Tooltip
                    content={
                      desktop.updateState.layer === 'payload-ota'
                        ? '免安装业务包热更已就绪：点击立即秒级切换（或退出客户端后下次启动自动生效）'
                        : '增量安装包已就绪：点击重启完成升级（或退出客户端时自动静默升级）'
                    }
                  >
                    <Button
                      size="xs"
                      variant="highlight"
                      loading={desktop.updateState.phase === 'applying'}
                      leadIcon={<SparklesIcon size={12} />}
                      onClick={() => {
                        if (hasPlaySession) {
                          const ok = window.confirm(
                            '当前实机游戏仍在后台运行，立即套用客户端更新将重启本地服务。确定现在更新吗？（取消则保留实机，下次重开客户端时自动生效）',
                          );
                          if (!ok) return;
                        }
                        void desktop.applyUpdate();
                      }}
                    >
                      新版本 v{desktop.updateState.availableVersion} 已就绪 · 点击更新
                    </Button>
                  </Tooltip>
                  <ToolbarDivider />
                </>
              )}

            <ExternalAgentPill
              connected={snap.connected}
              liveGameConnected={Boolean(snap.devtoolsStatus?.connected)}
              liveGameName={snap.devtoolsStatus?.appName ?? undefined}
              mcpUrl={snap.daemonInfo?.mcpHttpUrl ?? 'http://127.0.0.1:18420/mcp'}
              mentions={snap.mentions}
              inspectArmed={snap.inspectArmed}
              getScreenshotUrl={(id) => studioController.mentionScreenshotUrl(id)}
              onToggleInspectArm={() => void studioController.toggleLiveGameInspectArm()}
              onOpenLiveGameControl={() => studioController.selectCreativeItem('agents')}
              onResolveMention={(id, summary) => void studioController.resolveMention(id, summary)}
              onDismissMention={(id) => void studioController.dismissMention(id)}
              onCreateQuickMention={(note) => {
                if (activeStageDeliverable) {
                  void studioController.rejectDeliverableWithNote(activeStageDeliverable.id, note);
                  return;
                }
                void studioController.mentionStageViewport(note);
              }}
              onOpenMcpSettings={() => openSettings('mcp')}
            />

            <ToolbarDivider />

            {hasPlaySession ? (
              <>
                <div className="inline-flex items-center p-0.5 rounded-ol-8 border border-ol-border-l1 bg-ol-bg-overlay gap-0.5">
                  <Tooltip content="切换至创作画布（实机在后台继续运行）" shortcut="Ctrl+`">
                    <button
                      type="button"
                      onClick={handleSwitchToCanvas}
                      className={cn(
                        'h-7 px-2.5 rounded-ol-6 text-ol-body-xs font-medium transition-colors cursor-pointer',
                        !isPlaySandbox
                          ? 'bg-ol-bg-float text-ol-text-default shadow-xs font-semibold'
                          : 'text-ol-text-secondary hover:text-ol-text-default',
                      )}
                    >
                      创作画布
                    </button>
                  </Tooltip>
                  <Tooltip content="切回正在运行的实机画面" shortcut="Ctrl+`">
                    <button
                      type="button"
                      onClick={handleOpenOrSwitchToPlay}
                      className={cn(
                        'h-7 px-2.5 rounded-ol-6 text-ol-body-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer',
                        isPlaySandbox
                          ? 'bg-ol-bg-float text-ol-text-default shadow-xs font-semibold'
                          : 'text-ol-text-secondary hover:text-ol-text-default',
                      )}
                    >
                      <span className="size-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                      <span>实机画面</span>
                      {!snap.gameAutoHmr && snap.gamePendingUpdates > 0 && (
                        <span className="px-1 rounded-full bg-ol-bg-highlight-subtle text-ol-text-highlight text-[10px] font-semibold">
                          {snap.gamePendingUpdates}
                        </span>
                      )}
                    </button>
                  </Tooltip>
                </div>

                {isPlaySandbox &&
                  snap.projectRuntime?.kind !== 'vite-app' &&
                  snap.workspaceMode !== 'companion-repo' && (
                    <Button
                      size="sm"
                      variant="subtle"
                      leadIcon={snap.playing ? <PauseIcon /> : <PlayIcon />}
                      onClick={() => studioController.execCommand('world.setPlaying', { playing: !snap.playing })}
                    >
                      {snap.playing ? '暂停' : '继续'}
                    </Button>
                  )}

                <Tooltip content="关闭后台实机会话">
                  <IconButton
                    size="sm"
                    variant="ghost"
                    aria-label="关闭实机"
                    onClick={handleStopPlay}
                    className="text-ol-text-tertiary hover:text-ol-status-danger"
                  >
                    <StopIcon size={12} />
                  </IconButton>
                </Tooltip>
              </>
            ) : (
              <Tooltip content="启动实机（支持后台运行与画布无缝切换）" shortcut="Ctrl+`">
                <Button size="sm" variant="invert" leadIcon={<PlayIcon />} onClick={handleOpenOrSwitchToPlay}>
                  实机运行
                </Button>
              </Tooltip>
            )}

            <ToolbarDivider />

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton size="sm" variant="ghost" aria-label="系统与设置">
                  <SlidersIcon size={14} />
                </IconButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-[230px]">
                <DropdownMenuLabel>工作空间与连接</DropdownMenuLabel>
                <DropdownMenuItem
                  icon={<CopyIcon />}
                  onSelect={() => studioController.copyCodeWorkspacePath()}
                >
                  复制工作区路径
                </DropdownMenuItem>
                <DropdownMenuItem icon={<PlugIcon />} onSelect={() => openSettings('mcp')}>
                  外部 Agent 与媒体网关…
                </DropdownMenuItem>
                <DropdownMenuItem icon={<CommandIcon />} shortcut="Ctrl+K" onSelect={() => setPaletteOpen(true)}>
                  命令面板
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  icon={resolvedTheme === 'dark' ? <SunIcon /> : <MoonIcon />}
                  onSelect={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
                >
                  {resolvedTheme === 'dark' ? '切换浅色外观' : '切换深色外观'}
                </DropdownMenuItem>
                <DropdownMenuItem
                  icon={<GlobeIcon />}
                  onSelect={() => setLocale(locale === 'zh-CN' ? 'en-US' : 'zh-CN')}
                >
                  语言: {locale === 'zh-CN' ? '中文 → EN' : 'EN → 中文'}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </FloatingToolbar>

          {desktop.customChrome && (desktop.platform === 'win32' || desktop.platform === 'linux') && (
            <WindowControls
              platform={desktop.platform}
              maximized={desktop.maximized}
              fullScreen={desktop.fullScreen}
              focused={desktop.focused}
              labels={{
                minimize: t('window.minimize'),
                maximize: t('window.maximize'),
                restore: t('window.restore'),
                close: t('window.close'),
              }}
              onMinimize={desktop.minimize}
              onToggleMaximize={desktop.toggleMaximize}
              onClose={desktop.close}
            />
          )}
        </div>
      </header>

      {/* Active Async Operation Toast Pill */}
      {Object.keys(snap.pendingOps).length > 0 && (
        <div className="fixed top-[58px] left-1/2 -translate-x-1/2 z-30 pointer-events-none">
          <div className="ol-animate-fade-in inline-flex items-center gap-2 h-7 px-3 rounded-ol-round border border-ol-border-ai bg-ol-bg-float-glass-strong backdrop-blur-2xl text-ol-body-xs font-medium text-ol-text-default shadow-ol-200">
            <Spinner size="xs" className="text-ol-text-ai" />
            <span>{Object.values(snap.pendingOps)[0]?.label}</span>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* PRIMARY SINGLE-CANVAS CREATIVE OS WORKSPACE                           */}
      {/* ===================================================================== */}
      {isCanvasViewActive && (
        <div className="fixed inset-0 z-15 overflow-hidden">
          <CreativeOsCanvas
            workspace={snap.creativeWorkspace}
            workshops={snap.workshops}
            selectedId={snap.selectedCreativeId}
            leftInset={showLeftDrawer ? 308 : 0}
            rightInset={snap.selectedCreativeId ? 408 : 0}
            pendingOps={snap.pendingOps}
            onSelect={(id) => studioController.selectCreativeItem(id)}
            onOpen3DStage={(delivId) => studioController.openDeliverable3DStage(delivId)}
            onCreateScratch={(inp) => void studioController.createCreativeScratch(inp)}
            onDeleteScratch={(id) => void studioController.deleteCreativeScratch(id)}
            onPromoteScratch={(id, milestone, kind) =>
              void studioController.promoteCreativeScratch(id, { milestone, kind })
            }
            onCreateMilestone={(inp) => void studioController.createCreativeMilestone(inp)}
            onCreateDeliverable={(inp) => void studioController.createCreativeDeliverable(inp)}
            onChangeDeliverableStatus={(id, status) =>
              void studioController.updateCreativeDeliverable(id, { status })
            }
            onToggleDod={(id, idx, done) => void studioController.toggleCreativeDod(id, idx, done)}
            onRunWorkshop={(id) => void studioController.runDeliverableWorkshop(id)}
            onCopyWorkOrder={(id) => void studioController.copyDeliverableWorkOrder(id)}
            onPushOverlay={(id) => void studioController.pushDeliverableSessionOverlay(id)}
            onRejectDeliverable={(id, reason) => void studioController.rejectDeliverableWithNote(id, reason)}
            onSignOffDeliverable={(id) => void studioController.signOffDeliverable(id)}
            onCardMove={(key, rect) => void studioController.updateCreativeCardPosition(key, rect)}
          />

          {showLeftDrawer && (
            <div className="fixed left-3 top-[60px] bottom-3 z-25 flex pointer-events-none">
              <CreativeOutlineDrawer
                workspace={snap.creativeWorkspace}
                selectedId={snap.selectedCreativeId}
                repoLens={snap.repoLens}
                onSelect={(id) => studioController.selectCreativeItem(id)}
                onOpen3DStage={(delivId) => studioController.openDeliverable3DStage(delivId)}
                onCopyCodeWorkspace={() => studioController.copyCodeWorkspacePath()}
                onOpenAttachRepo={() => setAttachRepoOpen(true)}
                onRefreshRepoLens={() => void studioController.refreshRepoLens('all')}
                onCollapse={() => setShowLeftDrawer(false)}
              />
            </div>
          )}

          {snap.selectedCreativeId && (
            <div className="fixed right-3 top-[60px] bottom-3 z-25 flex pointer-events-none">
              <DeliverableDetailDrawer
                workspace={snap.creativeWorkspace}
                agentsMarkdown={snap.creativeAgentsMarkdown}
                workshops={snap.workshops}
                selectedId={snap.selectedCreativeId}
                artifactBaseUrl={artifactBaseUrl}
                pendingOps={snap.pendingOps}
                onClose={() => studioController.selectCreativeItem(null)}
                onSaveCharter={(patch) => void studioController.updateCreativeCharter(patch)}
                onUpdateDeliverable={(id, patch) => void studioController.updateCreativeDeliverable(id, patch)}
                onRunWorkshop={(id, opts) => void studioController.runDeliverableWorkshop(id, opts)}
                onCopyWorkOrder={(id) => void studioController.copyDeliverableWorkOrder(id)}
                onOpen3DStage={(id) => studioController.openDeliverable3DStage(id)}
                onPushOverlay={(id, targetKey) => void studioController.pushDeliverableSessionOverlay(id, targetKey)}
                onSignOff={(id) => void studioController.signOffDeliverable(id)}
                onResolveTicket={(id, summary) => void studioController.resolveCreativeTicket(id, summary)}
              />
            </div>
          )}
        </div>
      )}

      {/* Live Bound Game Runtime Viewport (stays alive in background once started; 0ms switch with Canvas!) */}
      {hasPlaySession && (snap.projectRuntime?.kind === 'vite-app' || snap.workspaceMode === 'companion-repo') && (
        <div
          className={cn(
            'fixed inset-x-0 top-[52px] bottom-0 flex flex-col',
            isPlaySandbox
              ? 'z-25 opacity-100 pointer-events-auto bg-ol-bg-canvas'
              : '-z-10 opacity-0 pointer-events-none',
          )}
        >
          {snap.projectRuntime?.kind === 'vite-app' && stablePlayIframeUrl ? (
            <iframe
              key={stablePlayIframeUrl}
              ref={(el) => studioController.setViteRuntimeIframe(el)}
              src={stablePlayIframeUrl}
              title={activeProjectName}
              className="w-full h-full border-0 bg-[#0b131c]"
              allow="autoplay; fullscreen; pointer-lock"
            />
          ) : snap.projectRuntime?.kind !== 'vite-app' || snap.runtimeStatus?.error ? (
            <div className="flex-1 flex flex-col items-center justify-center px-6">
              <div className="w-full max-w-[520px] rounded-ol-16 border border-ol-border-l2 bg-ol-bg-float p-6 shadow-ol-300 space-y-4">
                <div className="space-y-1.5">
                  <div className="text-ol-heading-sm font-semibold text-ol-text-default">
                    {snap.projectRuntime?.kind !== 'vite-app'
                      ? '当前关联目录无独立游戏入口'
                      : '游戏运行环境未能启动'}
                  </div>
                  <p className="text-ol-body-sm text-ol-text-secondary leading-relaxed">
                    {snap.runtimeStatus?.error ??
                      `当前关联的「${activeProjectName}」是基础引擎或工具代码库，未检测到可运行的 index.html 页面。请关联具体游戏工程目录以启动实机画面。`}
                  </p>
                </div>

                {snap.runtimeStatus?.logs && snap.runtimeStatus.logs.length > 0 && (
                  <pre className="max-h-[140px] overflow-y-auto rounded-ol-8 border border-ol-border-l1 bg-ol-bg-overlay p-2.5 font-mono text-[11px] text-ol-text-secondary whitespace-pre-wrap">
                    {snap.runtimeStatus.logs.slice(-6).join('\n')}
                  </pre>
                )}

                {snap.runtimeStatus?.suggestedRepos && snap.runtimeStatus.suggestedRepos.length > 0 && (
                  <div className="space-y-2 pt-1">
                    <div className="text-ol-body-xs font-medium text-ol-text-tertiary">
                      检测到同工作区可运行的游戏工程：
                    </div>
                    <div className="flex flex-col gap-1.5">
                      {snap.runtimeStatus.suggestedRepos.map((repo) => (
                        <button
                          key={repo.path}
                          type="button"
                          onClick={() => {
                            void (async () => {
                              await studioController.attachRepository(repo.path);
                              studioController.enterPlaySandbox();
                            })();
                          }}
                          className="w-full flex items-center justify-between gap-3 rounded-ol-10 border border-ol-border-l2 bg-ol-bg-overlay hover:bg-ol-bg-overlay-hover hover:border-ol-border-highlight px-3.5 py-2.5 text-left transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="text-ol-body-sm font-semibold text-ol-text-default truncate">
                              {repo.name}
                            </div>
                            <div className="text-[11px] text-ol-text-tertiary truncate">{repo.path}</div>
                          </div>
                          <span className="text-ol-body-xs font-medium text-ol-text-highlight shrink-0">
                            切换并运行 →
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-ol-border-l1">
                  <Button size="sm" variant="ghost" onClick={handleStopPlay}>
                    返回画布
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    leadIcon={<FolderIcon size={13} />}
                    onClick={() => setAttachRepoOpen(true)}
                  >
                    选择其他目录…
                  </Button>
                  {snap.projectRuntime?.kind === 'vite-app' && (
                    <Button
                      size="sm"
                      variant="invert"
                      onClick={() => void studioController.ensureProjectRuntimeStarted()}
                    >
                      重新启动
                    </Button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center px-6">
              <Spinner size="md" className="text-ol-text-ai" />
              <div className="text-ol-heading-sm text-ol-text-default">
                正在启动游戏运行环境…
              </div>
              <Button size="xs" variant="outline" onClick={() => void studioController.ensureProjectRuntimeStarted()}>
                重新启动
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Stage Rejection Dialog (when clicking `退回修改` inside 3D Deliverable Stage) */}
      <Dialog open={stageRejectOpen} onOpenChange={setStageRejectOpen}>
        <DialogContent
          title={`3D 检视批注 · ${activeStageDeliverable?.title ?? ''}`}
          description="自动保存当前 3D 视角截图，写入该交付项的修订记录并生成待处理批注。"
        >
          <DialogBody>
            <textarea
              autoFocus
              rows={3}
              value={stageRejectNote}
              onChange={(e) => setStageRejectNote(e.target.value)}
              placeholder="描述需要调整的比例、结构或材质细节…"
              className="w-full rounded-ol-8 border border-ol-border-l2 bg-ol-bg-input px-3 py-2 text-ol-body-sm text-ol-text-default outline-none focus:border-ol-border-highlight"
            />
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setStageRejectOpen(false)}>
              取消
            </Button>
            <Button
              variant="invert"
              disabled={!stageRejectNote.trim() || !activeStageDeliverable}
              onClick={() => {
                if (!activeStageDeliverable) return;
                void studioController.rejectDeliverableWithNote(activeStageDeliverable.id, stageRejectNote.trim());
                setStageRejectOpen(false);
              }}
            >
              保存截图并退回
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Command Palette (Ctrl+K) */}
      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        items={commandItems}
        placeholder="搜索项目总纲、里程碑交付项或命令…"
      />

      {/* External MCP & Media Gateway Settings */}
      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        activeTab={settingsTab}
        onTabChange={setSettingsTab}
        connected={snap.connected}
        pendingOps={snap.pendingOps}
        mediaProvider={snap.mediaProvider}
        mediaModels={snap.mediaModels}
        mediaJobs={snap.mediaJobs}
        onStartMediaOAuth={() => void studioController.startMediaOAuth()}
        onRefreshMedia={() => void studioController.refreshMedia()}
        onDisconnectMedia={() => void studioController.disconnectMedia()}
        onSaveMediaAkSk={(ak, sk) => void studioController.saveMediaAkSk(ak, sk)}
        onGenerateMedia={(opts) => studioController.generateMedia(opts)}
        mcpUrl={snap.daemonInfo?.mcpHttpUrl ?? 'http://127.0.0.1:18420/mcp'}
        agentSnippets={snap.agentSnippets}
        agentLogs={snap.agentLogs}
        isDesktop={Boolean(window.orbisDesktop)}
        onInstallAgent={(tool) => void studioController.installAgentConfig(tool)}
      />

      {/* New Creative Workspace Dialog */}
      <Dialog open={newProjectOpen} onOpenChange={setNewProjectOpen}>
        <DialogContent title="新建创作空间" description="创建独立的 .creative 手工艺规划与上下文空间。">
          <DialogBody>
            <Input
              size="md"
              autoFocus
              value={newProjectName}
              onChange={(e) => setNewProjectName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleCreateProject();
              }}
              placeholder="输入新游戏或互动短片名称…"
            />
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setNewProjectOpen(false)}>
              取消
            </Button>
            <Button
              variant="invert"
              loading={Boolean(snap.pendingOps['project.create'])}
              disabled={!newProjectName.trim()}
              onClick={() => void handleCreateProject()}
            >
              创建
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Attach Existing Local Code Repository Dialog */}
      <Dialog open={attachRepoOpen} onOpenChange={setAttachRepoOpen}>
        <DialogContent
          title="关联本地代码库"
          description="创作规划保存在独立的 .creative 目录，代码库仅接收确认定稿后的正式资产。"
        >
          <DialogBody className="space-y-3">
            <Input
              size="md"
              autoFocus
              value={attachRepoPath}
              onChange={(e) => setAttachRepoPath(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleAttachRepo();
              }}
              placeholder="例如 ./examples/ancient-realms"
            />
            {snap.runtimeStatus?.suggestedRepos && snap.runtimeStatus.suggestedRepos.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] text-ol-text-tertiary">快速选择游戏工程：</div>
                <div className="flex flex-wrap gap-1.5">
                  {snap.runtimeStatus.suggestedRepos.map((repo) => (
                    <Button
                      key={repo.path}
                      size="xs"
                      variant="outline"
                      onClick={() => setAttachRepoPath(repo.path)}
                    >
                      {repo.name}
                    </Button>
                  ))}
                </div>
              </div>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAttachRepoOpen(false)}>
              取消
            </Button>
            <Button
              variant="invert"
              loading={Boolean(snap.pendingOps['project.open'])}
              disabled={!attachRepoPath.trim()}
              onClick={() => void handleAttachRepo()}
            >
              关联代码库
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
