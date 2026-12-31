import {
  BoxIcon,
  ICON_REGISTRY,
  type IconName,
  OrbisMarkIcon,
  PlayIcon,
  PlusIcon,
  SearchIcon,
  SparklesIcon,
  TrashIcon,
} from '@orbisloom/icons';
import { useState } from 'react';

import {
  AspectRatioSelect,
  AssetMediaCard,
  Badge,
  Button,
  Checkbox,
  ColorField,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  FloatingPanel,
  FloatingPanelBody,
  FloatingPanelHeader,
  FloatingToolbar,
  IconButton,
  Input,
  InspectorSection,
  Kbd,
  LiveStatusPill,
  ModelPicker,
  type ModelPickerItem,
  NumberScrubInput,
  PromptComposer,
  PropertyRow,
  SegmentedControl,
  Select,
  Slider,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  ThemeToggle,
  toast,
  ToolbarDivider,
  Tooltip,
  useTheme,
  Vec3Field,
  type Vec3Tuple,
  WindowControls,
} from '../src';

const DEMO_MODELS: ModelPickerItem[] = [
  { id: 'openai/gpt-image-2', name: 'GPT Image 2', type: 'image', isDefault: true, description: 'High-fidelity stylized textures and concept sheets' },
  { id: 'vertex/nano-banana-3', name: 'Nano Banana 3', type: 'image', membersOnly: true, description: 'Ultra-fast iterative visual generation' },
  { id: 'seedream/seedream-5-5', name: 'Seedream 5.5', type: 'image', description: 'Rich painterly gouache and architecture materials' },
  { id: 'seedance/seedance-2-5', name: 'Seedance 2.5', type: 'video', isDefault: true, membersOnly: true, description: 'Smooth camera orbit and atmospheric scene video' },
];

type WorkbenchSection = 'primitives' | 'studio' | 'tokens' | 'icons';

