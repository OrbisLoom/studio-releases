import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  createStarterGameplayLoopSpec,
  normalizeGameplayLoopSpec,
  type GameplayLoopSpec,
  type SceneDoc,
} from '@orbisloom/studio-protocol';
import { startLocalDaemon, type LocalDaemonHandle } from '@orbisloom/studio-daemon';
import { defineSystem } from '@orbisloom/vertecs';
import { TooltipProvider } from '@orbisloom/ui';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { WorkbenchCanvas } from '../src/canvas/WorkbenchCanvas';
import { CreativeOsCanvas } from '../src/creative/CreativeOsCanvas';
import { CreativeOutlineDrawer } from '../src/creative/CreativeOutlineDrawer';
import { DeliverableDetailDrawer } from '../src/creative/DeliverableDetailDrawer';
import { DaemonClient } from '../src/host/daemonClient';
import { I18nProvider } from '../src/i18n';
import { StudioWorldState } from '../src/kernel/studioWorldState';
import { CanvasElementListPanel } from '../src/panels/CanvasElementListPanel';
import { ExternalAgentPill } from '../src/panels/ExternalAgentPill';
import { InspectorTab } from '../src/panels/InspectorTab';
import { LeftSidebar } from '../src/panels/LeftSidebar';
import { TimelinePopover } from '../src/panels/TimelinePopover';
import { StageHotplugBar } from '../src/stage/StageHotplugBar';
import {
  getComponentPresenter,
  registerComponentPresenter,
} from '../src/presenters/componentPresenterRegistry';
import { AssetsWorkspace } from '../src/views/AssetsWorkspace';
import { GameplayWorkspace } from '../src/views/GameplayWorkspace';
import { HubWorkspace } from '../src/views/HubWorkspace';
import { WorkshopWorkspace } from '../src/views/WorkshopWorkspace';

