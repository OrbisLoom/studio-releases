import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  appendCreativeDecisionLog,
  buildScopedWorkOrder,
  compileAgentsPanoramaMarkdown,
  parseCharterMarkdown,
  parseDeliverableMarkdown,
  parseInboxTicketMarkdown,
  parseMilestoneMarkdown,
  parseScratchMarkdown,
  patchCreativeFrontmatter,
  serializeCreativeFrontmatter,
  serializeInboxTicketMarkdown,
  toggleCreativeDodItem,
  type CreativeBoardLayout,
  type CreativeDeliverableKind,
  type CreativeWorkspaceInfo,
  type CreativeWorkspaceSnapshot,
  type CreateDeliverableRequest,
  type CreateMilestoneRequest,
  type CreateScratchRequest,
  type DeliverableCandidate,
  type DeliverableDoc,
  type InboxTicketDoc,
  type MilestoneDoc,
  type PromoteScratchRequest,
  type RejectDeliverableRequest,
  type ScopedWorkOrder,
  type ScratchItemDoc,
  type SignOffDeliverableResult,
  type UpdateCharterRequest,
  type UpdateCreativeBoardLayoutRequest,
  type UpdateDeliverableRequest,
} from '@orbisloom/studio-protocol';

function sha256OfBuffer(buf: Buffer | string): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function sanitizeSlug(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^@[^/]+\//, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'default-game';
}

function sanitizeId(raw: string, prefix: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || `${prefix}_${crypto.randomBytes(3).toString('hex')}`;
}

export function resolveDefaultCreativeRootDir(homeDir: string): string {
  if (process.env.ORBIS_CREATIVE_ROOT?.trim()) {
    return path.resolve(process.env.ORBIS_CREATIVE_ROOT.trim());
  }
  const normHome = path.resolve(homeDir).toLowerCase();
  const normTmp = path.resolve(os.tmpdir()).toLowerCase();
  // Keep Vitest / E2E temp directories isolated inside their own sandbox!
  if (normHome.startsWith(normTmp)) {
    return path.join(homeDir, 'creative-workspaces');
  }
  return path.join(homeDir, 'creative-workspaces');
}

interface PendingTicketWaiter {
  deliverableId?: string;
  resolve: (ticket: InboxTicketDoc | null) => void;
  timer: NodeJS.Timeout;
}

/**
 * `.creative/` Filesystem Context Kernel Service:
 * - Physical source of truth is human- & AI-readable Markdown + YAML Frontmatter (`CHARTER.md`, `milestones/**`, `notes/*`, `refs/*`, `inbox/*`)
 * - Strictly isolated outside target code repositories (`~/.orbisloom/creative-workspaces/<slug>.creative/`)
 * - Byte-preserving Frontmatter surgical updates + atomic `.tmp -> rename` + SHA-256 echo table + 80ms debounced `fs.watch`
 * - `<5ms` deterministic `AGENTS.md` L0 Global Panorama compilation & sibling `<slug>.code-workspace` dual-root generator
 */
export class CreativeFilesystemService {
  readonly creativeRootDir: string;
  private activeSlug = 'my-first-world';
  private activeTitle = '鹈鹕垂钓港 (Pelican Harbor)';
  private attachedRepoPath: string | null = null;
  private watcher: fs.FSWatcher | null = null;
  private watchDebounceTimer: NodeJS.Timeout | null = null;
  private loadPromise: Promise<CreativeWorkspaceSnapshot> | null = null;
  private cachedSnapshot: CreativeWorkspaceSnapshot | null = null;
  private readonly recentWriteHashes = new Map<string, { sha256: string; expiresAt: number }>();
  private readonly waiters = new Set<PendingTicketWaiter>();
  private readonly onChanged?: (info: CreativeWorkspaceInfo) => void;

  constructor(opts: {
    creativeRootDir: string;
    initialSlug?: string;
    onChanged?: (info: CreativeWorkspaceInfo) => void;
  }) {
    this.creativeRootDir = path.resolve(opts.creativeRootDir);
    if (opts.initialSlug) {
      this.activeSlug = sanitizeSlug(opts.initialSlug);
    }
    this.onChanged = opts.onChanged;
  }

  getActiveSlug(): string {
    return this.activeSlug;
  }

  getWorkspaceDir(slug = this.activeSlug): string {
    return path.join(this.creativeRootDir, `${sanitizeSlug(slug)}.creative`);
  }

  getCodeWorkspacePath(slug = this.activeSlug): string {
    return path.join(this.creativeRootDir, `${sanitizeSlug(slug)}.code-workspace`);
  }

  getAgentsMdPath(slug = this.activeSlug): string {
    return path.join(this.getWorkspaceDir(slug), 'AGENTS.md');
  }

  getAttachedRepoPath(): string | null {
    return this.attachedRepoPath;
  }

  async bindProject(params: {
    slug: string;
    title?: string;
    attachedRepoPath?: string | null;
  }): Promise<CreativeWorkspaceInfo> {
    const nextSlug = sanitizeSlug(params.slug);
    const repoAbs = params.attachedRepoPath ? path.resolve(params.attachedRepoPath) : null;
    const changed = nextSlug !== this.activeSlug || repoAbs !== this.attachedRepoPath;

    this.activeSlug = nextSlug;
    if (params.title?.trim()) {
      this.activeTitle = params.title.trim();
    }
    this.attachedRepoPath = repoAbs;

    if (changed) {
      this.stopWatcher();
      this.cachedSnapshot = null;
      this.loadPromise = null;
    }

    const snapshot = await this.ensureLoaded();
    await this.writeCodeWorkspaceFile();
    this.startWatcher();
    return this.buildWorkspaceInfo(snapshot);
  }

  async getWorkspaceInfo(): Promise<CreativeWorkspaceInfo> {
    const snapshot = await this.ensureLoaded();
    return this.buildWorkspaceInfo(snapshot);
  }

  async getSnapshot(): Promise<CreativeWorkspaceSnapshot> {
    return this.ensureLoaded();
  }

  private buildWorkspaceInfo(snapshot: CreativeWorkspaceSnapshot): CreativeWorkspaceInfo {
    return {
      slug: this.activeSlug,
      workspaceDir: this.getWorkspaceDir(),
      codeWorkspacePath: this.getCodeWorkspacePath(),
      agentsMdPath: this.getAgentsMdPath(),
      attachedRepoPath: this.attachedRepoPath,
      snapshot,
    };
  }

