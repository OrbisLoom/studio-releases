import fsp from 'node:fs/promises';
import path from 'node:path';
import {
  CREATIVE_CORE_MCP_TOOLS,
  WORKBENCH_MENTION_MCP_TOOLS,
  type CanvasMutationEnvelope,
  type DerivedWorldContext,
  type MediaKind,
  type OrbisImageRequest,
  type OrbisVideoRequest,
  type RepoLensHealth,
  type StudioBridgeRpcRequest,
  type StudioBridgeRpcResponse,
} from '@orbisloom/studio-protocol';
import type { AssetService } from '../assets/assetService.js';
import type { CanvasWorkspaceService } from '../canvas/canvasWorkspaceService.js';
import type { CollabService } from '../collab/collabService.js';
import type { ContextIndexer } from '../context/contextIndexer.js';
import type { CreativeFilesystemService } from '../creative/creativeFilesystemService.js';
import type { DevtoolsBridge } from '../devtools/devtoolsBridge.js';
import type { DomainAtlasService } from '../domains/domainAtlasService.js';
import type { PersonalHubService } from '../hub/hubService.js';
import type { MentionInboxService } from '../inspect/mentionInboxService.js';
import type { LevelCraftService, LevelScatterPresetId } from '../level/levelCraftService.js';
import type { MediaGatewayService } from '../media/mediaProvider.js';
import type { ProcessService } from '../process/processService.js';
import type { NodeFsStorage } from '../storage/nodeFsStorage.js';
import type { VersionService } from '../version/versionService.js';
import type { PipelineRunner } from '../workflow/pipelineRunner.js';
import type { WorkshopHubService } from '../workshops/workshopHubService.js';

export interface JsonRpcRequest {
  jsonrpc?: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string };
}

