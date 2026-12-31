import { PlayIcon, PlusIcon, TrashIcon } from '@orbisloom/icons';
import {
  Badge,
  Button,
  ColorField,
  IconButton,
  Input,
  NumberScrubInput,
  PropertyRow,
  Select,
  Slider,
  Switch,
} from '@orbisloom/ui';
import type { ReactNode } from 'react';
import { useI18n } from '../i18n';

export interface ComponentPresenterProps {
  entityId: string;
  componentKey: string;
  data: Record<string, unknown>;
  disabled: boolean;
  onChange: (nextData: Record<string, unknown>) => void;
}

export type ComponentPresenterRenderer = (props: ComponentPresenterProps) => ReactNode;

const registry = new Map<string, ComponentPresenterRenderer>();

/**
 * Tier 1 / Tier 2 Extensible Component Presenter Registry.
 * Plugins or domain packs can register bespoke editors for any ECS component key;
 * unregistered component keys automatically fall back to the Tier 0 Schema Auto-Form.
 */
export function registerComponentPresenter(componentKey: string, renderer: ComponentPresenterRenderer): void {
  registry.set(componentKey, renderer);
}

export function getComponentPresenter(componentKey: string): ComponentPresenterRenderer {
  return registry.get(componentKey) ?? GenericComponentAutoForm;
}

export function listRegisteredPresenters(): string[] {
  return Array.from(registry.keys());
}

function isHexColor(v: unknown): v is string {
  return typeof v === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v.trim());
}

/**
 * Tier 0 Zero-Code Auto-Form Presenter:
 * Automatically renders typed controls (`Switch`, `NumberScrubInput`, `ColorField`, `Input`)
 * for arbitrary open ECS `components[key]` data so both non-rendering Data Entities and
 * third-party plugin components are immediately editable in the Inspector.
 */
export function GenericComponentAutoForm({
  data,
  disabled,
  onChange,
}: ComponentPresenterProps): ReactNode {
  const entries = Object.entries(data);

  if (entries.length === 0) {
    return (
      <div className="text-ol-body-xs text-ol-text-tertiary py-1">
        Empty component (add a property or ask Director to populate fields).
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      {entries.map(([field, value]) => {
        if (typeof value === 'boolean') {
          return (
            <PropertyRow key={field} label={field}>
              <div className="flex justify-end">
                <Switch
                  checked={value}
                  disabled={disabled}
                  onCheckedChange={(checked) => onChange({ ...data, [field]: checked })}
                />
              </div>
            </PropertyRow>
          );
        }

        if (typeof value === 'number') {
          return (
            <PropertyRow key={field} label={field}>
              <NumberScrubInput
                value={value}
                step={Number.isInteger(value) ? 1 : 0.1}
                disabled={disabled}
                onChange={(nextVal) => onChange({ ...data, [field]: nextVal })}
              />
            </PropertyRow>
          );
        }

        if (isHexColor(value)) {
          return (
            <PropertyRow key={field} label={field}>
              <ColorField
                value={value}
                disabled={disabled}
                onChange={(nextColor) => onChange({ ...data, [field]: nextColor })}
              />
            </PropertyRow>
          );
        }

        if (typeof value === 'string') {
          return (
            <PropertyRow key={field} label={field}>
              <Input
                size="sm"
                disabled={disabled}
                value={value}
                onChange={(e) => onChange({ ...data, [field]: e.target.value })}
              />
            </PropertyRow>
          );
        }

        // Array or nested object fallback (editable JSON)
        return (
          <PropertyRow key={field} label={field} stacked>
            <Input
              size="sm"
              disabled={disabled}
              defaultValue={JSON.stringify(value)}
              onBlur={(e) => {
                try {
                  const parsed = JSON.parse(e.target.value);
                  onChange({ ...data, [field]: parsed });
                } catch {
                  // ignore invalid json draft
                }
              }}
              className="font-mono text-ol-mono-xs"
            />
          </PropertyRow>
        );
      })}
    </div>
  );
}

// ── Tier 2 Built-In Specialized Sub-Editors (ForgeBlueprint & CastVoice) ──────

interface ForgePartSpec {
  id: string;
  name: string;
  shape: 'box' | 'cylinder' | 'sphere' | 'roof';
  width: number;
  height: number;
  depth: number;
  elevationY: number;
  color: string;
}

function normalizeForgeParts(raw: unknown): ForgePartSpec[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item, idx) => {
    const p = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const shape =
      p.shape === 'cylinder' || p.shape === 'sphere' || p.shape === 'roof' ? p.shape : 'box';
    return {
      id: typeof p.id === 'string' && p.id ? p.id : `part_${idx + 1}`,
      name: typeof p.name === 'string' && p.name ? p.name : `Part ${idx + 1}`,
      shape,
      width: typeof p.width === 'number' && Number.isFinite(p.width) ? p.width : 2,
      height: typeof p.height === 'number' && Number.isFinite(p.height) ? p.height : 2,
      depth: typeof p.depth === 'number' && Number.isFinite(p.depth) ? p.depth : 2,
      elevationY: typeof p.elevationY === 'number' && Number.isFinite(p.elevationY) ? p.elevationY : 0,
      color: typeof p.color === 'string' && /^#[0-9a-f]{3,6}$/i.test(p.color) ? p.color : '#c4a484',
    };
  });
}

