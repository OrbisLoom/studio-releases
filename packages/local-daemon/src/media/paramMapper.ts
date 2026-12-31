import type {
  MediaModelSchema,
  MediaParamField,
  OrbisImageRequest,
  OrbisVideoRequest,
} from '@orbisloom/studio-protocol';

interface JsonSchemaProp {
  type?: string;
  title?: string;
  description?: string;
  enum?: Array<string | number>;
  default?: unknown;
  minimum?: number;
  maximum?: number;
  anyOf?: JsonSchemaProp[];
  oneOf?: JsonSchemaProp[];
}

interface RawModelSchema {
  description?: string;
  properties?: Record<string, JsonSchemaProp>;
  required?: string[];
}

/** Keys handled by dedicated top-level prompt / media-reference inputs in Studio UI */
const TOP_LEVEL_SKIP_UI = new Set([
  'prompt',
  'image',
  'images',
  'image_list',
  'reference_images',
  'ref_images',
  'image_url',
  'source_image',
  'mask',
  'first_frame',
  'first_frame_image',
  'start_frame_image',
  'last_frame',
  'last_frame_image',
  'tail_frame_image',
  'image_tail',
  'video',
  'video_list',
  'ref_video',
  'video_uri',
  'audio_list',
  'original_unit_data',
  // Server/transport plumbing fields hidden from human UI (still available in rawProperties)
  'stream',
  'user',
  'partial_images',
  'callback_url',
  'output_uri_prefix',
  'include_thoughts',
]);

const CANONICAL_KEY_HINTS: Record<string, string> = {
  aspect_ratio: 'aspectRatio',
  ratio: 'aspectRatio',
  resolution: 'resolution',
  image_size: 'resolution',
  size: 'aspectRatio',
  quality: 'quality',
  background: 'background',
  transparent_background: 'background',
  remove_background: 'background',
  output_format: 'outputFormat',
  format: 'outputFormat',
  seed: 'seed',
  negative_prompt: 'negativePrompt',
  neg_prompt: 'negativePrompt',
  input_fidelity: 'referenceStrength',
  strength: 'referenceStrength',
  image_strength: 'referenceStrength',
  duration: 'durationSec',
  duration_seconds: 'durationSec',
  generate_audio: 'withAudio',
  enable_audio: 'withAudio',
  sound: 'withAudio',
  audio: 'withAudio',
};

function unwrapProp(raw: JsonSchemaProp): JsonSchemaProp {
  if (raw.type || raw.enum) return raw;
  const variants = raw.anyOf ?? raw.oneOf ?? [];
  const nonNull = variants.find((v) => v.type !== 'null');
  return nonNull ? { ...raw, ...nonNull } : raw;
}

export function parseProviderSchema(
  provider: string,
  model: string,
  rawSchema: Record<string, unknown>,
): MediaModelSchema {
  const schema = (rawSchema ?? {}) as RawModelSchema;
  const props = schema.properties ?? {};
  const requiredSet = new Set(schema.required ?? []);
  const supportedSet = new Set<string>();
  const fields: MediaParamField[] = [];

  for (const [key, rawProp] of Object.entries(props)) {
    const canonical = CANONICAL_KEY_HINTS[key];
    if (canonical) supportedSet.add(canonical);

    if (TOP_LEVEL_SKIP_UI.has(key)) continue;

    const prop = unwrapProp(rawProp ?? {});
    const isEnum = Array.isArray(prop.enum) && prop.enum.length > 0;
    let type: MediaParamField['type'] = 'string';
    if (isEnum) {
      type = 'enum';
    } else if (prop.type === 'boolean') {
      type = 'boolean';
    } else if (prop.type === 'integer') {
      type = 'integer';
    } else if (prop.type === 'number') {
      type = 'number';
    } else if (prop.type === 'array') {
      type = 'array';
    } else if (prop.type === 'object') {
      type = 'object';
    }

    // Only expose scalar/enum fields directly in compact dynamic UI; keep complex ones in rawProperties
    if (type === 'array' || type === 'object') continue;

    fields.push({
      key,
      title: prop.title || key.replace(/_/g, ' '),
      description: prop.description,
      type,
      enumValues: isEnum ? prop.enum : undefined,
      defaultValue: prop.default,
      minimum: prop.minimum,
      maximum: prop.maximum,
      required: requiredSet.has(key),
      canonicalKey: canonical,
    });
  }

  return {
    provider,
    model,
    description: schema.description,
    supportedCanonical: Array.from(supportedSet),
    fields,
    rawProperties: props as Record<string, unknown>,
  };
}

