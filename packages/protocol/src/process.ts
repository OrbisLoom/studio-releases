export type GameplayProcessStatus = 'draft' | 'clarifying' | 'ready' | 'realized';

export interface ProcessQuestion {
  id: string;
  question: string;
  options: string[];
  recommended: string;
  answer: string;
}

export interface ProcessTunableParam {
  key: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  targetEntityId: string;
  targetComponent: string;
}

/**
 * Canonical Natural-Language Gameplay Process Card (`logic/processes/<id>.md`).
 * - Normalized against single defaults table (`PROCESS_CARD_DEFAULTS`).
 * - When `status === 'realized'`, `triggers / emits / reads / writes / systemNames`
 *   are automatically reconciled from linked real TypeScript scripts / Vertecs runtime.
 */
export interface GameplayProcessCard {
  id: string;
  title: string;
  status: GameplayProcessStatus;
  enabled: boolean;
  rawIdea: string;
  summary: string;
  questions: ProcessQuestion[];
  triggers: string[];
  emits: string[];
  reads: string[];
  writes: string[];
  params: ProcessTunableParam[];
  scripts: string[];
  /** Canonical Vertecs hot-swap plugin slot bound 1:1 to this process card (e.g. `gameplay.fishing`). */
  slot?: string;
  scriptHash: string;
  drifted: boolean;
  pluginIds: string[];
  systemNames: string[];
  updatedAt: string;
}

export interface RuntimeIntrospectionReport {
  plugins: Array<{ id: string; slot?: string; enabled: boolean }>;
  systems: Array<{ name: string; phase: string; enabled: boolean }>;
  commands: string[];
  eventCounts: Record<string, number>;
}

export interface LivePulseEvent {
  channel: string;
  payload?: unknown;
  timestamp: number;
}

const VALID_STATUSES = new Set<GameplayProcessStatus>(['draft', 'clarifying', 'ready', 'realized']);

export const PROCESS_CARD_DEFAULTS: Omit<GameplayProcessCard, 'id' | 'updatedAt'> = {
  title: 'Untitled Gameplay',
  status: 'draft',
  enabled: true,
  rawIdea: '',
  summary: '',
  questions: [],
  triggers: [],
  emits: [],
  reads: [],
  writes: [],
  params: [],
  scripts: [],
  scriptHash: '',
  drifted: false,
  pluginIds: [],
  systemNames: [],
};

function cleanStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return Array.from(
    new Set(
      val
        .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        .map((x) => x.trim()),
    ),
  );
}

function normalizeQuestion(raw: unknown, idx: number): ProcessQuestion | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  const question = typeof src.question === 'string' ? src.question.trim() : '';
  if (!question) return null;
  const options = cleanStringArray(src.options);
  const recommended =
    typeof src.recommended === 'string' && src.recommended.trim()
      ? src.recommended.trim()
      : options[0] ?? '';
  return {
    id: typeof src.id === 'string' && src.id.trim() ? src.id.trim() : `q${idx + 1}`,
    question,
    options,
    recommended,
    answer: typeof src.answer === 'string' ? src.answer.trim() : '',
  };
}

function normalizeParam(raw: unknown): ProcessTunableParam | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  const key = typeof src.key === 'string' ? src.key.trim() : '';
  if (!key) return null;
  const value = typeof src.value === 'number' && Number.isFinite(src.value) ? src.value : 0;
  const min = typeof src.min === 'number' && Number.isFinite(src.min) ? src.min : 0;
  const max = typeof src.max === 'number' && Number.isFinite(src.max) ? src.max : Math.max(10, value * 2 || 10);
  const step = typeof src.step === 'number' && Number.isFinite(src.step) && src.step > 0 ? src.step : 0.1;
  return {
    key,
    label: typeof src.label === 'string' && src.label.trim() ? src.label.trim() : key,
    value,
    min,
    max: max > min ? max : min + 1,
    step,
    targetEntityId: typeof src.targetEntityId === 'string' ? src.targetEntityId.trim() : '',
    targetComponent: typeof src.targetComponent === 'string' ? src.targetComponent.trim() : '',
  };
}

/**
 * Normalizes any raw GameplayProcessCard against PROCESS_CARD_DEFAULTS.
 * Strictly drops unknown keys (zero legacy version-compat shims).
 */
export function normalizeProcessCard(raw: Partial<GameplayProcessCard> & Record<string, unknown>): GameplayProcessCard {
  const now = new Date().toISOString();
  const id =
    typeof raw.id === 'string' && raw.id.trim()
      ? raw.id.trim().replace(/[^a-zA-Z0-9_-]+/g, '_')
      : `proc_${Date.now().toString(36)}`;
  const status: GameplayProcessStatus =
    typeof raw.status === 'string' && VALID_STATUSES.has(raw.status as GameplayProcessStatus)
      ? (raw.status as GameplayProcessStatus)
      : PROCESS_CARD_DEFAULTS.status;

  const questions = Array.isArray(raw.questions)
    ? raw.questions
        .map((q, i) => normalizeQuestion(q, i))
        .filter((q): q is ProcessQuestion => q !== null)
    : [];

  const params = Array.isArray(raw.params)
    ? raw.params
        .map((p) => normalizeParam(p))
        .filter((p): p is ProcessTunableParam => p !== null)
    : [];

  return {
    id,
    title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : PROCESS_CARD_DEFAULTS.title,
    status,
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : PROCESS_CARD_DEFAULTS.enabled,
    rawIdea: typeof raw.rawIdea === 'string' ? raw.rawIdea : '',
    summary: typeof raw.summary === 'string' ? raw.summary : '',
    questions,
    triggers: cleanStringArray(raw.triggers),
    emits: cleanStringArray(raw.emits),
    reads: cleanStringArray(raw.reads),
    writes: cleanStringArray(raw.writes),
    params,
    scripts: cleanStringArray(raw.scripts),
    scriptHash: typeof raw.scriptHash === 'string' ? raw.scriptHash : '',
    drifted: typeof raw.drifted === 'boolean' ? raw.drifted : false,
    pluginIds: cleanStringArray(raw.pluginIds),
    systemNames: cleanStringArray(raw.systemNames),
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : now,
  };
}
