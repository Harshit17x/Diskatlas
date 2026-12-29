import React, { useState } from 'react';
import { Folder, FolderPlus, Images, X } from 'lucide-react';
import { useDriveStore } from '../../stores/driveStore';
import { useNoticeStore } from '../../stores/noticeStore';
import { useScanStore } from '../../stores/scanStore';
import { useUIStore } from '../../stores/uiStore';
import { safeInvoke } from '../../utils/tauri';
import { Button } from './Button';
import { Card } from './Card';

const showError = (message: string) => useNoticeStore.getState().show(message, { tone: 'error' });

/** Lets the person pick a folder in the Files app, then offers to scan it. */
export const AddFolderButton: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const add = async () => {
    setIsOpen(true);
    const res = await safeInvoke<string | null>('add_folder');
    setIsOpen(false);
    if (!res.ok) return showError(res.error.message);
    if (!res.data) return;
    const { fetchDrives, selectDrive } = useDriveStore.getState();
    await fetchDrives();
    selectDrive(res.data);
    const folder = useDriveStore.getState().drives.find((drive) => drive.id === res.data);
    if (folder) useScanStore.getState().openScanModal(folder.mountPoint, folder.id);
  };
  return (
    <Button size="sm" variant="outline" icon={<FolderPlus className="h-3.5 w-3.5" />} onClick={add} disabled={isOpen}>
      Add a folder
    </Button>
  );
};

/** iPhone only: iOS shows an app nothing but its own folder and what the person picks. */
export const FolderAccess: React.FC = () => {
  const drives = useDriveStore((state) => state.drives);
  const added = drives.filter((drive) => !drive.isSystem);

  const forget = async (id: string) => {
    const res = await safeInvoke<void>('remove_folder', { id });
    if (!res.ok) return showError(res.error.message);
    const { fetchDrives, selectDrive, selectedDriveId } = useDriveStore.getState();
    await fetchDrives();
    if (selectedDriveId === id) selectDrive(useDriveStore.getState().drives[0]?.id ?? '');
  };

  return (
    <Card padding="md" className="space-y-3">
      <div>
        <h2 className="text-xs font-semibold">Choose what DiskAtlas may see</h2>
        <p className="mt-0.5 text-2xs text-secondary">
          iOS keeps every app and its files apart. Add folders from the Files app, such as iCloud Drive or a USB
          drive, and see your largest photos and videos.
        </p>
      </div>
      {added.length > 0 && (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {added.map((folder) => (
            <li key={folder.id} className="flex items-center gap-3 py-1 pl-3 pr-1 text-xs">
              <Folder className="h-4 w-4 flex-shrink-0 text-muted" />
              <span className="min-w-0 flex-1 truncate">{folder.name}</span>
              <button
                onClick={() => void forget(folder.id)}
                aria-label={`Forget ${folder.name}`}
                className="rounded p-2 text-muted active:bg-elevated"
              >
                <X className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <AddFolderButton />
        <Button
          size="sm"
          variant="outline"
          icon={<Images className="h-3.5 w-3.5" />}
          onClick={() => useUIStore.getState().setActiveTab('photos')}
        >
          See photos
        </Button>
      </div>
    </Card>
  );
};