export const STUDIO_MCP_TOOLS = [
  {
    name: 'studio_context',
    description:
      'Returns the zero-maintenance, auto-derived one-glance WORLD_CONTEXT briefing (scene entities, assets, script systems, relationships, gaps, and lockedPaths). Call this FIRST to understand the entire game in <600 tokens.',
    inputSchema: {
      type: 'object',
      properties: {
        includeGraph: {
          type: 'boolean',
          description: 'If true, also include full structured nodes/edges JSON alongside the compact Markdown brief.',
        },
      },
    },
  },
  {
    name: 'studio_status',
    description:
      'Returns active OrbisLoom Studio project info, viewport connection status, local MCP endpoint, and registered media providers.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'studio_inspect',
    description:
      'Inspects the live 3D World (entities, style, camera, lockedPaths, FPS) or falls back to headless project files.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'studio_list_commands',
    description:
      'Dynamically lists all CommandBus operations currently registered in the live OrbisLoom Studio viewport with JSON Schemas.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'studio_exec',
    description:
      'Dispatches one or more CommandBus commands (`world.*`, `code.*`, `studio.*`) live into the open OrbisLoom Studio 3D viewport.',
    inputSchema: {
      type: 'object',
      required: ['commands'],
      properties: {
        commands: {
          type: 'array',
          items: {
            type: 'object',
            required: ['op'],
            properties: {
              op: { type: 'string' },
              args: { type: 'object' },
            },
          },
        },
        actorId: {
          type: 'string',
          description: 'Optional collaborator actorId (e.g. agent:agy-art) for per-actor Undo & lease attribution.',
        },
        txId: {
          type: 'string',
          description: 'Optional transaction/turn ID to group commands for atomic per-turn rollback.',
        },
      },
    },
  },
  {
    name: 'studio_snapshot',
    description:
      'Captures a PNG screenshot directly from the live 3D viewport, saves it to the active project CAS + optional file path, and returns blobRef.',
    inputSchema: {
      type: 'object',
      properties: {
        outPath: {
          type: 'string',
          description: 'Optional relative path inside the active project (e.g. snapshots/view.png).',
        },
      },
    },
  },
  {
    name: 'studio_list_files',
    description: 'Lists files inside the active local OrbisLoom Studio project directory.',
    inputSchema: {
      type: 'object',
      properties: {
        prefix: { type: 'string', description: 'Optional relative path prefix filter.' },
      },
    },
  },
  {
    name: 'studio_read_file',
    description: 'Reads a UTF-8 text file (scene JSON, script TS/TSX, blueprint, manifest) from the active project.',
    inputSchema: {
      type: 'object',
      required: ['path'],
      properties: { path: { type: 'string' } },
    },
  },
  {
    name: 'studio_write_file',
    description:
      'Writes a UTF-8 text file into the active project (triggers Vertecs validateSwap() + live slot hot-reload for scripts/plugins/*.ts). Refuses lockedPaths, leased files, or mismatched expectedRev.',
    inputSchema: {
      type: 'object',
      required: ['path', 'content'],
      properties: {
        path: { type: 'string' },
        content: { type: 'string' },
        actorId: { type: 'string', description: 'Optional collaborator actorId for lease & attribution checks.' },
        expectedRev: { type: 'integer', description: 'Optional optimistic concurrency revision from studio_read_file.' },
      },
    },
  },
  // ── Multi-Agent / Multi-User Collaboration Tools ──
  {
    name: 'collab_status',
    description:
      'Returns active collaborators (humans & parallel AI agents), active TTL soft leases, room info, and hot-swappable plugin slots + A/B audition proposals.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'collab_claim',
    description:
      'Acquires or renews a TTL soft lease on a target resource path (e.g. "file:scripts/plugins/gameplay.fishing.ts", "entities.hut.Transform", "slot:gameplay.fishing") to prevent concurrent overwrites.',
    inputSchema: {
      type: 'object',
      required: ['targetPath'],
      properties: {
        targetPath: { type: 'string' },
        actorId: { type: 'string' },
        displayName: { type: 'string' },
        ttlMs: { type: 'integer', description: 'Lease TTL in ms (default 90000).' },
      },
    },
  },
  {
    name: 'collab_release',
    description: 'Releases one leased targetPath (or all leases held by actorId if targetPath is omitted).',
    inputSchema: {
      type: 'object',
      properties: {
        targetPath: { type: 'string' },
        actorId: { type: 'string' },
      },
    },
  },
  {
    name: 'collab_propose_slot',
    description:
      'Compiles and validates an A/B playable proposal for a Vertecs plugin slot (without overwriting disk yet) so the creator can 0ms hot-swap audition competing variants in Play Mode.',
    inputSchema: {
      type: 'object',
      required: ['slot', 'label', 'source'],
      properties: {
        slot: { type: 'string', description: 'Target capability slot, e.g. gameplay.fishing' },
        label: { type: 'string', description: 'Short variant label, e.g. "Casual Auto-Reel" or "Hardcore Tension"' },
        source: { type: 'string', description: 'Full TypeScript plugin source code' },
        actorId: { type: 'string' },
        authorName: { type: 'string' },
      },
    },
  },
  // ── Platform-Agnostic OrbisLoom Media Gateway Tools (never coupled to a single vendor) ──
  {
    name: 'media_list_providers',
    description:
      'Lists all configured OrbisLoom media generation providers (e.g. lovart, future openai/fal/comfyui), connection status, and remaining credits.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'media_list_models',
    description: 'Lists available image/video/audio models from the active (or specified) media provider.',
    inputSchema: {
      type: 'object',
      properties: {
        provider: { type: 'string', description: 'Optional provider id (defaults to active default provider).' },
        kind: { type: 'string', description: 'Optional filter: image | video | audio | image-modify | video-modify' },
      },
    },
  },
  {
    name: 'media_describe_model',
    description:
      'Inspects a model’s live parameter schema: returns both supported OrbisLoom canonical parameters and model-specific native extra fields.',
    inputSchema: {
      type: 'object',
      required: ['model'],
      properties: {
        model: { type: 'string' },
        provider: { type: 'string' },
      },
    },
  },
  {
    name: 'media_generate_image',
    description:
      'Platform-agnostic OrbisLoom image generation. Accepts unified canonical parameters (auto-mapped to the target provider/model schema) plus optional model-specific extras, and automatically saves results into the active project local CAS.',
    inputSchema: {
      type: 'object',
      required: ['prompt'],
      properties: {
        provider: { type: 'string', description: 'Optional provider id (defaults to default provider).' },
        model: { type: 'string', description: 'Optional model id (defaults to provider default image model).' },
        prompt: { type: 'string' },
        negativePrompt: { type: 'string' },
        aspectRatio: { type: 'string', description: 'e.g. 1:1, 16:9, 4:3, 3:2, 9:16, auto' },
        resolution: { type: 'string', description: 'e.g. 1K, 2K, 4K' },
        quality: { type: 'string', description: 'e.g. low, medium, high, auto' },
        background: { type: 'string', enum: ['auto', 'opaque', 'transparent'] },
        outputFormat: { type: 'string', enum: ['png', 'webp', 'jpg', 'jpeg', 'svg'] },
        count: { type: 'integer', minimum: 1, maximum: 4 },
        seed: { type: 'integer' },
        referenceStrength: { description: 'low | medium | high or 0..1 float' },
        references: {
          type: 'array',
          items: { type: 'string' },
          description: 'Local blob:sha256:... refs (e.g. from studio_snapshot) or HTTPS image URLs.',
        },
        mask: { type: 'string', description: 'Optional local blob:sha256:... or URL inpainting mask.' },
        extras: {
          type: 'object',
          description: 'Optional model-specific native params from media_describe_model.',
        },
        saveName: { type: 'string' },
      },
    },
  },
  {
    name: 'media_generate_video',
    description:
      'Platform-agnostic OrbisLoom video generation. Accepts unified canonical parameters plus optional model-specific extras, and auto-saves outputs into local CAS.',
    inputSchema: {
      type: 'object',
      properties: {
        provider: { type: 'string' },
        model: { type: 'string' },
        prompt: { type: 'string' },
        negativePrompt: { type: 'string' },
        aspectRatio: { type: 'string' },
        resolution: { type: 'string' },
        durationSec: { type: 'number' },
        withAudio: { type: 'boolean' },
        firstFrame: { type: 'string', description: 'Local blob:sha256:... or HTTPS URL.' },
        lastFrame: { type: 'string' },
        references: { type: 'array', items: { type: 'string' } },
        refVideo: { type: 'string' },
        seed: { type: 'integer' },
        extras: { type: 'object' },
        saveName: { type: 'string' },
      },
    },
  },
  {
    name: 'media_job_status',
    description: 'Checks status, applied/ignored canonical parameter report, and locally saved CAS assets of a media generation job.',
    inputSchema: {
      type: 'object',
      required: ['jobId'],
      properties: { jobId: { type: 'string' } },
    },
  },
  // ── Asset Full Lifecycle (Defaults-Table Normalized, Version Stack, Fork, Guarded Delete, Safe GC) ──
  {
    name: 'asset_list',
    description: 'Lists project assets normalized against canonical defaults with real-time usedBy references, version stack, and lock status.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string' },
        tag: { type: 'string' },
        groupId: { type: 'string' },
        activeOnly: { type: 'boolean' },
      },
    },
  },
  {
    name: 'asset_import',
    description: 'Imports a local file or base64 payload into immutable project CAS with automatic version stacking.',
    inputSchema: {
      type: 'object',
      required: ['name'],
      properties: {
        name: { type: 'string' },
        kind: { type: 'string' },
        filePath: { type: 'string' },
        dataBase64: { type: 'string' },
        mimeType: { type: 'string' },
        groupId: { type: 'string' },
        variantKey: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
      },
    },
  },
  {
    name: 'asset_update',
    description: 'Updates asset name, tags, variantKey, or locked state.',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
        locked: { type: 'boolean' },
        variantKey: { type: 'string' },
      },
    },
  },
  {
    name: 'asset_activate_version',
    description: 'Switches active version within an asset version stack (groupId + variantKey) and updates unlocked scene consumers.',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: { id: { type: 'string' } },
    },
  },
  {
    name: 'asset_fork',
    description: 'Forks an asset into an independent groupId so edits never affect other entities sharing the original asset.',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: { id: { type: 'string' }, newName: { type: 'string' } },
    },
  },
  {
    name: 'asset_delete',
    description: 'Safely deletes an asset. Refuses deletion if locked or still referenced by scene/forge/cast (returns exact usedBy list).',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: { id: { type: 'string' }, force: { type: 'boolean' } },
    },
  },
  {
    name: 'asset_gc',
    description: 'Scans or removes unreferenced CAS blobs while strictly preserving blobs reachable from Git snapshot history.',
    inputSchema: {
      type: 'object',
      properties: { dryRun: { type: 'boolean', description: 'Defaults to true.' } },
    },
  },
  // ── Real .git x CAS Version Control & Semantic Diff ──
  {
    name: 'studio_history',
    description: 'Lists timeline snapshots, current branch (parallel variant), and dirty status of the active project.',
    inputSchema: {
      type: 'object',
      properties: { limit: { type: 'integer' } },
    },
  },
  {
    name: 'studio_snapshot_save',
    description: 'Creates a named Git snapshot of the current project state (text files only; binary blobs live in CAS).',
    inputSchema: {
      type: 'object',
      required: ['message'],
      properties: { message: { type: 'string' } },
    },
  },
  {
    name: 'studio_restore',
    description: 'Non-destructively restores the project to a previous snapshot hash (auto-saves dirty changes first).',
    inputSchema: {
      type: 'object',
      required: ['ref'],
      properties: { ref: { type: 'string' } },
    },
  },
  {
    name: 'studio_context_diff',
    description: 'Computes a semantic world diff (added/removed/modified entities, assets, files) between two snapshots or working tree.',
    inputSchema: {
      type: 'object',
      properties: {
        fromRef: { type: 'string', description: 'Defaults to HEAD~1' },
        toRef: { type: 'string', description: 'Defaults to HEAD (or WORKING)' },
      },
    },
  },
  // ── Personal Asset & Workflow Hub (~/.orbisloom/library) ──
  {
    name: 'hub_search',
    description: 'Searches the creator’s cross-project Personal Library for reusable assets, entity templates, scripts, processes, and custom editors.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        kind: { type: 'string', enum: ['asset', 'entity-template', 'editor-pipeline', 'script', 'process'] },
        tag: { type: 'string' },
      },
    },
  },
  {
    name: 'hub_inspect',
    description: 'Inspects full metadata and payload details of a Personal Hub item.',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: { id: { type: 'string' } },
    },
  },
  {
    name: 'hub_save_from_project',
    description: 'Saves an asset, entity template, script, process card, or custom editor from the active project into the Personal Hub.',
    inputSchema: {
      type: 'object',
      required: ['kind', 'sourceIdOrPath'],
      properties: {
        kind: { type: 'string', enum: ['asset', 'entity-template', 'editor-pipeline', 'script', 'process'] },
        sourceIdOrPath: { type: 'string' },
        name: { type: 'string' },
        description: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
      },
    },
  },
  {
    name: 'hub_install',
    description: 'Installs a Personal Hub item into the currently active project (copying CAS blobs or scripts cleanly).',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: { id: { type: 'string' }, targetName: { type: 'string' } },
    },
  },
  // ── Extensible Typed-IO Custom Editor Pipelines ──
  {
    name: 'editor_list',
    description: 'Lists available Custom Editor Pipelines (`editors/*.editor.json`) and registered Capabilities.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'editor_run',
    description: 'Runs a Custom Editor Pipeline by id with exposed inputs (supports SHA-256 node cache and manual-gate review pauses).',
    inputSchema: {
      type: 'object',
      required: ['editorId'],
      properties: {
        editorId: { type: 'string' },
        inputs: { type: 'object' },
        skipCache: { type: 'boolean' },
      },
    },
  },
  {
    name: 'editor_resume',
    description: 'Approves or rejects a Custom Editor Pipeline run paused at a manual-gate node.',
    inputSchema: {
      type: 'object',
      required: ['runId', 'approved'],
      properties: {
        runId: { type: 'string' },
        approved: { type: 'boolean' },
        reason: { type: 'string' },
        overrideOutputs: { type: 'object' },
      },
    },
  },
  {
    name: 'editor_save_capability',
    description:
      'Registers or updates a reusable Workshop Capability (`executor: "cli" | "media" | "builtin"`, e.g. Blender/Python CLI tool) so custom editor pipelines can invoke it.',
    inputSchema: {
      type: 'object',
      required: ['id', 'name', 'executor'],
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        executor: { type: 'string', enum: ['cli', 'media', 'builtin'] },
        description: { type: 'string' },
        command: { type: 'string', description: 'Executable for cli executor (e.g. blender, python).' },
        args: { type: 'array', items: { type: 'string' } },
        inputs: { type: 'array', items: { type: 'object' } },
        outputs: { type: 'array', items: { type: 'object' } },
        trusted: { type: 'boolean', description: 'Optional: mark CLI capability trusted in this workspace.' },
      },
    },
  },
  {
    name: 'editor_save_pipeline',
    description:
      'Creates or updates a typed-IO Custom Editor Pipeline (`editors/<id>.editor.json`) visible in the Workshop tab and runnable by creators and agents.',
    inputSchema: {
      type: 'object',
      required: ['id', 'name', 'nodes'],
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        description: { type: 'string' },
        targetKind: { type: 'string', enum: ['world', 'entity', 'asset'] },
        exposedInputs: { type: 'array', items: { type: 'object' } },
        nodes: { type: 'array', items: { type: 'object' } },
        outputBindings: { type: 'object' },
        publishOutputs: { type: 'array', items: { type: 'object' } },
      },
    },
  },
  // ── Natural-Language Gameplay Process Cards (`logic/processes/*.md`) ──
  {
    name: 'process_list',
    description:
      'Lists all natural-language gameplay process cards (`logic/processes/*.md`), automatically reconciled with linked scripts (including drift detection).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'process_create',
    description: 'Creates a zero-friction Draft gameplay process card from a fuzzy creator idea.',
    inputSchema: {
      type: 'object',
      required: ['rawIdea'],
      properties: {
        id: { type: 'string' },
        title: { type: 'string' },
        rawIdea: { type: 'string' },
        summary: { type: 'string' },
        triggers: { type: 'array', items: { type: 'string' } },
        emits: { type: 'array', items: { type: 'string' } },
        reads: { type: 'array', items: { type: 'string' } },
        writes: { type: 'array', items: { type: 'string' } },
      },
    },
  },
  {
    name: 'process_update',
    description:
      'Updates a gameplay process card (status: draft|clarifying|ready|realized, clarifying questions, human summary, linked scripts, tunable params, triggers/emits/reads/writes).',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string' },
        title: { type: 'string' },
        status: { type: 'string', enum: ['draft', 'clarifying', 'ready', 'realized'] },
        enabled: { type: 'boolean' },
        summary: { type: 'string' },
        questions: { type: 'array' },
        triggers: { type: 'array', items: { type: 'string' } },
        emits: { type: 'array', items: { type: 'string' } },
        reads: { type: 'array', items: { type: 'string' } },
        writes: { type: 'array', items: { type: 'string' } },
        params: { type: 'array' },
        scripts: { type: 'array', items: { type: 'string' } },
      },
    },
  },
  {
    name: 'process_answer_questions',
    description: 'Answers clarifying questions on a process card (or accepts all recommended defaults) to crystallize it to Ready.',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string' },
        answers: { type: 'object' },
        acceptRecommended: { type: 'boolean' },
      },
    },
  },
  {
    name: 'process_toggle',
    description: 'Enables or disables a gameplay process card (and toggles its runtime systems).',
    inputSchema: {
      type: 'object',
      required: ['id', 'enabled'],
      properties: { id: { type: 'string' }, enabled: { type: 'boolean' } },
    },
  },
  {
    name: 'process_delete',
    description: 'Deletes a gameplay process card from logic/processes/.',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: { id: { type: 'string' } },
    },
  },
  // ── R3 Domain Atlas & R4 Live Game DevTools ──
  {
    name: 'domains_list',
    description:
      'Scans the attached game repository src/domains/* and returns all gameplay domains, numeric balance tables, CommandBus ops, and matching Vitest suites.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'devtools_game_status',
    description:
      'Returns live telemetry from a connected Vertecs game (@orbisloom/vertecs/devtools): connection state, appName, entityCount, active systems, CommandBus ops, exposed balance tables, and recent pulses.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'devtools_exec_game_command',
    description:
      'Dispatches a real CommandBus operation directly into the connected live Vertecs game via /ws/devtools and returns the CommandResult.',
    inputSchema: {
      type: 'object',
      required: ['op'],
      properties: {
        op: { type: 'string', description: 'CommandBus op name, e.g. settlement.place or raid.trigger' },
        args: { type: 'object', description: 'Command arguments object' },
      },
    },
  },
  // ── R5 Two-Way Level-Craft Tools (reads/writes game-engine/assets/level-craft/*) ──
  {
    name: 'level_get_layout',
    description:
      'Reads the canonical 3D island/camp level layout (assets/level-craft/island-layout.json) and available env-v2 asset palette.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'level_scatter_biome',
    description:
      'Runs terrain-aware Poisson-disk ecological scatter on the 3D island (auto-snapped to islandHeightAt with cliff & building avoidance) and persists to island-layout.json.',
    inputSchema: {
      type: 'object',
      required: ['preset'],
      properties: {
        preset: { type: 'string', enum: ['coastal_palms', 'lush_forest', 'meadow_shrubs', 'camp_clutter'] },
        count: { type: 'integer', minimum: 1, maximum: 40 },
        seed: { type: 'integer' },
        centerX: { type: 'number' },
        centerZ: { type: 'number' },
        radius: { type: 'number' },
      },
    },
  },
  {
    name: 'level_update_biome_rule',
    description:
      'Updates procedural biome level-craft multipliers (grassMul, flowerMul, treeDensityMul, rockDensityMul, reliefMul, roadWearMul, doodadMul) in assets/level-craft/biome-rules.json.',
    inputSchema: {
      type: 'object',
      required: ['biome'],
      properties: {
        biome: { type: 'string' },
        grassMul: { type: 'number' },
        flowerMul: { type: 'number' },
        treeDensityMul: { type: 'number' },
        rockDensityMul: { type: 'number' },
        reliefMul: { type: 'number' },
        roadWearMul: { type: 'number' },
        doodadMul: { type: 'number' },
      },
    },
  },
  // ── Open Game Protocol: Five-Domain Runtime Inspect & @Mention Inbox Tools ──
  ...WORKBENCH_MENTION_MCP_TOOLS,
  // ── Open Game Protocol: Process Canvas, Per-Actor Undo & Four-Layer Repo Delivery Tools ──
  {
    name: 'workbench_canvas_read',
    description: 'Reads the active independent process canvas (.ogp-canvas.json) with optional frame/kind/rect filters.',
    inputSchema: {
      type: 'object',
      properties: {
        frameId: { type: 'string' },
        kinds: { type: 'array', items: { type: 'string' } },
        rect: { type: 'array', items: { type: 'number' }, minItems: 4, maxItems: 4 },
      },
    },
  },
  {
    name: 'workbench_canvas_apply',
    description: 'Applies an idempotent batch of canvas mutations (nodes, edges, candidate adoption) attributed to actorId.',
    inputSchema: {
      type: 'object',
      required: ['operationId', 'ops'],
      properties: {
        operationId: { type: 'string' },
        canvasId: { type: 'string' },
        actorId: { type: 'string' },
        expectedRevision: { type: 'integer' },
        dryRunPreview: { type: 'boolean' },
        ops: { type: 'array', items: { type: 'object' } },
      },
    },
  },
  {
    name: 'workbench_canvas_undo',
    description: 'Undoes the latest canvas mutation globally or scoped strictly to a specific actorId.',
    inputSchema: {
      type: 'object',
      properties: {
        actorId: { type: 'string' },
        targetOperationId: { type: 'string' },
      },
    },
  },
  {
    name: 'workbench_candidate_adopt',
    description: 'Promotes a workshop candidate version onto the adopted head of a canvas asset node.',
    inputSchema: {
      type: 'object',
      required: ['nodeId', 'candidateId'],
      properties: {
        nodeId: { type: 'string' },
        candidateId: { type: 'string' },
        operationId: { type: 'string' },
      },
    },
  },
  {
    name: 'workbench_publish_to_repo',
    description: 'Crystallizes adopted canvas assets into the bound clean game code repo via shared_vault (L3) or game_local (L4).',
    inputSchema: {
      type: 'object',
      required: ['nodeIds'],
      properties: {
        nodeIds: { type: 'array', items: { type: 'string' } },
        targetRepoId: { type: 'string' },
        deliveryRoute: { type: 'string', enum: ['shared_vault', 'game_local'] },
      },
    },
  },
  {
    name: 'workbench_repo_audit',
    description: 'Read-only Repo Lens audit comparing canvas deliveries against the bound game code repository.',
    inputSchema: {
      type: 'object',
      properties: {
        targetRepoId: { type: 'string' },
        filter: { type: 'string', enum: ['all', 'healthy_active', 'outdated_in_repo', 'orphan_in_repo', 'broken_link'] },
      },
    },
  },
  ...CREATIVE_CORE_MCP_TOOLS,
];

