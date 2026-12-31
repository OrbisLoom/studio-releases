import type { BlobRef, OrbisProjectDoc, ProjectSummary, StorageDriverKind } from './project.js';

export interface BlobRecord {
  ref: BlobRef;
  sha256: string;
  mimeType: string;
  ext: string;
  sizeBytes: number;
}

export interface FileEntryInfo {
  path: string;
  sizeBytes: number;
  updatedAt: string;
}

export interface WorkspaceChangeEvent {
  projectId: string;
  path: string;
  kind: 'created' | 'modified' | 'deleted';
  timestamp: number;
}

export type WorkspaceChangeListener = (event: WorkspaceChangeEvent) => void;

/**
 * Storage Port decoupling OrbisLoom Studio from local disk, browser OPFS,
 * and future OrbisLoom Cloud Sync.
 */
export interface WorkspaceStoragePort {
  readonly kind: StorageDriverKind;

  listProjects(): Promise<ProjectSummary[]>;
  createProject(input: { name: string; directory?: string; template?: 'orbital-sandbox' | 'island-starter' }): Promise<{
    summary: ProjectSummary;
    doc: OrbisProjectDoc;
  }>;
  openProject(projectIdOrPath: string): Promise<{
    summary: ProjectSummary;
    doc: OrbisProjectDoc;
  }>;
  getActiveProject(): Promise<{ summary: ProjectSummary; doc: OrbisProjectDoc } | null>;

  readText(relPath: string): Promise<string | null>;
  writeText(relPath: string, content: string): Promise<{ rev: number }>;
  deleteFile(relPath: string): Promise<boolean>;
  listFiles(prefix?: string): Promise<FileEntryInfo[]>;

  putBlob(data: Uint8Array, mimeType: string, preferredExt?: string): Promise<BlobRecord>;
  getBlob(ref: BlobRef): Promise<{ data: Uint8Array; mimeType: string } | null>;
  hasBlob(ref: BlobRef): Promise<boolean>;

  onChange?(listener: WorkspaceChangeListener): () => void;
}
