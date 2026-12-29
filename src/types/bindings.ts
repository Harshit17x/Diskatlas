/**
 * Rust to TypeScript type contracts.
 * Matches structs defined in src-tauri/src/models/
 */

export type DriveType =
  | 'internalHdd'
  | 'internalSsd'
  | 'externalHdd'
  | 'externalSsd'
  | 'usb'
  | 'sdCard'
  | 'network'
  | 'optical'
  | 'ram'
  | 'unknown';

export interface DriveInfo {
  id: string;               // e.g. "C:", "/dev/disk1s1"
  name: string;             // Volume name or label e.g. "Windows", "Macintosh HD"
  driveLetter: string | null; // e.g. "C:", "D:"
  mountPoint: string;       // e.g. "C:\\", "/"
  fileSystem: string | null;// e.g. "NTFS", "APFS", "FAT32"
  totalBytes: number | null; // null if unmounted, empty optical tray, or inaccessible
  availableBytes: number | null;
  usedBytes: number | null;
  usedPercent: number | null;
  driveType: DriveType;
  volumeId: string | null;  // Serial number or GUID
  isRemovable: boolean;
  isSystem: boolean;
  isReadOnly: boolean;
}

export interface DriveDetails {
  drive: DriveInfo;
  busType: string | null;   // e.g. "NVMe", "USB", "SATA", "Apple Fabric"
  serialNumber: string | null;
  sectorsPerCluster: number | null;
  bytesPerSector: number | null;
  isEncrypted: boolean | null;
  flags: string[];
}

export interface SystemInfo {
  osName: string;           // "Windows 11 Pro", "macOS 15.0"
  osVersion: string;
  kernelVersion: string;
  hostName: string;
  arch: string;             // "x86_64", "aarch64"
  cpuCount: number;
  totalMemoryBytes: number;
  appVersion: string;
}

export interface DatabaseHealth {
  status: 'healthy' | 'degraded' | 'error';
  migrationVersion: number;
  dbPath: string;
  tablesCount: number;
  dbSizeBytes?: number;
  walSizeBytes?: number;
  message?: string;
}

export interface DatabaseIntegrityReport {
  ok: boolean;
  details: string[];
  dbSizeBytes: number;
  walSizeBytes: number;
}

export interface DatabaseMaintenanceReport {
  ok: boolean;
  previousBytes: number;
  currentBytes: number;
  reclaimedBytes: number;
  message: string;
}

export interface AppError {
  code: string;
  message: string;
  details?: string;
}

export type ScanStatus =
  | 'queued'
  | 'running'
  | 'paused'
  | 'completed'
  | 'completedWithErrors'
  | 'cancelled'
  | 'failed'
  | 'interrupted';

export interface ScanProgress {
  sessionId: string;
  driveId: string;
  rootPath: string;
  status: ScanStatus;
  filesScanned: number;
  dirsScanned: number;
  bytesScanned: number;
  errorCount: number;
  currentPath: string;
  currentFile?: string | null;
  recentFiles?: string[];
  elapsedMillis: number;
}

export interface ScanFileItem {
  id: number;
  sessionId: string;
  path: string;
  name: string;
  extension: string | null;
  parentPath: string;
  sizeBytes: number;
  allocatedBytes: number | null;
  createdAt: number | null;
  modifiedAt: number | null;
  isHidden: boolean;
  isSystem: boolean;
  isSymlink: boolean;
}