const tempDirs: string[] = [];
const handles: LocalDaemonHandle[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'orbisloom-studio-app-e2e-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (handles.length > 0) {
    await handles.pop()!.close();
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

describe('Studio App Full-Chain E2E (Daemon -> DaemonClient -> StudioWorldState -> i18n React Presentation)', () => {
  it('supports GLB spawning, parent-child hierarchy (with cycle guard), material/environment editing, snap-to-ground, deep duplicate, and Edit<->Play sandbox', async () => {
    const homeDir = await makeTempDir();
    const daemon = await startLocalDaemon({ port: 0, homeDir, sessionToken: 'app-e2e-tok' });
    handles.push(daemon);

    const client = new DaemonClient(daemon.baseUrl, daemon.sessionToken);
    const sceneFile = await client.readFile('world/scene.json');
    const initialScene = JSON.parse(sceneFile.content) as SceneDoc;

    // Import a real binary .glb asset through DaemonClient
    const fakeGlb = Buffer.from('glTF\x02\x00\x00\x00demo-cottage', 'utf8');
    const glbAsset = await client.importAsset({
      name: 'Thatch Cottage',
      kind: 'glb',
      mimeType: 'model/gltf-binary',
      ext: 'glb',
      dataBase64: fakeGlb.toString('base64'),
    });

    let persistCount = 0;
    const world = new StudioWorldState({
      onSceneChanged: ({ persist }) => {
        if (persist) persistCount++;
      },
    });
    world.loadScene(initialScene, ['entities.ground_disc']);

    // 1. Spawn GLB entity + attach child primitive + verify parent cycle rejection
    const glbRes = world.execCommand('world.spawnGlb', {
      id: 'cottage_01',
      name: 'Thatch Cottage',
      blobRef: glbAsset.blobRef,
      assetId: glbAsset.id,
      position: [2, 3.5, -1],
    });
    expect(glbRes.ok).toBe(true);
    expect(world.getScene().entities.find((e) => e.id === 'cottage_01')?.kind).toBe('glb');

    const childRes = world.execCommand('world.spawnEntity', {
      id: 'chimney_smoke_mount',
      name: 'Chimney Mount',
      primitive: 'sphere',
      parentId: 'cottage_01',
      position: [0, 2.2, 0],
    });
    expect(childRes.ok).toBe(true);
    expect(world.getScene().entities.find((e) => e.id === 'chimney_smoke_mount')?.parentId).toBe('cottage_01');

    // Cycle check: cottage_01 cannot become a child of its own child chimney_smoke_mount!
    const cycleRes = world.execCommand('world.setParent', {
      id: 'cottage_01',
      parentId: 'chimney_smoke_mount',
    });
    expect(cycleRes.ok).toBe(false);
    expect(cycleRes.msg).toMatch(/cycle/i);

    // Verify keepWorldTransform reparenting preserves exact world position (zero teleport!)
    const lampRes = world.execCommand('world.spawnEntity', {
      id: 'wall_lamp',
      name: 'Wall Lamp',
      primitive: 'sphere',
      position: [5, 2, 1],
    });
    expect(lampRes.ok).toBe(true);
    const reparentKeep = world.execCommand('world.setParent', {
      id: 'wall_lamp',
      parentId: 'cottage_01',
      keepWorldTransform: true,
    });
    expect(reparentKeep.ok).toBe(true);
    // cottage_01 is at [2, 3.5, -1], so world [5, 2, 1] becomes local [3, -1.5, 2]!
    expect(world.getScene().entities.find((e) => e.id === 'wall_lamp')?.position).toEqual([3, -1.5, 2]);

    // 2. Snap GLB to ground with exact bbox targetY + deep duplicate including children
    expect(world.execCommand('world.snapToGround', { id: 'cottage_01', targetY: 0 }).ok).toBe(true);
    expect(world.getScene().entities.find((e) => e.id === 'cottage_01')?.position[1]).toBe(0);

    // Skeletal animation clip persistence
    expect(world.execCommand('world.updateEntity', { id: 'cottage_01', activeClip: 'idle' }).ok).toBe(true);
    expect(world.getScene().entities.find((e) => e.id === 'cottage_01')?.activeClip).toBe('idle');

    const dupRes = world.execCommand('world.duplicateEntity', { id: 'cottage_01', includeChildren: true });
    expect(dupRes.ok).toBe(true);
    expect((dupRes.data as { clonedCount: number }).clonedCount).toBe(3);

    // 3. Material editing + component-level lock (`Appearance` vs `Transform`)
    expect(world.execCommand('world.setComponentLocked', { id: 'loom_core', component: 'Transform', locked: true }).ok).toBe(true);
    expect(world.execCommand('world.updateEntity', { id: 'loom_core', position: [99, 99, 99] }).ok).toBe(false);
    expect(world.execCommand('world.setMaterial', { id: 'loom_core', color: '#f43f5e', roughness: 0.15, metalness: 0.8 }).ok).toBe(true);
    expect(world.getScene().entities.find((e) => e.id === 'loom_core')?.roughness).toBe(0.15);

    // 4. Environment editing (sky, fog, sun) + Phase 0 WorldGen + Data Entity
    expect(world.execCommand('world.setEnvironment', { skyColor: '#1e3a5f', fogEnabled: false, sunIntensity: 2.4 }).ok).toBe(true);
    expect(world.getScene().environment?.sunIntensity).toBe(2.4);

    expect(
      world.execCommand('world.spawnDataEntity', {
        id: 'fishing_rules',
        name: 'Fishing Rules',
        components: { Rates: { rareFishChance: 0.15, rainBonus: true } },
      }).ok,
    ).toBe(true);

    expect(world.execCommand('world.setWorldGen', { enabled: true, seed: 77889 }).ok).toBe(true);

    // 5. Edit <-> Play Sandbox isolation
    const persistBeforePlay = persistCount;
    const entityCountBeforePlay = world.getScene().entities.length;

    expect(world.execCommand('world.enterPlayMode').ok).toBe(true);
    world.execCommand('world.spawnEntity', { id: 'temp_bullet', name: 'Runtime Bullet', primitive: 'sphere' });
    expect(world.getScene().entities.length).toBe(entityCountBeforePlay + 1);
    expect(persistCount).toBe(persistBeforePlay);

    expect(world.execCommand('world.exitPlayMode', { keepParams: false }).ok).toBe(true);
    expect(world.getScene().entities.length).toBe(entityCountBeforePlay);
    expect(world.getScene().entities.some((e) => e.id === 'temp_bullet')).toBe(false);

    // 6. Persist back to Daemon and verify GLB asset is reference-protected from deletion!
    await client.writeFile('world/scene.json', JSON.stringify(world.getScene(), null, 2));
    await expect(client.deleteAsset(glbAsset.id)).rejects.toThrow(/cottage_01/);
  });

  it('renders localized zh-CN and en-US LeftSidebar, InspectorTab (Environment + WorldGen + Model/Material + Tier 0), TimelinePopover, and HubWorkspace from live Daemon data', async () => {
    const homeDir = await makeTempDir();
    const daemon = await startLocalDaemon({ port: 0, homeDir, sessionToken: 'ui-e2e-tok' });
    handles.push(daemon);

    const client = new DaemonClient(daemon.baseUrl, daemon.sessionToken);
    const asset = await client.importAsset({
      name: 'Island Sand',
      mimeType: 'image/png',
      ext: 'png',
      dataBase64: Buffer.from([1, 2, 3, 4]).toString('base64'),
    });
    await client.saveToHub({ kind: 'asset', sourceIdOrPath: asset.id });
    await client.createVersionSnapshot('Milestone Alpha');

    const [assetsRes, history, hubRes, editorsRes, sceneFile] = await Promise.all([
      client.getAssets(),
      client.getVersionHistory(),
      client.searchHub(),
      client.listEditors(),
      client.readFile('world/scene.json'),
    ]);

    const scene = JSON.parse(sceneFile.content) as SceneDoc;
    const world = new StudioWorldState({ onSceneChanged: () => {} });
    world.loadScene(scene, ['entities.ground_disc']);
    world.execCommand('world.spawnDataEntity', {
      id: 'weather_sys',
      name: '天气系统',
      components: { Climate: { windSpeed: 4.5, raining: true, skyTint: '#60a5fa' } },
    });
    const dataEnt = world.getScene().entities.find((e) => e.id === 'weather_sys')!;
    const visualEnt = world.getScene().entities.find((e) => e.id === 'loom_core')!;

    expect(getComponentPresenter('Climate')).toBeDefined();
    registerComponentPresenter('CustomTestBadge', ({ componentKey }) => (
      <div data-custom-presenter={componentKey}>Custom Presenter OK</div>
    ));

    // Render in zh-CN (default)
    const zhLeft = renderToStaticMarkup(
      <I18nProvider defaultLocale="zh-CN">
        <TooltipProvider>
          <LeftSidebar
            scene={world.getScene()}
            selectedEntityId={visualEnt.id}
            drilledEntityId={null}
            assetCount={assetsRes.assets.length}
            onSelectEntity={() => {}}
            onDrillIntoEntity={() => {}}
            onExitDrill={() => {}}
            onSpawnPrimitive={() => {}}
            onImportGlb={() => {}}
            onSpawnDataEntity={() => {}}
            onSelectEnvironment={() => {}}
            onSelectWorldGen={() => {}}
            onRollWorldGenSeed={() => {}}
            onOpenAssets={() => {}}
          />
        </TooltipProvider>
      </I18nProvider>,
    );
    expect(zhLeft).toContain('场景结构');
    expect(zhLeft).toContain('打开素材工作台');

    // Render same component in en-US (i18n switch)
    const enLeft = renderToStaticMarkup(
      <I18nProvider defaultLocale="en-US">
        <TooltipProvider>
          <LeftSidebar
            scene={world.getScene()}
            selectedEntityId={visualEnt.id}
            drilledEntityId={null}
            assetCount={assetsRes.assets.length}
            onSelectEntity={() => {}}
            onDrillIntoEntity={() => {}}
            onExitDrill={() => {}}
            onSpawnPrimitive={() => {}}
            onImportGlb={() => {}}
            onSpawnDataEntity={() => {}}
            onSelectEnvironment={() => {}}
            onSelectWorldGen={() => {}}
            onRollWorldGenSeed={() => {}}
            onOpenAssets={() => {}}
          />
        </TooltipProvider>
      </I18nProvider>,
    );
    expect(enLeft).toContain('Scene Tree');
    expect(enLeft).toContain('Open Assets Workspace');

    // Render InspectorTab in zh-CN on Data Entity (Tier 0 auto-form) & Environment Presenter
    const zhInspectorData = renderToStaticMarkup(
      <I18nProvider defaultLocale="zh-CN">
        <TooltipProvider>
          <InspectorTab
            entity={dataEnt}
            allEntities={world.getScene().entities}
            animationClips={['idle', 'chop']}
            lockedPaths={world.getLockedPaths()}
            drillPath={[
              { kind: 'world', id: 'world', label: 'World' },
              { kind: 'entity', id: dataEnt.id, label: dataEnt.name },
            ]}
            environment={world.getScene().environment}
            worldGen={world.getScene().worldGen}
            assets={assetsRes.assets}
            onDrillToIndex={() => {}}
            onDrillToComponent={() => {}}
            onUpdateEntity={() => {}}
            onSetParent={() => {}}
            onUpdateComponent={() => {}}
            onRemoveComponent={() => {}}
            onToggleLock={() => {}}
            onToggleComponentLock={() => {}}
            onUpdateEnvironment={() => {}}
            onUpdateWorldGen={() => {}}
            onRollWorldGenSeed={() => {}}
            onForkAsset={() => {}}
            onActivateAssetVersion={() => {}}
            onSaveEntityToHub={() => {}}
            onDelete={() => {}}
            onUndo={() => {}}
            onRedo={() => {}}
          />
        </TooltipProvider>
      </I18nProvider>,
    );
    expect(zhInspectorData).toContain('天气系统');
    expect(zhInspectorData).toContain('windSpeed');
    expect(zhInspectorData).toContain('行为与自定义组件');

    const zhInspectorEnv = renderToStaticMarkup(
      <I18nProvider defaultLocale="zh-CN">
        <TooltipProvider>
          <InspectorTab
            entity={null}
            allEntities={world.getScene().entities}
            lockedPaths={world.getLockedPaths()}
            drillPath={[
              { kind: 'world', id: 'world', label: 'World' },
              { kind: 'environment', id: 'environment', label: 'Environment' },
            ]}
            environment={world.getScene().environment}
            worldGen={world.getScene().worldGen}
            assets={assetsRes.assets}
            onDrillToIndex={() => {}}
            onDrillToComponent={() => {}}
            onUpdateEntity={() => {}}
            onSetParent={() => {}}
            onUpdateComponent={() => {}}
            onRemoveComponent={() => {}}
            onToggleLock={() => {}}
            onToggleComponentLock={() => {}}
            onUpdateEnvironment={() => {}}
            onUpdateWorldGen={() => {}}
            onRollWorldGenSeed={() => {}}
            onForkAsset={() => {}}
            onSaveEntityToHub={() => {}}
            onDelete={() => {}}
            onUndo={() => {}}
            onRedo={() => {}}
          />
        </TooltipProvider>
      </I18nProvider>,
    );
    expect(zhInspectorEnv).toContain('天空、光照与雾效');

    const zhTimeline = renderToStaticMarkup(
      <I18nProvider defaultLocale="zh-CN">
        <TooltipProvider>
          <TimelinePopover
            connected={true}
            history={history}
            onRefresh={() => {}}
            onCreateSnapshot={() => {}}
            onRestore={() => {}}
            onCreateBranch={() => {}}
            onSwitchBranch={() => {}}
          />
        </TooltipProvider>
      </I18nProvider>,
    );
    expect(zhTimeline).toContain('历史');

    const zhHub = renderToStaticMarkup(
      <I18nProvider defaultLocale="zh-CN">
        <TooltipProvider>
          <HubWorkspace
            connected={true}
            hubItems={hubRes.items}
            customEditors={editorsRes.editors}
            editorCapabilities={editorsRes.capabilities}
            editorRuns={editorsRes.runs}
            selectedEntity={visualEnt}
            resolveHubBlobUrl={(ref) => client.hubBlobUrl(ref)}
            onRefreshHub={() => {}}
            onSaveSelectedEntity={() => {}}
            onInstallHubItem={() => {}}
            onDeleteHubItem={() => {}}
            onRefreshEditors={() => {}}
            onCreateSampleEditor={() => {}}
            onRunEditor={() => {}}
            onResumeRun={() => {}}
          />
        </TooltipProvider>
      </I18nProvider>,
    );
    expect(zhHub).toContain('素材库与定制工坊');
    expect(zhHub).toContain('Island Sand');
    expect(zhHub).toContain('安装到本项目');
  });

  it('Phase 2 Full-Chain: Runtime World introspection, world.setSystemEnabled, world.emitEvent Live Pulses, and localized Story Board GameplayWorkspace', async () => {
    const homeDir = await makeTempDir();
    const daemon = await startLocalDaemon({ port: 0, homeDir, sessionToken: 'p2-ui-tok' });
    handles.push(daemon);

    const client = new DaemonClient(daemon.baseUrl, daemon.sessionToken);
    const sceneFile = await client.readFile('world/scene.json');
    const scene = JSON.parse(sceneFile.content) as SceneDoc;

    // 1. Live StudioWorldState runtime introspection + Live Pulse + real Vertecs system toggle
    const pulses: Array<{ channel: string; timestamp: number }> = [];
    const world = new StudioWorldState({
      onSceneChanged: () => {},
      onLivePulse: (ev) => pulses.push(ev),
    });
    world.loadScene(scene, []);

    const emitRes = world.execCommand('world.emitEvent', {
      channel: 'caught_rare_fish',
      payload: { rarity: 'gold' },
    });
    expect(emitRes.ok).toBe(true);
    expect(pulses).toHaveLength(1);
    expect(pulses[0].channel).toBe('caught_rare_fish');

    const report = world.introspectRuntime();
    expect(report.commands).toContain('world.emitEvent');
    expect(report.commands).toContain('world.setSystemEnabled');
    expect(report.eventCounts['caught_rare_fish']).toBe(1);

    // Register a real system on Vertecs World and toggle it via CommandBus
    const fishingSys = defineSystem({
      name: 'DemoFishingSystem',
      phase: 'update',
      run() {},
    });
    world.game.world.addSystem(fishingSys);
    expect(world.introspectRuntime().systems.some((s) => s.name === 'DemoFishingSystem' && s.enabled)).toBe(true);
    const toggleRes = world.execCommand('world.setSystemEnabled', {
      name: 'DemoFishingSystem',
      enabled: false,
    });
    expect(toggleRes.ok).toBe(true);
    expect(world.introspectRuntime().systems.some((s) => s.name === 'DemoFishingSystem' && !s.enabled)).toBe(true);

    // 2. Create real process cards through DaemonClient (Draft -> Clarifying + Realized with shared data)
    await client.createProcess({
      id: 'weather_cycle',
      title: '昼夜与降雨循环',
      rawIdea: '每隔一段时间下雨，让世界变得湿润',
      emits: ['weather_rain_started'],
      writes: ['Weather.isRaining'],
    });
    await client.updateProcess('weather_cycle', {
      status: 'realized',
      systemNames: ['DemoFishingSystem'],
    });
    await client.createProcess({
      id: 'rainy_fishing',
      title: '雨天钓鱼系统',
      rawIdea: '下雨时湖边钓鱼有更高概率钓出稀有鱼',
      triggers: ['weather_rain_started'],
      emits: ['caught_rare_fish'],
      reads: ['Weather.isRaining'],
    });
    await client.updateProcess('rainy_fishing', {
      status: 'clarifying',
      questions: [
        {
          id: 'q1',
          question: '稀有鱼倍率？',
          options: ['2x', '3x'],
          recommended: '2x',
        },
      ],
      params: [
        {
          key: 'rainBonus',
          label: '雨天加成',
          value: 2.0,
          min: 1,
          max: 5,
          step: 0.5,
        },
      ],
    });

    const { processes } = await client.listProcesses();
    expect(processes).toHaveLength(2);

    const livePulses = [{ channel: 'caught_rare_fish', timestamp: Date.now() }];

    // 3. Render GameplayWorkspace in zh-CN & en-US from live Daemon cards + runtime introspection
    const zhStory = renderToStaticMarkup(
      <I18nProvider defaultLocale="zh-CN">
        <TooltipProvider>
          <GameplayWorkspace
            connected={true}
            processes={processes}
            worldGen={world.getScene().worldGen}
            context={null}
            runtime={world.introspectRuntime()}
            livePulses={livePulses}
            onCreateProcess={() => {}}
            onAnswerQuestions={() => {}}
            onToggleProcess={() => {}}
            onUpdateParam={() => {}}
            onDeleteProcess={() => {}}
            onAskAiForProcess={() => {}}
            onEmitTestPulse={() => {}}
            onRollWorldGenSeed={() => {}}
            onSelectEntity={() => {}}
            onOpenCode={() => {}}
            onOpenDirector={() => {}}
          />
        </TooltipProvider>
      </I18nProvider>,
    );
    expect(zhStory).toContain('故事泳道');
    expect(zhStory).toContain('雨天钓鱼系统');
    expect(zhStory).toContain('Weather.isRaining');
    expect(zhStory).toContain('全部按推荐补全');
    expect(zhStory).toContain('雨天加成');

    const enStory = renderToStaticMarkup(
      <I18nProvider defaultLocale="en-US">
        <TooltipProvider>
          <GameplayWorkspace
            connected={true}
            processes={processes}
            worldGen={world.getScene().worldGen}
            context={null}
            runtime={world.introspectRuntime()}
            livePulses={livePulses}
            onCreateProcess={() => {}}
            onAnswerQuestions={() => {}}
            onToggleProcess={() => {}}
            onUpdateParam={() => {}}
            onDeleteProcess={() => {}}
            onAskAiForProcess={() => {}}
            onEmitTestPulse={() => {}}
            onRollWorldGenSeed={() => {}}
            onSelectEntity={() => {}}
            onOpenCode={() => {}}
            onOpenDirector={() => {}}
          />
        </TooltipProvider>
      </I18nProvider>,
    );
    expect(enStory).toContain('Story Board');
    expect(enStory).toContain('Fill All Recommended');
    expect(enStory).toContain('0/1 Systems');
  });

  it('Phase 3 Full-Chain: GET /api/assets/:id/versions, AssetsWorkspace (zh-CN & en-US), and Tier 2 ForgeBlueprint + CastVoice sub-editors', async () => {
    const homeDir = await makeTempDir();
    const daemon = await startLocalDaemon({ port: 0, homeDir, sessionToken: 'p3-ui-tok' });
    handles.push(daemon);

    const client = new DaemonClient(daemon.baseUrl, daemon.sessionToken);

    // 1. Import v1 & v2 into same groupId -> verify GET /api/assets/:id/versions returns descending stack
    const v1 = await client.importAsset({
      name: 'Thatch Roof Albedo',
      kind: 'image',
      mimeType: 'image/png',
      ext: 'png',
      groupId: 'thatch_albedo',
      dataBase64: Buffer.from([1, 2, 3, 4]).toString('base64'),
      tags: ['roof', 'toyclay'],
    });
    const v2 = await client.importAsset({
      name: 'Thatch Roof Albedo',
      kind: 'image',
      mimeType: 'image/png',
      ext: 'png',
      groupId: 'thatch_albedo',
      dataBase64: Buffer.from([5, 6, 7, 8]).toString('base64'),
      tags: ['roof', 'toyclay'],
    });

    const stack = await client.getAssetVersions(v2.id);
    expect(stack.groupId).toBe('thatch_albedo');
    expect(stack.versions.map((v) => v.version)).toEqual([2, 1]);

    // Bind v2 to loom_core so usedBy shows entity:loom_core
    const scene = JSON.parse((await client.readFile('world/scene.json')).content) as SceneDoc;
    const core = scene.entities.find((e) => e.id === 'loom_core')!;
    core.textureBlob = v2.blobRef;
    await client.writeFile('world/scene.json', JSON.stringify(scene, null, 2));

    const [assetsRes, hubRes] = await Promise.all([client.getAssets(), client.searchHub()]);
    expect(assetsRes.assets.find((a) => a.id === v2.id)?.usedBy).toContain('entity:loom_core');

    // 2. Render AssetsWorkspace in zh-CN & en-US
    const zhAssets = renderToStaticMarkup(
      <I18nProvider defaultLocale="zh-CN">
        <TooltipProvider>
          <AssetsWorkspace
            connected={true}
            assets={assetsRes.assets}
            hubItems={hubRes.items}
            selectedEntity={core}
            resolveAssetBlobUrl={(ref) => client.blobUrl(ref)}
            resolveHubBlobUrl={(ref) => client.hubBlobUrl(ref)}
            onRefreshAssets={() => {}}
            onImportFiles={() => {}}
            onUpdateAsset={() => {}}
            onActivateAssetVersion={() => {}}
            onForkAsset={() => {}}
            onDeleteAsset={() => {}}
            onSaveAssetToHub={() => {}}
            onPlaceAssetInScene={() => {}}
            onApplyAssetTexture={() => {}}
            onJumpToEntity={() => {}}
            onGcAssets={async () => null}
            onRefreshHub={() => {}}
            onSaveSelectedEntityToHub={() => {}}
            onInstallHubItem={() => {}}
            onDeleteHubItem={() => {}}
          />
        </TooltipProvider>
      </I18nProvider>,
    );
    expect(zhAssets).toContain('素材工作台');
    expect(zhAssets).toContain('Thatch Roof Albedo');
    expect(zhAssets).toContain('版本栈 (2)');
    expect(zhAssets).toContain('entity:loom_core');
    expect(zhAssets).toContain('v2/2');

    const enAssets = renderToStaticMarkup(
      <I18nProvider defaultLocale="en-US">
        <TooltipProvider>
          <AssetsWorkspace
            connected={true}
            assets={assetsRes.assets}
            hubItems={hubRes.items}
            selectedEntity={core}
            resolveAssetBlobUrl={(ref) => client.blobUrl(ref)}
            resolveHubBlobUrl={(ref) => client.hubBlobUrl(ref)}
            onRefreshAssets={() => {}}
            onImportFiles={() => {}}
            onUpdateAsset={() => {}}
            onActivateAssetVersion={() => {}}
            onForkAsset={() => {}}
            onDeleteAsset={() => {}}
            onSaveAssetToHub={() => {}}
            onPlaceAssetInScene={() => {}}
            onApplyAssetTexture={() => {}}
            onJumpToEntity={() => {}}
            onGcAssets={async () => null}
            onRefreshHub={() => {}}
            onSaveSelectedEntityToHub={() => {}}
            onInstallHubItem={() => {}}
            onDeleteHubItem={() => {}}
          />
        </TooltipProvider>
      </I18nProvider>,
    );
    expect(enAssets).toContain('Assets Workspace');
    expect(enAssets).toContain('Version Stack (2)');

    // 3. Verify Tier 2 ForgeBlueprint & CastVoice presenters render inside InspectorTab
    const world = new StudioWorldState({ onSceneChanged: () => {} });
    world.loadScene(scene, []);
    expect(
      world.execCommand('world.updateComponent', {
        id: 'loom_core',
        component: 'ForgeBlueprint',
        data: {
          parts: [
            { id: 'p1', name: 'Base Wall', shape: 'box', width: 4, height: 2.2, depth: 3.5, elevationY: 0, color: '#e5dfd3' },
            { id: 'p2', name: 'Thatch Roof', shape: 'roof', width: 4.5, height: 1.8, depth: 4, elevationY: 2.2, color: '#d4a359' },
          ],
        },
      }).ok,
    ).toBe(true);
    expect(
      world.execCommand('world.updateComponent', {
        id: 'loom_core',
        component: 'CastVoice',
        data: { waveform: 'triangle', pitchHz: 360, durationMs: 300, vibratoHz: 5, gain: 0.4 },
      }).ok,
    ).toBe(true);
    const updatedCore = world.getScene().entities.find((e) => e.id === 'loom_core')!;
    const zhTier2 = renderToStaticMarkup(
      <I18nProvider defaultLocale="zh-CN">
        <TooltipProvider>
          <InspectorTab
            entity={updatedCore}
            allEntities={world.getScene().entities}
            lockedPaths={[]}
            drillPath={[
              { kind: 'world', id: 'world', label: 'World' },
              { kind: 'entity', id: updatedCore.id, label: updatedCore.name },
            ]}
            assets={assetsRes.assets}
            onDrillToIndex={() => {}}
            onDrillToComponent={() => {}}
            onUpdateEntity={() => {}}
            onSetParent={() => {}}
            onUpdateComponent={() => {}}
            onRemoveComponent={() => {}}
            onToggleLock={() => {}}
            onToggleComponentLock={() => {}}
            onUpdateEnvironment={() => {}}
            onUpdateWorldGen={() => {}}
            onRollWorldGenSeed={() => {}}
            onForkAsset={() => {}}
            onSaveEntityToHub={() => {}}
            onDelete={() => {}}
            onUndo={() => {}}
            onRedo={() => {}}
          />
        </TooltipProvider>
      </I18nProvider>,
    );
    expect(zhTier2).toContain('参数化建筑 / 道具蓝图 (Forge)');
    expect(zhTier2).toContain('贴地良好');
    expect(zhTier2).toContain('程序化音频 / 语音合成 (Cast)');
    expect(zhTier2).toContain('试听');
  });

  it('Phase 4 Full-Chain: WorkshopWorkspace (zh-CN & en-US) renders live pipeline, multi-candidate manual-gate review, and D:\\ai templates', async () => {
    const homeDir = await makeTempDir();
    const daemon = await startLocalDaemon({ port: 0, homeDir, sessionToken: 'p4-ui-tok' });
    handles.push(daemon);

    const client = new DaemonClient(daemon.baseUrl, daemon.sessionToken);
    await client.saveEditor({
      id: 'demo_variant_ws',
      name: '风格选图工坊',
      description: '三选一风格闸门',
      targetKind: 'entity',
      exposedInputs: [{ key: 'subject', label: '主题', type: 'string', required: true, defaultValue: 'Cottage' }],
      nodes: [
        {
          id: 'pick',
          label: '生成三套候选',
          capabilityId: 'builtin.candidate_variants',
          inputs: { baseText: '$input.subject' },
          mode: 'manual-gate',
        },
      ],
      outputBindings: { chosen: '$pick.selected' },
      publishOutputs: [{ outputKey: 'chosen', target: 'entity.component', componentKey: 'Style' }],
      updatedAt: new Date().toISOString(),
    });

    const run = await client.runEditor('demo_variant_ws', { subject: 'Cottage' }, { targetEntityId: 'loom_core' });
    expect(run.status).toBe('waiting_review');

    const [editorsRes, sceneFile] = await Promise.all([
      client.listEditors(),
      client.readFile('world/scene.json'),
    ]);
    const scene = JSON.parse(sceneFile.content) as SceneDoc;

    const zhWorkshop = renderToStaticMarkup(
      <I18nProvider defaultLocale="zh-CN">
        <TooltipProvider>
          <WorkshopWorkspace
            connected={true}
            editors={editorsRes.editors}
            capabilities={editorsRes.capabilities}
            runs={editorsRes.runs}
            entities={scene.entities}
            selectedEntity={scene.entities[0] ?? null}
            onRefresh={() => {}}
            onSaveEditor={() => {}}
            onDeleteEditor={() => {}}
            onRunEditor={() => {}}
            onResumeRun={() => {}}
            onSaveCapability={() => {}}
            onSetToolTrusted={() => {}}
          />
        </TooltipProvider>
      </I18nProvider>,
    );
    expect(zhWorkshop).toContain('定制工坊 · 可视化流水线');
    expect(zhWorkshop).toContain('风格选图工坊');
    expect(zhWorkshop).toContain('等待人工审阅');
    expect(zhWorkshop).toContain('请选择最满意的候选方案');
    expect(zhWorkshop).toContain('通过并继续');

    const enWorkshop = renderToStaticMarkup(
      <I18nProvider defaultLocale="en-US">
        <TooltipProvider>
          <WorkshopWorkspace
            connected={true}
            editors={editorsRes.editors}
            capabilities={editorsRes.capabilities}
            runs={editorsRes.runs}
            entities={scene.entities}
            selectedEntity={scene.entities[0] ?? null}
            onRefresh={() => {}}
            onSaveEditor={() => {}}
            onDeleteEditor={() => {}}
            onRunEditor={() => {}}
            onResumeRun={() => {}}
            onSaveCapability={() => {}}
            onSetToolTrusted={() => {}}
          />
        </TooltipProvider>
      </I18nProvider>,
    );
    expect(enWorkshop).toContain('Workshop · Custom Pipelines');
    expect(enWorkshop).toContain('Approve &amp; Continue');
  });

  it('W1–W5 Open Game Protocol Full-Chain: removes AI Director, guards Origin:null, isolates Process Canvas from Result Repo, simulates Gameplay Loops, wakes MCP @Mention, and renders Canvas/Stage UI', async () => {
    const homeDir = await makeTempDir();
    const gameRepoDir = await makeTempDir();
    const sharedVaultDir = await makeTempDir();
    await fsp.writeFile(
      path.join(gameRepoDir, 'assets.manifest.json'),
      JSON.stringify({ version: 1, assets: {} }, null, 2),
      'utf8',
    );

    const daemon = await startLocalDaemon({ port: 0, homeDir, sessionToken: 'ogp-e2e-tok' });
    handles.push(daemon);
    const client = new DaemonClient(daemon.baseUrl, daemon.sessionToken);

    // W1: Built-in AI Director chat endpoints are completely removed (404), and Origin: "null" is hard-blocked (403)
    const chatProbe = await fetch(`${daemon.baseUrl}/api/chat/backends`, {
      headers: { Authorization: `Bearer ${daemon.sessionToken}` },
    });
    expect(chatProbe.status).toBe(404);

    const nullOriginProbe = await fetch(`${daemon.baseUrl}/v1/workshops`, {
      headers: { Origin: 'null', Authorization: `Bearer ${daemon.sessionToken}` },
    });
    expect(nullOriginProbe.status).toBe(403);

    // W3 + W5: Bind target game repository -> verify zero process clutter written to gameRepoDir during authoring
    await client.bindCanvasRepository({
      localRootPath: gameRepoDir,
      name: 'pelican-harbor-test',
      sharedVaultPath: sharedVaultDir,
      engineKind: 'vertecs',
    });

    const initialSnap = await client.getCanvasSnapshot();
    expect(initialSnap.workshops.length).toBeGreaterThanOrEqual(5);
    expect(initialSnap.snapshot.nodes.some((n) => n.kind === 'workshop')).toBe(true);
    expect(initialSnap.snapshot.nodes.some((n) => n.kind === 'gameplay')).toBe(true);

    // Run stylized-flora workshop -> spawns candidate asset card + deterministic inputHash cache hit on 2nd run
    const wsRun1 = await client.runWorkshop(
      'orbis.stylized-flora',
      { speciesPreset: 'olive_oak', canopyStyle: 'clay_cloud', targetHeightM: 3.4, seed: 108 },
      { sourceCanvasNodeId: 'ws_diorama_1' },
    );
    expect(wsRun1.status).toBe('completed');
    expect(wsRun1.cached).toBe(false);
    expect(wsRun1.qaReceipt.passed).toBe(true);
    expect(wsRun1.spawnedCanvasNodeId).toBeTruthy();

    const wsRun2 = await client.runWorkshop(
      'orbis.stylized-flora',
      { speciesPreset: 'olive_oak', canopyStyle: 'clay_cloud', targetHeightM: 3.4, seed: 108 },
      { sourceCanvasNodeId: 'ws_diorama_1' },
    );
    expect(wsRun2.cached).toBe(true);
    expect(wsRun2.inputHash).toBe(wsRun1.inputHash);

    // Verify target game repo STILL has ONLY `assets.manifest.json` (zero `.orbis` or draft files!)
    const repoEntriesBeforePublish = await fsp.readdir(gameRepoDir);
    expect(repoEntriesBeforePublish).toEqual(['assets.manifest.json']);

    // Adopt spawned candidate & publish via BOTH L3 (`shared_vault`) and L4 (`game_local`)
    const afterWsSnap = await client.getCanvasSnapshot();
    const spawnedNode = afterWsSnap.snapshot.nodes.find((n) => n.id === wsRun1.spawnedCanvasNodeId)!;
    expect(spawnedNode).toBeTruthy();
    const firstCand = spawnedNode.candidates![0]!;
    await client.applyCanvasMutations({
      operationId: 'op_adopt_1',
      canvasId: 'main',
      actorId: 'user:creator',
      ops: [{ op: 'canvas.candidates.adopt', nodeId: spawnedNode.id, candidateId: firstCand.candidateId }],
    });

    const pubShared = await client.publishCanvasToRepo({
      nodeIds: [spawnedNode.id],
      deliveryRoute: 'shared_vault',
    });
    expect(pubShared.receipts.length).toBe(1);
    expect(pubShared.receipts[0]!.catalogUpdated).toBe(true);

    const pubLocal = await client.publishCanvasToRepo({
      nodeIds: [spawnedNode.id],
      deliveryRoute: 'game_local',
    });
    expect(pubLocal.receipts.length).toBe(1);
    expect(pubLocal.receipts[0]!.manifestUpdated).toBe(true);

    const lens = await client.getRepoLens();
    expect(lens.counts.healthy_active).toBeGreaterThanOrEqual(1);

    // W4: Simulatable Gameplay Loop step-through, 150-tick deadlock-free trace, and Golden Trace Agent handoff
    const step0 = await client.stepGameplayLoop({ nodeId: 'loop_core_1', reset: true });
    expect(step0.pools.stamina).toBe(30);
    const step1 = await client.stepGameplayLoop({ nodeId: 'loop_core_1', invokedActionId: 'act_gather' });
    expect(step1.pools.stamina).toBe(20);
    expect(step1.pools.catch_bag).toBe(2);
    const step2 = await client.stepGameplayLoop({ nodeId: 'loop_core_1', invokedActionId: 'act_trade' });
    expect(step2.pools.coins).toBe(15);
    expect(step2.pools.catch_bag).toBe(0);

    const simTrace = await client.simulateGameplayLoop({ nodeId: 'loop_core_1', steps: 150, seed: 42 });
    expect(simTrace.steps.length).toBe(150);
    expect(simTrace.diagnostics.deadlockFree).toBe(true);

    const handoff = await client.handoffGameplayLoop({
      nodeId: 'loop_core_1',
      steps: 120,
      seed: 42,
      targetDomainName: 'harbor-economy',
    });
    expect(handoff.clipboardToken).toContain('@M');
    expect(handoff.trace.steps.length).toBe(120);
    await client.resolveMention(handoff.mentionId, 'Implemented harbor-economy domain & golden trace test');

    // W2: External Agent parked on MCP `workbench_await_mention` wakes up immediately when creator submits @Mention
    const awaitPromise = fetch(daemon.mcpHttpUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 77,
        method: 'tools/call',
        params: { name: 'workbench_await_mention', arguments: { timeoutSec: 10 } },
      }),
    }).then((r) => r.json() as Promise<{ result?: { content?: Array<{ text: string }> } }>);

    await new Promise((r) => setTimeout(r, 35));
    const stageMention = await client.createMention({
      sourceDomain: 'stage_3d',
      label: 'Olive Oak Stage',
      userNote: '请检查树冠墨线描边厚度与 1.60m 比例尺',
      stageLook: 'ink',
    });
    expect(stageMention.clipboardToken).toContain('[Olive Oak Stage]');

    const mcpWake = await awaitPromise;
    const mcpWakeText = mcpWake.result?.content?.[0]?.text ?? '';
    expect(mcpWakeText).toContain('Olive Oak Stage');

    // Render all 4 refactored Frontend Views (`WorkbenchCanvas` + Loop Sandbox + `CanvasElementListPanel` + `StageHotplugBar` + `ExternalAgentPill`)
    const latestSnap = (await client.getCanvasSnapshot()).snapshot;
    const mentionsList = (await client.listMentions('open')).mentions;
    const workspacesList = (await client.listCanvasWorkspaces()).workspaces;
    const latestAssetNode = latestSnap.nodes.find((n) => n.id === spawnedNode.id)!;

    const canvasMarkup = renderToStaticMarkup(
      <I18nProvider defaultLocale="zh-CN">
        <TooltipProvider>
          <div className="flex">
            <CanvasElementListPanel
              activeSlug="default"
              workspaces={workspacesList}
              snapshot={latestSnap}
              selectedNodeId={latestAssetNode.id}
              repoLens={lens}
              repoLensFilter="all"
              isDesktop={false}
              onSelectNode={() => {}}
              onDrillNode={() => {}}
              onMentionNode={() => {}}
              onDeleteNode={() => {}}
              onSwitchWorkspace={() => {}}
              onBindRepoPath={() => {}}
              onPickRepoFolder={() => {}}
              onRefreshRepoLens={() => {}}
              onPullRepoItem={() => {}}
            />
            <WorkbenchCanvas
              snapshot={latestSnap}
              workshops={initialSnap.workshops}
              selectedNodeId={latestAssetNode.id}
              activeLoopSandboxNodeId="loop_core_1"
              loopStepStates={{ loop_core_1: step2 }}
              loopTraces={{ loop_core_1: simTrace }}
              inspectArmed={false}
              pendingOps={{}}
              getLoopSpec={(n) =>
                n.payload?.loopSpec
                  ? normalizeGameplayLoopSpec(n.payload.loopSpec as Partial<GameplayLoopSpec>)
                  : createStarterGameplayLoopSpec(n.id, n.title)
              }
              onSelectNode={() => {}}
              onCreateNode={() => {}}
              onSeedStarterWorkflow={() => {}}
              onUpdateNode={() => {}}
              onDeleteNode={() => {}}
              onConnectNodes={() => {}}
              onDisconnectEdge={() => {}}
              onUndo={() => {}}
              onRunWorkshopNode={() => {}}
              onAdoptCandidate={() => {}}
              onPublishNode={() => {}}
              onDrillNode={() => {}}
              onCloseLoopSandbox={() => {}}
              onMentionNode={() => {}}
              onToggleInspectArm={() => {}}
              onStepLoop={() => {}}
              onSimulateLoop={() => {}}
              onToggleLoopModule={() => {}}
              onHandoffLoop={() => {}}
            />
          </div>
          <StageHotplugBar
            node={latestAssetNode}
            look="ink"
            showHumanScale={true}
            onReturnToCanvas={() => {}}
            onChangeLook={() => {}}
            onToggleHumanScale={() => {}}
            onMentionStage={() => {}}
            onPublishNode={() => {}}
          />
          <ExternalAgentPill
            connected={true}
            mcpUrl={daemon.mcpHttpUrl}
            mentions={mentionsList}
            inspectArmed={false}
            onToggleInspectArm={() => {}}
            onResolveMention={() => {}}
            onDismissMention={() => {}}
            onCreateQuickMention={() => {}}
            onOpenMcpSettings={() => {}}
          />
        </TooltipProvider>
      </I18nProvider>,
    );

    expect(canvasMarkup).toContain('画布大纲');
    expect(canvasMarkup).toContain('玩法循环沙盘');
    expect(canvasMarkup).toContain('零死锁通过');
    expect(canvasMarkup).toContain('1.60m 角色尺');
    expect(canvasMarkup).toContain('Agent 协同');
  });

  it('Creative OS Pure Single-Canvas Full-Chain: renders Charter, Freeform Scratch, 5-State Milestone Deliverables & AGENTS.md with ZERO internal engineering jargon', async () => {
    const homeDir = await makeTempDir();
    const daemon = await startLocalDaemon({ port: 0, homeDir, sessionToken: 'creative-ui-tok' });
    handles.push(daemon);

    const client = new DaemonClient(daemon.baseUrl, daemon.sessionToken);
    const creativeWs = await client.getCreativeWorkspace();
    expect(creativeWs.snapshot.deliverables.length).toBeGreaterThanOrEqual(4);

    // Run real gameplay loop simulator workshop on `pier_combo_economy`
    const runRes = await client.runCreativeDeliverableWorkshop('pier_combo_economy');
    expect(runRes.summary.qaReceipt.passed).toBe(true);
    const refreshed = await client.getCreativeWorkspace();

    const html = renderToStaticMarkup(
      <I18nProvider defaultLocale="zh-CN">
        <TooltipProvider>
          <CreativeOsCanvas
            workspace={refreshed}
            workshops={refreshed.workshops}
            selectedId="deliverable:pier_combo_economy"
            leftInset={300}
            rightInset={400}
            pendingOps={{}}
            onSelect={() => {}}
            onOpen3DStage={() => {}}
            onCreateScratch={() => {}}
            onDeleteScratch={() => {}}
            onPromoteScratch={() => {}}
            onCreateMilestone={() => {}}
            onCreateDeliverable={() => {}}
            onChangeDeliverableStatus={() => {}}
            onToggleDod={() => {}}
            onRunWorkshop={() => {}}
            onCopyWorkOrder={() => {}}
            onPushOverlay={() => {}}
            onRejectDeliverable={() => {}}
            onSignOffDeliverable={() => {}}
          />
          <CreativeOutlineDrawer
            workspace={refreshed}
            selectedId="deliverable:pier_combo_economy"
            repoLens={null}
            onSelect={() => {}}
            onOpen3DStage={() => {}}
            onCopyCodeWorkspace={() => {}}
            onOpenAttachRepo={() => {}}
            onRefreshRepoLens={() => {}}
            onCollapse={() => {}}
          />
          <DeliverableDetailDrawer
            workspace={refreshed}
            agentsMarkdown={refreshed.agentsMarkdown}
            workshops={refreshed.workshops}
            selectedId="deliverable:pier_combo_economy"
            artifactBaseUrl={`${daemon.baseUrl}/creative-artifacts`}
            pendingOps={{}}
            onClose={() => {}}
            onSaveCharter={() => {}}
            onUpdateDeliverable={() => {}}
            onRunWorkshop={() => {}}
            onCopyWorkOrder={() => {}}
            onOpen3DStage={() => {}}
            onPushOverlay={() => {}}
            onSignOff={() => {}}
            onResolveTicket={() => {}}
          />
        </TooltipProvider>
      </I18nProvider>,
    );

    expect(html).toContain('项目总纲');
    expect(html).toContain('灵感与参考');
    expect(html).toContain('转为交付项');
    expect(html).toContain('码头鲜鱼木棚摊位');
    expect(html).toContain('零死锁跑通');
    expect(html).toContain('待验收');

    // Strictly forbid internal engineering jargon on the creator-facing Creative OS surface
    expect(html).not.toContain('Mulberry32');
    expect(html).not.toContain('int32');
    expect(html).not.toContain('sha256:');
    expect(html).not.toContain('L3 共享');
    expect(html).not.toContain('L4 专属');
  });
});
