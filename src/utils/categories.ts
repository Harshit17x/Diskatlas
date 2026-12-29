import { isMobile, isWindows } from './platform';

/**
 * The 16 classifier categories shown as a few groups, each with one fixed colour, so a
 * colour always means the same thing on every screen.
 */
export interface CategoryGroup {
  id: string;
  label: string;
  color: string;
  categories: string[];
}

export const CATEGORY_GROUPS: CategoryGroup[] = [
  { id: 'developer', label: 'Developer', color: 'var(--cat-developer)', categories: ['developer'] },
  { id: 'applications', label: 'Applications', color: 'var(--cat-applications)', categories: ['applications', 'browsers'] },
  { id: 'documents', label: 'Documents', color: 'var(--cat-documents)', categories: ['documents', 'cloud'] },
  { id: 'media', label: 'Photos, video & audio', color: 'var(--cat-media)', categories: ['images', 'videos', 'audio'] },
  { id: 'gaming', label: 'Games', color: 'var(--cat-gaming)', categories: ['gaming'] },
  { id: 'vms', label: 'Virtual machines', color: 'var(--cat-vms)', categories: ['vm_emulators'] },
  { id: 'archives', label: 'Archives & backups', color: 'var(--cat-archives)', categories: ['archives', 'backups'] },
  { id: 'temporary', label: 'Temporary files', color: 'var(--cat-temporary)', categories: ['temporary'] },
  { id: 'system', label: 'System', color: 'var(--cat-system)', categories: ['os', 'hidden'] },
  { id: 'other', label: 'Unclassified', color: 'var(--cat-other)', categories: ['unknown'] },
];

const LABELS: Record<string, string> = {
  developer: 'Developer',
  applications: 'Applications',
  browsers: 'Browsers',
  documents: 'Documents',
  cloud: 'Cloud sync',
  images: 'Images',
  videos: 'Videos',
  audio: 'Audio',
  gaming: 'Games',
  vm_emulators: 'Virtual machines',
  archives: 'Archives',
  backups: 'Backups',
  temporary: 'Temporary files',
  os: isMobile ? 'System' : isWindows ? 'Windows & system' : 'macOS & system',
  hidden: 'Hidden files',
  unknown: 'Unclassified',
  mixed: 'Mixed',
};

const GROUP_BY_CATEGORY = new Map(
  CATEGORY_GROUPS.flatMap((group) => group.categories.map((category) => [category, group] as const))
);

const OTHER = CATEGORY_GROUPS[CATEGORY_GROUPS.length - 1];

export function categoryGroup(category: string | null | undefined): CategoryGroup {
  return GROUP_BY_CATEGORY.get((category ?? 'unknown').toLowerCase()) ?? OTHER;
}

export function categoryColor(category: string | null | undefined): string {
  return categoryGroup(category).color;
}

export function categoryLabel(category: string | null | undefined): string {
  const key = (category ?? 'unknown').toLowerCase();
  return LABELS[key] ?? key.replace(/_/g, ' ');
}
