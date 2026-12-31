import {
  AlertTriangleIcon,
  CheckCircleIcon,
  ChevronDownIcon,
  PlayIcon,
  PlusIcon,
  RefreshIcon,
  SparklesIcon,
  TerminalIcon,
  TrashIcon,
  WorkflowIcon,
} from '@orbisloom/icons';
import type {
  CustomEditorPipeline,
  EditorCapability,
  PipelineExposedInput,
  PipelineNodeDef,
  PipelinePublishRule,
  PipelineRunRecord,
  PortValueType,
  PublishOutputTarget,
  SceneEntityDef,
} from '@orbisloom/studio-protocol';
import {
  Badge,
  Button,
  cn,
  EmptyState,
  IconButton,
  Input,
  PropertyRow,
  SegmentedControl,
  Select,
  Switch,
  Tooltip,
} from '@orbisloom/ui';
import { memo, useMemo, useState } from 'react';
import { useI18n } from '../i18n';

export interface WorkshopWorkspaceProps {
  connected: boolean;
  editors: CustomEditorPipeline[];
  capabilities: EditorCapability[];
  runs: PipelineRunRecord[];
  entities: SceneEntityDef[];
  selectedEntity: SceneEntityDef | null;
  onRefresh: () => void;
  onSaveEditor: (pipeline: CustomEditorPipeline) => void;
  onDeleteEditor: (editorId: string) => void;
  onRunEditor: (editorId: string, inputs: Record<string, unknown>, targetEntityId?: string) => void;
  onResumeRun: (
    runId: string,
    decision: { approved: boolean; selectedCandidateIndex?: number; reason?: string },
  ) => void;
  onSaveCapability: (capability: EditorCapability) => void;
  onSetToolTrusted: (capabilityId: string, trusted: boolean) => void;
}

type WorkshopTab = 'use' | 'compose' | 'tools';

function isTypeCompatible(src: PortValueType, dst: PortValueType): boolean {
  if (src === dst) return true;
  if (dst === 'json') return true;
  if (dst === 'string' && (src === 'image' || src === 'video' || src === 'audio' || src === 'glb')) {
    return true;
  }
  return false;
}

function buildVariantGateTemplate(): CustomEditorPipeline {
  return {
    id: 'multi_candidate_style_workshop',
    name: 'AI 多候选风格选图工坊',
    description: '生成 3 套风格候选方案，在 manual-gate 暂停供创作者挑选，并自动将选中配置回绑到实体组件。',
    targetKind: 'entity',
    exposedInputs: [
      { key: 'subject', label: '建筑 / 道具主题', type: 'string', required: true, defaultValue: 'Harbor Thatch Cottage' },
      { key: 'variantA', label: '候选风格 A', type: 'string', defaultValue: 'Warm Toy-Clay' },
      { key: 'variantB', label: '候选风格 B', type: 'string', defaultValue: 'Flotsam Deep-Ink' },
      { key: 'variantC', label: '候选风格 C', type: 'string', defaultValue: 'Sunlit Harbor' },
    ],
    nodes: [
      {
        id: 'propose_variants',
        label: '生成三套风格候选（人工选优）',
        capabilityId: 'builtin.candidate_variants',
        inputs: {
          baseText: '$input.subject',
          variantA: '$input.variantA',
          variantB: '$input.variantB',
          variantC: '$input.variantC',
        },
        mode: 'manual-gate',
      },
      {
        id: 'compose_spec',
        label: '整理最终资产规范',
        capabilityId: 'builtin.json_compose',
        inputs: {
          title: '$input.subject',
          prompt: '$propose_variants.selected',
        },
        mode: 'auto',
      },
    ],
    outputBindings: {
      styleSpec: '$compose_spec.json',
      chosenPrompt: '$propose_variants.selected',
    },
    publishOutputs: [
      {
        outputKey: 'styleSpec',
        target: 'entity.component',
        componentKey: 'WorkshopStyle',
      },
    ],
    updatedAt: new Date().toISOString(),
  };
}

function buildBlenderCapability(): EditorCapability {
  return {
    id: 'cli.d_ai_blender_building',
    name: 'D:\\ai Blender Building Generator',
    description: 'Runs local Blender headless building generator script from D:\\ai pipeline and outputs a GLB asset.',
    executor: 'cli',
    command: 'python',
    args: ['D:\\ai\\blender\\build_house.py', '--preset', '{{preset}}', '--seed', '{{seed}}'],
    inputs: [
      { name: 'preset', type: 'string', required: true, defaultValue: 'bl_s5_toyclay_1' },
      { name: 'seed', type: 'number', required: false, defaultValue: 42 },
    ],
    outputs: [
      { name: 'glb', type: 'glb' },
      { name: 'report', type: 'json' },
    ],
    trusted: false,
  };
}

function buildPixal3dCapability(): EditorCapability {
  return {
    id: 'cli.d_ai_pixal3d_mv',
    name: 'D:\\ai Pixal3D Multi-View Recon',
    description: 'Reconstructs a 3D GLB mesh from a 4-view orthographic image via local Pixal3D pipeline.',
    executor: 'cli',
    command: 'python',
    args: ['D:\\ai\\pixal3d\\run_mv.py', '--input', '{{fourView}}', '--auto'],
    inputs: [{ name: 'fourView', type: 'image', required: true }],
    outputs: [{ name: 'glb', type: 'glb' }],
    trusted: false,
  };
}