function matchEnumValue(
  prop: JsonSchemaProp | undefined,
  desired: string | number,
): string | number | undefined {
  if (!prop) return undefined;
  const u = unwrapProp(prop);
  if (!Array.isArray(u.enum) || u.enum.length === 0) {
    if (u.type === 'integer' || u.type === 'number') {
      const n = Number(desired);
      return Number.isFinite(n) ? n : undefined;
    }
    return String(desired);
  }
  const desiredStr = String(desired).toLowerCase();
  const exact = u.enum.find((v) => String(v).toLowerCase() === desiredStr);
  if (exact !== undefined) return exact;
  // Common aliases (jpg <-> jpeg)
  if (desiredStr === 'jpg') {
    const alt = u.enum.find((v) => String(v).toLowerCase() === 'jpeg');
    if (alt !== undefined) return alt;
  }
  if (desiredStr === 'jpeg') {
    const alt = u.enum.find((v) => String(v).toLowerCase() === 'jpg');
    if (alt !== undefined) return alt;
  }
  return undefined;
}

function ratioNumeric(ratioStr: string): number | null {
  const m = ratioStr.match(/^(\d+(?:\.\d+)?)\s*[:x*]\s*(\d+(?:\.\d+)?)$/i);
  if (!m) return null;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (!a || !b) return null;
  return a / b;
}

function matchSizeFromRatio(prop: JsonSchemaProp | undefined, aspectRatio: string): string | undefined {
  if (!prop) return undefined;
  const u = unwrapProp(prop);
  if (!Array.isArray(u.enum)) return undefined;
  if (aspectRatio === 'auto' && u.enum.includes('auto')) return 'auto';
  const target = ratioNumeric(aspectRatio);
  if (!target) return undefined;

  let best: string | undefined;
  let bestDiff = Infinity;
  for (const val of u.enum) {
    const s = String(val);
    const r = ratioNumeric(s);
    if (!r) continue;
    const diff = Math.abs(Math.log(r / target));
    if (diff < bestDiff) {
      bestDiff = diff;
      best = s;
    }
  }
  return best;
}

export interface MappedParamsResult {
  params: Record<string, unknown>;
  appliedParams: Record<string, unknown>;
  ignoredParams: string[];
}

