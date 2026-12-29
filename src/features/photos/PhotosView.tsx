import React, { useCallback, useEffect, useState } from 'react';
import { Check, Heart, ImageOff, Loader2, Trash2 } from 'lucide-react';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { LoadError } from '../../components/common/LoadError';
import { PageHeader } from '../../components/common/PageHeader';
import { useDriveStore } from '../../stores/driveStore';
import { useNoticeStore } from '../../stores/noticeStore';
import type { Photo, PhotoKind, PhotoLibrary } from '../../types/bindings';
import { countOf, formatBytes, formatDuration, formatNumber } from '../../utils/formatters';
import { safeInvoke } from '../../utils/tauri';
import { PhotoPicture } from './PhotoPicture';

const KINDS: { id: PhotoKind; label: string }[] = [
  { id: 'video', label: 'Videos' },
  { id: 'photo', label: 'Photos' },
  { id: 'screenshot', label: 'Screenshots' },
];
const PER_STEP = 60;

const openSettings = async () => {
  const res = await safeInvoke<void>('open_disk_access_settings');
  if (!res.ok) useNoticeStore.getState().show(res.error.message, { tone: 'error' });
};

/** The photo library of an iPhone, largest first. iOS itself asks before anything is deleted. */
export const PhotosView: React.FC = () => {
  const [library, setLibrary] = useState<PhotoLibrary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<PhotoKind | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [visible, setVisible] = useState(PER_STEP);
  const [isDeleting, setIsDeleting] = useState(false);
  const show = useNoticeStore((state) => state.show);

  const load = useCallback(async () => {
    const res = await safeInvoke<PhotoLibrary>('get_photos');
    setError(res.ok ? null : res.error.message);
    if (res.ok) setLibrary(res.data);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const photos = (library?.photos ?? []).filter((photo) => !kind || photo.kind === kind);
  const chosen = (library?.photos ?? []).filter((photo) => selected.has(photo.id));
  const chosenBytes = chosen.reduce((sum, photo) => sum + photo.sizeBytes, 0);

  const toggle = (id: string) =>
    setSelected((before) => {
      const after = new Set(before);
      if (!after.delete(id)) after.add(id);
      return after;
    });

  const remove = async () => {
    setIsDeleting(true);
    const res = await safeInvoke<number>('delete_photos', { ids: chosen.map((photo) => photo.id) });
    setIsDeleting(false);
    if (!res.ok) return show(res.error.message, { tone: 'error' });
    // Nothing: the person said no when iOS asked.
    if (res.data === 0) return;
    show(`Moved ${countOf(res.data, 'item')} to Recently Deleted. Empty it in Photos to free the space now.`);
    setSelected(new Set());
    void useDriveStore.getState().fetchDrives();
    await load();
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Photos" description="The largest photos and videos on this phone." />
      <LoadError error={error} onRetry={() => void load()} />

      {!library && !error && (
        <Card padding="lg" className="flex items-center justify-center gap-3 text-xs text-muted">
          <Loader2 className="h-4 w-4 animate-spin" /> Measuring your photo library
        </Card>
      )}

      {library && library.access !== 'full' && (
        <Card padding="md" className="flex flex-wrap items-center gap-4">
          <div className="min-w-[200px] flex-1">
            <h2 className="text-xs font-semibold">
              {library.access === 'denied' ? 'DiskAtlas cannot see your photos' : 'You see only the photos you chose'}
            </h2>
            <p className="mt-0.5 text-2xs text-secondary">
              In Settings, set Photos to Full Access. Your photos stay on this phone.
            </p>
          </div>
          <Button size="sm" variant="outline" onClick={openSettings}>
            Open Settings
          </Button>
        </Card>
      )}

      {library && library.access !== 'denied' && (
        <>
          <div className="grid grid-cols-3 gap-2 md:gap-4">
            {KINDS.map(({ id, label }) => {
              const total = library.totals[id];
              const isActive = kind === id;
              return (
                <button
                  key={id}
                  aria-pressed={isActive}
                  onClick={() => {
                    setKind(isActive ? null : id);
                    setVisible(PER_STEP);
                  }}
                  className={`rounded-xl border bg-panel p-3 text-left shadow-card transition-colors md:p-5 ${
                    isActive ? 'border-accent' : 'border-border'
                  }`}
                >
                  <span className="block text-2xs text-secondary">{label}</span>
                  <span className="mt-1 block text-base font-semibold tabular-nums md:text-xl">
                    {formatBytes(total?.sizeBytes ?? 0)}
                  </span>
                  <span className="block text-2xs tabular-nums text-muted">{formatNumber(total?.count ?? 0)}</span>
                </button>
              );
            })}
          </div>

          {photos.length === 0 ? (
            <Card padding="lg" className="flex flex-col items-center gap-2 text-xs text-muted">
              <ImageOff className="h-5 w-5" /> Nothing here
            </Card>
          ) : (
            <ul className="grid grid-cols-3 gap-1 sm:grid-cols-4 md:grid-cols-6">
              {photos.slice(0, visible).map((photo) => (
                <li key={photo.id}>
                  <Tile photo={photo} isSelected={selected.has(photo.id)} onToggle={() => toggle(photo.id)} />
                </li>
              ))}
            </ul>
          )}
          {photos.length > visible && (
            <Button variant="outline" className="w-full" onClick={() => setVisible((count) => count + PER_STEP)}>
              Show more
            </Button>
          )}
          <p className="text-2xs text-muted">
            Sizes are those of the originals. With iCloud Photos, some of them may be in iCloud and not on this phone.
          </p>
        </>
      )}

      {chosen.length > 0 && (
        <div className="anim-rise sticky bottom-0 z-20 flex items-center justify-between gap-3 rounded-lg border border-border bg-panel/95 px-4 py-3 text-xs shadow-lg backdrop-blur-md">
          <span className="tabular-nums">
            <strong>{countOf(chosen.length, 'item')}</strong> · {formatBytes(chosenBytes)}
          </span>
          <span className="flex gap-2">
            <Button variant="ghost" onClick={() => setSelected(new Set())}>
              Clear
            </Button>
            <Button variant="danger" icon={<Trash2 className="h-4 w-4" />} onClick={remove} disabled={isDeleting}>
              Delete…
            </Button>
          </span>
        </div>
      )}
    </div>
  );
};

const Tile: React.FC<{ photo: Photo; isSelected: boolean; onToggle: () => void }> = ({ photo, isSelected, onToggle }) => (
  <button
    aria-pressed={isSelected}
    aria-label={`${photo.name}, ${formatBytes(photo.sizeBytes)}`}
    onClick={onToggle}
    className="relative block aspect-square w-full overflow-hidden rounded bg-elevated"
  >
    <PhotoPicture id={photo.id} className={`transition duration-200 ${isSelected ? 'scale-90 rounded opacity-70' : ''}`} />
    <span className="absolute inset-x-0 bottom-0 flex items-end justify-between bg-gradient-to-t from-black/70 to-transparent px-1.5 pb-1 pt-5 text-3xs font-medium tabular-nums text-white">
      {formatBytes(photo.sizeBytes)}
      {photo.kind === 'video' && <span>{formatDuration(photo.durationSeconds)}</span>}
    </span>
    {photo.isFavorite && <Heart className="absolute left-1.5 top-1.5 h-3.5 w-3.5 fill-white text-white drop-shadow" />}
    <span
      className={`absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full border ${
        isSelected ? 'border-white bg-black text-white' : 'border-white/80 bg-black/20'
      }`}
    >
      {isSelected && <Check className="h-3 w-3" strokeWidth={3} />}
    </span>
  </button>
);