function ForgeBlueprintPresenter({ data, disabled, onChange }: ComponentPresenterProps): ReactNode {
  const { t } = useI18n();
  const parts = normalizeForgeParts(data.parts);
  const maxW = parts.reduce((m, p) => Math.max(m, p.width), 0);
  const maxD = parts.reduce((m, p) => Math.max(m, p.depth), 0);
  const maxH = parts.reduce((m, p) => Math.max(m, p.elevationY + p.height), 0);
  const hasGroundBase = parts.length === 0 || parts.some((p) => p.elevationY <= 0.05);

  const commitParts = (next: ForgePartSpec[]) => {
    onChange({
      ...data,
      parts: next,
      footprint: [Number(maxW.toFixed(2)), Number(maxD.toFixed(2))],
    });
  };

  const addPart = () => {
    const idx = parts.length + 1;
    commitParts([
      ...parts,
      {
        id: `part_${idx}`,
        name: idx === 1 ? 'Base Wall' : idx === 2 ? 'Roof' : `Part ${idx}`,
        shape: idx === 2 ? 'roof' : 'box',
        width: 3,
        height: idx === 2 ? 1.6 : 2.2,
        depth: 3,
        elevationY: idx === 2 ? 2.2 : 0,
        color: idx === 2 ? '#d4a359' : '#e5dfd3',
      },
    ]);
  };

  const updatePart = (idx: number, patch: Partial<ForgePartSpec>) => {
    const next = parts.map((p, i) => (i === idx ? { ...p, ...patch } : p));
    commitParts(next);
  };

  const removePart = (idx: number) => {
    commitParts(parts.filter((_, i) => i !== idx));
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-ol-body-sm font-medium text-ol-text-secondary">
          {t('presenter.forgeTitle')}
        </span>
        <Badge size="sm" tone={hasGroundBase ? 'success' : 'warning'}>
          {hasGroundBase ? t('presenter.forgeGroundedOk') : t('presenter.forgeFloating')}
        </Badge>
      </div>

      <div className="flex items-center justify-between text-ol-body-sm text-ol-text-tertiary px-2 py-1 rounded-ol-6 bg-ol-bg-overlay/50 border border-ol-border-l1">
        <span>{t('presenter.forgePartsCount', { count: parts.length })}</span>
        <span className="font-mono">
          {t('presenter.forgeFootprint', {
            w: maxW.toFixed(1),
            d: maxD.toFixed(1),
            h: maxH.toFixed(1),
          })}
        </span>
      </div>

      <div className="space-y-1.5">
        {parts.map((part, idx) => (
          <div
            key={part.id}
            className="rounded-ol-8 border border-ol-border-l1 bg-ol-bg-overlay/30 p-2 space-y-1.5"
          >
            <div className="flex items-center gap-1.5">
              <Input
                size="sm"
                value={part.name}
                disabled={disabled}
                onChange={(e) => updatePart(idx, { name: e.target.value })}
                className="flex-1"
              />
              <Select
                size="sm"
                value={part.shape}
                disabled={disabled}
                onValueChange={(v) => updatePart(idx, { shape: v as ForgePartSpec['shape'] })}
                options={[
                  { value: 'box', label: 'Box' },
                  { value: 'roof', label: 'Roof' },
                  { value: 'cylinder', label: 'Cylinder' },
                  { value: 'sphere', label: 'Sphere' },
                ]}
              />
              <IconButton
                size="xs"
                variant="ghost"
                aria-label="Remove part"
                disabled={disabled}
                onClick={() => removePart(idx)}
              >
                <TrashIcon size={12} />
              </IconButton>
            </div>

            <div className="grid grid-cols-4 gap-1">
              <NumberScrubInput
                prefix="W"
                value={part.width}
                min={0.1}
                step={0.1}
                disabled={disabled}
                onChange={(width) => updatePart(idx, { width })}
              />
              <NumberScrubInput
                prefix="H"
                value={part.height}
                min={0.1}
                step={0.1}
                disabled={disabled}
                onChange={(height) => updatePart(idx, { height })}
              />
              <NumberScrubInput
                prefix="D"
                value={part.depth}
                min={0.1}
                step={0.1}
                disabled={disabled}
                onChange={(depth) => updatePart(idx, { depth })}
              />
              <NumberScrubInput
                prefix="Y"
                value={part.elevationY}
                step={0.1}
                disabled={disabled}
                onChange={(elevationY) => updatePart(idx, { elevationY })}
              />
            </div>

            <ColorField
              value={part.color}
              disabled={disabled}
              onChange={(color) => updatePart(idx, { color })}
            />
          </div>
        ))}
      </div>

      <Button
        size="xs"
        variant="outline"
        className="w-full"
        disabled={disabled}
        leadIcon={<PlusIcon size={12} />}
        onClick={addPart}
      >
        {t('presenter.forgeAddPart')}
      </Button>
    </div>
  );
}

