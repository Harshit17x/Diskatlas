/**
 * Stand-in for the Rust backend, so the interface can be opened in a normal browser with
 * `npm run dev`. Every path and number here is made up. Development only: production builds
 * leave this file out.
 */
import { isIOS, isWindows } from '../utils/platform';
import { emit } from '@tauri-apps/api/event';
import { mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import type {
  ExecuteDirectCleanupRequest,
  FilePreview,
  Photo,
  CleanupItemCandidate,
  DuplicateGroup,
  HierarchicalNode,
  ScanFileItem,
  ScanProgress,
  ScanSessionRecord,
  ScanSummary,
  StorageRecommendation,
} from '../types/bindings';

const GB = 1_000_000_000;
const MB = 1_000_000;
const DAY = 86_400_000;
const HOME = '/Users/alex';
const SESSION = 'demo-session-6';
const CAPACITY = 994.66 * GB;
const FREE = 212.4 * GB;
const now = Date.now();
const ago = (days: number) => Math.floor((now - days * DAY) / 1000);
const isoAgo = (days: number) => new Date(now - days * DAY).toISOString();

// ---------- Folder tree: [name, category, size in GB] or [name, category, children] ----------

type Entry = [string, string, number | Entry[]];

const TREE: Entry[] = [
  ['Applications', 'applications', [
    ['Xcode.app', 'applications', 14.8], ['Final Cut Pro.app', 'applications', 6.1], ['Blender.app', 'applications', 3.4],
    ['Figma.app', 'applications', 1.3], ['Docker.app', 'applications', 2.2], ['Slack.app', 'applications', 0.9],
    ['Visual Studio Code.app', 'applications', 0.8], ['Android Studio.app', 'applications', 3.1], ['Firefox.app', 'browsers', 0.4],
  ]],
  ['Library', 'os', [
    ['Developer', 'developer', [['CoreSimulator', 'developer', 21.6], ['CommandLineTools', 'developer', 3.9]]],
    ['Application Support', 'applications', 7.8], ['Caches', 'temporary', 2.7],
  ]],
  ['System', 'os', 18.4],
  ['Users', 'documents', [['alex', 'documents', [
    ['Code', 'developer', [
      ['aurora-web', 'developer', [['node_modules', 'developer', 4.2], ['.next', 'developer', 2.9], ['public', 'images', 0.8]]],
      ['tidepool', 'developer', [['target', 'developer', 18.7], ['src', 'developer', 0.1]]],
      ['ml-notebooks', 'developer', [['.venv', 'developer', 7.6], ['datasets', 'archives', 11.2]]],
      ['pocket-ios', 'developer', [['DerivedData', 'developer', 12.4], ['Pods', 'developer', 1.9]]],
      ['atlas-api', 'developer', [['node_modules', 'developer', 1.7], ['dist', 'developer', 0.6]]],
    ]],
    ['Movies', 'videos', [['Iceland 2026', 'videos', 64.2], ['Client Reels', 'videos', 41.7], ['Screen Recordings', 'videos', 12.9]]],
    ['Pictures', 'images', [['Photos Library.photoslibrary', 'images', 88.3], ['RAW Imports', 'images', 27.5]]],
    ['Music', 'audio', [['Sample Packs', 'audio', 13.6], ['Projects', 'audio', 5.2]]],
    ['Downloads', 'archives', [['ubuntu-26.04-desktop.iso', 'archives', 5.9], ['Xcode_18.xip', 'archives', 3.3], ['old-backups.zip', 'archives', 7.4], ['fonts.zip', 'archives', 0.3]]],
    ['Documents', 'documents', [['Research', 'documents', 9.8], ['Contracts', 'documents', 1.4], ['Design Files', 'documents', 14.6]]],
    ['Virtual Machines', 'vm_emulators', [['Windows 11.utm', 'vm_emulators', 46.3], ['Fedora.utm', 'vm_emulators', 17.8]]],
    ['Games', 'gaming', [['steamapps', 'gaming', 52.4], ['Emulation', 'gaming', 8.9]]],
    ['Library', 'applications', [
      ['Caches', 'temporary', [['Homebrew', 'temporary', 4.1], ['pip', 'temporary', 2.2], ['Browser', 'temporary', 3.6], ['Yarn', 'temporary', 2.8]]],
      ['Containers', 'applications', [['com.docker.docker', 'developer', 38.5]]],
      ['Mobile Documents', 'cloud', 6.7],
    ]],
    ['.cargo', 'developer', 4.8], ['.gradle', 'developer', 6.3], ['.npm', 'developer', 3.7],
  ]]]],
  ['private', 'unknown', [['var', 'unknown', 9.6]]],
];

const build = ([name, category, body]: Entry, parent: string): HierarchicalNode => {
  const path = `${parent === '/' ? '' : parent}/${name}`;
  if (typeof body === 'number') {
    return { name, path, value: body * GB, category, isDirectory: !/\.(iso|xip|zip)$/.test(name), fileCount: Math.round(body * 9400) + 3 };
  }
  const children = body.map((entry) => build(entry, path));
  return {
    name, path, category, isDirectory: true, children,
    value: children.reduce((sum, c) => sum + c.value, 0),
    fileCount: children.reduce((sum, c) => sum + (c.fileCount ?? 0), 0),
  };
};

const rootChildren = TREE.map((entry) => build(entry, '/'));
const root: HierarchicalNode = {
  name: 'Macintosh HD', path: '/', category: 'drive_root', isDirectory: true, sessionId: SESSION, children: rootChildren,
  value: rootChildren.reduce((sum, c) => sum + c.value, 0),
  fileCount: rootChildren.reduce((sum, c) => sum + (c.fileCount ?? 0), 0),
};

const all: HierarchicalNode[] = [];
const walk = (node: HierarchicalNode) => { all.push(node); node.children?.forEach(walk); };
walk(root);
const leaves = all.filter((n) => !n.children);
const cut = (node: HierarchicalNode, depth: number): HierarchicalNode => ({
  ...node, sessionId: SESSION, children: depth > 0 ? node.children?.map((c) => cut(c, depth - 1)) : undefined,
});

const TOTAL = root.value;
const FILES = root.fileCount ?? 0;
const DIRS = 184_212;
const page = <T,>(items: T[]) => ({ items, totalItems: items.length, totalCount: items.length, page: 1, pageSize: 50, totalPages: 1 });

const byCategory = Object.entries(
  leaves.reduce<Record<string, HierarchicalNode[]>>((acc, n) => { (acc[n.category ?? 'unknown'] ??= []).push(n); return acc; }, {})
)
  .map(([category, nodes]) => ({
    category, nodes,
    totalBytes: nodes.reduce((sum, n) => sum + n.value, 0),
    fileCount: nodes.reduce((sum, n) => sum + (n.fileCount ?? 0), 0),
  }))
  .sort((a, b) => b.totalBytes - a.totalBytes);

// ---------- Scans, history ----------

const HISTORY = [[148, 0.79], [116, 0.84], [83, 0.81], [52, 0.9], [21, 0.96], [0.1, 1]] as const;
const sessions: ScanSessionRecord[] = HISTORY.map(([days, share], i) => ({
  id: `demo-session-${i + 1}`, driveId: 'disk1', driveLabel: 'Macintosh HD', rootPath: '/', status: 'completed' as const,
  totalFiles: Math.round(FILES * share), totalDirectories: Math.round(DIRS * share), totalBytes: Math.round(TOTAL * share),
  errorCount: 41 + i, startedAt: isoAgo(days), completedAt: isoAgo(days - 0.0005), durationMillis: 38_000 + i * 900,
})).reverse();
const snapshots = sessions.map((s) => ({
  id: `snap-${s.id}`, sessionId: s.id, driveId: s.driveId, label: 'Automatic snapshot', rootPath: '/', totalFiles: s.totalFiles,
  totalDirectories: s.totalDirectories, totalBytes: s.totalBytes, createdAt: s.completedAt ?? s.startedAt,
}));

const fileItems: ScanFileItem[] = leaves.slice().sort((a, b) => b.value - a.value).map((n, i) => ({
  id: i + 1, sessionId: SESSION, path: n.path, name: n.name, extension: n.name.includes('.') ? n.name.split('.').pop()! : null,
  parentPath: n.path.slice(0, n.path.lastIndexOf('/')) || '/', sizeBytes: n.value, allocatedBytes: n.value, createdAt: ago(300),
  modifiedAt: ago(3 + i * 9), isHidden: n.name.startsWith('.'), isSystem: n.path.startsWith('/System'), isSymlink: false,
}));
const filePage = (items: ScanFileItem[]) => ({ ...page(items), smallFileCount: 182_400, smallFileBytes: 3.1 * GB });

const folderChanges = ([
  [`${HOME}/Library/Containers/com.docker.docker`, 38.5, 11.2], [`${HOME}/Movies`, 0, 7.4], ['/Applications/Xcode.app', 14.8, 2.1],
  [`${HOME}/.npm`, 3.7, 1.3], [`${HOME}/Library/Caches/Homebrew`, 4.1, -3.8], [`${HOME}/Downloads/old-backup`, 0, -2.6],
] as const).map(([path, size, delta]) => {
  const now = all.find((n) => n.path === path)?.value ?? size * GB;
  return { path, baselineSizeBytes: now - delta * GB, targetSizeBytes: now, deltaBytes: delta * GB };
});

// ---------- Projects ----------

const project = (name: string, ecosystem: string, dep: number, cache: number, out: number, src: number, days: number) => ({
  id: name, sessionId: SESSION, name, rootPath: `${HOME}/Code/${name}`, ecosystem, dependencyBytes: dep * GB, cacheBytes: cache * GB,
  buildOutputBytes: out * GB, totalBytes: (dep + cache + out + src) * GB, fileCount: Math.round((dep + cache + out) * 21_000), lastModifiedAt: ago(days), confidence: 0.97,
});
const projects = [
  project('tidepool', 'Rust', 0, 0, 18.7, 0.1, 2), project('ml-notebooks', 'Python', 7.6, 0, 0, 11.2, 34),
  project('pocket-ios', 'Swift & Xcode', 1.9, 0, 12.4, 0.2, 61), project('aurora-web', 'Node.js', 4.2, 2.9, 0, 0.9, 1),
  project('atlas-api', 'Node.js', 1.7, 0, 0.6, 0.1, 128),
];
const ecosystems = ['Rust', 'Python', 'Swift & Xcode', 'Node.js'].map((ecosystem) => {
  const own = projects.filter((p) => p.ecosystem === ecosystem);
  const sum = (key: 'totalBytes' | 'dependencyBytes' | 'cacheBytes' | 'buildOutputBytes') => own.reduce((t, p) => t + p[key], 0);
  return { ecosystem, projectCount: own.length, totalBytes: sum('totalBytes'), dependencyBytes: sum('dependencyBytes'), cacheBytes: sum('cacheBytes'), buildBytes: sum('buildOutputBytes') };
});
const docker = {
  isAvailable: true, imagesBytes: 21.4 * GB, imagesCount: 34, containersBytes: 1.2 * GB, containersCount: 9, volumesBytes: 6.8 * GB,
  volumesCount: 12, buildCacheBytes: 9.1 * GB, totalBytes: 38.5 * GB, statusMessage: 'Docker is running',
};
const toolCaches = ([['npm', '.npm', 3.7], ['Cargo', '.cargo', 4.8], ['Gradle', '.gradle', 6.3], ['pip', 'Library/Caches/pip', 2.2], ['Homebrew', 'Library/Caches/Homebrew', 4.1]] as const)
  .map(([tool, path, size]) => ({ tool, path: `${HOME}/${path}`, sizeBytes: size * GB, fileCount: Math.round(size * 12_000), exists: true }));

// ---------- Recommendations and cleanup ----------

const REC: [string, number, string, StorageRecommendation['group'], StorageRecommendation['riskLevel'], string, string][] = [
  ['Code/tidepool/target', 18.7, 'developer', 'safe_to_review', 'low', 'Rust build output with Cargo.toml beside it', 'Cargo builds it again on the next run.'],
  ['Code/pocket-ios/DerivedData', 12.4, 'developer', 'safe_to_review', 'low', 'Xcode build data', 'Xcode builds it again; the first build is slower.'],
  ['Downloads/Xcode_18.xip', 3.3, 'archives', 'safe_to_review', 'low', 'Installer downloaded 140 days ago', 'You can download it again.'],
  ['Library/Caches/Homebrew', 4.1, 'temporary', 'safe_to_review', 'low', 'Package downloads kept by Homebrew', 'Homebrew downloads packages again when needed.'],
  ['Code/aurora-web/node_modules', 4.2, 'developer', 'review_required', 'moderate', 'Packages for a project you used yesterday', 'Run npm install to restore them.'],
  ['Movies/Client Reels', 41.7, 'videos', 'move_or_archive', 'moderate', 'Large videos not opened for 7 months', 'Move them to an external drive if you still need them.'],
  ['Virtual Machines/Fedora.utm', 17.8, 'vm_emulators', 'review_required', 'high', 'Virtual machine not started for 5 months', 'Everything inside the machine would be lost.'],
  ['Downloads/old-backups.zip', 7.4, 'archives', 'review_required', 'moderate', 'Archive not opened for a year', 'Check what it contains first.'],
];
const recommendations: StorageRecommendation[] = REC.map(([path, size, category, group, riskLevel, reason, consequence], i) => ({
  id: `rec-${i}`, sessionId: SESSION, path: `${HOME}/${path}`, name: path.split('/').pop()!, sizeBytes: size * GB, category, group, riskLevel, reason,
  confidence: 0.95 - i * 0.03, recoverableBytes: size * GB, expectedConsequences: consequence, recommendedAction: group === 'safe_to_review' ? 'Move to Trash' : 'Review first', createdAt: isoAgo(0.1),
}));
const sumBy = (group: string) => recommendations.filter((r) => r.group === group).reduce((t, r) => t + r.sizeBytes, 0);
const candidates: CleanupItemCandidate[] = recommendations.map((r) => ({
  ...r, isCloudSynced: false, isBlocked: false, selected: r.group === 'safe_to_review', existsOnDisk: true,
}));
const safeBytes = sumBy('safe_to_review');
const sweepItems = candidates.slice(0, 6).map((c, i) => ({
  ...c, fileCount: 1200 * (i + 1), sweepGroup: c.category === 'developer' ? 'build_output' : 'caches', groupLabel: c.category === 'developer' ? 'Build output' : 'Caches and downloads',
  recGroup: c.group, ageDays: 12 + i * 30,
}));

const duplicates: DuplicateGroup[] = ([['IMG_4021.CR3', 0.062, 3], ['drone-master.mov', 4.8, 2], ['pitch-deck-final.key', 0.41, 4], ['kick-loops.wav', 0.23, 3]] as const).map(([name, size, copies], g) => ({
  hash: `9f2c${g}ab41d7e0${g}55c3`, unitSizeBytes: size * GB, copiesCount: copies, wastedBytes: size * GB * (copies - 1), sampleName: name,
  files: Array.from({ length: copies }, (_, i) => ({
    id: g * 10 + i, path: `${HOME}/${['Pictures/RAW Imports', 'Downloads', 'Documents/Design Files', 'Movies/Client Reels'][i]}/${name}`, name, sizeBytes: size * GB, modifiedAt: ago(40 + i * 25), createdAt: ago(90),
  })),
}));

const app = (name: string, bundleId: string, version: string, bundle: number, support: number, cache: number, isSystemApp = false) => ({
  id: bundleId, name, bundleId, version, appPath: `/Applications/${name}.app`, bundleSizeBytes: bundle * GB, supportSizeBytes: support * GB, cacheSizeBytes: cache * GB,
  associatedPaths: [
    { path: `${HOME}/Library/Application Support/${name}`, kind: 'Application Support', sizeBytes: support * GB, isCacheSafe: false },
    { path: `${HOME}/Library/Caches/${bundleId}`, kind: 'Cache', sizeBytes: cache * GB, isCacheSafe: true },
  ], isSystemApp,
});
const apps = [
  app('Xcode', 'com.apple.dt.Xcode', '18.0', 14.8, 9.2, 3.1), app('Final Cut Pro', 'com.apple.FinalCut', '11.2', 6.1, 2.4, 0.6), app('Blender', 'org.blenderfoundation.blender', '5.1', 3.4, 0.5, 0.2),
  app('Android Studio', 'com.google.android.studio', '2026.2', 3.1, 4.4, 1.9), app('Docker', 'com.docker.docker', '5.4', 2.2, 38.5, 0.1), app('Figma', 'com.figma.Desktop', '126.1', 1.3, 0.8, 0.7),
  app('Slack', 'com.tinyspeck.slackmacgap', '4.50', 0.9, 1.1, 1.4), app('Visual Studio Code', 'com.microsoft.VSCode', '1.120', 0.8, 1.6, 0.9),
];
const leftovers = [
  { id: 'l1', appHint: 'Sketch', bundleId: 'com.bohemiancoding.sketch3', path: `${HOME}/Library/Application Support/com.bohemiancoding.sketch3`, kind: 'Application Support', sizeBytes: 1.9 * GB, fileCount: 4120, isCacheSafe: false, reason: 'The app is no longer installed' },
  { id: 'l2', appHint: 'Unity Hub', bundleId: 'com.unity3d.unityhub', path: `${HOME}/Library/Caches/com.unity3d.unityhub`, kind: 'Cache', sizeBytes: 0.8 * GB, fileCount: 960, isCacheSafe: true, reason: 'The app is no longer installed' },
];

const hiddenItems = ([['.cargo', 4.8, 'dotfile'], ['.gradle', 6.3, 'dotfile'], ['.npm', 3.7, 'dotfile'], ['.Trash', 2.4, 'user_hidden'], ['.ollama', 14.1, 'dotfile'], ['.zsh_history', 0.0004, 'dotfile']] as const).map(([name, size, hiddenType], i) => ({
  id: i + 1, path: `${HOME}/${name}`, name, isDirectory: size > 0.01, sizeBytes: size * GB, modifiedAt: ago(i * 12), hiddenType, protectionLevel: 'user_managed', safetyNote: 'Belongs to a tool you installed',
}));

// ---------- A pretend scan ----------

let progress: ScanProgress | null = null;
let timer: ReturnType<typeof setInterval> | null = null;

const startScan = () => {
  const started = Date.now();
  const names = leaves.map((n) => n.path);
  progress = { sessionId: SESSION, driveId: 'disk1', rootPath: '/', status: 'running', filesScanned: 0, dirsScanned: 0, bytesScanned: 0, errorCount: 0, currentPath: '/', currentFile: null, recentFiles: [], elapsedMillis: 0 };
  timer = setInterval(() => {
    if (!progress || progress.status !== 'running') return;
    const share = Math.min((Date.now() - started) / 14_000, 1);
    const at = Math.min(Math.floor(share * names.length), names.length - 1);
    progress = {
      ...progress, filesScanned: Math.round(FILES * share), dirsScanned: Math.round(DIRS * share), bytesScanned: Math.round(TOTAL * share), errorCount: Math.round(46 * share),
      currentPath: names[at], currentFile: `${names[at]}/part-${Math.round(share * 9999)}.bin`, recentFiles: names.slice(Math.max(0, at - 5), at), elapsedMillis: Date.now() - started,
    };
    if (share < 1) return void emit('scan://progress', progress);
    if (timer) clearInterval(timer);
    const summary: ScanSummary = { sessionId: SESSION, driveId: 'disk1', rootPath: '/', status: 'completed', totalFiles: FILES, totalDirs: DIRS, totalBytes: TOTAL, errorCount: 46, durationMillis: Date.now() - started };
    progress = { ...progress, status: 'completed' };
    void emit('scan://completed', summary);
  }, 120);
  return SESSION;
};

// ---------- Commands ----------

const drive = {
  id: 'disk1', name: 'Macintosh HD', driveLetter: null, mountPoint: '/', fileSystem: 'APFS', totalBytes: CAPACITY, availableBytes: FREE, usedBytes: CAPACITY - FREE,
  usedPercent: ((CAPACITY - FREE) / CAPACITY) * 100, driveType: 'internalSsd', volumeId: 'DEMO-0001', isRemovable: false, isSystem: true, isReadOnly: false,
};

/** A drawn landscape. Each seed gets its own sky. */
const landscape = (seed: number) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500"><rect width="800" height="500" fill="hsl(${(204 + seed * 47) % 360} 57% 75%)"/><circle cx="${610 - (seed % 5) * 110}" cy="130" r="48" fill="#fbe3a1"/><path d="M0 380 210 170l150 150 120-100 320 210v70H0Z" fill="#48657a"/><path d="M0 430q200-70 400 0t400 0v70H0Z" fill="#274253"/></svg>`
  )}`;

const demoPhotos: Photo[] = Array.from({ length: 90 }, (_, i) => {
  const kind = (['video', 'photo', 'video', 'screenshot', 'photo'] as const)[i % 5];
  const sizeBytes = ({ video: 2400, photo: 74, screenshot: 9 }[kind] * MB) / (1 + i / 6);
  return { id: String(i), name: `IMG_${4100 + i}`, kind, sizeBytes, createdAt: Date.now() / 1000 - i * 86_400 * 9, durationSeconds: kind === 'video' ? 320 - i * 3 : 0, width: 4032, height: 3024, isFavorite: i % 11 === 3 };
}).sort((a, b) => b.sizeBytes - a.sizeBytes);

/** Made-up contents: a drawn landscape for pictures and videos, a few lines for text. */
function preview(path: string): FilePreview {
  const name = path.split('/').pop() ?? path;
  const node = all.find((n) => n.path === path);
  const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : '';
  const base = { path, name, sizeBytes: node?.value ?? 84 * MB, modifiedAt: Date.now() / 1000 - 40 * 86_400, inCloud: false, isDirectory: false, dataUrl: null, text: null, isCut: false, entries: [], canOpen: false };
  if (node?.children?.length) {
    return { ...base, kind: 'folder', isDirectory: true, entries: node.children.map((c) => ({ name: c.name, isDirectory: !!c.children?.length, sizeBytes: c.children?.length ? null : c.value })) };
  }
  if (!ext) {
    const entries = ['debug', 'release', 'index.json', 'notes.md'].map((n, i) => ({ name: n, isDirectory: i < 2, sizeBytes: i < 2 ? null : 40_000 / i }));
    return { ...base, kind: 'folder', isDirectory: true, entries };
  }
  if (['log', 'txt', 'csv', 'json', 'md'].includes(ext)) {
    return { ...base, kind: 'text', text: 'time,room,temperature\n09:00,kitchen,21.4\n09:05,kitchen,21.5\n09:10,hall,19.8\n', isCut: true };
  }
  if (['zip', 'dmg', 'apk', 'xip', 'iso', 'bin'].includes(ext)) return { ...base, kind: 'none' };
  return { ...base, kind: ext === 'pdf' ? 'document' : ['mp4', 'mov', 'mkv'].includes(ext) ? 'video' : 'image', dataUrl: landscape(0), canOpen: true };
}

type Args = Record<string, unknown> & { query?: Record<string, unknown> };

const commands: Record<string, (args: Args) => unknown> = {
  get_drives: () => [drive],
  get_drive_details: () => ({ drive, busType: 'Apple Fabric', serialNumber: null, sectorsPerCluster: 8, bytesPerSector: 4096, isEncrypted: true, flags: ['journaled', 'local'] }),
  get_system_info: () => ({ osName: 'macOS', osVersion: '27.2', kernelVersion: '27.2.0', hostName: 'demo-mac', arch: 'aarch64', cpuCount: 10, totalMemoryBytes: 34_359_738_368, appVersion: '1.2.0' }),
  get_database_health: () => ({ status: 'healthy', migrationVersion: 14, dbPath: `${HOME}/Library/Application Support/com.diskatlas.app/diskatlas.db`, tablesCount: 17, dbSizeBytes: 212 * MB, walSizeBytes: 0 }),
  verify_database_integrity: () => ({ ok: true, details: ['ok'], dbSizeBytes: 212 * MB, walSizeBytes: 0 }),
  vacuum_database: () => ({ ok: true, previousBytes: 212 * MB, currentBytes: 208 * MB, reclaimedBytes: 4 * MB, message: 'Done' }),

  start_scan: startScan,
  get_scan_progress: () => progress,
  pause_scan: () => { if (progress) progress = { ...progress, status: 'paused' }; },
  resume_scan: () => { if (progress) progress = { ...progress, status: 'running' }; },
  cancel_scan: () => { if (timer) clearInterval(timer); progress = null; },
  get_scan_files: ({ parentPath, sortBy, sortDesc }) => {
    const by = (f: ScanFileItem) => (sortBy === 'modified' ? f.modifiedAt ?? 0 : f.sizeBytes);
    return filePage(
      fileItems
        .filter((f) => !parentPath || parentPath === '/' || f.path.startsWith(`${parentPath}/`))
        .sort((a, b) => (sortDesc === false ? by(a) - by(b) : by(b) - by(a)))
    );
  },
  get_category_files: ({ category }) => filePage(fileItems.filter((f) => leaves.find((n) => n.path === f.path)?.category === category)),

  search_scan: ({ query, limit }) => {
    const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
    return all
      .filter((n) => n.path !== '/' && words.every((w) => (String(query).includes('/') ? n.path : n.name).toLowerCase().includes(w)))
      .sort((a, b) => b.value - a.value)
      .slice(0, Number(limit ?? 30))
      .map((n) => ({ path: n.path, name: n.name, isDirectory: n.isDirectory, sizeBytes: n.value, category: n.category ?? null }));
  },
  export_scan: ({ format }) => ({ path: `${HOME}/Downloads/DiskAtlas 2026-12-24.${format}`, folders: all.length - fileItems.length, files: fileItems.length }),
  // Only macOS and Android have such a setting.
  get_disk_access: () => (isIOS || isWindows ? 'unknown' : 'limited'),
  preview_file: ({ path }) => preview(path as string),
  open_file: () => null,
  execute_direct_cleanup: ({ request }) => {
    const { batchId, items, useRecycleBin } = request as ExecuteDirectCleanupRequest;
    return {
      batchId, totalAttempted: items.length, successfulCount: items.length, failedCount: 0,
      bytesReclaimed: items.reduce((sum, i) => sum + i.sizeBytes, 0),
      results: items.map((i) => ({ ...i, status: 'success', cleanupMethod: useRecycleBin ? 'recycle_bin' : 'permanent_delete', isReversible: useRecycleBin })),
    };
  },
  get_system_trash_size: () => 12.4 * GB,
  open_system_trash: () => null,
  add_folder: () => null,
  remove_folder: () => null,
  get_photos: () => ({ access: 'full', photos: demoPhotos, totals: { video: { count: 214, sizeBytes: 38.2 * GB }, photo: { count: 9120, sizeBytes: 21.4 * GB }, screenshot: { count: 1304, sizeBytes: 2.1 * GB } } }),
  get_photo_thumbnail: ({ id }) => landscape(Number(id)),
  delete_photos: ({ ids }) => (ids as string[]).length,
  get_app_trash: () => [
    { id: 't1', name: 'old-setup.apk', originalPath: '/storage/emulated/0/Download/old-setup.apk', sizeBytes: 84 * MB, trashedAt: Date.now() / 1000 - 3600, isDirectory: false, contentPath: '/storage/emulated/0/.DiskAtlasTrash/t1/content/old-setup.apk' },
    { id: 't2', name: 'Trip 2023', originalPath: '/storage/emulated/0/Movies/Trip 2023', sizeBytes: 1.9 * GB, trashedAt: Date.now() / 1000 - 86_400, isDirectory: true, contentPath: '/storage/emulated/0/.DiskAtlasTrash/t2/content/Trip 2023' },
  ],
  stop_duplicate_search: () => null,
  open_app_settings: () => null,
  restore_app_trash: () => null,
  delete_app_trash: () => 1,
  get_folder_changes: () => ({ previousScanAt: sessions[1].startedAt, sizeDeltaBytes: sessions[0].totalBytes - sessions[1].totalBytes, folders: folderChanges }),
  compare_scans: ({ baselineSessionId, targetSessionId }) => {
    const [before, after] = [baselineSessionId, targetSessionId].map((id) => sessions.find((s) => s.id === id) ?? sessions[0]);
    return {
      baselineSession: before, targetSession: after, sizeDeltaBytes: after.totalBytes - before.totalBytes, filesDelta: after.totalFiles - before.totalFiles,
      directoriesDelta: after.totalDirectories - before.totalDirectories, durationDeltaMillis: null,
      categoryDeltas: byCategory.map((c) => {
        const [from, to] = [before, after].map((s) => Math.round((c.totalBytes * s.totalBytes) / TOTAL));
        return { category: c.category, baselineBytes: from, targetBytes: to, deltaBytes: to - from, baselineFiles: c.fileCount, targetFiles: c.fileCount, deltaFiles: 0 };
      }),
      directoryDeltas: folderChanges, addedFilesCount: 0, removedFilesCount: 0, modifiedFilesCount: 0, addedFilesSample: [], removedFilesSample: [], modifiedFilesSample: [],
      foldersComparable: true, filesComparable: false,
    };
  },
  get_scan_sessions: () => page(sessions),
  get_storage_snapshots: () => snapshots,
  get_session_details: ({ sessionId }) => ({
    session: sessions.find((s) => s.id === sessionId) ?? sessions[0],
    categories: byCategory.map((c) => ({ category: c.category, fileCount: c.fileCount, totalBytes: c.totalBytes, percentageBytes: (c.totalBytes / TOTAL) * 100 })),
    topDirectories: rootChildren.map((n) => ({ path: n.path, name: n.name, totalSizeBytes: n.value, fileCount: n.fileCount ?? 0, dirCount: 120 })),
    errorSamples: [],
  }),

  get_storage_analysis: () => ({
    sessionId: SESSION, driveId: 'disk1', totalFiles: FILES, totalBytes: TOTAL, classifiedPercent: 97.8, overallConfidence: 0.94,
    categories: byCategory.map((c) => ({
      category: c.category, label: c.category, fileCount: c.fileCount, dirCount: Math.round(c.fileCount / 14), totalBytes: c.totalBytes, percentageBytes: (c.totalBytes / TOTAL) * 100, avgConfidence: 0.94,
      subcategories: c.nodes.slice().sort((a, b) => b.value - a.value).slice(0, 6).map((n) => ({ subcategory: n.name.replace(/\.(app|utm|photoslibrary)$/, ''), fileCount: n.fileCount ?? 0, totalBytes: n.value })),
      topApps: [],
    })),
  }),
  classify_session: (args) => commands.get_storage_analysis(args),
  get_category_overrides: () => [],

  get_hierarchical_tree: ({ query }) => cut(all.find((n) => n.path === query?.rootPath) ?? root, Number(query?.maxDepth ?? 3)),
  get_storage_analytics: () => ({
    sessionId: SESSION, totalBytes: TOTAL, totalFiles: FILES,
    categoryDistribution: byCategory.map((c) => ({ category: c.category, fileCount: c.fileCount, totalBytes: c.totalBytes, percentage: (c.totalBytes / TOTAL) * 100 })),
    extensionDistribution: ([['mov', 118.8, 1240], ['heic', 61.3, 28_410], ['utm', 64.1, 2], ['pak', 52.4, 640], ['cr3', 27.5, 1480], ['rlib', 14.2, 9120], ['wav', 13.6, 6230], ['js', 9.4, 412_000]] as const)
      .map(([extension, size, fileCount]) => ({ extension, fileCount, totalBytes: size * GB, percentage: (size * GB / TOTAL) * 100 })),
    largestDirectories: all.filter((n) => n.isDirectory && n.path.split('/').length >= 4).sort((a, b) => b.value - a.value).slice(0, 10)
      .map((n) => ({ path: n.path, name: n.name, totalBytes: n.value, fileCount: n.fileCount ?? 0, dirCount: 80, percentage: (n.value / TOTAL) * 100 })),
    applicationStorage: apps.map((a) => ({ appName: a.name, fileCount: 8200, totalBytes: a.bundleSizeBytes + a.supportSizeBytes, percentage: ((a.bundleSizeBytes + a.supportSizeBytes) / TOTAL) * 100 })).sort((a, b) => b.totalBytes - a.totalBytes),
    developerStorage: ecosystems, historyTrends: snapshots,
  }),

  get_developer_storage: () => ({ sessionId: SESSION, totalDeveloperBytes: projects.reduce((t, p) => t + p.totalBytes, 0), totalProjects: projects.length, ecosystems, projects, docker, globalCaches: toolCaches }),
  get_docker_storage: () => docker,
  get_global_tool_caches: () => toolCaches,
  inspect_installed_applications: () => ({
    apps, leftovers, totalAppsBytes: apps.reduce((t, a) => t + a.bundleSizeBytes, 0), totalSupportBytes: apps.reduce((t, a) => t + a.supportSizeBytes, 0),
    totalLeftoversBytes: leftovers.reduce((t, l) => t + l.sizeBytes, 0), scanDurationMillis: 840,
  }),

  get_large_files: () => ({ ...page(fileItems.slice(0, 20).map((f) => ({ ...f, category: leaves.find((n) => n.path === f.path)?.category ?? null }))), totalBytes: TOTAL * 0.7 }),
  get_hidden_files: () => ({ ...page(hiddenItems), totalBytes: 31.3 * GB, systemProtectedBytes: 0, userHiddenBytes: 2.4 * GB, dotfilesBytes: 28.9 * GB }),
  find_duplicates: () => ({ groups: duplicates, totalDuplicateFiles: 12, totalWastedBytes: duplicates.reduce((t, d) => t + d.wastedBytes, 0), groupsCount: duplicates.length, hashingAlgorithm: 'SHA-256' }),
  get_forgotten_files: () => ({ ...page([2, 7].map((i) => ({ ...recommendations[i], id: i, extension: 'zip', modifiedAt: ago(200 + i * 20), ageDays: 200 + i * 20, signalType: 'old_archive', safetyHeuristic: recommendations[i].reason }))), totalBytes: 10.7 * GB }),
  get_unknown_storage: () => ({ items: [], totalUnknownBytes: 9.6 * GB, totalUnknownFiles: 90_243, topUnknownDirectories: [] }),

  get_storage_intelligence: () => ({
    sessionId: SESSION, driveId: 'disk1', totalScannedBytes: TOTAL, potentialReclaimableBytes: recommendations.reduce((t, r) => t + r.sizeBytes, 0), safeReclaimableBytes: safeBytes,
    reviewRequiredBytes: sumBy('review_required'), systemProtectedBytes: 18.4 * GB,
    findings: [
      { id: 'f1', title: 'Build output from 2 projects', description: 'Compilers create these files again when you build.', severity: 'advisory', impactBytes: 31.1 * GB, affectedItemsCount: 2, findingType: 'build_output' },
      { id: 'f2', title: 'Large videos not opened lately', description: 'Consider moving them to an external drive.', severity: 'info', impactBytes: 41.7 * GB, affectedItemsCount: 1, findingType: 'large_media' },
    ],
    largestConsumers: leaves.slice().sort((a, b) => b.value - a.value).slice(0, 8).map((n) => ({ path: n.path, name: n.name, sizeBytes: n.value, category: n.category, percentageOfUsed: (n.value / TOTAL) * 100, isDirectory: n.isDirectory, explanation: 'One of the largest items on this drive' })),
    groupSummaries: Object.fromEntries(['safe_to_review', 'review_required', 'move_or_archive'].map((group) => [group, { group, count: recommendations.filter((r) => r.group === group).length, totalBytes: sumBy(group), recoverableBytes: sumBy(group) }])),
  }),
  get_storage_recommendations: ({ query }) => page(recommendations.filter((r) => !query?.group || query.group === 'all' || r.group === query.group)),

  get_cleanup_plan: () => ({
    batchId: 'demo-batch', sessionId: SESSION, candidates, totalItems: candidates.length, totalBytes: candidates.reduce((t, c) => t + c.sizeBytes, 0), selectedItems: 4, selectedBytes: safeBytes, safeItems: 4, safeBytes,
    reviewRequiredItems: 3, reviewRequiredBytes: sumBy('review_required'), blockedItems: 0, hasCloudSynced: false,
  }),
  run_quick_sweep: () => ({
    scanId: 'demo-sweep', durationMillis: 412, items: sweepItems, totalBytes: sweepItems.reduce((t, i) => t + i.sizeBytes, 0), safeBytes, reviewBytes: 45.9 * GB, totalItems: sweepItems.length,
    categoryTotals: ['build_output', 'caches'].map((g) => { const own = sweepItems.filter((i) => i.sweepGroup === g); return { sweepGroup: g, label: own[0].groupLabel, itemCount: own.length, totalBytes: own.reduce((t, i) => t + i.sizeBytes, 0) }; }),
  }),
  get_cleanup_audit_history: () => page([]),
};

export function installDemoBackend() {
  mockWindows('main');
  mockIPC(
    async (command, args) => {
      const handler = commands[command];
      if (!handler) throw { code: 'DEMO', message: 'Not available in the browser demo. Open the desktop app to use this.' };
      return handler((args ?? {}) as Args);
    },
    { shouldMockEvents: true }
  );
}