export interface ScanFilePage {
  items: ScanFileItem[];
  /** Files under 1 MB in the same scope, counted but not listed individually. */
  smallFileCount: number;
  smallFileBytes: number;
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface ScanSummary {
  sessionId: string;
  driveId: string;
  rootPath: string;
  status: ScanStatus;
  totalFiles: number;
  totalDirs: number;
  totalBytes: number;
  errorCount: number;
  durationMillis: number;
}

export interface ScanSessionRecord {
  id: string;
  driveId: string;
  driveLabel: string | null;
  rootPath: string;
  status: ScanStatus;
  totalFiles: number;
  totalDirectories: number;
  totalBytes: number;
  errorCount: number;
  startedAt: string;
  completedAt: string | null;
  durationMillis: number | null;
}

export interface ScanSessionPage {
  items: ScanSessionRecord[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface CategorySummaryItem {
  category: string;
  fileCount: number;
  totalBytes: number;
  percentageBytes: number;
}

export interface DirectoryRecord {
  path: string;
  name: string;
  totalSizeBytes: number;
  fileCount: number;
  dirCount: number;
}

export interface ScanErrorItem {
  path: string;
  errorType: string;
  message: string;
  occurredAt: string;
}

export interface StorageSnapshotRecord {
  id: string;
  sessionId: string | null;
  driveId: string;
  label: string;
  rootPath: string;
  totalFiles: number;
  totalDirectories: number;
  totalBytes: number;
  createdAt: string;
}

export interface SessionDetails {
  session: ScanSessionRecord;
  categories: CategorySummaryItem[];
  topDirectories: DirectoryRecord[];
  errorSamples: ScanErrorItem[];
}

export interface CategoryDeltaItem {
  category: string;
  baselineBytes: number;
  targetBytes: number;
  deltaBytes: number;
  baselineFiles: number;
  targetFiles: number;
  deltaFiles: number;
}

export interface DirectoryDeltaItem {
  path: string;
  baselineSizeBytes: number;
  targetSizeBytes: number;
  deltaBytes: number;
}

export interface FileModifiedItem {
  path: string;
  name: string;
  extension: string | null;
  baselineSizeBytes: number;
  targetSizeBytes: number;
  sizeDeltaBytes: number;
  modifiedAt: number | null;
}

export interface ScanComparisonResult {
  baselineSession: ScanSessionRecord;
  targetSession: ScanSessionRecord;
  sizeDeltaBytes: number;
  filesDelta: number;
  directoriesDelta: number;
  durationDeltaMillis: number | null;
  categoryDeltas: CategoryDeltaItem[];
  directoryDeltas: DirectoryDeltaItem[];
  addedFilesCount: number;
  removedFilesCount: number;
  modifiedFilesCount: number;
  addedFilesSample: ScanFileItem[];
  removedFilesSample: ScanFileItem[];
  modifiedFilesSample: FileModifiedItem[];
  /** False when an older scan kept only its totals. */
  foldersComparable: boolean;
  filesComparable: boolean;
}

export type StorageCategoryKey =
  | 'os'
  | 'applications'
  | 'developer'
  | 'temporary'
  | 'documents'
  | 'images'
  | 'videos'
  | 'audio'
  | 'archives'
  | 'browsers'
  | 'cloud'
  | 'gaming'
  | 'backups'
  | 'vm_emulators'
  | 'hidden'
  | 'unknown';

export interface SubcategoryStatItem {
  subcategory: string;
  fileCount: number;
  totalBytes: number;
}

export interface AppStatItem {
  appName: string;
  fileCount: number;
  totalBytes: number;
}

export interface CategoryStatItem {
  category: string;
  label: string;
  fileCount: number;
  dirCount: number;
  totalBytes: number;
  percentageBytes: number;
  avgConfidence: number;
  subcategories: SubcategoryStatItem[];
  topApps: AppStatItem[];
}

export interface StorageAnalysisProfile {
  sessionId: string;
  driveId: string;
  totalFiles: number;
  totalBytes: number;
  categories: CategoryStatItem[];
  classifiedPercent: number;
  overallConfidence: number;
}

export interface CategoryOverrideRule {
  id: number;
  pattern: string;
  category: string;
  subcategory: string | null;
  createdAt: string;
}

export interface DeveloperProjectItem {
  id: string;
  sessionId: string;
  name: string;
  rootPath: string;
  ecosystem: string;
  dependencyBytes: number;
  cacheBytes: number;
  buildOutputBytes: number;
  totalBytes: number;
  fileCount: number;
  lastModifiedAt: number | null;
  confidence: number;
}

export interface DeveloperEcosystemSummary {
  ecosystem: string;
  projectCount: number;
  totalBytes: number;
  dependencyBytes: number;
  cacheBytes: number;
  buildBytes: number;
}

export interface DockerStorageInfo {
  isAvailable: boolean;
  imagesBytes: number;
  imagesCount: number;
  containersBytes: number;
  containersCount: number;
  volumesBytes: number;
  volumesCount: number;
  buildCacheBytes: number;
  totalBytes: number;
  statusMessage: string;
}

export interface GlobalToolCacheItem {
  tool: string;
  path: string;
  sizeBytes: number;
  fileCount: number;
  exists: boolean;
}

export interface DeveloperAnalysisProfile {
  sessionId: string;
  totalDeveloperBytes: number;
  totalProjects: number;
  ecosystems: DeveloperEcosystemSummary[];
  projects: DeveloperProjectItem[];
  docker: DockerStorageInfo;
  globalCaches: GlobalToolCacheItem[];
}

// ==========================================
// PHASE 8: ADVANCED STORAGE ANALYSIS TYPES
// ==========================================

export interface LargeFileItem {
  id: number;
  sessionId: string;
  path: string;
  name: string;
  extension: string | null;
  sizeBytes: number;
  category: string | null;
  modifiedAt: number | null;
  isHidden: boolean;
  isSystem: boolean;
}

export interface LargeFilesQuery {
  sessionId?: string;
  minSizeBytes?: number;
  extension?: string;
  pathFilter?: string;
  sortBy?: 'size_desc' | 'size_asc' | 'modified_desc' | 'name_asc';
  page: number;
  pageSize: number;
}

export interface LargeFilesResponse {
  items: LargeFileItem[];
  totalItems: number;
  totalBytes: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface HiddenItem {
  id: number;
  path: string;
  name: string;
  isDirectory: boolean;
  sizeBytes: number;
  modifiedAt: number | null;
  hiddenType: 'system_protected' | 'user_hidden' | 'dotfile' | 'app_hidden' | string;
  protectionLevel: 'system_protected' | 'user_managed' | 'app_managed' | string;
  safetyNote: string;
}

export interface HiddenFilesQuery {
  sessionId?: string;
  filterType?: string;
  search?: string;
  page: number;
  pageSize: number;
}

export interface HiddenFilesResponse {
  items: HiddenItem[];
  totalItems: number;
  totalBytes: number;
  systemProtectedBytes: number;
  userHiddenBytes: number;
  dotfilesBytes: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface DuplicateFileItem {
  id: number;
  path: string;
  name: string;
  sizeBytes: number;
  modifiedAt: number | null;
  createdAt: number | null;
}

export interface DuplicateGroup {
  hash: string;
  unitSizeBytes: number;
  copiesCount: number;
  wastedBytes: number;
  sampleName: string;
  files: DuplicateFileItem[];
}

export interface DuplicateSearchQuery {
  sessionId?: string;
  minSizeBytes?: number;
  extension?: string;
  limitGroups?: number;
}

export interface DuplicateSearchResponse {
  groups: DuplicateGroup[];
  totalDuplicateFiles: number;
  totalWastedBytes: number;
  groupsCount: number;
  hashingAlgorithm: string;
}

export interface ForgottenFileItem {
  id: number;
  path: string;
  name: string;
  extension: string | null;
  sizeBytes: number;
  modifiedAt: number | null;
  ageDays: number;
  signalType: 'old_download' | 'old_installer' | 'old_backup' | 'old_archive' | 'stale_build_artifact' | string;
  safetyHeuristic: string;
}

export interface ForgottenFilesQuery {
  sessionId?: string;
  minAgeDays?: number;
  signalType?: string;
  page: number;
  pageSize: number;
}

export interface ForgottenFilesResponse {
  items: ForgottenFileItem[];
  totalItems: number;
  totalBytes: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface UnknownStorageItem {
  path: string;
  isDirectory: boolean;
  sizeBytes: number;
  fileCount: number;
  extension: string | null;
  modifiedAt: number | null;
  confidence: number;
}

export interface UnknownStorageResponse {
  items: UnknownStorageItem[];
  totalUnknownBytes: number;
  totalUnknownFiles: number;
  topUnknownDirectories: UnknownStorageItem[];
}

// ==========================================
// PHASE 9: STORAGE INTELLIGENCE TYPES
// ==========================================

export type RecommendationGroup =
  | 'safe_to_review'
  | 'review_required'
  | 'system_protected'
  | 'move_or_archive'
  | 'uninstall_official';

export type RiskLevel = 'none' | 'low' | 'moderate' | 'high' | 'critical';

export interface StorageRecommendation {
  id: string;
  sessionId: string;
  path: string;
  name: string;
  sizeBytes: number;
  category: string;
  group: RecommendationGroup;
  riskLevel: RiskLevel;
  reason: string;
  confidence: number;
  recoverableBytes: number;
  expectedConsequences: string;
  recommendedAction: string;
  createdAt: string;
}

export interface StorageFinding {
  id: string;
  title: string;
  description: string;
  severity: 'info' | 'advisory' | 'warning';
  impactBytes: number;
  affectedItemsCount: number;
  findingType: string;
}

export interface StorageConsumer {
  path: string;
  name: string;
  sizeBytes: number;
  category: string;
  percentageOfUsed: number;
  isDirectory: boolean;
  explanation: string;
}

export interface GroupSummaryItem {
  group: string;
  count: number;
  totalBytes: number;
  recoverableBytes: number;
}

export interface StorageIntelligenceProfile {
  sessionId: string;
  driveId: string;
  totalScannedBytes: number;
  potentialReclaimableBytes: number;
  safeReclaimableBytes: number;
  reviewRequiredBytes: number;
  systemProtectedBytes: number;
  findings: StorageFinding[];
  largestConsumers: StorageConsumer[];
  groupSummaries: Record<string, GroupSummaryItem>;
}

export interface RecommendationsQuery {
  sessionId?: string;
  group?: string;
  riskLevel?: string;
  search?: string;
  page: number;
  pageSize: number;
}

export interface RecommendationsResponse {
  items: StorageRecommendation[];
  totalItems: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

// ==========================================
// PHASE 10: STORAGE VISUALIZATION & ANALYTICS
// ==========================================

export interface HierarchicalNode {
  name: string;
  path: string;
  value: number;
  category: string | null;
  isDirectory: boolean;
  fileCount: number | null;
  sessionId?: string | null;
  isSynthetic?: boolean;
  children?: HierarchicalNode[];
}

export interface HierarchicalQuery {
  sessionId?: string;
  rootPath?: string;
  maxDepth?: number;
  minBytesThreshold?: number;
}

export interface ExtensionDistItem {
  extension: string;
  fileCount: number;
  totalBytes: number;
  percentage: number;
}

export interface AppStorageItem {
  appName: string;
  fileCount: number;
  totalBytes: number;
  percentage: number;
}

export interface LargestDirItem {
  path: string;
  name: string;
  totalBytes: number;
  fileCount: number;
  dirCount: number;
  percentage: number;
}

export interface CategoryChartItem {
  category: string;
  fileCount: number;
  totalBytes: number;
  percentage: number;
}

export interface StorageAnalyticsData {
  sessionId: string;
  totalBytes: number;
  totalFiles: number;
  categoryDistribution: CategoryChartItem[];
  extensionDistribution: ExtensionDistItem[];
  largestDirectories: LargestDirItem[];
  applicationStorage: AppStorageItem[];
  developerStorage: DeveloperEcosystemSummary[];
  historyTrends: StorageSnapshotRecord[];
}

// ==========================================
// PHASE 11: SAFE CLEANUP CENTER TYPES
// ==========================================

export interface CleanupItemCandidate {
  id: string;
  path: string;
  name: string;
  sizeBytes: number;
  category: string;
  group: 'safe_to_review' | 'review_required' | 'system_protected' | 'move_or_archive' | 'uninstall_official';
  riskLevel: 'none' | 'low' | 'moderate' | 'high' | 'critical';
  reason: string;
  confidence: number;
  recoverableBytes: number;
  expectedConsequences: string;
  recommendedAction: string;
  isCloudSynced: boolean;
  cloudWarning?: string | null;
  isBlocked: boolean;
  blockReason?: string | null;
  selected: boolean;
  existsOnDisk: boolean;
}

export interface CleanupPlan {
  batchId: string;
  sessionId: string;
  candidates: CleanupItemCandidate[];
  totalItems: number;
  totalBytes: number;
  selectedItems: number;
  selectedBytes: number;
  safeItems: number;
  safeBytes: number;
  reviewRequiredItems: number;
  reviewRequiredBytes: number;
  blockedItems: number;
  hasCloudSynced: boolean;
}

export interface ExecuteCleanupRequest {
  batchId: string;
  sessionId: string;
  itemIds: string[];
  useRecycleBin: boolean;
  confirmationPhrase: string; // "CONFIRM_CLEANUP"
}

export interface CleanupOperationResult {
  id: string;
  path: string;
  name: string;
  sizeBytes: number;
  status: 'success' | 'failed' | 'blocked_security' | 'in_use' | 'permission_denied' | 'not_found';
  cleanupMethod: 'recycle_bin' | 'permanent_delete' | 'skipped';
  isReversible: boolean;
  errorMessage?: string | null;
}

export interface ExecuteCleanupResponse {
  batchId: string;
  totalAttempted: number;
  successfulCount: number;
  failedCount: number;
  bytesReclaimed: number;
  results: CleanupOperationResult[];
}

export interface CleanupAuditRecord {
  id: string;
  batchId: string;
  sessionId?: string | null;
  path: string;
  name: string;
  sizeBytes: number;
  category: string;
  riskLevel: string;
  cleanupMethod: string;
  status: string;
  isReversible: boolean;
  errorMessage?: string | null;
  createdAt: string;
}

export interface CleanupAuditQuery {
  sessionId?: string;
  status?: string;
  page: number;
  pageSize: number;
}

export interface CleanupAuditResponse {
  items: CleanupAuditRecord[];
  totalItems: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface QuickSweepItem {
  id: string;
  path: string;
  name: string;
  sizeBytes: number;
  fileCount: number;
  sweepGroup: string;
  groupLabel: string;
  category: string;
  recGroup: 'safe_to_review' | 'review_required' | 'system_protected' | 'move_or_archive' | 'uninstall_official';
  riskLevel: 'none' | 'low' | 'moderate' | 'high' | 'critical';
  reason: string;
  expectedConsequences: string;
  recommendedAction: string;
  ageDays: number;
  isCloudSynced: boolean;
  cloudWarning?: string | null;
  isBlocked: boolean;
  blockReason?: string | null;
  selected: boolean;
  existsOnDisk: boolean;
}

export interface QuickSweepGroupTotal {
  sweepGroup: string;
  label: string;
  itemCount: number;
  totalBytes: number;
}

export interface QuickSweepReport {
  scanId: string;
  durationMillis: number;
  items: QuickSweepItem[];
  totalBytes: number;
  safeBytes: number;
  reviewBytes: number;
  totalItems: number;
  categoryTotals: QuickSweepGroupTotal[];
}

export interface DirectCleanupItemInput {
  id: string;
  path: string;
  name: string;
  sizeBytes: number;
  category: string;
  riskLevel: string;
}

export interface ExecuteDirectCleanupRequest {
  batchId: string;
  sessionId?: string | null;
  items: DirectCleanupItemInput[];
  useRecycleBin: boolean;
  confirmationPhrase: string;
}

export interface AppAssociatedPath {
  path: string;
  kind: string;
  sizeBytes: number;
  isCacheSafe: boolean;
}

export interface InstalledAppInfo {
  id: string;
  name: string;
  bundleId: string | null;
  version: string | null;
  appPath: string;
  bundleSizeBytes: number;
  supportSizeBytes: number;
  cacheSizeBytes: number;
  associatedPaths: AppAssociatedPath[];
  isSystemApp: boolean;
}

export interface AppLeftoverItem {
  id: string;
  appHint: string;
  bundleId: string | null;
  path: string;
  kind: string;
  sizeBytes: number;
  fileCount: number;
  isCacheSafe: boolean;
  reason: string;
}

export interface ApplicationsInventoryReport {
  apps: InstalledAppInfo[];
  leftovers: AppLeftoverItem[];
  totalAppsBytes: number;
  totalSupportBytes: number;
  totalLeftoversBytes: number;
  scanDurationMillis: number;
}

export interface SearchHit {
  path: string;
  name: string;
  isDirectory: boolean;
  sizeBytes: number;
  category: string | null;
}

export interface ExportResult {
  path: string;
  folders: number;
  files: number;
}

export interface FolderChanges {
  previousScanAt: string;
  sizeDeltaBytes: number;
  folders: DirectoryDeltaItem[];
}

export type DiskAccessState = 'full' | 'limited' | 'unknown';

/** Something in the trash DiskAtlas keeps itself on phones. */
export interface TrashItem {
  id: string;
  name: string;
  originalPath: string;
  sizeBytes: number;
  trashedAt: number;
  isDirectory: boolean;
  /** Where the item is while it is in the trash. */
  contentPath: string;
}

export interface FilePreview {
  path: string;
  name: string;
  sizeBytes: number;
  modifiedAt: number | null;
  isDirectory: boolean;
  /** The contents are not on this device, so they were not read. */
  inCloud: boolean;
  kind: 'image' | 'video' | 'audio' | 'document' | 'text' | 'folder' | 'none';
  /** A picture of the file, or the sound itself for audio. */
  dataUrl: string | null;
  text: string | null;
  /** There is more text, or there are more entries, than given here. */
  isCut: boolean;
  entries: { name: string; isDirectory: boolean; sizeBytes: number | null }[];
  canOpen: boolean;
}

export type PhotoKind = 'photo' | 'video' | 'screenshot';

export interface Photo {
  id: string;
  name: string;
  kind: PhotoKind;
  sizeBytes: number;
  createdAt: number | null;
  durationSeconds: number;
  width: number;
  height: number;
  isFavorite: boolean;
}

/** The largest photos of each kind, and how much all of them use. iPhone only. */
export interface PhotoLibrary {
  access: 'full' | 'limited' | 'denied';
  photos: Photo[];
  totals: Partial<Record<PhotoKind, { count: number; sizeBytes: number }>>;
}