function playSynthPreview(spec: {
  waveform: OscillatorType;
  pitchHz: number;
  durationMs: number;
  vibratoHz: number;
  gain: number;
}): void {
  if (typeof window === 'undefined') return;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = spec.waveform;
    osc.frequency.setValueAtTime(spec.pitchHz, ctx.currentTime);

    if (spec.vibratoHz > 0.2) {
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.frequency.value = spec.vibratoHz;
      lfoGain.gain.value = Math.max(4, spec.pitchHz * 0.04);
      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);
      lfo.start();
      lfo.stop(ctx.currentTime + spec.durationMs / 1000);
    }

    const durSec = Math.max(0.06, spec.durationMs / 1000);
    amp.gain.setValueAtTime(0.001, ctx.currentTime);
    amp.gain.exponentialRampToValueAtTime(Math.max(0.02, Math.min(0.8, spec.gain)), ctx.currentTime + 0.02);
    amp.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + durSec);

    osc.connect(amp);
    amp.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + durSec + 0.02);
    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, spec.durationMs + 120);
  } catch {
    // ignore audio autoplay restriction in headless environments
  }
}

function CastVoicePresenter({ data, disabled, onChange }: ComponentPresenterProps): ReactNode {
  const { t } = useI18n();
  const waveform: OscillatorType =
    data.waveform === 'triangle' || data.waveform === 'sawtooth' || data.waveform === 'square'
      ? data.waveform
      : 'sine';
  const pitchHz = typeof data.pitchHz === 'number' ? data.pitchHz : 320;
  const durationMs = typeof data.durationMs === 'number' ? data.durationMs : 280;
  const vibratoHz = typeof data.vibratoHz === 'number' ? data.vibratoHz : 5;
  const gain = typeof data.gain === 'number' ? data.gain : 0.35;

  const patch = (next: Record<string, unknown>) => onChange({ ...data, ...next });

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-ol-body-sm font-medium text-ol-text-secondary">
          {t('presenter.castVoiceTitle')}
        </span>
        <Button
          size="xs"
          variant="highlight"
          leadIcon={<PlayIcon size={11} />}
          onClick={() => playSynthPreview({ waveform, pitchHz, durationMs, vibratoHz, gain })}
        >
          {t('presenter.castPreview')}
        </Button>
      </div>

      <PropertyRow label={t('presenter.castWaveform')}>
        <Select
          size="sm"
          value={waveform}
          disabled={disabled}
          onValueChange={(v) => patch({ waveform: v })}
          options={[
            { value: 'sine', label: 'Sine' },
            { value: 'triangle', label: 'Triangle' },
            { value: 'sawtooth', label: 'Sawtooth' },
            { value: 'square', label: 'Square' },
          ]}
        />
      </PropertyRow>

      <PropertyRow label={`${t('presenter.castPitch')}: ${Math.round(pitchHz)}`}>
        <Slider
          min={80}
          max={1200}
          step={10}
          disabled={disabled}
          value={[pitchHz]}
          onValueChange={([v]) => patch({ pitchHz: v })}
        />
      </PropertyRow>

      <PropertyRow label={`${t('presenter.castDuration')}: ${Math.round(durationMs)}`}>
        <Slider
          min={60}
          max={1500}
          step={20}
          disabled={disabled}
          value={[durationMs]}
          onValueChange={([v]) => patch({ durationMs: v })}
        />
      </PropertyRow>

      <PropertyRow label={`${t('presenter.castVibrato')}: ${vibratoHz.toFixed(1)}`}>
        <Slider
          min={0}
          max={20}
          step={0.5}
          disabled={disabled}
          value={[vibratoHz]}
          onValueChange={([v]) => patch({ vibratoHz: v })}
        />
      </PropertyRow>

      <PropertyRow label={`${t('presenter.castGain')}: ${gain.toFixed(2)}`}>
        <Slider
          min={0.05}
          max={0.8}
          step={0.05}
          disabled={disabled}
          value={[gain]}
          onValueChange={([v]) => patch({ gain: v })}
        />
      </PropertyRow>
    </div>
  );
}

registerComponentPresenter('ForgeBlueprint', ForgeBlueprintPresenter);
registerComponentPresenter('CastVoice', CastVoicePresenter);