export function mapImageCanonicalToNative(
  req: OrbisImageRequest,
  rawProperties: Record<string, unknown>,
): MappedParamsResult {
  const props = rawProperties as Record<string, JsonSchemaProp>;
  const hasSchema = Object.keys(props).length > 0;
  const params: Record<string, unknown> = {};
  const appliedParams: Record<string, unknown> = {};
  const ignoredParams: string[] = [];

  const setIfAllowed = (nativeKey: string, val: unknown, canonicalName: string): boolean => {
    if (val === undefined) return false;
    if (hasSchema && !(nativeKey in props)) return false;
    params[nativeKey] = val;
    appliedParams[canonicalName] = { [nativeKey]: val };
    return true;
  };

  // 1. aspectRatio -> aspect_ratio | ratio | size (WxH closest enum)
  if (req.aspectRatio) {
    let ok = false;
    if ('aspect_ratio' in props) {
      const v = matchEnumValue(props.aspect_ratio, req.aspectRatio);
      if (v !== undefined) ok = setIfAllowed('aspect_ratio', v, 'aspectRatio');
    } else if ('ratio' in props) {
      const v = matchEnumValue(props.ratio, req.aspectRatio);
      if (v !== undefined) ok = setIfAllowed('ratio', v, 'aspectRatio');
    } else if ('size' in props) {
      const v = matchSizeFromRatio(props.size, req.aspectRatio);
      if (v !== undefined) ok = setIfAllowed('size', v, 'aspectRatio');
    }
    if (!ok && hasSchema) ignoredParams.push(`aspectRatio=${req.aspectRatio}`);
  }

  // 2. resolution -> resolution | image_size
  if (req.resolution) {
    let ok = false;
    for (const k of ['resolution', 'image_size']) {
      if (k in props) {
        const v = matchEnumValue(props[k], req.resolution);
        if (v !== undefined) {
          ok = setIfAllowed(k, v, 'resolution');
          break;
        }
      }
    }
    if (!ok && hasSchema) ignoredParams.push(`resolution=${req.resolution}`);
  }

  // 3. quality -> quality
  if (req.quality) {
    const v = 'quality' in props ? matchEnumValue(props.quality, req.quality) : undefined;
    if (v !== undefined) {
      setIfAllowed('quality', v, 'quality');
    } else if (hasSchema) {
      ignoredParams.push(`quality=${req.quality}`);
    }
  }

  // 4. background -> background | transparent_background | remove_background
  if (req.background) {
    let ok = false;
    if ('background' in props) {
      const v = matchEnumValue(props.background, req.background);
      if (v !== undefined) ok = setIfAllowed('background', v, 'background');
    } else if ('transparent_background' in props) {
      ok = setIfAllowed('transparent_background', req.background === 'transparent', 'background');
    } else if ('remove_background' in props) {
      ok = setIfAllowed('remove_background', req.background === 'transparent', 'background');
    }
    if (!ok && hasSchema) ignoredParams.push(`background=${req.background}`);
  }

  // 5. outputFormat -> output_format | format (auto-ensure png when transparent background requested)
  const desiredFmt =
    req.outputFormat ?? (req.background === 'transparent' ? 'png' : undefined);
  if (desiredFmt) {
    let ok = false;
    for (const k of ['output_format', 'format']) {
      if (k in props) {
        const v = matchEnumValue(props[k], desiredFmt);
        if (v !== undefined) {
          ok = setIfAllowed(k, v, 'outputFormat');
          break;
        }
      }
    }
    if (!ok && req.outputFormat && hasSchema) ignoredParams.push(`outputFormat=${req.outputFormat}`);
  }

  // 6. negativePrompt -> negative_prompt | neg_prompt
  if (req.negativePrompt?.trim()) {
    let ok = false;
    for (const k of ['negative_prompt', 'neg_prompt']) {
      if (k in props) {
        ok = setIfAllowed(k, req.negativePrompt.trim(), 'negativePrompt');
        break;
      }
    }
    if (!ok && hasSchema) ignoredParams.push('negativePrompt');
  }

  // 7. seed -> seed
  if (typeof req.seed === 'number' && Number.isFinite(req.seed)) {
    if (!setIfAllowed('seed', Math.floor(req.seed), 'seed') && hasSchema) {
      ignoredParams.push('seed');
    }
  }

  // 8. referenceStrength -> input_fidelity | strength | image_strength
  if (req.referenceStrength !== undefined) {
    let ok = false;
    if ('input_fidelity' in props) {
      const label =
        typeof req.referenceStrength === 'number'
          ? req.referenceStrength >= 0.6
            ? 'high'
            : 'low'
          : req.referenceStrength === 'high'
            ? 'high'
            : 'low';
      const v = matchEnumValue(props.input_fidelity, label);
      if (v !== undefined) ok = setIfAllowed('input_fidelity', v, 'referenceStrength');
    } else {
      const numVal =
        typeof req.referenceStrength === 'number'
          ? req.referenceStrength
          : req.referenceStrength === 'high'
            ? 0.85
            : req.referenceStrength === 'medium'
              ? 0.55
              : 0.25;
      for (const k of ['strength', 'image_strength', 'denoising_strength']) {
        if (k in props) {
          ok = setIfAllowed(k, numVal, 'referenceStrength');
          break;
        }
      }
    }
    if (!ok && hasSchema) ignoredParams.push(`referenceStrength=${req.referenceStrength}`);
  }

  // 9. Model-specific extras (whitelisted against live schema; overrides canonical if explicitly specified)
  if (req.extras) {
    for (const [k, v] of Object.entries(req.extras)) {
      if (v === undefined || v === '' || k === 'prompt' || k === 'n' || k === 'original_unit_data') continue;
      if (hasSchema && !(k in props)) {
        ignoredParams.push(`extras.${k}`);
        continue;
      }
      const prop = props[k];
      if (prop && (typeof v === 'string' || typeof v === 'number')) {
        const coerced = matchEnumValue(prop, v);
        params[k] = coerced !== undefined ? coerced : v;
      } else {
        params[k] = v;
      }
      appliedParams[`extras.${k}`] = params[k];
    }
  }

  return { params, appliedParams, ignoredParams };
}

