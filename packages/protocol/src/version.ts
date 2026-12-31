export interface VersionSnapshot {
  hash: string;
  shortHash: string;
  message: string;
  timestamp: string;
  branch: string;
}

export interface BranchInfo {
  name: string;
  current: boolean;
  headHash: string;
}

export interface SemanticEntityChange {
  id: string;
  name: string;
  kind: 'added' | 'removed' | 'modified';
  changedFields?: string[];
}

export interface SemanticAssetChange {
  id: string;
  name: string;
  kind: 'added' | 'removed' | 'modified';
}

export interface SemanticWorldDiff {
  fromRef: string;
  toRef: string;
  entities: SemanticEntityChange[];
  assets: SemanticAssetChange[];
  changedFiles: string[];
  summary: string;
}

export interface VersionHistoryResponse {
  initialized: boolean;
  currentBranch: string;
  dirty: boolean;
  snapshots: VersionSnapshot[];
  branches: BranchInfo[];
}
