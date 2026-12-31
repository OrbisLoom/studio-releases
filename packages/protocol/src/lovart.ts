import type { AssetEntry, BlobRef } from './project.js';

export type LovartAuthMode = 'none' | 'oauth' | 'aksk';

export interface LovartCredits {
  credits: number;
  member: boolean;
  concurrencyLimit?: number;
  homeUrl?: string;
}

export interface LovartAuthStatus {
  connected: boolean;
  authMode: LovartAuthMode;
  projectId?: string;
  hasRefreshToken?: boolean;
  expiresAt?: number;
  credits?: LovartCredits;
  error?: string;
}

export interface LovartGenerateImageRequest {
  prompt: string;
  model?: string;
  aspectRatio?: string;
  n?: number;
  refImages?: string[];
  refBlobRefs?: BlobRef[];
  params?: Record<string, unknown>;
  saveName?: string;
}

export interface LovartGenerateVideoRequest {
  prompt?: string;
  model?: string;
  firstFrame?: string;
  firstFrameBlobRef?: BlobRef;
  lastFrame?: string;
  aspectRatio?: string;
  duration?: number;
  params?: Record<string, unknown>;
  saveName?: string;
}

export interface LovartArtifactDTO {
  type: string;
  url: string;
  id?: string;
  width?: number;
  height?: number;
  coverUrl?: string;
  format?: string;
  durationSeconds?: number;
}

export type LovartJobStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'failed'
  | 'moderated'
  | 'canceled';

export interface LovartJobRecord {
  jobId: string;
  kind: 'image' | 'video';
  prompt: string;
  model?: string;
  taskIds: string[];
  projectId?: string;
  status: LovartJobStatus;
  error?: string;
  artifacts: LovartArtifactDTO[];
  savedAssets: AssetEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface LovartModelInfo {
  id: string;
  name: string;
  type: 'image' | 'video' | 'audio' | 'image-modify' | 'video-modify' | string;
  description?: string;
  membersOnly?: boolean;
  isDefault?: boolean;
}