export function mapVideoCanonicalToNative(
  req: OrbisVideoRequest,
  rawProperties: Record<string, unknown>,
): MappedParamsResult {
  const props = rawProperties as Record<string, JsonSchemaProp>;
  const hasSchema = Object.keys(props).length > 0;
  const params: Record<string, unknown> = {};
  const appliedParams: Record<string, unknown> = {};
  const ignoredParams: string[] = [];

  const setIfAllowed = (nativeKey: string, val: unknown, canonicalName: string): boolean => {
    if (val === undefined) return false;
    if (hasSchema && !(nativeKey in props)) return false;
    params[nativeKey] = val;
    appliedParams[canonicalName] = { [nativeKey]: val };
    return true;
  };

  if (req.aspectRatio) {
    let ok = false;
    for (const k of ['aspect_ratio', 'ratio']) {
      if (k in props) {
        const v = matchEnumValue(props[k], req.aspectRatio);
        if (v !== undefined) {
          ok = setIfAllowed(k, v, 'aspectRatio');
          break;
        }
      }
    }
    if (!ok && hasSchema) ignoredParams.push(`aspectRatio=${req.aspectRatio}`);
  }

  if (req.resolution) {
    let ok = false;
    for (const k of ['resolution', 'video_resolution']) {
      if (k in props) {
        const v = matchEnumValue(props[k], req.resolution);
        if (v !== undefined) {
          ok = setIfAllowed(k, v, 'resolution');
          break;
        }
      }
    }
    if (!ok && hasSchema) ignoredParams.push(`resolution=${req.resolution}`);
  }

  if (typeof req.durationSec === 'number') {
    let ok = false;
    for (const k of ['duration', 'duration_seconds']) {
      if (k in props) {
        const v = matchEnumValue(props[k], req.durationSec);
        if (v !== undefined) {
          ok = setIfAllowed(k, v, 'durationSec');
          break;
        }
      }
    }
    if (!ok && hasSchema) ignoredParams.push(`durationSec=${req.durationSec}`);
  }

  if (typeof req.withAudio === 'boolean') {
    let ok = false;
    for (const k of ['generate_audio', 'enable_audio', 'sound', 'audio']) {
      if (k in props) {
        ok = setIfAllowed(k, req.withAudio, 'withAudio');
        break;
      }
    }
    if (!ok && hasSchema) ignoredParams.push(`withAudio=${req.withAudio}`);
  }

  if (req.negativePrompt?.trim()) {
    let ok = false;
    for (const k of ['negative_prompt', 'neg_prompt']) {
      if (k in props) {
        ok = setIfAllowed(k, req.negativePrompt.trim(), 'negativePrompt');
        break;
      }
    }
    if (!ok && hasSchema) ignoredParams.push('negativePrompt');
  }

  if (typeof req.seed === 'number' && Number.isFinite(req.seed)) {
    if (!setIfAllowed('seed', Math.floor(req.seed), 'seed') && hasSchema) {
      ignoredParams.push('seed');
    }
  }

  if (req.extras) {
    for (const [k, v] of Object.entries(req.extras)) {
      if (v === undefined || v === '' || k === 'prompt' || k === 'original_unit_data') continue;
      if (hasSchema && !(k in props)) {
        ignoredParams.push(`extras.${k}`);
        continue;
      }
      const prop = props[k];
      if (prop && (typeof v === 'string' || typeof v === 'number')) {
        const coerced = matchEnumValue(prop, v);
        params[k] = coerced !== undefined ? coerced : v;
      } else {
        params[k] = v;
      }
      appliedParams[`extras.${k}`] = params[k];
    }
  }

  return { params, appliedParams, ignoredParams };
}