export interface StudioMcpActivityEvent {
  tool: string;
  summary: string;
  ok: boolean;
  args?: Record<string, unknown>;
  output?: unknown;
  error?: string;
}

export interface StudioMcpDeps {
  storage: NodeFsStorage;
  indexer: ContextIndexer;
  media: MediaGatewayService;
  assets: AssetService;
  version: VersionService;
  hub: PersonalHubService;
  pipelines: PipelineRunner;
  processes: ProcessService;
  collab?: CollabService;
  domainAtlas?: DomainAtlasService;
  devtools?: DevtoolsBridge;
  levelCraft?: LevelCraftService;
  mentions?: MentionInboxService;
  canvasWorkspaces?: CanvasWorkspaceService;
  creativeWorkspaces?: CreativeFilesystemService;
  workshopHub?: WorkshopHubService;
  compileAndValidateSlot?: (
    relPath: string,
    source?: string,
    opts?: { authorId?: string; commit?: boolean },
  ) => Promise<Record<string, unknown>>;
  registerSlotProposal?: (input: {
    slot: string;
    label: string;
    source: string;
    actorId: string;
    authorName: string;
  }) => Promise<Record<string, unknown>>;
  getDaemonMeta: () => { port: number; mcpHttpUrl: string; viewportConnected: boolean };
  callViewportRpc: (
    method: StudioBridgeRpcRequest['method'],
    params?: Record<string, unknown>,
  ) => Promise<StudioBridgeRpcResponse>;
  notifyActivity?: (entry: StudioMcpActivityEvent) => void;
  onVersionChanged?: () => void;
  onProcessesChanged?: (id?: string) => void;
  onAssetsChanged?: (id?: string) => void;
  onEditorsChanged?: (id?: string) => void;
}