  private async writeFileAtomic(absPath: string, content: string | Uint8Array): Promise<string> {
    const normAbs = path.resolve(absPath);
    await fsp.mkdir(path.dirname(normAbs), { recursive: true });
    const buf = typeof content === 'string' ? Buffer.from(content, 'utf8') : Buffer.from(content);
    const digest = sha256OfBuffer(buf);
    this.recentWriteHashes.set(normAbs.toLowerCase(), {
      sha256: digest,
      expiresAt: Date.now() + 3000,
    });

    const tmpPath = `${normAbs}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await fsp.writeFile(tmpPath, buf);
    let renamed = false;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        await fsp.rename(tmpPath, normAbs);
        renamed = true;
        break;
      } catch (err: unknown) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if (code === 'EPERM' || code === 'EBUSY' || code === 'EACCES') {
          await new Promise((r) => setTimeout(r, 30 * (attempt + 1)));
          continue;
        }
        await fsp.unlink(tmpPath).catch(() => {});
        throw err;
      }
    }
    if (!renamed) {
      await fsp.writeFile(normAbs, buf);
      await fsp.unlink(tmpPath).catch(() => {});
    }
    return digest;
  }

  private async readTextSafe(absPath: string): Promise<string | null> {
    try {
      let buf = await fsp.readFile(absPath);
      // Windows editor save torn-read guard: retry once after 35ms if 0-byte transient truncate seen
      if (buf.byteLength === 0) {
        await new Promise((r) => setTimeout(r, 35));
        buf = await fsp.readFile(absPath);
      }
      return buf.toString('utf8');
    } catch {
      return null;
    }
  }

  private isSelfWriteEcho(absPath: string, rawContent: string): boolean {
    const key = path.resolve(absPath).toLowerCase();
    const rec = this.recentWriteHashes.get(key);
    if (!rec) return false;
    if (Date.now() > rec.expiresAt) {
      this.recentWriteHashes.delete(key);
      return false;
    }
    return sha256OfBuffer(rawContent) === rec.sha256;
  }

  private async writeCodeWorkspaceFile(): Promise<void> {
    const wsDirName = `${this.activeSlug}.creative`;
    const folders: Array<{ name: string; path: string }> = [
      {
        name: `Creative Kernel (${wsDirName})`,
        path: `./${wsDirName}`,
      },
    ];
    if (this.attachedRepoPath && fs.existsSync(this.attachedRepoPath)) {
      const relOrAbs = path.relative(this.creativeRootDir, this.attachedRepoPath).replace(/\\/g, '/');
      folders.push({
        name: `Code Repository (${this.activeSlug})`,
        path: relOrAbs || this.attachedRepoPath.replace(/\\/g, '/'),
      });
    }
    const doc = {
      folders,
      settings: {
        'files.exclude': {
          '**/.layout': false,
          '**/*.tmp': true,
        },
      },
    };
    await this.writeFileAtomic(this.getCodeWorkspacePath(), JSON.stringify(doc, null, 2) + '\n');
  }

  private async ensureSeeded(wsDir: string): Promise<void> {
    const charterPath = path.join(wsDir, 'CHARTER.md');
    if (fs.existsSync(charterPath)) return;

    await fsp.mkdir(path.join(wsDir, 'milestones', 'M1-pier-slice'), { recursive: true });
    await fsp.mkdir(path.join(wsDir, 'notes'), { recursive: true });
    await fsp.mkdir(path.join(wsDir, 'refs'), { recursive: true });
    await fsp.mkdir(path.join(wsDir, 'inbox'), { recursive: true });
    await fsp.mkdir(path.join(wsDir, 'artifacts'), { recursive: true });
    await fsp.mkdir(path.join(wsDir, '.layout'), { recursive: true });

    const charterMd = [
      '---',
      serializeCreativeFrontmatter({
        projectId: this.activeSlug,
        title: this.activeTitle,
        engine: 'vertecs',
        summary: '晨光微缩海港垂钓与码头摊位连携经营手工艺游戏',
        pillars: [
          '温暖手捏粘土与雕花浮木触感，拒绝冰冷工业后台 UI',
          '每一次抛竿、收鱼与摊位连携结算都有清晰的四拍呼吸演出',
          '白盒体积先行锁尺（1.60m 角色基准），验证无误再落精模与代码',
        ],
        nonGoals: [
          '不做复杂多层嵌套背包或数值膨胀放置挂机',
          '绝不把未定标的灵感草稿直接塞进游戏代码仓',
        ],
        craftLocks: {
          motif: '海盐雕花浮木 × 黄铜铆钉 × 暖晒帆布',
          look: 'clay_diorama',
          humanScaleM: 1.6,
          palette: ['#2B1D12', '#E07A38', '#FFF6E5', '#2A9D8F', '#1D3E53'],
          rules: [
            '所有 3D 建筑正门朝向 +Z，底面贴合 y=0，保留 UV2 曲率与腔体 AO',
            '所有 Pass-2 UI 必须显式绑定主题字体且按钮按压下沉 >= 2px，WCAG 对比度 >= 4.5:1',
          ],
        },
        repoBinding: {
          repoId: this.activeSlug,
          defaultAssetRoute: 'shared_vault',
        },
      }),
      '---',
      '',
      `# ${this.activeTitle} — 北极星产品总纲`,
      '',
      '这里定义项目的最高体验支柱、明确不做的边界，以及所有工坊和外置 Coding Agent 必须遵守的全局工艺锁。',
      '',
    ].join('\n');

    const milestoneMd = [
      '---',
      serializeCreativeFrontmatter({
        id: 'M1-pier-slice',
        title: 'M1 · 码头首块可玩经营切片',
        order: 1,
        goal: '跑通“抛竿垂钓 -> 码头鱼摊连携出货 -> 实机木艺 HUD 结算”完整手工艺闭环',
        exitCriteria: [
          '码头鱼摊精模与海岸植物通过 6 项几何/UV2 门禁并在实机完成挂点热试穿',
          '垂钓×鱼摊连携经济循环 36 步模拟零死锁、零资源枯竭',
          'Pass-2 海港木艺主题通过反后台感六红线校验',
        ],
      }),
      '---',
      '',
      '# M1 · 码头首块可玩经营切片',
      '',
    ].join('\n');

    const stallDeliverableMd = [
      '---',
      serializeCreativeFrontmatter({
        id: 'pier_fish_stall',
        title: '码头鲜鱼木棚摊位',
        kind: 'asset-3d',
        status: 'ready',
        milestone: 'M1-pier-slice',
        dependsOn: [],
        workshopId: 'orbis.clay-diorama',
        workshopInputs: {
          archetype: 'cottage_mediterranean_2f_v1',
          seed: 42,
          roofTint: '#C9643B',
        },
        repoTargets: ['assets.manifest.json'],
      }),
      '---',
      '',
      '# 码头鲜鱼木棚摊位',
      '',
      '供玩家停靠码头后就近出售渔获并触发邻接连携加成的核心建筑交付件。',
      '',
      '## 验收标准 (DoD)',
      '- [x] 白盒体积与 1.60m 角色门洞净高匹配',
      '- [ ] 通过 Diorama 工坊闭合流形与 UV2 曲率/腔体 AO 门禁',
      '- [ ] 推入实机热试穿确认遮阳篷挂点与码头木栈道衔接自然',
      '',
      '## 审阅与避坑记忆 (Decision Log)',
      '',
      '- 屋檐筒瓦采用暖陶橘色（#C9643B），避免与深海蓝水面撞色',
      '',
    ].join('\n');

