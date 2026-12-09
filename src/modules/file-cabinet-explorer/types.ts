export interface ExplorerFolder {
  id: string;
  name: string;
  parent?: string;
  isPrivate?: boolean;
  fileCount?: number;
  subfolderCount?: number;
  lastModified?: string;
  children?: ExplorerFolder[];
  isExpanded?: boolean;
  hasChildren?: boolean;
}

export interface ExplorerFile {
  id: string;
  name: string;
  folderId: string;
  size: number;
  type: string;
  extension: string;
  url: string;
  lastModified: string;
  isOnline?: boolean;
  description?: string;
}

export type ViewMode = 'list' | 'grid';

export type SortField = 'name' | 'type' | 'size' | 'lastModified' | 'id';
export type SortDirection = 'asc' | 'desc';

export interface UploadQueueItem {
  id: string;
  file: File;
  targetFolderId: string;
  status: 'pending' | 'uploading' | 'completed' | 'error';
  progress?: number;
  errorMessage?: string;
}

export interface ExplorerState {
  currentFolderId: string;
  currentFolderPath: ExplorerFolder[];
  folders: Map<string, ExplorerFolder>;
  rootFolders: ExplorerFolder[];
  files: ExplorerFile[];
  selectedFileId?: string;
  selectedFile?: ExplorerFile;
  searchQuery: string;
  viewMode: ViewMode;
  sortField: SortField;
  sortDirection: SortDirection;
  isInspectorOpen: boolean;
  isTreeOpen: boolean;
  isLoading: boolean;
  isUsingFallback: boolean;
  uploadQueue: UploadQueueItem[];
}