export const WorkshopWorkspace = memo(function WorkshopWorkspace({
  connected,
  editors,
  capabilities,
  runs,
  entities,
  selectedEntity,
  onRefresh,
  onSaveEditor,
  onDeleteEditor,
  onRunEditor,
  onResumeRun,
  onSaveCapability,
  onSetToolTrusted,
}: WorkshopWorkspaceProps) {
  const { t } = useI18n();
  const [tab, setTab] = useState<WorkshopTab>('use');
  const [selectedEditorId, setSelectedEditorId] = useState<string | null>(null);
  const [inputDrafts, setInputDrafts] = useState<Record<string, Record<string, unknown>>>({});
  const [targetEntityId, setTargetEntityId] = useState<string>(selectedEntity?.id ?? '');
  const [candidatePicks, setCandidatePicks] = useState<Record<string, number>>({});

  // Composer draft state
  const [draft, setDraft] = useState<CustomEditorPipeline | null>(null);

  // CLI Capability registration form state
  const [cliId, setCliId] = useState('cli.custom_tool');
  const [cliName, setCliName] = useState('');
  const [cliCommand, setCliCommand] = useState('python');
  const [cliArgs, setCliArgs] = useState('script.py --input {{input}}');

  const activeEditor = useMemo(
    () => editors.find((e) => e.id === selectedEditorId) ?? editors[0] ?? null,
    [editors, selectedEditorId],
  );

  const capMap = useMemo(() => new Map(capabilities.map((c) => [c.id, c])), [capabilities]);

  const activeInputs = useMemo(() => {
    if (!activeEditor) return {};
    const base: Record<string, unknown> = {};
    for (const inp of activeEditor.exposedInputs) {
      base[inp.key] = inp.defaultValue ?? '';
    }
    return { ...base, ...(inputDrafts[activeEditor.id] ?? {}) };
  }, [activeEditor, inputDrafts]);

  const startEditingPipeline = (pipeline: CustomEditorPipeline) => {
    setDraft(JSON.parse(JSON.stringify(pipeline)) as CustomEditorPipeline);
    setTab('compose');
  };

  const handleNewBlankPipeline = () => {
    const id = `workshop_${Date.now().toString(36).slice(-5)}`;
    startEditingPipeline({
      id,
      name: 'New Workshop',
      description: '',
      targetKind: 'entity',
      exposedInputs: [{ key: 'title', label: 'Title', type: 'string', required: true, defaultValue: 'Harbor Prop' }],
      nodes: [
        {
          id: 'step_1',
          label: 'Format Prompt',
          capabilityId: 'builtin.text_format',
          inputs: { template: 'Stylized prop: {{subject}}', subject: '$input.title' },
          mode: 'auto',
        },
      ],
      outputBindings: { result: '$step_1.text' },
      publishOutputs: [],
      updatedAt: new Date().toISOString(),
    });
  };

  const handleInstallBlenderTemplate = () => {
    const cap = buildBlenderCapability();
    onSaveCapability(cap);
    const pipeline: CustomEditorPipeline = {
      id: 'd_ai_blender_building',
      name: t('workshop.tplBlender'),
      description: '调用本地 D:\\ai Blender 参数化建房脚本，暂停审阅后自动把 GLB 回绑到当前选中建筑。',
      targetKind: 'entity',
      exposedInputs: [
        { key: 'preset', label: '建筑预设', type: 'string', required: true, defaultValue: 'bl_s5_toyclay_1' },
        { key: 'seed', label: '随机种子', type: 'number', defaultValue: 42 },
      ],
      nodes: [
        {
          id: 'blender_gen',
          label: 'Blender 参数化建模',
          capabilityId: cap.id,
          inputs: { preset: '$input.preset', seed: '$input.seed' },
          mode: 'manual-gate',
        },
      ],
      outputBindings: { glb: '$blender_gen.glb' },
      publishOutputs: [{ outputKey: 'glb', target: 'entity.modelBlobRef' }],
      updatedAt: new Date().toISOString(),
    };
    setDraft(pipeline);
    setTab('tools');
  };

  const handleInstallPixal3dTemplate = () => {
    const cap = buildPixal3dCapability();
    onSaveCapability(cap);
    const pipeline: CustomEditorPipeline = {
      id: 'd_ai_pixal3d_mv',
      name: t('workshop.tplPixal3d'),
      description: 'AI 生成四视图 -> 人工挑图闸门 -> 本地 Pixal3D 多视图转 GLB -> 自动回绑。',
      targetKind: 'entity',
      exposedInputs: [
        { key: 'prompt', label: '四视图提示词', type: 'string', required: true, defaultValue: 'stylized wooden barrel, 4-view orthographic' },
      ],
      nodes: [
        {
          id: 'gen_4view',
          label: 'AI 生成四视图',
          capabilityId: 'media.generate_image',
          inputs: { prompt: '$input.prompt', aspectRatio: '1:1' },
          mode: 'manual-gate',
        },
        {
          id: 'pixal_recon',
          label: 'Pixal3D 重建 GLB',
          capabilityId: cap.id,
          inputs: { fourView: '$gen_4view.image' },
          mode: 'auto',
        },
      ],
      outputBindings: { glb: '$pixal_recon.glb' },
      publishOutputs: [{ outputKey: 'glb', target: 'entity.modelBlobRef' }],
      updatedAt: new Date().toISOString(),
    };
    setDraft(pipeline);
    setTab('tools');
  };

  const handleRegisterCli = () => {
    const cleanId = cliId.trim();
    if (!cleanId || !cliCommand.trim()) return;
    onSaveCapability({
      id: cleanId,
      name: cliName.trim() || cleanId,
      description: `Local CLI tool: ${cliCommand} ${cliArgs}`,
      executor: 'cli',
      command: cliCommand.trim(),
      args: cliArgs.trim().split(/\s+/).filter(Boolean),
      inputs: [{ name: 'input', type: 'string', required: false, defaultValue: '' }],
      outputs: [{ name: 'stdout', type: 'string' }],
      trusted: false,
    });
    setCliName('');
  };

  return (
    <div className="h-full flex flex-col min-h-0">
      {/* Header */}
      <div className="px-4 py-3 border-b border-ol-border-l1 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <WorkflowIcon size={15} className="text-ol-text-ai shrink-0" />
            <h2 className="text-ol-heading-sm text-ol-text-default m-0">{t('workshop.title')}</h2>
            <Badge size="sm" tone="neutral">
              {editors.length}
            </Badge>
          </div>
          <p className="text-ol-body-xs text-ol-text-tertiary m-0 mt-0.5 truncate">
            {t('workshop.subtitle')}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <SegmentedControl<WorkshopTab>
            size="sm"
            value={tab}
            onChange={(next) => {
              if (next === 'compose' && !draft && activeEditor) {
                setDraft(JSON.parse(JSON.stringify(activeEditor)) as CustomEditorPipeline);
              }
              setTab(next);
            }}
            options={[
              { value: 'use', label: t('workshop.tabUse') },
              { value: 'compose', label: t('workshop.tabCompose') },
              { value: 'tools', label: `${t('workshop.tabTools')} (${capabilities.length})` },
            ]}
          />
          <Tooltip content={t('common.refresh')}>
            <IconButton size="sm" variant="ghost" aria-label={t('common.refresh')} onClick={onRefresh}>
              <RefreshIcon size={13} />
            </IconButton>
          </Tooltip>
        </div>
      </div>

      {/* Quick Templates Strip */}
      <div className="px-4 py-2 border-b border-ol-border-l1 bg-ol-bg-overlay/30 flex flex-wrap items-center gap-2 shrink-0 text-ol-body-xs">
        <span className="text-ol-text-tertiary font-medium">{t('workshop.templates')}:</span>
        <Button
          size="xs"
          variant="outline"
          disabled={!connected}
          leadIcon={<SparklesIcon size={11} />}
          onClick={() => {
            const tpl = buildVariantGateTemplate();
            onSaveEditor(tpl);
            setSelectedEditorId(tpl.id);
            setTab('use');
          }}
        >
          {t('workshop.tplVariantGate')}
        </Button>
        <Button size="xs" variant="outline" disabled={!connected} onClick={handleInstallBlenderTemplate}>
          {t('workshop.tplBlender')}
        </Button>
        <Button size="xs" variant="outline" disabled={!connected} onClick={handleInstallPixal3dTemplate}>
          {t('workshop.tplPixal3d')}
        </Button>
        <div className="ml-auto">
          <Button
            size="xs"
            variant="invert"
            disabled={!connected}
            leadIcon={<PlusIcon size={11} />}
            onClick={handleNewBlankPipeline}
          >
            {t('workshop.newPipeline')}
          </Button>
        </div>
      </div>

      {/* TAB 1: SURFACE USE MODE */}
      {tab === 'use' && (
        <div className="flex-1 min-h-0 flex">
          {/* Left Pipeline List */}
          <aside className="w-[240px] shrink-0 border-r border-ol-border-l1 p-3 overflow-y-auto space-y-1.5">
            {editors.length === 0 ? (
              <div className="text-ol-body-xs text-ol-text-tertiary p-2">{t('workshop.emptyTitle')}</div>
            ) : (
              editors.map((ed) => (
                <div
                  key={ed.id}
                  onClick={() => setSelectedEditorId(ed.id)}
                  className={cn(
                    'rounded-ol-8 border p-2.5 cursor-pointer transition-colors space-y-1',
                    activeEditor?.id === ed.id
                      ? 'bg-ol-bg-highlight-subtle/60 border-ol-border-highlight'
                      : 'bg-ol-bg-base border-ol-border-l1 hover:border-ol-border-l2',
                  )}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-ol-body-sm font-medium text-ol-text-default truncate">
                      {ed.name}
                    </span>
                    <Badge size="sm" tone="neutral">
                      {ed.nodes.length}
                    </Badge>
                  </div>
                  {ed.description && (
                    <p className="text-ol-body-sm text-ol-text-tertiary m-0 line-clamp-2">{ed.description}</p>
                  )}
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-ol-body-xs font-mono text-ol-text-tertiary">{ed.targetKind}</span>
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={(e) => {
                        e.stopPropagation();
                        startEditingPipeline(ed);
                      }}
                    >
                      {t('workshop.tabCompose')}
                    </Button>
                  </div>
                </div>
              ))
            )}
          </aside>

          {/* Right Form + Run History */}
          <div className="flex-1 min-w-0 overflow-y-auto p-4 space-y-4">
            {!activeEditor ? (
              <EmptyState
                icon={<WorkflowIcon size={24} />}
                title={t('workshop.emptyTitle')}
                description={t('workshop.emptyDesc')}
                action={
                  <Button
                    size="sm"
                    variant="highlight"
                    disabled={!connected}
                    onClick={() => {
                      const tpl = buildVariantGateTemplate();
                      onSaveEditor(tpl);
                      setSelectedEditorId(tpl.id);
                    }}
                  >
                    {t('workshop.tplVariantGate')}
                  </Button>
                }
              />
            ) : (
              <>
                <div className="rounded-ol-10 border border-ol-border-l1 bg-ol-bg-base p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-ol-heading-sm text-ol-text-default m-0">{activeEditor.name}</h3>
                      {activeEditor.description && (
                        <p className="text-ol-body-xs text-ol-text-tertiary m-0 mt-0.5">
                          {activeEditor.description}
                        </p>
                      )}
                    </div>
                    <Button
                      size="sm"
                      variant="highlight"
                      disabled={!connected}
                      leadIcon={<PlayIcon size={12} />}
                      onClick={() =>
                        onRunEditor(activeEditor.id, activeInputs, targetEntityId || undefined)
                      }
                    >
                      {t('workshop.runBtn')}
                    </Button>
                  </div>

                  {/* Exposed Inputs Form */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {activeEditor.exposedInputs.map((inp) => (
                      <PropertyRow key={inp.key} label={inp.label || inp.key} stacked>
                        <Input
                          size="sm"
                          value={String(activeInputs[inp.key] ?? '')}
                          placeholder={inp.placeholder}
                          onChange={(e) => {
                            const val = inp.type === 'number' ? Number(e.target.value) : e.target.value;
                            setInputDrafts((prev) => ({
                              ...prev,
                              [activeEditor.id]: {
                                ...(prev[activeEditor.id] ?? {}),
                                [inp.key]: val,
                              },
                            }));
                          }}
                        />
                      </PropertyRow>
                    ))}
                  </div>

                  {/* Optional Target Entity for publishOutputs Auto-Rebind */}
                  {(activeEditor.publishOutputs?.length ?? 0) > 0 && (
                    <div className="pt-2 border-t border-ol-border-l1">
                      <PropertyRow label={t('workshop.targetEntity')}>
                        <Select
                          size="sm"
                          value={targetEntityId || '__none__'}
                          onValueChange={(v) => setTargetEntityId(v === '__none__' ? '' : v)}
                          options={[
                            { value: '__none__', label: t('workshop.targetNone') },
                            ...entities.map((e) => ({ value: e.id, label: `${e.name} (${e.id})` })),
                          ]}
                        />
                      </PropertyRow>
                    </div>
                  )}
                </div>

                {/* Live Run Records + Multi-Candidate Manual Gate */}
                <div className="space-y-2.5">
                  <div className="text-ol-body-xs font-semibold uppercase tracking-wider text-ol-text-tertiary">
                    {t('workshop.runsTitle')} ({runs.length})
                  </div>
                  {runs.map((run) => {
                    const pausedNode = run.pausedNodeId
                      ? run.nodes.find((n) => n.nodeId === run.pausedNodeId)
                      : null;
                    const candidates = Array.isArray(pausedNode?.outputs?.candidates)
                      ? (pausedNode!.outputs!.candidates as Array<{ label?: string; value?: unknown }>)
                      : [];
                    const pickedIdx = candidatePicks[run.runId] ?? 0;

                    return (
                      <div
                        key={run.runId}
                        className="rounded-ol-10 border border-ol-border-l1 bg-ol-bg-base p-3.5 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-ol-body-sm font-semibold text-ol-text-default truncate">
                              {run.editorName}
                            </span>
                            <Badge
                              size="sm"
                              tone={
                                run.status === 'completed'
                                  ? 'success'
                                  : run.status === 'waiting_review'
                                    ? 'warning'
                                    : run.status === 'failed' || run.status === 'rejected'
                                      ? 'danger'
                                      : 'info'
                              }
                            >
                              {run.status === 'waiting_review' ? t('workshop.waitingReview') : run.status}
                            </Badge>
                            {(run.publishedActions?.length ?? 0) > 0 && (
                              <Badge size="sm" tone="ai">
                                {t('workshop.publishedBadge', { count: run.publishedActions!.length })}
                              </Badge>
                            )}
                          </div>
                          <span className="text-ol-body-xs font-mono text-ol-text-tertiary">{run.runId}</span>
                        </div>

                        {/* Node Status Pills */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          {run.nodes.map((n, idx) => (
                            <span
                              key={n.nodeId}
                              className={cn(
                                'inline-flex items-center gap-1 px-2 py-0.5 rounded-ol-6 text-ol-body-sm border',
                                n.status === 'completed' || n.status === 'cached'
                                  ? 'bg-ol-status-success-surface border-ol-status-success-border text-ol-status-success'
                                  : n.status === 'waiting_review'
                                    ? 'bg-ol-status-warning-surface border-ol-status-warning-border text-ol-status-warning'
                                    : n.status === 'failed'
                                      ? 'bg-ol-status-danger-surface border-ol-status-danger-border text-ol-status-danger'
                                      : 'bg-ol-bg-overlay border-ol-border-l1 text-ol-text-tertiary',
                              )}
                            >
                              <span>
                                {idx + 1}. {n.label}
                              </span>
                            </span>
                          ))}
                        </div>

                        {run.error && (
                          <div className="text-ol-body-xs text-ol-status-danger flex items-center gap-1.5">
                            <AlertTriangleIcon size={12} />
                            <span>{run.error}</span>
                          </div>
                        )}

                        {/* Multi-Candidate Manual Gate Review UI */}
                        {run.status === 'waiting_review' && pausedNode && (
                          <div className="rounded-ol-8 border border-ol-status-warning-border bg-ol-status-warning-surface/40 p-3 space-y-2.5">
                            {candidates.length > 0 ? (
                              <div className="space-y-1.5">
                                <div className="text-ol-body-xs font-medium text-ol-text-default">
                                  {t('workshop.pickCandidate')}
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                  {candidates.map((cand, idx) => (
                                    <button
                                      key={idx}
                                      type="button"
                                      onClick={() =>
                                        setCandidatePicks((prev) => ({ ...prev, [run.runId]: idx }))
                                      }
                                      className={cn(
                                        'text-left rounded-ol-8 border p-2 cursor-pointer transition-colors',
                                        pickedIdx === idx
                                          ? 'bg-ol-bg-highlight-subtle border-ol-border-highlight text-ol-text-default'
                                          : 'bg-ol-bg-base border-ol-border-l1 text-ol-text-secondary hover:border-ol-border-l2',
                                      )}
                                    >
                                      <div className="text-ol-body-xs font-semibold">
                                        #{idx + 1} {cand.label ?? `Option ${idx + 1}`}
                                      </div>
                                      <div className="text-ol-body-sm text-ol-text-tertiary mt-0.5 line-clamp-2">
                                        {String(cand.value ?? '')}
                                      </div>
                                    </button>
                                  ))}
                                </div>
                              </div>
                            ) : (
                              <pre className="text-ol-body-sm font-mono bg-ol-bg-base rounded-ol-6 p-2 m-0 overflow-x-auto text-ol-text-secondary">
                                {JSON.stringify(pausedNode.outputs ?? {}, null, 2)}
                              </pre>
                            )}

                            <div className="flex items-center gap-2">
                              <Button
                                size="xs"
                                variant="highlight"
                                leadIcon={<CheckCircleIcon size={12} />}
                                onClick={() =>
                                  onResumeRun(run.runId, {
                                    approved: true,
                                    selectedCandidateIndex: candidates.length > 0 ? pickedIdx : undefined,
                                  })
                                }
                              >
                                {t('workshop.approveContinue')}
                              </Button>
                              <Button
                                size="xs"
                                variant="dangerSubtle"
                                onClick={() => onResumeRun(run.runId, { approved: false })}
                              >
                                {t('workshop.rejectStop')}
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: VISUAL STEP-NODE PIPELINE COMPOSER */}
      {tab === 'compose' && (
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
          {!draft ? (
            <EmptyState
              icon={<WorkflowIcon size={24} />}
              title={t('workshop.emptyTitle')}
              description={t('workshop.emptyDesc')}
              action={
                <Button size="sm" variant="highlight" onClick={handleNewBlankPipeline}>
                  {t('workshop.newPipeline')}
                </Button>
              }
            />
          ) : (
            <div className="max-w-4xl mx-auto space-y-4">
              {/* Metadata Bar */}
              <div className="rounded-ol-10 border border-ol-border-l1 bg-ol-bg-base p-4 space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <PropertyRow label={t('workshop.pipelineName')} stacked>
                    <Input
                      size="sm"
                      value={draft.name}
                      onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    />
                  </PropertyRow>
                  <PropertyRow label="Target Kind" stacked>
                    <Select
                      size="sm"
                      value={draft.targetKind}
                      onValueChange={(v) =>
                        setDraft({ ...draft, targetKind: v as CustomEditorPipeline['targetKind'] })
                      }
                      options={[
                        { value: 'entity', label: 'entity' },
                        { value: 'asset', label: 'asset' },
                        { value: 'world', label: 'world' },
                      ]}
                    />
                  </PropertyRow>
                </div>
                <PropertyRow label={t('workshop.pipelineDesc')} stacked>
                  <Input
                    size="sm"
                    value={draft.description}
                    onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                  />
                </PropertyRow>
              </div>

              {/* Exposed Inputs Editor */}
              <div className="rounded-ol-10 border border-ol-border-l1 bg-ol-bg-base p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-ol-body-xs font-semibold text-ol-text-secondary">
                    {t('workshop.exposedInputs')}
                  </span>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      const nextKey = `param_${draft.exposedInputs.length + 1}`;
                      const nextInp: PipelineExposedInput = {
                        key: nextKey,
                        label: nextKey,
                        type: 'string',
                        defaultValue: '',
                      };
                      setDraft({ ...draft, exposedInputs: [...draft.exposedInputs, nextInp] });
                    }}
                  >
                    {t('workshop.addInput')}
                  </Button>
                </div>
                {draft.exposedInputs.map((inp, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <div className="col-span-3">
                      <Input
                        size="sm"
                        value={inp.key}
                        placeholder="key"
                        onChange={(e) => {
                          const list = draft.exposedInputs.map((x, i) =>
                            i === idx ? { ...x, key: e.target.value } : x,
                          );
                          setDraft({ ...draft, exposedInputs: list });
                        }}
                      />
                    </div>
                    <div className="col-span-3">
                      <Input
                        size="sm"
                        value={inp.label}
                        placeholder="label"
                        onChange={(e) => {
                          const list = draft.exposedInputs.map((x, i) =>
                            i === idx ? { ...x, label: e.target.value } : x,
                          );
                          setDraft({ ...draft, exposedInputs: list });
                        }}
                      />
                    </div>
                    <div className="col-span-2">
                      <Select
                        size="sm"
                        value={inp.type}
                        onValueChange={(v) => {
                          const list = draft.exposedInputs.map((x, i) =>
                            i === idx ? { ...x, type: v as PortValueType } : x,
                          );
                          setDraft({ ...draft, exposedInputs: list });
                        }}
                        options={[
                          { value: 'string', label: 'string' },
                          { value: 'number', label: 'number' },
                          { value: 'boolean', label: 'boolean' },
                          { value: 'image', label: 'image' },
                          { value: 'glb', label: 'glb' },
                          { value: 'json', label: 'json' },
                        ]}
                      />
                    </div>
                    <div className="col-span-3">
                      <Input
                        size="sm"
                        value={String(inp.defaultValue ?? '')}
                        placeholder="default"
                        onChange={(e) => {
                          const list = draft.exposedInputs.map((x, i) =>
                            i === idx ? { ...x, defaultValue: e.target.value } : x,
                          );
                          setDraft({ ...draft, exposedInputs: list });
                        }}
                      />
                    </div>
                    <div className="col-span-1 flex justify-end">
                      <IconButton
                        size="xs"
                        variant="ghost"
                        aria-label="Remove input"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            exposedInputs: draft.exposedInputs.filter((_, i) => i !== idx),
                          })
                        }
                      >
                        <TrashIcon size={12} />
                      </IconButton>
                    </div>
                  </div>
                ))}
              </div>

              {/* Ordered Step Nodes with Typed Port Binding Dropdowns */}
              <div className="rounded-ol-10 border border-ol-border-l1 bg-ol-bg-base p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-ol-body-xs font-semibold text-ol-text-secondary">
                    {t('workshop.steps')} ({draft.nodes.length})
                  </span>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      const nextIdx = draft.nodes.length + 1;
                      const cap = capabilities[0];
                      const nextNode: PipelineNodeDef = {
                        id: `step_${nextIdx}`,
                        label: cap?.name ?? `Step ${nextIdx}`,
                        capabilityId: cap?.id ?? 'builtin.text_format',
                        inputs: {},
                        mode: 'auto',
                      };
                      setDraft({ ...draft, nodes: [...draft.nodes, nextNode] });
                    }}
                  >
                    {t('workshop.addStep')}
                  </Button>
                </div>

                {draft.nodes.map((node, nodeIdx) => {
                  const cap = capMap.get(node.capabilityId);
                  const upstreamNodes = draft.nodes.slice(0, nodeIdx);

                  return (
                    <div
                      key={`${node.id}-${nodeIdx}`}
                      className="rounded-ol-8 border border-ol-border-l2 bg-ol-bg-overlay/35 p-3 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge size="sm" tone="info">
                          #{nodeIdx + 1}
                        </Badge>
                        <Input
                          size="sm"
                          value={node.label}
                          onChange={(e) => {
                            const nodes = draft.nodes.map((n, i) =>
                              i === nodeIdx ? { ...n, label: e.target.value } : n,
                            );
                            setDraft({ ...draft, nodes });
                          }}
                          className="w-44"
                        />
                        <div className="flex-1 min-w-[200px]">
                          <Select
                            size="sm"
                            value={node.capabilityId}
                            onValueChange={(capId) => {
                              const nodes = draft.nodes.map((n, i) =>
                                i === nodeIdx ? { ...n, capabilityId: capId, inputs: {} } : n,
                              );
                              setDraft({ ...draft, nodes });
                            }}
                            options={capabilities.map((c) => ({
                              value: c.id,
                              label: `${c.name} [${c.executor}]`,
                            }))}
                          />
                        </div>
                        <IconButton
                          size="xs"
                          variant="ghost"
                          aria-label="Move down"
                          disabled={nodeIdx === draft.nodes.length - 1}
                          onClick={() => {
                            const copy = [...draft.nodes];
                            [copy[nodeIdx], copy[nodeIdx + 1]] = [copy[nodeIdx + 1], copy[nodeIdx]];
                            setDraft({ ...draft, nodes: copy });
                          }}
                        >
                          <ChevronDownIcon size={12} />
                        </IconButton>
                        <IconButton
                          size="xs"
                          variant="ghost"
                          aria-label="Delete step"
                          onClick={() =>
                            setDraft({
                              ...draft,
                              nodes: draft.nodes.filter((_, i) => i !== nodeIdx),
                            })
                          }
                        >
                          <TrashIcon size={12} />
                        </IconButton>
                      </div>

                      {/* Manual Gate Toggle */}
                      <div className="flex items-center justify-between text-ol-body-xs">
                        <span className="text-ol-text-secondary">{t('workshop.manualGate')}</span>
                        <Switch
                          checked={node.mode === 'manual-gate'}
                          onCheckedChange={(checked) => {
                            const nodes = draft.nodes.map((n, i) =>
                              i === nodeIdx ? { ...n, mode: checked ? ('manual-gate' as const) : ('auto' as const) } : n,
                            );
                            setDraft({ ...draft, nodes });
                          }}
                        />
                      </div>

                      {/* Typed Port Bindings */}
                      {cap && cap.inputs.length > 0 && (
                        <div className="space-y-1.5 pt-1.5 border-t border-ol-border-l1">
                          <div className="text-ol-body-sm font-medium text-ol-text-tertiary">
                            {t('workshop.portBindings')}
                          </div>
                          {cap.inputs.map((port) => {
                            const currentVal = node.inputs[port.name];
                            const compatibleSources: Array<{ value: string; label: string }> = [
                              { value: '__literal__', label: t('workshop.literalMode') },
                            ];
                            for (const exp of draft.exposedInputs) {
                              if (isTypeCompatible(exp.type, port.type)) {
                                compatibleSources.push({
                                  value: `$input.${exp.key}`,
                                  label: `$input.${exp.key} (${exp.type})`,
                                });
                              }
                            }
                            for (const up of upstreamNodes) {
                              const upCap = capMap.get(up.capabilityId);
                              for (const outP of upCap?.outputs ?? []) {
                                if (isTypeCompatible(outP.type, port.type)) {
                                  compatibleSources.push({
                                    value: `$${up.id}.${outP.name}`,
                                    label: `$${up.id}.${outP.name} (${outP.type})`,
                                  });
                                }
                              }
                            }
                            const isRef = typeof currentVal === 'string' && currentVal.startsWith('$');

                            return (
                              <div key={port.name} className="grid grid-cols-12 gap-2 items-center">
                                <span className="col-span-3 text-ol-body-xs font-mono text-ol-text-secondary truncate">
                                  {port.name}:{port.type}
                                </span>
                                <div className="col-span-4">
                                  <Select
                                    size="sm"
                                    value={isRef ? String(currentVal) : '__literal__'}
                                    onValueChange={(v) => {
                                      const nodes = draft.nodes.map((n, i) =>
                                        i === nodeIdx
                                          ? {
                                              ...n,
                                              inputs: {
                                                ...n.inputs,
                                                [port.name]: v === '__literal__' ? '' : v,
                                              },
                                            }
                                          : n,
                                      );
                                      setDraft({ ...draft, nodes });
                                    }}
                                    options={compatibleSources}
                                  />
                                </div>
                                <div className="col-span-5">
                                  {!isRef && (
                                    <Input
                                      size="sm"
                                      value={String(currentVal ?? '')}
                                      placeholder={String(port.defaultValue ?? '')}
                                      onChange={(e) => {
                                        const raw = e.target.value;
                                        const val = port.type === 'number' ? Number(raw) : raw;
                                        const nodes = draft.nodes.map((n, i) =>
                                          i === nodeIdx
                                            ? { ...n, inputs: { ...n.inputs, [port.name]: val } }
                                            : n,
                                        );
                                        setDraft({ ...draft, nodes });
                                      }}
                                    />
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Publish Outputs Auto-Rebind Rules */}
              <div className="rounded-ol-10 border border-ol-border-l1 bg-ol-bg-base p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-ol-body-xs font-semibold text-ol-text-secondary">
                    {t('workshop.publishRules')}
                  </span>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      const nextRule: PipelinePublishRule = {
                        outputKey: Object.keys(draft.outputBindings)[0] ?? 'result',
                        target: 'entity.component',
                        componentKey: 'WorkshopResult',
                      };
                      setDraft({
                        ...draft,
                        publishOutputs: [...(draft.publishOutputs ?? []), nextRule],
                      });
                    }}
                  >
                    {t('workshop.addPublishRule')}
                  </Button>
                </div>

                {(draft.publishOutputs ?? []).map((rule, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <div className="col-span-3">
                      <Input
                        size="sm"
                        value={rule.outputKey}
                        placeholder="outputKey"
                        onChange={(e) => {
                          const rules = (draft.publishOutputs ?? []).map((r, i) =>
                            i === idx ? { ...r, outputKey: e.target.value } : r,
                          );
                          setDraft({ ...draft, publishOutputs: rules });
                        }}
                      />
                    </div>
                    <div className="col-span-4">
                      <Select
                        size="sm"
                        value={rule.target}
                        onValueChange={(v) => {
                          const rules = (draft.publishOutputs ?? []).map((r, i) =>
                            i === idx ? { ...r, target: v as PublishOutputTarget } : r,
                          );
                          setDraft({ ...draft, publishOutputs: rules });
                        }}
                        options={[
                          { value: 'entity.textureBlob', label: 'entity.textureBlob' },
                      { value: 'entity.normalBlob', label: 'entity.normalBlob' },
                          { value: 'entity.modelBlobRef', label: 'entity.modelBlobRef' },
                          { value: 'entity.component', label: 'entity.component' },
                          { value: 'asset.newVersion', label: 'asset.newVersion' },
                        ]}
                      />
                    </div>
                    <div className="col-span-4">
                      {rule.target === 'entity.component' && (
                        <Input
                          size="sm"
                          value={rule.componentKey ?? ''}
                          placeholder="ComponentKey"
                          onChange={(e) => {
                            const rules = (draft.publishOutputs ?? []).map((r, i) =>
                              i === idx ? { ...r, componentKey: e.target.value } : r,
                            );
                            setDraft({ ...draft, publishOutputs: rules });
                          }}
                        />
                      )}
                    </div>
                    <div className="col-span-1 flex justify-end">
                      <IconButton
                        size="xs"
                        variant="ghost"
                        aria-label="Remove rule"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            publishOutputs: (draft.publishOutputs ?? []).filter((_, i) => i !== idx),
                          })
                        }
                      >
                        <TrashIcon size={12} />
                      </IconButton>
                    </div>
                  </div>
                ))}
              </div>

              {/* Save / Delete Actions */}
              <div className="flex items-center justify-between gap-2">
                <Button
                  size="sm"
                  variant="dangerSubtle"
                  disabled={!connected || !editors.some((e) => e.id === draft.id)}
                  leadIcon={<TrashIcon size={12} />}
                  onClick={() => {
                    onDeleteEditor(draft.id);
                    setDraft(null);
                    setTab('use');
                  }}
                >
                  {t('common.delete')}
                </Button>
                <Button
                  size="sm"
                  variant="highlight"
                  disabled={!connected}
                  leadIcon={<CheckCircleIcon size={13} />}
                  onClick={() => {
                    onSaveEditor(draft);
                    setSelectedEditorId(draft.id);
                    setTab('use');
                  }}
                >
                  {t('workshop.savePipeline')}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: CAPABILITIES & LOCAL CLI TRUST GATE */}
      {tab === 'tools' && (
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
          <div className="max-w-4xl mx-auto space-y-4">
            {/* Local CLI Trust Gate List */}
            <div className="rounded-ol-10 border border-ol-border-l1 bg-ol-bg-base p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-ol-body-xs font-semibold text-ol-text-secondary">
                <TerminalIcon size={14} className="text-ol-text-highlight" />
                <span>{t('workshop.toolsCli')}</span>
              </div>

              {capabilities.filter((c) => c.executor === 'cli').length === 0 ? (
                <p className="text-ol-body-xs text-ol-text-tertiary m-0">
                  No local CLI capabilities registered yet. Click a D:\ai template above or register one below.
                </p>
              ) : (
                <div className="space-y-2">
                  {capabilities
                    .filter((c) => c.executor === 'cli')
                    .map((cap) => (
                      <div
                        key={cap.id}
                        className="rounded-ol-8 border border-ol-border-l1 bg-ol-bg-overlay/35 p-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="text-ol-body-sm font-medium text-ol-text-default">
                              {cap.name}
                            </span>
                            <Badge size="sm" tone={cap.trusted ? 'success' : 'warning'}>
                              {cap.trusted ? t('workshop.trusted') : t('workshop.untrusted')}
                            </Badge>
                          </div>
                          <div className="text-ol-body-sm font-mono text-ol-text-tertiary truncate">
                            {cap.command} {(cap.args ?? []).join(' ')}
                          </div>
                        </div>
                        <Switch
                          checked={cap.trusted}
                          disabled={!connected}
                          onCheckedChange={(checked) => onSetToolTrusted(cap.id, checked)}
                        />
                      </div>
                    ))}
                </div>
              )}

              {/* Register Custom CLI Capability Form */}
              <div className="pt-3 border-t border-ol-border-l1 space-y-2">
                <div className="text-ol-body-sm font-semibold text-ol-text-tertiary uppercase tracking-wider">
                  {t('workshop.registerCli')}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Input size="sm" value={cliId} onChange={(e) => setCliId(e.target.value)} placeholder="cli.my_tool" />
                  <Input size="sm" value={cliName} onChange={(e) => setCliName(e.target.value)} placeholder="Tool Display Name" />
                  <Input size="sm" value={cliCommand} onChange={(e) => setCliCommand(e.target.value)} placeholder="python" />
                  <Input size="sm" value={cliArgs} onChange={(e) => setCliArgs(e.target.value)} placeholder="script.py --input {{input}}" />
                </div>
                <Button size="xs" variant="invert" disabled={!connected} onClick={handleRegisterCli}>
                  {t('workshop.registerCli')}
                </Button>
              </div>
            </div>

            {/* Built-in & Media Gateway Capabilities */}
            <div className="rounded-ol-10 border border-ol-border-l1 bg-ol-bg-base p-4 space-y-2">
              <div className="text-ol-body-xs font-semibold text-ol-text-secondary">
                {t('workshop.toolsBuiltin')}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {capabilities
                  .filter((c) => c.executor !== 'cli')
                  .map((cap) => (
                    <div
                      key={cap.id}
                      className="rounded-ol-8 border border-ol-border-l1 bg-ol-bg-overlay/30 p-2.5 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-ol-body-xs font-semibold text-ol-text-default">
                          {cap.name}
                        </span>
                        <Badge size="sm" tone="neutral">
                          {cap.executor}
                        </Badge>
                      </div>
                      <p className="text-ol-body-sm text-ol-text-tertiary m-0">{cap.description}</p>
                    </div>
                  ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
