import type { AssetEntry, BlobRef } from './project.js';

export type MediaKind = 'image' | 'video' | 'audio' | 'image-modify' | 'video-modify' | string;

export type MediaReferenceInput = BlobRef | string;

export interface MediaProviderStatus {
  id: string;
  displayName: string;
  connected: boolean;
  authMode: 'none' | 'oauth' | 'aksk' | 'api-key' | 'local';
  isDefault: boolean;
  credits?: {
    credits: number;
    member?: boolean;
    concurrencyLimit?: number;
  };
  capabilities: {
    image: boolean;
    video: boolean;
    audio: boolean;
    oauth: boolean;
    aksk: boolean;
  };
  projectId?: string;
  error?: string;
}

export interface MediaModelInfo {
  id: string;
  provider: string;
  name: string;
  kind: MediaKind;
  description?: string;
  membersOnly?: boolean;
  isDefault?: boolean;
}

export interface MediaParamField {
  key: string;
  title: string;
  description?: string;
  type: 'string' | 'number' | 'integer' | 'boolean' | 'enum' | 'array' | 'object';
  enumValues?: Array<string | number>;
  defaultValue?: unknown;
  minimum?: number;
  maximum?: number;
  required?: boolean;
  /** Which OrbisLoom canonical parameter maps to this native key, if any */
  canonicalKey?: string;
}

export interface MediaModelSchema {
  provider: string;
  model: string;
  description?: string;
  /** Canonical parameters supported by this model */
  supportedCanonical: string[];
  /** Native fields suitable for dynamic UI controls & AI extras */
  fields: MediaParamField[];
  /** Raw provider JSON Schema properties for advanced inspection */
  rawProperties: Record<string, unknown>;
}

/**
 * Platform-agnostic OrbisLoom unified image generation request.
 * Callers (UI & AI Agents) use these canonical parameters regardless of backend provider.
 */
export interface OrbisImageRequest {
  provider?: string;
  model?: string;
  prompt: string;
  negativePrompt?: string;
  aspectRatio?: string;
  resolution?: string;
  quality?: string;
  background?: 'auto' | 'opaque' | 'transparent';
  outputFormat?: 'png' | 'webp' | 'jpg' | 'jpeg' | 'svg';
  count?: number;
  seed?: number;
  referenceStrength?: 'low' | 'medium' | 'high' | number;
  references?: MediaReferenceInput[];
  mask?: MediaReferenceInput;
  /** Model-specific native extra parameters (validated against describeModel schema) */
  extras?: Record<string, unknown>;
  saveName?: string;
}

/**
 * Platform-agnostic OrbisLoom unified video generation request.
 */
export interface OrbisVideoRequest {
  provider?: string;
  model?: string;
  prompt?: string;
  negativePrompt?: string;
  aspectRatio?: string;
  resolution?: string;
  durationSec?: number;
  withAudio?: boolean;
  firstFrame?: MediaReferenceInput;
  lastFrame?: MediaReferenceInput;
  references?: MediaReferenceInput[];
  refVideo?: MediaReferenceInput;
  seed?: number;
  extras?: Record<string, unknown>;
  saveName?: string;
}

export interface MediaArtifactDTO {
  type: string;
  url: string;
  id?: string;
  width?: number;
  height?: number;
  coverUrl?: string;
  format?: string;
  durationSeconds?: number;
}

export type MediaJobStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'failed'
  | 'moderated'
  | 'canceled';

export interface MediaJobRecord {
  jobId: string;
  provider: string;
  kind: 'image' | 'video';
  prompt: string;
  model?: string;
  taskIds: string[];
  status: MediaJobStatus;
  error?: string;
  appliedParams?: Record<string, unknown>;
  ignoredParams?: string[];
  artifacts: MediaArtifactDTO[];
  savedAssets: AssetEntry[];
  createdAt: string;
  updatedAt: string;
}