export function WorkbenchApp() {
  const { tokens, resolvedTheme } = useTheme();
  const [section, setSection] = useState<WorkbenchSection>('studio');
  const [iconQuery, setIconQuery] = useState('');
  const [vec3, setVec3] = useState<Vec3Tuple>([1.25, 2.4, -0.8]);
  const [color, setColor] = useState('#38bdf8');
  const [sliderVal, setSliderVal] = useState([65]);
  const [switchOn, setSwitchOn] = useState(true);
  const [checked, setChecked] = useState(true);
  const [styleVal, setStyleVal] = useState('obsidian');
  const [genKind, setGenKind] = useState<'image' | 'video'>('image');
  const [modelId, setModelId] = useState('openai/gpt-image-2');
  const [ratio, setRatio] = useState('1:1');
  const [prompt, setPrompt] = useState('hand-painted coastal sandstone tile, gouache PBR texture');
  const [useViewport, setUseViewport] = useState(true);

  const iconEntries = (Object.entries(ICON_REGISTRY) as [IconName, (typeof ICON_REGISTRY)[IconName]][]).filter(
    ([name]) => !iconQuery.trim() || name.toLowerCase().includes(iconQuery.toLowerCase()),
  );

  return (
    <div className="min-h-screen bg-ol-bg-body text-ol-text-default">
      <header className="sticky top-0 z-30 h-13 px-5 border-b border-ol-border-l1 bg-ol-bg-float-glass-strong backdrop-blur-xl flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <OrbisMarkIcon size={18} className="text-ol-text-default" />
          <span className="text-ol-heading-sm">OrbisLoom UI Workbench</span>
          <Badge tone="ai" pill>
            @orbisloom/ui
          </Badge>
        </div>

        <SegmentedControl<WorkbenchSection>
          value={section}
          onChange={setSection}
          options={[
            { value: 'studio', label: 'Studio Composites' },
            { value: 'primitives', label: 'Base Primitives' },
            { value: 'tokens', label: 'Design Tokens' },
            { value: 'icons', label: 'Icons', badge: Object.keys(ICON_REGISTRY).length },
          ]}
        />

        <ThemeToggle mode="segmented" />
      </header>

      <main className="max-w-5xl mx-auto px-6 py-8 space-y-6">
        {section === 'studio' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <FloatingPanel glass={false} className="h-fit">
              <FloatingPanelHeader
                title="Transform & Material Inspector"
                subtitle="Drag X/Y/Z labels to scrub values"
                actions={<LiveStatusPill status="live" label="AI Live" />}
              />
              <FloatingPanelBody>
                <InspectorSection title="Transform" badge="3D">
                  <PropertyRow label="Position" stacked>
                    <Vec3Field value={vec3} onChange={setVec3} />
                  </PropertyRow>
                  <PropertyRow label="Color">
                    <ColorField value={color} onChange={setColor} />
                  </PropertyRow>
                  <PropertyRow label="Style">
                    <Select
                      value={styleVal}
                      onValueChange={setStyleVal}
                      options={[
                        { value: 'obsidian', label: '01 Obsidian' },
                        { value: 'celestial-ink', label: '02 Celestial Ink' },
                        { value: 'greybox', label: '03 Greybox' },
                      ]}
                    />
                  </PropertyRow>
                </InspectorSection>

                <div className="pt-1">
                  <FloatingToolbar>
                    <Button variant="invert" size="xs" leadIcon={<PlayIcon />}>
                      Play
                    </Button>
                    <ToolbarDivider />
                    <Tooltip content="Spawn Entity" shortcut="N">
                      <IconButton size="xs">
                        <PlusIcon />
                      </IconButton>
                    </Tooltip>
                    <Tooltip content="Trigger AI Toast">
                      <IconButton
                        size="xs"
                        onClick={() => toast.ai('Lovart generation queued', 'GPT Image 2 · 1:1')}
                      >
                        <SparklesIcon />
                      </IconButton>
                    </Tooltip>
                  </FloatingToolbar>
                </div>
              </FloatingPanelBody>
            </FloatingPanel>

            <div className="space-y-4">
              <PromptComposer
                prompt={prompt}
                onPromptChange={setPrompt}
                kind={genKind}
                onKindChange={setGenKind}
                models={DEMO_MODELS}
                modelId={modelId}
                onModelChange={setModelId}
                aspectRatio={ratio}
                onAspectRatioChange={setRatio}
                useViewportRef={useViewport}
                onUseViewportRefChange={setUseViewport}
                onSubmit={() => toast.ai('Submitted to Lovart MCP', `${modelId} (${ratio})`)}
              />

              <div className="grid grid-cols-2 gap-3">
                <AssetMediaCard
                  name="coastal_stone_tile.png"
                  meta="1024px"
                  action={
                    <Button size="xs" variant="invert" onClick={() => toast.success('Texture applied')}>
                      Apply
                    </Button>
                  }
                />
                <EmptyState
                  icon={<BoxIcon />}
                  title="No Forge Blueprint"
                  description="Generate or author a procedural blueprint."
                />
              </div>
            </div>
          </div>
        )}

        {section === 'primitives' && (
          <div className="space-y-6">
            <InspectorSection title="Buttons & Variants" collapsible={false}>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="invert" leadIcon={<SparklesIcon />}>Invert Primary</Button>
                <Button variant="highlight">Highlight</Button>
                <Button variant="ai" leadIcon={<SparklesIcon />}>AI Action</Button>
                <Button variant="outline">Outline</Button>
                <Button variant="subtle">Subtle</Button>
                <Button variant="ghost">Ghost</Button>
                <Button variant="dangerSubtle" leadIcon={<TrashIcon />}>Danger Subtle</Button>
                <Button variant="danger">Danger</Button>
                <Button variant="invert" loading>Loading</Button>
              </div>
            </InspectorSection>

            <InspectorSection title="Inputs, Scrubbing, Controls & Overlays" collapsible={false}>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2.5">
                  <Input prefix={<SearchIcon />} placeholder="Search entities or commands..." suffix={<Kbd>⌘K</Kbd>} />
                  <NumberScrubInput prefix="FOV" suffix="deg" value={46} onChange={() => {}} />
                  <div className="flex items-center gap-3">
                    <Switch checked={switchOn} onCheckedChange={setSwitchOn} />
                    <Checkbox checked={checked} onChange={(e) => setChecked(e.target.checked)} label="Lock entity transform" />
                  </div>
                  <Slider value={sliderVal} onValueChange={setSliderVal} max={100} />
                </div>

                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Dialog>
                      <DialogTrigger asChild>
                        <Button variant="outline">Open Dialog</Button>
                      </DialogTrigger>
                      <DialogContent title="New OrbisLoom Project" description="Stored locally in ~/.orbisloom/projects">
                        <DialogBody>
                          <Input placeholder="e.g. Harbor Horizon" />
                        </DialogBody>
                        <DialogFooter>
                          <Button variant="ghost">Cancel</Button>
                          <Button variant="invert">Create Project</Button>
                        </DialogFooter>
                      </DialogContent>
                    </Dialog>

                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="outline">Open Menu</Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent>
                        <DropdownMenuItem icon={<PlusIcon />} shortcut="N">Spawn Box</DropdownMenuItem>
                        <DropdownMenuItem icon={<SparklesIcon />} shortcut="G">Generate Texture</DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem icon={<TrashIcon />} danger shortcut="Del">Delete Entity</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>

                    <Button variant="subtle" onClick={() => toast.success('Saved scene.json to local disk')}>
                      Trigger Toast
                    </Button>
                  </div>

                  <Tabs defaultValue="t1">
                    <TabsList>
                      <TabsTrigger value="t1">Inspector</TabsTrigger>
                      <TabsTrigger value="t2">Lovart MCP</TabsTrigger>
                      <TabsTrigger value="t3">Agents</TabsTrigger>
                    </TabsList>
                    <TabsContent value="t1" className="pt-2 text-ol-body-xs text-ol-text-secondary">
                      Radix-powered keyboard-accessible tabs with hairline active indicator.
                    </TabsContent>
                    <TabsContent value="t2" className="pt-2 text-ol-body-xs text-ol-text-secondary">
                      74 models ready via local OAuth 2.1 daemon.
                    </TabsContent>
                    <TabsContent value="t3" className="pt-2 text-ol-body-xs text-ol-text-secondary">
                      Claude Code, Codex CLI, and Antigravity live MCP stream.
                    </TabsContent>
                  </Tabs>
                </div>
              </div>
            </InspectorSection>

            <InspectorSection title="Cross-Platform Desktop Shell Chrome (macOS / Windows / Linux)">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="rounded-ol-10 border border-ol-border-l1 bg-ol-bg-overlay/50 p-3 space-y-2">
                  <div className="text-ol-body-xs font-medium text-ol-text-secondary">macOS (hiddenInset)</div>
                  <div className="flex items-center gap-1">
                    <WindowControls platform="darwin" showMacPreviewLights />
                    <FloatingToolbar density="compact">
                      <OrbisMarkIcon size={14} />
                      <span className="text-ol-body-xs font-semibold px-1">OrbisLoom</span>
                    </FloatingToolbar>
                  </div>
                </div>
                <div className="rounded-ol-10 border border-ol-border-l1 bg-ol-bg-overlay/50 p-3 space-y-2">
                  <div className="text-ol-body-xs font-medium text-ol-text-secondary">Windows 11 (Fluent Pill)</div>
                  <div className="flex items-center justify-end gap-1.5">
                    <WindowControls platform="win32" />
                  </div>
                </div>
                <div className="rounded-ol-10 border border-ol-border-l1 bg-ol-bg-overlay/50 p-3 space-y-2">
                  <div className="text-ol-body-xs font-medium text-ol-text-secondary">Linux (Adwaita Pill)</div>
                  <div className="flex items-center justify-end gap-1.5">
                    <WindowControls platform="linux" />
                  </div>
                </div>
              </div>
            </InspectorSection>
          </div>
        )}

        {section === 'tokens' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-ol-heading-md m-0">Semantic Color Tokens ({resolvedTheme})</h2>
              <Badge tone="neutral">{Object.keys(tokens).length} tokens</Badge>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
              {Object.entries(tokens).map(([key, val]) => (
                <div
                  key={key}
                  className="rounded-ol-10 border border-ol-border-l1 bg-ol-bg-float p-2 flex items-center gap-2.5"
                >
                  <span
                    className="size-8 rounded-ol-6 border border-ol-border-l2 shrink-0 ol-checkerboard overflow-hidden"
                  >
                    <span className="block size-full" style={{ backgroundColor: val }} />
                  </span>
                  <div className="min-w-0">
                    <div className="text-ol-body-xs font-medium truncate">{key}</div>
                    <div className="text-ol-mono-xs font-mono text-ol-text-tertiary truncate">{val}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {section === 'icons' && (
          <div className="space-y-4">
            <Input
              prefix={<SearchIcon />}
              placeholder="Filter icons by name..."
              value={iconQuery}
              onChange={(e) => setIconQuery(e.target.value)}
            />
            <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-7 gap-2">
              {iconEntries.map(([name, Icon]) => (
                <button
                  key={name}
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard?.writeText(name).catch(() => {});
                    toast.info(`Copied icon "${name}"`);
                  }}
                  className="flex flex-col items-center justify-center gap-2 p-3 rounded-ol-10 border border-ol-border-l1 bg-ol-bg-float hover:bg-ol-bg-overlay-hover cursor-pointer transition-colors"
                >
                  <Icon size={18} className="text-ol-icon-default" />
                  <span className="text-ol-body-xs text-ol-text-secondary truncate w-full text-center">
                    {name}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