    const floraDeliverableMd = [
      '---',
      serializeCreativeFrontmatter({
        id: 'coastal_olive_tree',
        title: '海风迎客橄榄树',
        kind: 'asset-3d',
        status: 'ready',
        milestone: 'M1-pier-slice',
        dependsOn: [],
        workshopId: 'orbis.stylized-flora',
        workshopInputs: {
          speciesPreset: 'abs_cloud_oak',
          canopyStyle: 'clay_cloud',
          targetHeightM: 3.6,
          seed: 108,
        },
        repoTargets: ['assets.manifest.json'],
      }),
      '---',
      '',
      '# 海风迎客橄榄树',
      '',
      '栽种于码头入口礁石旁的标志性微缩叠瓦树冠植物。',
      '',
      '## 验收标准 (DoD)',
      '- [ ] 根部接地贴合 y=0 且零悬空叶团孤岛',
      '- [ ] 面数控制在世界 LOD 预算内且末梢枝条 100% 被叶簇包裹',
      '',
    ].join('\n');

    const loopDeliverableMd = [
      '---',
      serializeCreativeFrontmatter({
        id: 'pier_combo_economy',
        title: '码头垂钓×摊位连携经济循环',
        kind: 'gameplay',
        status: 'ready',
        milestone: 'M1-pier-slice',
        dependsOn: ['pier_fish_stall'],
        workshopId: 'orbis.gameplay-sim',
        workshopInputs: {
          loopId: 'pelican_pier_combo_loop',
          steps: 36,
          comboBonusPct: 25,
          seed: 42,
        },
        repoTargets: ['src/domain/harborEconomy.ts'],
      }),
      '---',
      '',
      '# 码头垂钓×摊位连携经济循环',
      '',
      '先在沙盘跑通“体力消耗 -> 鲜鱼入库 -> 邻接摊位连携溢价 -> 木椅回体”循环，确认无死锁后再派单给 Coding Agent 落代码。',
      '',
      '## 验收标准 (DoD)',
      '- [ ] 36 步自动策略模拟零死锁、零体力饿死',
      '- [ ] 连携加成公式仅使用确定性整数算子 idiv',
      '',
    ].join('\n');

    const uiDeliverableMd = [
      '---',
      serializeCreativeFrontmatter({
        id: 'harbor_woodcraft_hud',
        title: '海港浮木黄铜 HUD 主题皮肤',
        kind: 'ui-theme',
        status: 'draft',
        milestone: 'M1-pier-slice',
        dependsOn: ['pier_combo_economy'],
        workshopId: 'orbis.game-ui-motif',
        workshopInputs: {
          themeId: 'harbor_woodcraft',
          diegeticMedium: '浮木黄铜铆钉与海盐帆布',
          fontFamilyName: 'Zpix Harbor Hand',
          pressedOffsetY: 3,
        },
        repoTargets: ['src/ui/harborTheme.ts'],
      }),
      '---',
      '',
      '# 海港浮木黄铜 HUD 主题皮肤',
      '',
      '单 World Pass-2 HUD 视觉皮肤，严禁回退系统默认无衬线办公字体。',
      '',
      '## 验收标准 (DoD)',
      '- [ ] 显式绑定主题字体且正文 WCAG 对比度 >= 4.5:1',
      '- [ ] 主操作按钮具备 >= 2px 按压物理下沉反馈',
      '',
    ].join('\n');

    const scratchNoteMd = [
      '---',
      serializeCreativeFrontmatter({
        id: 'idea_seagull_mail',
        title: '灵感：鹈鹕邮差每日带来远洋稀有鱼饵订单',
        scratchKind: 'idea',
        tags: ['M2备选', '氛围叙事'],
        colors: ['#FFF6E5', '#E07A38', '#1D3E53'],
      }),
      '---',
      '',
      '每天清晨第一缕阳光照亮灯塔时，一只背着帆布邮包的鹈鹕落在栈桥桩头上，带来 1 张限时稀有鱼种悬赏单。先记在灵感区，等 M1 核心循环跑通后再一键立项为 M2 交付件！',
      '',
    ].join('\n');

    const defaultLayout: CreativeBoardLayout = {
      version: 1,
      viewport: { panX: 32, panY: 24, zoom: 1 },
      cards: {
        charter: { x: 40, y: 40, width: 380, height: 290 },
        'scratch:idea_seagull_mail': { x: 40, y: 360, width: 380, height: 210 },
        'deliverable:pier_fish_stall': { x: 470, y: 92, width: 330, height: 270 },
        'deliverable:coastal_olive_tree': { x: 830, y: 92, width: 330, height: 270 },
        'deliverable:pier_combo_economy': { x: 470, y: 392, width: 330, height: 270 },
        'deliverable:harbor_woodcraft_hud': { x: 830, y: 392, width: 330, height: 270 },
      },
      edges: [
        { id: 'e_stall_loop', from: 'pier_fish_stall', to: 'pier_combo_economy', kind: 'depends_on' },
        { id: 'e_loop_hud', from: 'pier_combo_economy', to: 'harbor_woodcraft_hud', kind: 'depends_on' },
      ],
    };