export class StudioMcpHandler {
  private readonly deps: StudioMcpDeps;

  constructor(deps: StudioMcpDeps) {
    this.deps = deps;
  }

  async handleJsonRpc(req: JsonRpcRequest): Promise<JsonRpcResponse | null> {
    const id = req.id ?? null;

    if (req.method === 'notifications/initialized' || req.method === 'notifications/cancelled') {
      return null;
    }

    if (req.method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: {
            name: 'orbisloom-studio',
            version: '0.1.0',
          },
        },
      };
    }

    if (req.method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} };
    }

    if (req.method === 'tools/list') {
      return {
        jsonrpc: '2.0',
        id,
        result: { tools: STUDIO_MCP_TOOLS },
      };
    }

    if (req.method === 'tools/call') {
      const name = String(req.params?.name ?? '');
      const args = (req.params?.arguments as Record<string, unknown>) ?? {};
      const call = await this.callTool(name, args);
      if (call.ok) {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(call.output, null, 2) }],
            structuredContent: call.output,
          },
        };
      }
      return {
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [{ type: 'text', text: JSON.stringify({ error: call.error }) }],
        },
      };
    }

    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${req.method}` },
    };
  }

  /**
   * Direct in-process tool execution (shared by JSON-RPC MCP clients and the built-in BYOK agent backend).
   */
  async callTool(
    name: string,
    args: Record<string, unknown> = {},
  ): Promise<{ ok: true; output: unknown } | { ok: false; error: string }> {
    try {
      const output = await this.executeTool(name, args);
      this.deps.notifyActivity?.({
        tool: name,
        summary: `MCP ${name} succeeded`,
        ok: true,
        args,
        output,
      });
      return { ok: true, output };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.deps.notifyActivity?.({
        tool: name,
        summary: `MCP ${name} failed: ${msg}`,
        ok: false,
        args,
        error: msg,
      });
      return { ok: false, error: msg };
    }
  }

  private async executeTool(name: string, args: Record<string, unknown>): Promise<unknown> {
    const { storage, indexer, media, getDaemonMeta, callViewportRpc } = this.deps;

    switch (name) {
      case 'studio_context': {
        const ctx: DerivedWorldContext = await indexer.rebuild(true);
        const mentionHeader = this.deps.mentions ? await this.deps.mentions.renderContextHeaderMarkdown() : '';
        const mergedBrief = mentionHeader ? `${mentionHeader}\n${ctx.aiBriefMarkdown}` : ctx.aiBriefMarkdown;
        if (args.includeGraph) return { ...ctx, aiBriefMarkdown: mergedBrief };
        return {
          projectId: ctx.projectId,
          projectName: ctx.projectName,
          rev: ctx.rev,
          diagnosticsCount: ctx.diagnostics.length,
          aiBriefMarkdown: mergedBrief,
        };
      }

      case 'studio_status': {
        const active = await storage.getActiveProject();
        const meta = getDaemonMeta();
        const providers = await media.listProviders(false);
        return {
          daemon: meta,
          activeProject: active?.summary ?? null,
          lockedPaths: active?.doc.lockedPaths ?? [],
          mediaProviders: providers,
        };
      }

      case 'studio_inspect': {
        if (getDaemonMeta().viewportConnected) {
          const rpc = await callViewportRpc('inspect');
          if (rpc.ok) return { mode: 'live', ...(rpc.result as Record<string, unknown>) };
        }
        const active = await storage.getActiveProject();
        const sceneRaw = await storage.readText('world/scene.json');
        const manifest = await storage.readAssetManifest();
        return {
          mode: 'headless',
          project: active?.summary ?? null,
          lockedPaths: active?.doc.lockedPaths ?? [],
          scene: sceneRaw ? JSON.parse(sceneRaw) : null,
          assetsCount: manifest.assets.length,
        };
      }

      case 'studio_list_commands': {
        if (!getDaemonMeta().viewportConnected) {
          return {
            viewportConnected: false,
            note: 'Open OrbisLoom Studio desktop/browser window to query live CommandBus schemas.',
            commands: [],
          };
        }
        const rpc = await callViewportRpc('list_commands');
        if (!rpc.ok) throw new Error(rpc.error || 'Failed to list commands');
        return rpc.result;
      }

      case 'studio_exec': {
        const commands = Array.isArray(args.commands) ? args.commands : [];
        const actorId = typeof args.actorId === 'string' && args.actorId.trim() ? args.actorId.trim() : 'agent:mcp';
        const txId =
          typeof args.txId === 'string' && args.txId.trim()
            ? args.txId.trim()
            : `tx_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
        const normalizedCmds = commands.map((c) => {
          const rec = (c ?? {}) as Record<string, unknown>;
          return {
            op: String(rec.op ?? ''),
            args: (rec.args as Record<string, unknown>) ?? {},
            txId,
          };
        });
        if (this.deps.collab) {
          const check = this.deps.collab.precheckCommands({ actorId, commands: normalizedCmds });
          if (!check.ok) {
            return {
              ok: false,
              code: check.code ?? 'busy',
              error: check.message,
              conflictHolder: check.conflictHolder,
              conflictPath: check.conflictPath,
              currentSeq: check.seq,
            };
          }
        }
        if (!getDaemonMeta().viewportConnected) {
          throw new Error('No live Studio viewport connected. Open OrbisLoom Studio window first.');
        }
        const primaryClientId = this.deps.collab?.getPrimaryClientId() ?? undefined;
        const rpc = await callViewportRpc('exec', { commands, source: actorId, txId });
        if (!rpc.ok) throw new Error(rpc.error || 'Command execution failed');
        // Broadcast delta ONLY to peer viewports (excluding Primary Viewport which already executed via RPC!)
        if (this.deps.collab) {
          this.deps.collab.submitCommands({
            txId,
            actorId,
            originClientId: primaryClientId,
            commands: normalizedCmds,
          });
        }
        return rpc.result;
      }

      case 'studio_snapshot': {
        if (!getDaemonMeta().viewportConnected) {
          throw new Error('No live Studio viewport connected to capture snapshot.');
        }
        const rpc = await callViewportRpc('snapshot', {});
        if (!rpc.ok) throw new Error(rpc.error || 'Snapshot capture failed');
        const payload = rpc.result as { dataUrl?: string; width?: number; height?: number };
        if (!payload?.dataUrl?.startsWith('data:image/')) {
          throw new Error('Viewport returned invalid image dataUrl');
        }
        const base64 = payload.dataUrl.split(',')[1] ?? '';
        const buf = new Uint8Array(Buffer.from(base64, 'base64'));
        const blob = await storage.putBlob(buf, 'image/png', 'png');
        let savedPath: string | undefined;
        if (typeof args.outPath === 'string' && args.outPath.trim()) {
          const abs = storage.resolveSafePath(args.outPath.trim());
          await fsp.mkdir(path.dirname(abs), { recursive: true });
          await fsp.writeFile(abs, buf);
          savedPath = abs;
        }
        return {
          blobRef: blob.ref,
          sizeBytes: blob.sizeBytes,
          width: payload.width,
          height: payload.height,
          savedPath,
        };
      }

      case 'studio_list_files': {
        const prefix = typeof args.prefix === 'string' ? args.prefix : '';
        return { files: await storage.listFiles(prefix) };
      }

      case 'studio_read_file': {
        const relPath = String(args.path ?? '');
        const content = await storage.readText(relPath);
        if (content === null) throw new Error(`File not found: ${relPath}`);
        const fileRev = this.deps.collab?.getFileRev(relPath) ?? 1;
        return { path: relPath, content, rev: fileRev };
      }

      case 'studio_write_file': {
        const relPath = String(args.path ?? '').replace(/\\/g, '/').replace(/^\/+/, '');
        const content = String(args.content ?? '');
        const actorId = typeof args.actorId === 'string' && args.actorId.trim() ? args.actorId.trim() : 'agent:mcp';
        const expectedRev = typeof args.expectedRev === 'number' ? args.expectedRev : undefined;
        const active = await storage.getActiveProject();
        const entryScene = (active?.doc.entryScene || 'world/scene.json').replace(/\\/g, '/');
        if (getDaemonMeta().viewportConnected && relPath === entryScene) {
          throw new Error(
            `Direct whole-file overwrite of "${relPath}" is forbidden while a live Studio viewport is connected. Use studio_exec (world.spawnEntity / world.updateEntity / world.updateComponent) so Edit↔Play isolation, Undo history, and component-level lockedPaths are respected.`,
          );
        }
        if (
          active?.doc.lockedPaths.some(
            (lp) => lp === relPath || relPath.startsWith(`${lp}/`),
          )
        ) {
          throw new Error(`Path "${relPath}" is locked in orbis.project.json lockedPaths.`);
        }
        if (this.deps.collab) {
          const guard = this.deps.collab.guardFileWrite(relPath, { actorId, expectedRev });
          if (!guard.ok) {
            throw new Error(
              `[${guard.statusCode ?? 409} Conflict] ${guard.message}${
                guard.currentRev ? ` (currentRev=${guard.currentRev})` : ''
              }`,
            );
          }
        }
        const { rev } = await storage.writeText(relPath, content);
        const fileRev = this.deps.collab ? this.deps.collab.bumpFileRev(relPath) : rev;
        let slotValidation: Record<string, unknown> | undefined;
        if (
          this.deps.compileAndValidateSlot &&
          (/^scripts\/plugins\/.+\.(?:[cm]?ts|tsx|[cm]?js|jsx)$/i.test(relPath) ||
            /^scripts\/worldPlugin\.(?:ts|tsx|js|jsx)$/i.test(relPath))
        ) {
          slotValidation = await this.deps.compileAndValidateSlot(relPath, content, {
            authorId: actorId,
            commit: true,
          });
        }
        return { ok: true, path: relPath, rev: fileRev, projectRev: rev, ...(slotValidation ? { slotValidation } : {}) };
      }

      case 'collab_status': {
        if (!this.deps.collab) {
          return { actors: [], leases: [], slots: [] };
        }
        return this.deps.collab.getStatusSnapshot();
      }

      case 'collab_claim': {
        if (!this.deps.collab) throw new Error('CollabService is not enabled');
        const targetPath = String(args.targetPath ?? '').trim();
        if (!targetPath) throw new Error('targetPath is required');
        const actorId = typeof args.actorId === 'string' && args.actorId.trim() ? args.actorId.trim() : 'agent:mcp';
        const displayName =
          typeof args.displayName === 'string' && args.displayName.trim() ? args.displayName.trim() : actorId;
        this.deps.collab.upsertAgentActor({ actorId, displayName });
        const ttlMs = typeof args.ttlMs === 'number' && args.ttlMs > 0 ? args.ttlMs : 90_000;
        return this.deps.collab.acquireLease(targetPath, actorId, ttlMs);
      }

      case 'collab_release': {
        if (!this.deps.collab) throw new Error('CollabService is not enabled');
        const targetPath = typeof args.targetPath === 'string' && args.targetPath.trim() ? args.targetPath.trim() : undefined;
        const actorId = typeof args.actorId === 'string' && args.actorId.trim() ? args.actorId.trim() : 'agent:mcp';
        const released = this.deps.collab.releaseLease(targetPath, actorId);
        return { ok: true, released };
      }

      case 'collab_propose_slot': {
        if (!this.deps.registerSlotProposal) throw new Error('Slot proposals are not enabled');
        const slot = String(args.slot ?? '').trim();
        const label = String(args.label ?? '').trim();
        const source = String(args.source ?? '');
        if (!slot || !label || !source.trim()) {
          throw new Error('slot, label, and source are required');
        }
        const actorId = typeof args.actorId === 'string' && args.actorId.trim() ? args.actorId.trim() : 'agent:mcp';
        const authorName =
          typeof args.authorName === 'string' && args.authorName.trim() ? args.authorName.trim() : actorId;
        return this.deps.registerSlotProposal({ slot, label, source, actorId, authorName });
      }

      case 'media_list_providers': {
        return { providers: await media.listProviders(true) };
      }

      case 'media_list_models': {
        const provider = typeof args.provider === 'string' ? args.provider : undefined;
        const kind = typeof args.kind === 'string' ? (args.kind as MediaKind) : undefined;
        const models = await media.listModels({ provider, kind });
        return { count: models.length, models };
      }

      case 'media_describe_model': {
        const model = String(args.model ?? '');
        const provider = typeof args.provider === 'string' ? args.provider : undefined;
        const schema = await media.describeModel(model, provider);
        return {
          provider: schema.provider,
          model: schema.model,
          description: schema.description,
          supportedCanonical: schema.supportedCanonical,
          extraFields: schema.fields,
        };
      }

      case 'media_generate_image': {
        return media.generateImage(args as unknown as OrbisImageRequest);
      }

      case 'media_generate_video': {
        return media.generateVideo(args as unknown as OrbisVideoRequest);
      }

      case 'media_job_status': {
        const jobId = String(args.jobId ?? '');
        const job = media.getJob(jobId);
        if (!job) throw new Error(`Media job not found: ${jobId}`);
        return job;
      }

      case 'asset_list': {
        const assets = await this.deps.assets.listAssets({
          kind: typeof args.kind === 'string' ? (args.kind as never) : undefined,
          tag: typeof args.tag === 'string' ? args.tag : undefined,
          groupId: typeof args.groupId === 'string' ? args.groupId : undefined,
          activeOnly: Boolean(args.activeOnly),
        });
        return { count: assets.length, assets };
      }

      case 'asset_import': {
        return this.deps.assets.importAsset({
          name: String(args.name ?? 'Imported Asset'),
          kind: typeof args.kind === 'string' ? (args.kind as never) : undefined,
          filePath: typeof args.filePath === 'string' ? args.filePath : undefined,
          dataBase64: typeof args.dataBase64 === 'string' ? args.dataBase64 : undefined,
          mimeType: typeof args.mimeType === 'string' ? args.mimeType : undefined,
          groupId: typeof args.groupId === 'string' ? args.groupId : undefined,
          variantKey: typeof args.variantKey === 'string' ? args.variantKey : undefined,
          tags: Array.isArray(args.tags) ? (args.tags as string[]) : undefined,
        });
      }

      case 'asset_update': {
        return this.deps.assets.updateAsset(String(args.id ?? ''), {
          name: typeof args.name === 'string' ? args.name : undefined,
          tags: Array.isArray(args.tags) ? (args.tags as string[]) : undefined,
          locked: typeof args.locked === 'boolean' ? args.locked : undefined,
          variantKey: typeof args.variantKey === 'string' ? args.variantKey : undefined,
        });
      }

      case 'asset_activate_version': {
        return this.deps.assets.activateVersion(String(args.id ?? ''));
      }

      case 'asset_fork': {
        return this.deps.assets.forkAsset(String(args.id ?? ''), {
          newName: typeof args.newName === 'string' ? args.newName : undefined,
        });
      }

      case 'asset_delete': {
        return this.deps.assets.deleteAsset(String(args.id ?? ''), {
          force: Boolean(args.force),
        });
      }

      case 'asset_gc': {
        const gitRefs = await this.deps.version.listReachableBlobRefs().catch(() => new Set<string>());
        return this.deps.assets.gcOrphanBlobs({
          dryRun: args.dryRun !== false,
          extraReachableRefs: gitRefs,
        });
      }

      case 'studio_history': {
        const limit = typeof args.limit === 'number' ? args.limit : 30;
        return this.deps.version.getHistory(limit);
      }

      case 'studio_snapshot_save': {
        return this.deps.version.snapshot(String(args.message ?? 'Studio snapshot'));
      }

      case 'studio_restore': {
        const res = await this.deps.version.restore(String(args.ref ?? ''));
        await indexer.rebuild(true);
        this.deps.onVersionChanged?.();
        return res;
      }

      case 'studio_context_diff': {
        const fromRef = typeof args.fromRef === 'string' ? args.fromRef : 'HEAD~1';
        const toRef = typeof args.toRef === 'string' ? args.toRef : 'HEAD';
        return this.deps.version.semanticDiff(fromRef, toRef);
      }

      case 'hub_search': {
        const items = await this.deps.hub.search({
          query: typeof args.query === 'string' ? args.query : undefined,
          kind: typeof args.kind === 'string' ? (args.kind as never) : undefined,
          tag: typeof args.tag === 'string' ? args.tag : undefined,
        });
        return { count: items.length, items };
      }

      case 'hub_inspect': {
        const item = await this.deps.hub.inspect(String(args.id ?? ''));
        if (!item) throw new Error(`Hub item not found: ${String(args.id ?? '')}`);
        return item;
      }

      case 'hub_save_from_project': {
        return this.deps.hub.saveFromProject({
          kind: String(args.kind ?? 'asset') as never,
          sourceIdOrPath: String(args.sourceIdOrPath ?? ''),
          name: typeof args.name === 'string' ? args.name : undefined,
          description: typeof args.description === 'string' ? args.description : undefined,
          tags: Array.isArray(args.tags) ? (args.tags as string[]) : undefined,
        });
      }

      case 'hub_install': {
        const res = await this.deps.hub.installToProject(String(args.id ?? ''), {
          targetName: typeof args.targetName === 'string' ? args.targetName : undefined,
        });
        await indexer.rebuild(true);
        return res;
      }

      case 'editor_list': {
        const [editors, capabilities] = await Promise.all([
          this.deps.pipelines.listEditors(),
          this.deps.pipelines.listCapabilities(),
        ]);
        return { editors, capabilities };
      }

      case 'editor_run': {
        return this.deps.pipelines.runEditor(
          String(args.editorId ?? ''),
          (args.inputs as Record<string, unknown>) ?? {},
          { skipCache: Boolean(args.skipCache) },
        );
      }

      case 'editor_resume': {
        return this.deps.pipelines.resumeRun(String(args.runId ?? ''), {
          approved: Boolean(args.approved),
          reason: typeof args.reason === 'string' ? args.reason : undefined,
          overrideOutputs:
            args.overrideOutputs && typeof args.overrideOutputs === 'object'
              ? (args.overrideOutputs as Record<string, unknown>)
              : undefined,
        });
      }

      case 'editor_save_capability': {
        const capId = String(args.id ?? '').trim();
        const capName = String(args.name ?? capId).trim();
        const rawExec = String(args.executor ?? args.kind ?? 'cli');
        const executor = (
          rawExec === 'local-cli' || rawExec === 'cli'
            ? 'cli'
            : rawExec === 'media' || rawExec === 'media-gateway'
              ? 'media'
              : 'builtin'
        ) as 'cli' | 'media' | 'builtin';
        if (!capId) throw new Error('id is required');
        const cliArgs = Array.isArray(args.args)
          ? (args.args as string[])
          : Array.isArray(args.argsTemplate)
            ? (args.argsTemplate as string[])
            : undefined;
        const saved = await this.deps.pipelines.saveCapability({
          id: capId,
          name: capName,
          executor,
          description: typeof args.description === 'string' ? args.description : '',
          command: typeof args.command === 'string' ? args.command : undefined,
          args: cliArgs,
          inputs: Array.isArray(args.inputs) ? (args.inputs as never) : [],
          outputs: Array.isArray(args.outputs) ? (args.outputs as never) : [],
          trusted: args.trusted === true,
        });
        if (args.trusted === true) {
          await this.deps.pipelines.setToolTrusted(capId, true);
        }
        this.deps.onEditorsChanged?.(capId);
        return saved;
      }

      case 'editor_save_pipeline': {
        const editorId = String(args.id ?? '').trim();
        const editorName = String(args.name ?? editorId).trim();
        if (!editorId) throw new Error('id is required');
        const rawTarget = String(args.targetKind ?? 'entity');
        const targetKind = (
          rawTarget === 'world' || rawTarget === 'asset' ? rawTarget : 'entity'
        ) as 'world' | 'entity' | 'asset';
        const saved = await this.deps.pipelines.saveEditor({
          id: editorId,
          name: editorName,
          description: typeof args.description === 'string' ? args.description : '',
          targetKind,
          exposedInputs: Array.isArray(args.exposedInputs) ? (args.exposedInputs as never) : [],
          nodes: Array.isArray(args.nodes) ? (args.nodes as never) : [],
          outputBindings:
            args.outputBindings && typeof args.outputBindings === 'object'
              ? (args.outputBindings as Record<string, string>)
              : {},
          publishOutputs: Array.isArray(args.publishOutputs) ? (args.publishOutputs as never) : undefined,
          updatedAt: new Date().toISOString(),
        });
        await indexer.rebuild(true);
        this.deps.onEditorsChanged?.(editorId);
        return saved;
      }

      case 'process_list': {
        const processes = await this.deps.processes.listProcesses();
        return { count: processes.length, processes };
      }

      case 'process_create': {
        const created = await this.deps.processes.createProcess({
          id: typeof args.id === 'string' ? args.id : undefined,
          title: typeof args.title === 'string' ? args.title : undefined,
          rawIdea: String(args.rawIdea ?? ''),
          summary: typeof args.summary === 'string' ? args.summary : undefined,
          triggers: Array.isArray(args.triggers) ? (args.triggers as string[]) : undefined,
          emits: Array.isArray(args.emits) ? (args.emits as string[]) : undefined,
          reads: Array.isArray(args.reads) ? (args.reads as string[]) : undefined,
          writes: Array.isArray(args.writes) ? (args.writes as string[]) : undefined,
        });
        await indexer.rebuild(true);
        this.deps.onProcessesChanged?.(created.id);
        return created;
      }

      case 'process_update': {
        const updated = await this.deps.processes.updateProcess(String(args.id ?? ''), {
          title: typeof args.title === 'string' ? args.title : undefined,
          status: typeof args.status === 'string' ? (args.status as never) : undefined,
          enabled: typeof args.enabled === 'boolean' ? args.enabled : undefined,
          summary: typeof args.summary === 'string' ? args.summary : undefined,
          questions: Array.isArray(args.questions) ? (args.questions as never) : undefined,
          triggers: Array.isArray(args.triggers) ? (args.triggers as string[]) : undefined,
          emits: Array.isArray(args.emits) ? (args.emits as string[]) : undefined,
          reads: Array.isArray(args.reads) ? (args.reads as string[]) : undefined,
          writes: Array.isArray(args.writes) ? (args.writes as string[]) : undefined,
          params: Array.isArray(args.params) ? (args.params as never) : undefined,
          scripts: Array.isArray(args.scripts) ? (args.scripts as string[]) : undefined,
        });
        await indexer.rebuild(true);
        this.deps.onProcessesChanged?.(updated.id);
        return updated;
      }

      case 'process_answer_questions': {
        const updated = await this.deps.processes.answerQuestions(String(args.id ?? ''), {
          answers:
            args.answers && typeof args.answers === 'object'
              ? (args.answers as Record<string, string>)
              : undefined,
          acceptRecommended: Boolean(args.acceptRecommended),
        });
        await indexer.rebuild(true);
        this.deps.onProcessesChanged?.(updated.id);
        return updated;
      }

      case 'process_toggle': {
        const updated = await this.deps.processes.toggleProcess(String(args.id ?? ''), Boolean(args.enabled));
        await indexer.rebuild(true);
        this.deps.onProcessesChanged?.(updated.id);
        return updated;
      }

      case 'process_delete': {
        const res = await this.deps.processes.deleteProcess(String(args.id ?? ''));
        await indexer.rebuild(true);
        this.deps.onProcessesChanged?.(res.deletedId);
        return res;
      }

      case 'domains_list': {
        if (!this.deps.domainAtlas) return { domains: [], overrides: {} };
        return this.deps.domainAtlas.scanDomains();
      }

      case 'devtools_game_status': {
        if (!this.deps.devtools) {
          return { connected: false, appName: null, entityCount: 0, systems: [], commands: [], tables: {}, recentPulses: [] };
        }
        return this.deps.devtools.getStatus();
      }

      case 'devtools_exec_game_command': {
        if (!this.deps.devtools) {
          return { ok: false, error: 'DevTools bridge not enabled' };
        }
        const op = String(args.op ?? '').trim();
        if (!op) throw new Error('op is required');
        const cmdArgs = args.args && typeof args.args === 'object' ? (args.args as Record<string, unknown>) : {};
        return this.deps.devtools.execGameCommand(op, cmdArgs);
      }

      case 'level_get_layout': {
        if (!this.deps.levelCraft) return { layout: null, palette: [] };
        return this.deps.levelCraft.getLayout();
      }

      case 'level_scatter_biome': {
        if (!this.deps.levelCraft) throw new Error('LevelCraftService not enabled');
        return this.deps.levelCraft.scatterBiome({
          preset: String(args.preset ?? 'coastal_palms') as LevelScatterPresetId,
          count: typeof args.count === 'number' ? args.count : 10,
          seed: typeof args.seed === 'number' ? args.seed : undefined,
          centerX: typeof args.centerX === 'number' ? args.centerX : undefined,
          centerZ: typeof args.centerZ === 'number' ? args.centerZ : undefined,
          radius: typeof args.radius === 'number' ? args.radius : undefined,
          save: true,
        });
      }

      case 'level_update_biome_rule': {
        if (!this.deps.levelCraft) throw new Error('LevelCraftService not enabled');
        const biome = String(args.biome ?? '').trim();
        if (!biome) throw new Error('biome is required');
        return this.deps.levelCraft.updateBiomeRule(biome, args as never);
      }

      case 'workbench_mentions_list': {
        if (!this.deps.mentions) return { mentions: [] };
        const status = args.status === 'all' ? 'all' : 'open';
        return { mentions: await this.deps.mentions.listMentions(status) };
      }

      case 'workbench_mention_inspect': {
        if (!this.deps.mentions) throw new Error('MentionInboxService not enabled');
        const mentionId = String(args.mentionId ?? '').trim();
        if (!mentionId) throw new Error('mentionId is required');
        const inspected = await this.deps.mentions.inspectMention(mentionId);
        if (!inspected) throw new Error(`@Mention "${mentionId}" not found`);
        return inspected;
      }

      case 'workbench_await_mention': {
        if (!this.deps.mentions) throw new Error('MentionInboxService not enabled');
        const timeoutSec = typeof args.timeoutSec === 'number' ? args.timeoutSec : 120;
        const mention = await this.deps.mentions.awaitMention(timeoutSec);
        return { woken: Boolean(mention), mention };
      }

      case 'workbench_mention_resolve': {
        if (!this.deps.mentions) throw new Error('MentionInboxService not enabled');
        const mentionId = String(args.mentionId ?? '').trim();
        const summary = String(args.summary ?? '').trim();
        if (!mentionId || !summary) throw new Error('mentionId and summary are required');
        const resolved = await this.deps.mentions.resolveMention(mentionId, summary, 'agent:mcp');
        if (!resolved) throw new Error(`@Mention "${mentionId}" not found`);
        return resolved;
      }

      case 'workbench_runtime_inspect': {
        if (!this.deps.devtools) return { connected: false };
        const includeUiTree = Boolean(args.includeUiTree);
        const live = await this.deps.devtools.inspectRuntime(includeUiTree);
        if (!live.ok) {
          return { ...this.deps.devtools.getStatus(), liveInspectError: live.error };
        }
        return live.data;
      }

      case 'workbench_canvas_read': {
        if (!this.deps.canvasWorkspaces) throw new Error('CanvasWorkspaceService not enabled');
        return this.deps.canvasWorkspaces.readFiltered({
          frameId: typeof args.frameId === 'string' ? args.frameId : undefined,
          kinds: Array.isArray(args.kinds) ? (args.kinds as string[]) : undefined,
          rect: Array.isArray(args.rect) && args.rect.length === 4 ? (args.rect as [number, number, number, number]) : undefined,
        });
      }

      case 'workbench_canvas_apply': {
        if (!this.deps.canvasWorkspaces) throw new Error('CanvasWorkspaceService not enabled');
        const env: CanvasMutationEnvelope = {
          operationId: String(args.operationId ?? `mcp_${Date.now()}`),
          canvasId: typeof args.canvasId === 'string' ? args.canvasId : 'main',
          actorId: typeof args.actorId === 'string' ? args.actorId : 'agent:mcp',
          ...(typeof args.expectedRevision === 'number' ? { expectedRevision: args.expectedRevision } : {}),
          ...(typeof args.dryRunPreview === 'boolean' ? { dryRunPreview: args.dryRunPreview } : {}),
          ops: (Array.isArray(args.ops) ? args.ops : []) as CanvasMutationEnvelope['ops'],
        };
        return this.deps.canvasWorkspaces.applyMutations(env);
      }

      case 'workbench_canvas_undo': {
        if (!this.deps.canvasWorkspaces) throw new Error('CanvasWorkspaceService not enabled');
        return this.deps.canvasWorkspaces.undo({
          actorId: typeof args.actorId === 'string' ? args.actorId : undefined,
          targetOperationId: typeof args.targetOperationId === 'string' ? args.targetOperationId : undefined,
        });
      }

      case 'workbench_candidate_adopt': {
        if (!this.deps.canvasWorkspaces) throw new Error('CanvasWorkspaceService not enabled');
        const nodeId = String(args.nodeId ?? '').trim();
        const candidateId = String(args.candidateId ?? '').trim();
        if (!nodeId || !candidateId) throw new Error('nodeId and candidateId are required');
        return this.deps.canvasWorkspaces.applyMutations({
          operationId: typeof args.operationId === 'string' ? args.operationId : `adopt_${Date.now()}`,
          canvasId: 'main',
          actorId: 'agent:mcp',
          ops: [{ op: 'canvas.candidates.adopt', nodeId, candidateId }],
        });
      }

      case 'workbench_publish_to_repo': {
        if (!this.deps.canvasWorkspaces) throw new Error('CanvasWorkspaceService not enabled');
        const nodeIds = Array.isArray(args.nodeIds) ? args.nodeIds.map((x) => String(x)) : [];
        const receipts = await this.deps.canvasWorkspaces.publishToRepo({
          nodeIds,
          targetRepoId: typeof args.targetRepoId === 'string' ? args.targetRepoId : undefined,
          deliveryRoute:
            args.deliveryRoute === 'shared_vault' || args.deliveryRoute === 'game_local'
              ? args.deliveryRoute
              : undefined,
        });
        return { receipts };
      }

      case 'workbench_repo_audit': {
        if (!this.deps.canvasWorkspaces) throw new Error('CanvasWorkspaceService not enabled');
        return this.deps.canvasWorkspaces.auditRepoLens(
          typeof args.targetRepoId === 'string' ? args.targetRepoId : undefined,
          typeof args.filter === 'string' ? (args.filter as 'all' | RepoLensHealth) : 'all',
        );
      }

      case 'creative_await_mention': {
        if (!this.deps.creativeWorkspaces) throw new Error('CreativeFilesystemService not enabled');
        const timeoutMs = typeof args.timeoutMs === 'number' ? args.timeoutMs : 15000;
        const deliverableId = typeof args.deliverableId === 'string' ? args.deliverableId : undefined;
        const ticket = await this.deps.creativeWorkspaces.awaitOpenTicket(timeoutMs, deliverableId);
        const workspaceDir = this.deps.creativeWorkspaces.getWorkspaceDir();
        const screenshotAbsPath = ticket?.screenshotRelPath
          ? path.join(workspaceDir, ticket.screenshotRelPath).replace(/\\/g, '/')
          : null;
        return {
          woken: Boolean(ticket),
          ticket,
          screenshotAbsPath,
          agentsMdPath: this.deps.creativeWorkspaces.getAgentsMdPath(),
          workspaceDir,
        };
      }

      case 'creative_resolve_mention': {
        if (!this.deps.creativeWorkspaces) throw new Error('CreativeFilesystemService not enabled');
        const ticketId = String(args.ticketId ?? '').trim();
        const summary = String(args.summary ?? '').trim();
        if (!ticketId || !summary) throw new Error('ticketId and summary are required');
        const res = await this.deps.creativeWorkspaces.resolveInboxTicket({
          ticketId,
          summary,
          markDeliverableInReview: Boolean(args.markDeliverableInReview),
        });
        return { ok: true, ticket: res.ticket };
      }

      case 'creative_run_workshop': {
        if (!this.deps.workshopHub) throw new Error('WorkshopHubService not enabled');
        const workshopId = String(args.workshopId ?? '').trim();
        const inputs = args.inputs && typeof args.inputs === 'object' ? (args.inputs as Record<string, unknown>) : {};
        const deliverableId = typeof args.deliverableId === 'string' ? args.deliverableId : undefined;
        return this.deps.workshopHub.runWorkshop({
          workshopId,
          inputs,
          deliverableId,
          actorId: 'agent:mcp',
        });
      }

      case 'creative_inspect_runtime': {
        if (!this.deps.devtools) return { connected: false };
        const action = String(args.action ?? 'status');
        if (action === 'status') {
          return this.deps.devtools.getStatus();
        }
        if (action === 'semantic_tree') {
          const live = await this.deps.devtools.inspectRuntime(true);
          return live.ok ? live.data : { ...this.deps.devtools.getStatus(), error: live.error };
        }
        if (action === 'capture_screenshot') {
          const pick = await this.deps.devtools.pickRuntimeAt(0.5, 0.5);
          return pick.ok ? pick.data : { ok: false, error: pick.error };
        }
        if (action === 'apply_overlay') {
          const targetKey = String(args.targetKey ?? '').trim();
          const artifactRelPath = typeof args.artifactRelPath === 'string' ? args.artifactRelPath.replace(/^artifacts\//, '') : '';
          const meta = this.deps.getDaemonMeta();
          const artifactUrl = artifactRelPath
            ? `http://127.0.0.1:${meta.port}/creative-artifacts/${artifactRelPath}`
            : undefined;
          return this.deps.devtools.applySessionOverlay({
            kind: artifactRelPath.endsWith('.json') ? 'ui-theme' : 'glb',
            targetKey,
            artifactUrl,
            deliverableId: typeof args.deliverableId === 'string' ? args.deliverableId : undefined,
          });
        }
        if (action === 'clear_overlay') {
          const targetKey = typeof args.targetKey === 'string' ? args.targetKey : undefined;
          return this.deps.devtools.clearSessionOverlay(targetKey);
        }
        throw new Error(`Unsupported creative_inspect_runtime action "${action}"`);
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  }
}