    await this.writeFileAtomic(charterPath, charterMd);
    await this.writeFileAtomic(path.join(wsDir, 'milestones', 'M1-pier-slice', 'MILESTONE.md'), milestoneMd);
    await this.writeFileAtomic(path.join(wsDir, 'milestones', 'M1-pier-slice', 'pier_fish_stall.md'), stallDeliverableMd);
    await this.writeFileAtomic(path.join(wsDir, 'milestones', 'M1-pier-slice', 'coastal_olive_tree.md'), floraDeliverableMd);
    await this.writeFileAtomic(path.join(wsDir, 'milestones', 'M1-pier-slice', 'pier_combo_economy.md'), loopDeliverableMd);
    await this.writeFileAtomic(path.join(wsDir, 'milestones', 'M1-pier-slice', 'harbor_woodcraft_hud.md'), uiDeliverableMd);
    await this.writeFileAtomic(path.join(wsDir, 'notes', 'idea_seagull_mail.md'), scratchNoteMd);
    await this.writeFileAtomic(path.join(wsDir, '.layout', 'board.json'), JSON.stringify(defaultLayout, null, 2) + '\n');
  }

  private async ensureLoaded(): Promise<CreativeWorkspaceSnapshot> {
    if (this.cachedSnapshot) return this.cachedSnapshot;
    if (this.loadPromise) return this.loadPromise;

    this.loadPromise = (async () => {
      const wsDir = this.getWorkspaceDir();
      await this.ensureSeeded(wsDir);
      const snap = await this.scanDiskSnapshot(wsDir);
      this.cachedSnapshot = snap;
      await this.recompileAgentsMd(snap);
      return snap;
    })();

    try {
      return await this.loadPromise;
    } finally {
      this.loadPromise = null;
    }
  }

  private async scanDiskSnapshot(wsDir: string): Promise<CreativeWorkspaceSnapshot> {
    const charterRaw = (await this.readTextSafe(path.join(wsDir, 'CHARTER.md'))) ?? '';
    const charter = parseCharterMarkdown(charterRaw, this.activeSlug);

    const milestones: MilestoneDoc[] = [];
    const deliverables: DeliverableDoc[] = [];
    const milestonesRoot = path.join(wsDir, 'milestones');
    if (fs.existsSync(milestonesRoot)) {
      const mDirs = await fsp.readdir(milestonesRoot, { withFileTypes: true });
      for (const mEntry of mDirs) {
        if (!mEntry.isDirectory()) continue;
        const mId = mEntry.name;
        const mFolder = path.join(milestonesRoot, mId);
        const mFile = path.join(mFolder, 'MILESTONE.md');
        const mRaw = await this.readTextSafe(mFile);
        milestones.push(
          mRaw
            ? parseMilestoneMarkdown(mRaw, mId)
            : {
                schema: 'creative-os.milestone/v1',
                id: mId,
                title: mId,
                order: milestones.length + 1,
                goal: '',
                exitCriteria: [],
                bodyMarkdown: '',
              },
        );

        const dEntries = await fsp.readdir(mFolder, { withFileTypes: true });
        for (const dEntry of dEntries) {
          if (!dEntry.isFile() || !dEntry.name.endsWith('.md') || dEntry.name === 'MILESTONE.md') continue;
          const dAbs = path.join(mFolder, dEntry.name);
          const dRaw = await this.readTextSafe(dAbs);
          if (!dRaw) continue;
          const dId = path.basename(dEntry.name, '.md');
          deliverables.push(
            parseDeliverableMarkdown(dRaw, {
              fallbackId: dId,
              fallbackMilestone: mId,
              relFilePath: `milestones/${mId}/${dEntry.name}`,
            }),
          );
        }
      }
    }
    milestones.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    deliverables.sort((a, b) => a.id.localeCompare(b.id));

    const scratchItems: ScratchItemDoc[] = [];
    for (const folderName of ['notes', 'refs'] as const) {
      const dirAbs = path.join(wsDir, folderName);
      if (!fs.existsSync(dirAbs)) continue;
      const files = await fsp.readdir(dirAbs, { withFileTypes: true });
      for (const f of files) {
        if (!f.isFile() || !f.name.endsWith('.md')) continue;
        const raw = await this.readTextSafe(path.join(dirAbs, f.name));
        if (!raw) continue;
        scratchItems.push(
          parseScratchMarkdown(raw, {
            fallbackId: path.basename(f.name, '.md'),
            relFilePath: `${folderName}/${f.name}`,
          }),
        );
      }
    }

    const inboxTickets: InboxTicketDoc[] = [];
    const inboxDir = path.join(wsDir, 'inbox');
    if (fs.existsSync(inboxDir)) {
      const files = await fsp.readdir(inboxDir, { withFileTypes: true });
      for (const f of files) {
        if (!f.isFile() || !f.name.endsWith('.md')) continue;
        const raw = await this.readTextSafe(path.join(inboxDir, f.name));
        if (!raw) continue;
        inboxTickets.push(
          parseInboxTicketMarkdown(raw, {
            fallbackId: path.basename(f.name, '.md'),
            relFilePath: `inbox/${f.name}`,
          }),
        );
      }
    }
    inboxTickets.sort((a, b) => a.id.localeCompare(b.id));

    let layout: CreativeBoardLayout = {
      version: 1,
      viewport: { panX: 0, panY: 0, zoom: 1 },
      cards: {},
      edges: [],
    };
    const layoutRaw = await this.readTextSafe(path.join(wsDir, '.layout', 'board.json'));
    if (layoutRaw) {
      try {
        const parsed = JSON.parse(layoutRaw) as Partial<CreativeBoardLayout>;
        layout = {
          version: 1,
          viewport: parsed.viewport ?? { panX: 0, panY: 0, zoom: 1 },
          cards: parsed.cards ?? {},
          edges: Array.isArray(parsed.edges) ? parsed.edges : [],
        };
      } catch {
        // fallback to default empty layout
      }
    }

    // Auto-sync dependency edges from deliverables
    const edgeSet = new Set(layout.edges.map((e) => `${e.from}->${e.to}`));
    for (const d of deliverables) {
      for (const depId of d.dependsOn) {
        if (!edgeSet.has(`${depId}->${d.id}`)) {
          layout.edges.push({
            id: `dep_${depId}_${d.id}`,
            from: depId,
            to: d.id,
            kind: 'depends_on',
          });
          edgeSet.add(`${depId}->${d.id}`);
        }
      }
    }

    return {
      charter,
      milestones,
      deliverables,
      scratchItems,
      inboxTickets,
      layout,
    };
  }

  private async recompileAgentsMd(snapshot: CreativeWorkspaceSnapshot): Promise<string> {
    const markdown = compileAgentsPanoramaMarkdown(snapshot);
    await this.writeFileAtomic(this.getAgentsMdPath(), markdown);
    return markdown;
  }

  private async reloadAndNotify(): Promise<CreativeWorkspaceInfo> {
    const wsDir = this.getWorkspaceDir();
    const snap = await this.scanDiskSnapshot(wsDir);
    this.cachedSnapshot = snap;
    await this.recompileAgentsMd(snap);
    const info = this.buildWorkspaceInfo(snap);
    this.onChanged?.(info);

    // Wake any MCP / Agent waiters if new open inbox tickets exist
    const openTickets = snap.inboxTickets.filter((t) => t.status === 'open');
    if (openTickets.length > 0 && this.waiters.size > 0) {
      for (const w of Array.from(this.waiters)) {
        const matched = w.deliverableId
          ? openTickets.find((t) => t.deliverableId === w.deliverableId)
          : openTickets[openTickets.length - 1];
        if (matched) {
          clearTimeout(w.timer);
          this.waiters.delete(w);
          w.resolve(matched);
        }
      }
    }

    return info;
  }

  private startWatcher(): void {
    if (this.watcher) return;
    const wsDir = this.getWorkspaceDir();
    if (!fs.existsSync(wsDir)) return;
    try {
      this.watcher = fs.watch(wsDir, { recursive: true }, (_eventType, filename) => {
        if (!filename) return;
        const norm = String(filename).replace(/\\/g, '/');
        if (norm.endsWith('.tmp') || norm === 'AGENTS.md') return;

        const changedAbs = path.join(wsDir, filename);
        if (this.watchDebounceTimer) clearTimeout(this.watchDebounceTimer);
        this.watchDebounceTimer = setTimeout(() => {
          this.watchDebounceTimer = null;
          void (async () => {
            if (fs.existsSync(changedAbs) && fs.statSync(changedAbs).isFile()) {
              const raw = await this.readTextSafe(changedAbs);
              if (raw !== null && this.isSelfWriteEcho(changedAbs, raw)) {
                return;
              }
            }
            await this.reloadAndNotify().catch(() => {});
          })();
        }, 80);
      });
    } catch {
      // Recursive fs.watch unsupported on exotic filesystems; manual API writes still notify
    }
  }

  stopWatcher(): void {
    if (this.watchDebounceTimer) {
      clearTimeout(this.watchDebounceTimer);
      this.watchDebounceTimer = null;
    }
    if (this.watcher) {
      try {
        this.watcher.close();
      } catch {
        // ignore
      }
      this.watcher = null;
    }
  }

  close(): void {
    this.stopWatcher();
    for (const w of this.waiters) {
      clearTimeout(w.timer);
      w.resolve(null);
    }
    this.waiters.clear();
  }

  // -------------------------------------------------------------------------
  // Mutations (Strictly Byte-Preserving Frontmatter Patching + Atomic Rename)
  // -------------------------------------------------------------------------

  async updateCharter(req: UpdateCharterRequest): Promise<CreativeWorkspaceInfo> {
    const snap = await this.ensureLoaded();
    const charterPath = path.join(this.getWorkspaceDir(), 'CHARTER.md');
    const raw = (await this.readTextSafe(charterPath)) ?? '';

    const patch: Record<string, unknown> = {};
    if (req.title !== undefined) patch.title = req.title;
    if (req.engine !== undefined) patch.engine = req.engine;
    if (req.summary !== undefined) patch.summary = req.summary;
    if (req.pillars !== undefined) patch.pillars = req.pillars;
    if (req.nonGoals !== undefined) patch.nonGoals = req.nonGoals;
    if (req.craftLocks !== undefined) {
      patch.craftLocks = { ...snap.charter.craftLocks, ...req.craftLocks };
    }
    if (req.repoBinding !== undefined) {
      patch.repoBinding = req.repoBinding;
    }

    let updated = patchCreativeFrontmatter(raw, patch);
    if (req.bodyMarkdown !== undefined) {
      const fmOnly = updated.slice(0, updated.indexOf('---', 4) + 3);
      updated = `${fmOnly}\n\n${req.bodyMarkdown.trim()}\n`;
    }
    await this.writeFileAtomic(charterPath, updated);
    return this.reloadAndNotify();
  }

  async createScratchItem(req: CreateScratchRequest): Promise<{ item: ScratchItemDoc; info: CreativeWorkspaceInfo }> {
    const snap = await this.ensureLoaded();
    const id = sanitizeId(req.id ?? req.title, req.scratchKind);
    const folder = req.scratchKind === 'reference' || req.scratchKind === 'palette' ? 'refs' : 'notes';
    const relFilePath = `${folder}/${id}.md`;
    const absPath = path.join(this.getWorkspaceDir(), relFilePath);

    const md = [
      '---',
      serializeCreativeFrontmatter({
        id,
        title: req.title.trim(),
        scratchKind: req.scratchKind,
        tags: req.tags ?? [],
        ...(req.colors ? { colors: req.colors } : {}),
        ...(req.mediaRelPath ? { mediaRelPath: req.mediaRelPath } : {}),
      }),
      '---',
      '',
      (req.bodyMarkdown ?? '').trim() || req.title.trim(),
      '',
    ].join('\n');

    await this.writeFileAtomic(absPath, md);

    const nextCards = {
      ...snap.layout.cards,
      [`scratch:${id}`]: {
        x: req.x ?? 40,
        y: req.y ?? 360 + snap.scratchItems.length * 230,
        width: 380,
        height: 200,
      },
    };
    await this.saveLayoutInternal({ ...snap.layout, cards: nextCards });

    const info = await this.reloadAndNotify();
    const item = info.snapshot.scratchItems.find((s) => s.id === id)!;
    return { item, info };
  }

  async deleteScratchItem(scratchId: string): Promise<CreativeWorkspaceInfo> {
    const snap = await this.ensureLoaded();
    const target = snap.scratchItems.find((s) => s.id === scratchId);
    if (target) {
      await fsp.rm(path.join(this.getWorkspaceDir(), target.relFilePath), { force: true });
    }
    return this.reloadAndNotify();
  }

  async createMilestone(req: CreateMilestoneRequest): Promise<CreativeWorkspaceInfo> {
    const snap = await this.ensureLoaded();
    const id = req.id.trim().replace(/[^A-Za-z0-9_-]+/g, '-');
    const absPath = path.join(this.getWorkspaceDir(), 'milestones', id, 'MILESTONE.md');
    const md = [
      '---',
      serializeCreativeFrontmatter({
        id,
        title: req.title.trim(),
        order: req.order ?? snap.milestones.length + 1,
        goal: req.goal ?? '',
        exitCriteria: req.exitCriteria ?? [],
      }),
      '---',
      '',
      `# ${req.title.trim()}`,
      '',
    ].join('\n');
    await this.writeFileAtomic(absPath, md);
    return this.reloadAndNotify();
  }

  async createDeliverable(
    req: CreateDeliverableRequest,
  ): Promise<{ deliverable: DeliverableDoc; info: CreativeWorkspaceInfo }> {
    const snap = await this.ensureLoaded();
    const milestoneId = req.milestone.trim() || snap.milestones[0]?.id || 'M1-core';
    if (!snap.milestones.some((m) => m.id === milestoneId)) {
      await this.createMilestone({ id: milestoneId, title: milestoneId });
    }

    const id = sanitizeId(req.id ?? req.title, 'deliv');
    const relFilePath = `milestones/${milestoneId}/${id}.md`;
    const absPath = path.join(this.getWorkspaceDir(), relFilePath);

    const dodLines =
      req.dodItems && req.dodItems.length > 0
        ? req.dodItems.map((t) => `- [ ] ${t}`)
        : ['- [ ] 满足北极星总纲风格与体积约束', '- [ ] 实机试穿无视觉/交互违和'];

    const body =
      req.bodyMarkdown?.trim() ||
      [`# ${req.title.trim()}`, '', '## 验收标准 (DoD)', ...dodLines, ''].join('\n');

    const md = [
      '---',
      serializeCreativeFrontmatter({
        id,
        title: req.title.trim(),
        kind: req.kind,
        status: req.status ?? 'draft',
        milestone: milestoneId,
        dependsOn: req.dependsOn ?? [],
        ...(req.workshopId ? { workshopId: req.workshopId } : {}),
        ...(req.workshopInputs ? { workshopInputs: req.workshopInputs } : {}),
        repoTargets: req.repoTargets ?? [],
      }),
      '---',
      '',
      body,
      '',
    ].join('\n');

    await this.writeFileAtomic(absPath, md);

    const mDelivs = snap.deliverables.filter((d) => d.milestone === milestoneId);
    const col = mDelivs.length % 2;
    const row = Math.floor(mDelivs.length / 2);
    const nextCards = {
      ...snap.layout.cards,
      [`deliverable:${id}`]: {
        x: req.x ?? 470 + col * 360,
        y: req.y ?? 92 + row * 300,
        width: 330,
        height: 270,
      },
    };
    await this.saveLayoutInternal({ ...snap.layout, cards: nextCards });

    const info = await this.reloadAndNotify();
    const deliverable = info.snapshot.deliverables.find((d) => d.id === id)!;
    return { deliverable, info };
  }

  async promoteScratchToDeliverable(
    req: PromoteScratchRequest,
  ): Promise<{ deliverable: DeliverableDoc; info: CreativeWorkspaceInfo }> {
    const snap = await this.ensureLoaded();
    const scratch = snap.scratchItems.find((s) => s.id === req.scratchId);
    if (!scratch) {
      throw Object.assign(new Error(`Scratch item "${req.scratchId}" not found`), { statusCode: 404 });
    }

    const defaultWorkshopByKind: Partial<Record<CreativeDeliverableKind, string>> = {
      'asset-3d': 'orbis.clay-diorama',
      'ui-theme': 'orbis.game-ui-motif',
      gameplay: 'orbis.gameplay-sim',
      level: 'orbis.level-craft',
      character: 'orbis.cast-wardrobe',
    };

    const created = await this.createDeliverable({
      id: req.deliverableId ?? scratch.id.replace(/^idea_/, ''),
      title: req.title ?? scratch.title.replace(/^灵感[:：]\s*/, ''),
      milestone: req.milestone,
      kind: req.kind,
      status: 'draft',
      workshopId: req.workshopId ?? defaultWorkshopByKind[req.kind],
      repoTargets: req.repoTargets ?? [],
      dodItems: req.dodItems,
      bodyMarkdown: [
        `# ${req.title ?? scratch.title}`,
        '',
        `> 由自由灵感便签 \`${scratch.id}\` 立项转化`,
        '',
        scratch.bodyMarkdown.trim(),
        '',
        '## 验收标准 (DoD)',
        ...(req.dodItems && req.dodItems.length > 0
          ? req.dodItems.map((d) => `- [ ] ${d}`)
          : ['- [ ] 明确规格并锁定验收指标后推进至“可制作”']),
        '',
      ].join('\n'),
    });

    // Mark scratch card with `promotedToDeliverableId` (preserving its Markdown body byte-for-byte!)
    const scratchAbs = path.join(this.getWorkspaceDir(), scratch.relFilePath);
    const rawScratch = (await this.readTextSafe(scratchAbs)) ?? '';
    const patchedScratch = patchCreativeFrontmatter(rawScratch, {
      promotedToDeliverableId: created.deliverable.id,
    });
    await this.writeFileAtomic(scratchAbs, patchedScratch);

    const info = await this.reloadAndNotify();
    return {
      deliverable: info.snapshot.deliverables.find((d) => d.id === created.deliverable.id)!,
      info,
    };
  }

  async updateDeliverable(
    deliverableId: string,
    req: UpdateDeliverableRequest,
  ): Promise<{ deliverable: DeliverableDoc; info: CreativeWorkspaceInfo }> {
    const snap = await this.ensureLoaded();
    const existing = snap.deliverables.find((d) => d.id === deliverableId);
    if (!existing) {
      throw Object.assign(new Error(`Deliverable "${deliverableId}" not found`), { statusCode: 404 });
    }

    let targetRelPath = existing.relFilePath;
    const oldAbsPath = path.join(this.getWorkspaceDir(), existing.relFilePath);
    let raw = (await this.readTextSafe(oldAbsPath)) ?? '';

    const fmPatch: Record<string, unknown> = {};
    if (req.title !== undefined) fmPatch.title = req.title;
    if (req.kind !== undefined) fmPatch.kind = req.kind;
    if (req.status !== undefined) fmPatch.status = req.status;
    if (req.dependsOn !== undefined) fmPatch.dependsOn = req.dependsOn;
    if (req.workshopId !== undefined) fmPatch.workshopId = req.workshopId || undefined;
    if (req.workshopInputs !== undefined) fmPatch.workshopInputs = req.workshopInputs;
    if (req.repoTargets !== undefined) fmPatch.repoTargets = req.repoTargets;
    if (req.adoptedCandidateId !== undefined) {
      fmPatch.adoptedCandidateId = req.adoptedCandidateId;
      const cand = existing.candidates.find((c) => c.id === req.adoptedCandidateId);
      if (cand) {
        fmPatch.adoptedArtifact = cand.relPath;
      }
    }

    if (req.milestone !== undefined && req.milestone !== existing.milestone) {
      fmPatch.milestone = req.milestone;
      targetRelPath = `milestones/${req.milestone}/${path.basename(existing.relFilePath)}`;
    }

    raw = patchCreativeFrontmatter(raw, fmPatch);

    // ONLY modify body if `req.bodyMarkdown` was explicitly submitted by the Spec Markdown editor;
    // normal UI status/drag/candidate actions NEVER pass `bodyMarkdown`, preserving AI/human prose byte-for-byte!
    if (req.bodyMarkdown !== undefined) {
      const closeIdx = raw.indexOf('---', 4);
      const lineBreakAfterClose = raw.indexOf('\n', closeIdx);
      const fmHeader = raw.slice(0, lineBreakAfterClose + 1);
      raw = `${fmHeader}${req.bodyMarkdown}`;
    }

    const newAbsPath = path.join(this.getWorkspaceDir(), targetRelPath);
    await this.writeFileAtomic(newAbsPath, raw);
    if (newAbsPath !== oldAbsPath) {
      await fsp.rm(oldAbsPath, { force: true });
    }

    const info = await this.reloadAndNotify();
    return {
      deliverable: info.snapshot.deliverables.find((d) => d.id === deliverableId)!,
      info,
    };
  }

  async toggleDeliverableDod(
    deliverableId: string,
    index: number,
    done: boolean,
  ): Promise<{ deliverable: DeliverableDoc; info: CreativeWorkspaceInfo }> {
    const snap = await this.ensureLoaded();
    const existing = snap.deliverables.find((d) => d.id === deliverableId);
    if (!existing) {
      throw Object.assign(new Error(`Deliverable "${deliverableId}" not found`), { statusCode: 404 });
    }
    const absPath = path.join(this.getWorkspaceDir(), existing.relFilePath);
    const raw = (await this.readTextSafe(absPath)) ?? '';
    const updated = toggleCreativeDodItem(raw, index, done);
    await this.writeFileAtomic(absPath, updated);
    const info = await this.reloadAndNotify();
    return {
      deliverable: info.snapshot.deliverables.find((d) => d.id === deliverableId)!,
      info,
    };
  }

  async buildWorkOrder(deliverableId: string, markInProgress = false): Promise<ScopedWorkOrder> {
    let snap = await this.ensureLoaded();
    const existing = snap.deliverables.find((d) => d.id === deliverableId);
    if (!existing) {
      throw Object.assign(new Error(`Deliverable "${deliverableId}" not found`), { statusCode: 404 });
    }
    // `buildScopedWorkOrder` throws if status === 'draft'
    const order = buildScopedWorkOrder(snap, deliverableId);
    if (markInProgress && existing.status === 'ready') {
      const updated = await this.updateDeliverable(deliverableId, { status: 'in_progress' });
      snap = updated.info.snapshot;
      return buildScopedWorkOrder(snap, deliverableId);
    }
    return order;
  }

  async attachCandidateArtifact(params: {
    deliverableId: string;
    label?: string;
    ext: string;
    bytes: Uint8Array;
    workshopId?: string;
    qaPassed: boolean;
    qaSummary: string;
  }): Promise<{ candidate: DeliverableCandidate; deliverable: DeliverableDoc; info: CreativeWorkspaceInfo }> {
    const snap = await this.ensureLoaded();
    const existing = snap.deliverables.find((d) => d.id === params.deliverableId);
    if (!existing) {
      throw Object.assign(new Error(`Deliverable "${params.deliverableId}" not found`), { statusCode: 404 });
    }

    const versionNum = existing.candidates.length + 1;
    const candId = `v${versionNum}`;
    const cleanExt = params.ext.replace(/^\.+/, '') || 'bin';
    const relPath = `artifacts/${existing.id}/${candId}.${cleanExt}`;
    const absArtifact = path.join(this.getWorkspaceDir(), relPath);
    const sha256 = await this.writeFileAtomic(absArtifact, params.bytes);

    const candidate: DeliverableCandidate = {
      id: candId,
      label: params.label ?? `${candId} (${params.qaPassed ? 'QA 通过' : '待修'})`,
      relPath,
      sha256,
      workshopId: params.workshopId,
      qaPassed: params.qaPassed,
      qaSummary: params.qaSummary,
      createdAt: new Date().toISOString(),
    };

    const nextCandidates = [...existing.candidates, candidate];
    const nextStatus =
      params.qaPassed && (existing.status === 'ready' || existing.status === 'in_progress' || existing.status === 'draft')
        ? 'in_review'
        : existing.status;

    const delivAbs = path.join(this.getWorkspaceDir(), existing.relFilePath);
    const raw = (await this.readTextSafe(delivAbs)) ?? '';
    const patched = patchCreativeFrontmatter(raw, {
      candidates: nextCandidates,
      adoptedCandidateId: candidate.id,
      adoptedArtifact: candidate.relPath,
      status: nextStatus,
    });
    await this.writeFileAtomic(delivAbs, patched);

    const info = await this.reloadAndNotify();
    return {
      candidate,
      deliverable: info.snapshot.deliverables.find((d) => d.id === existing.id)!,
      info,
    };
  }

  async rejectDeliverable(
    deliverableId: string,
    req: RejectDeliverableRequest,
  ): Promise<{ deliverable: DeliverableDoc; ticket?: InboxTicketDoc; info: CreativeWorkspaceInfo }> {
    const snap = await this.ensureLoaded();
    const existing = snap.deliverables.find((d) => d.id === deliverableId);
    if (!existing) {
      throw Object.assign(new Error(`Deliverable "${deliverableId}" not found`), { statusCode: 404 });
    }

    const dateTag = new Date().toISOString().slice(0, 10);
    const delivAbs = path.join(this.getWorkspaceDir(), existing.relFilePath);
    const raw = (await this.readTextSafe(delivAbs)) ?? '';
    const withStatus = patchCreativeFrontmatter(raw, {
      status: req.nextStatus ?? 'in_progress',
    });
    const withDecision = appendCreativeDecisionLog(withStatus, `${dateTag}: ${req.reason.trim()}`);
    await this.writeFileAtomic(delivAbs, withDecision);

    let ticket: InboxTicketDoc | undefined;
    if (req.createInboxTicket !== false) {
      const createdTicket = await this.createInboxTicket({
        sourceDomain: 'canvas_node',
        deliverableId: existing.id,
        targetLabel: req.targetLabel ?? existing.title,
        repoTargets: existing.repoTargets,
        userNote: req.reason.trim(),
        screenshotDataUrl: req.screenshotDataUrl,
      });
      ticket = createdTicket.ticket;
    }

    const info = await this.reloadAndNotify();
    return {
      deliverable: info.snapshot.deliverables.find((d) => d.id === deliverableId)!,
      ticket,
      info,
    };
  }

  async signOffAndPublishDeliverable(deliverableId: string): Promise<{
    result: SignOffDeliverableResult;
    deliverable: DeliverableDoc;
    info: CreativeWorkspaceInfo;
  }> {
    const snap = await this.ensureLoaded();
    const existing = snap.deliverables.find((d) => d.id === deliverableId);
    if (!existing) {
      throw Object.assign(new Error(`Deliverable "${deliverableId}" not found`), { statusCode: 404 });
    }

    let publishedRepoPath: string | undefined = existing.publishedRepoPath;
    let routeUsed: SignOffDeliverableResult['routeUsed'] = 'creative_only';

    if (existing.adoptedArtifact && this.attachedRepoPath && fs.existsSync(this.attachedRepoPath)) {
      const srcAbs = path.join(this.getWorkspaceDir(), existing.adoptedArtifact);
      if (fs.existsSync(srcAbs)) {
        const ext = path.extname(srcAbs) || '.bin';
        const defaultRoute = snap.charter.repoBinding?.defaultAssetRoute ?? 'shared_vault';
        const siblingSharedVault = path.resolve(this.attachedRepoPath, '../../game-assets/shared');

        if (defaultRoute === 'shared_vault' && ext === '.glb' && fs.existsSync(siblingSharedVault)) {
          const sharedRel = `creative-craft/${this.activeSlug}/${existing.id}${ext}`;
          const dstAbs = path.join(siblingSharedVault, sharedRel);
          await fsp.mkdir(path.dirname(dstAbs), { recursive: true });
          await fsp.copyFile(srcAbs, dstAbs);

          // Automatically register in `<attachedRepoPath>/assets.manifest.json` if present
          const manifestAbs = path.join(this.attachedRepoPath, 'assets.manifest.json');
          if (fs.existsSync(manifestAbs)) {
            try {
              const mJson = JSON.parse(await fsp.readFile(manifestAbs, 'utf8')) as { shared?: string[] };
              const sharedList = Array.isArray(mJson.shared) ? mJson.shared : [];
              if (!sharedList.includes(sharedRel)) {
                sharedList.push(sharedRel);
                mJson.shared = sharedList;
                await fsp.writeFile(manifestAbs, JSON.stringify(mJson, null, 2) + '\n', 'utf8');
              }
            } catch {
              // ignore non-standard manifest format
            }
          }
          publishedRepoPath = `game-assets/shared/${sharedRel}`;
          routeUsed = 'shared_vault';
        } else {
          const explicitTarget = existing.repoTargets.find((t) => t.endsWith(ext));
          const localRel = explicitTarget ?? `public/assets/creative/${existing.id}${ext}`;
          const dstAbs = path.resolve(this.attachedRepoPath, localRel);
          if (dstAbs.startsWith(path.resolve(this.attachedRepoPath))) {
            await fsp.mkdir(path.dirname(dstAbs), { recursive: true });
            await fsp.copyFile(srcAbs, dstAbs);
            publishedRepoPath = localRel.replace(/\\/g, '/');
            routeUsed = 'game_local';
          }
        }
      }
    }

    const delivAbs = path.join(this.getWorkspaceDir(), existing.relFilePath);
    const raw = (await this.readTextSafe(delivAbs)) ?? '';
    const patched = patchCreativeFrontmatter(raw, {
      status: 'accepted',
      ...(publishedRepoPath ? { publishedRepoPath } : {}),
    });
    await this.writeFileAtomic(delivAbs, patched);

    const info = await this.reloadAndNotify();
    return {
      result: {
        deliverableId,
        status: 'accepted',
        publishedRepoPath,
        routeUsed,
      },
      deliverable: info.snapshot.deliverables.find((d) => d.id === deliverableId)!,
      info,
    };
  }

  async createInboxTicket(input: {
    sourceDomain: InboxTicketDoc['sourceDomain'];
    deliverableId?: string;
    targetLabel: string;
    targetUri?: string;
    repoTargets?: string[];
    pickedPayload?: Record<string, unknown>;
    userNote: string;
    screenshotDataUrl?: string;
  }): Promise<{ ticket: InboxTicketDoc; info: CreativeWorkspaceInfo }> {
    const snap = await this.ensureLoaded();
    const nums = snap.inboxTickets
      .map((t) => /^AT-(\d+)$/i.exec(t.id))
      .filter((m): m is RegExpExecArray => Boolean(m))
      .map((m) => Number(m[1]));
    const nextNum = (nums.length > 0 ? Math.max(...nums) : 0) + 1;
    const ticketId = `AT-${String(nextNum).padStart(3, '0')}`;

    let screenshotRelPath: string | undefined;
    if (input.screenshotDataUrl?.startsWith('data:image/png;base64,')) {
      const b64 = input.screenshotDataUrl.slice('data:image/png;base64,'.length);
      screenshotRelPath = `artifacts/inbox/${ticketId}.png`;
      await this.writeFileAtomic(
        path.join(this.getWorkspaceDir(), screenshotRelPath),
        Buffer.from(b64, 'base64'),
      );
    }

    const md = serializeInboxTicketMarkdown({
      id: ticketId,
      status: 'open',
      sourceDomain: input.sourceDomain,
      deliverableId: input.deliverableId,
      targetLabel: input.targetLabel,
      targetUri: input.targetUri,
      screenshotRelPath,
      repoTargets: input.repoTargets ?? [],
      pickedPayload: input.pickedPayload,
      userNote: input.userNote,
      createdAt: new Date().toISOString(),
    });

    await this.writeFileAtomic(path.join(this.getWorkspaceDir(), 'inbox', `${ticketId}.md`), md);
    const info = await this.reloadAndNotify();
    const ticket = info.snapshot.inboxTickets.find((t) => t.id === ticketId)!;
    return { ticket, info };
  }

  async resolveInboxTicket(params: {
    ticketId: string;
    summary: string;
    markDeliverableInReview?: boolean;
  }): Promise<{ ticket: InboxTicketDoc; info: CreativeWorkspaceInfo }> {
    const snap = await this.ensureLoaded();
    const existing = snap.inboxTickets.find((t) => t.id === params.ticketId);
    if (!existing) {
      throw Object.assign(new Error(`Inbox ticket "${params.ticketId}" not found`), { statusCode: 404 });
    }

    const abs = path.join(this.getWorkspaceDir(), existing.relFilePath);
    const raw = (await this.readTextSafe(abs)) ?? '';
    const patched = patchCreativeFrontmatter(raw, {
      status: 'resolved',
      resolutionSummary: params.summary.trim(),
      resolvedAt: new Date().toISOString(),
    });
    await this.writeFileAtomic(abs, patched);

    if (params.markDeliverableInReview && existing.deliverableId) {
      const deliv = snap.deliverables.find((d) => d.id === existing.deliverableId);
      if (deliv && deliv.status !== 'accepted') {
        await this.updateDeliverable(deliv.id, { status: 'in_review' });
      }
    }

    const info = await this.reloadAndNotify();
    return {
      ticket: info.snapshot.inboxTickets.find((t) => t.id === params.ticketId)!,
      info,
    };
  }

  async awaitOpenTicket(timeoutMs = 15000, deliverableId?: string): Promise<InboxTicketDoc | null> {
    const snap = await this.ensureLoaded();
    const existingOpen = snap.inboxTickets.find(
      (t) => t.status === 'open' && (!deliverableId || t.deliverableId === deliverableId),
    );
    if (existingOpen || timeoutMs <= 0) {
      return existingOpen ?? null;
    }

    return new Promise<InboxTicketDoc | null>((resolve) => {
      const waiter: PendingTicketWaiter = {
        deliverableId,
        resolve,
        timer: setTimeout(() => {
          this.waiters.delete(waiter);
          resolve(null);
        }, Math.min(30000, timeoutMs)),
      };
      this.waiters.add(waiter);
    });
  }

  private async saveLayoutInternal(layout: CreativeBoardLayout): Promise<void> {
    const layoutPath = path.join(this.getWorkspaceDir(), '.layout', 'board.json');
    await this.writeFileAtomic(layoutPath, JSON.stringify(layout, null, 2) + '\n');
  }

  async updateBoardLayout(req: UpdateCreativeBoardLayoutRequest): Promise<CreativeWorkspaceInfo> {
    const snap = await this.ensureLoaded();
    const next: CreativeBoardLayout = {
      version: 1,
      viewport: req.viewport ?? snap.layout.viewport,
      cards: req.cards ? { ...snap.layout.cards, ...req.cards } : snap.layout.cards,
      edges: req.edges ?? snap.layout.edges,
    };
    await this.saveLayoutInternal(next);
    return this.reloadAndNotify();
  }

  resolveSafeArtifactPath(relPath: string): string | null {
    const clean = relPath.replace(/\\/g, '/').replace(/^\/+/, '').replace(/^artifacts\//, '');
    if (!clean || clean.includes('..')) return null;
    const artifactsRoot = path.resolve(this.getWorkspaceDir(), 'artifacts');
    const targetAbs = path.resolve(artifactsRoot, clean);
    const rel = path.relative(artifactsRoot, targetAbs);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
    if (!fs.existsSync(targetAbs) || !fs.statSync(targetAbs).isFile()) return null;
    return targetAbs;
  }
}
