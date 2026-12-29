import React, { useEffect } from 'react';
import { ErrorBoundary } from '../components/common/ErrorBoundary';
import { Header } from '../components/layout/Header';
import { MobileNav } from '../components/layout/MobileNav';
import { Sidebar } from '../components/layout/Sidebar';
import { NoticeBar } from '../components/common/NoticeBar';
import { CommandPalette } from '../components/layout/CommandPalette';
import { DashboardView } from '../features/dashboard/DashboardView';
import { DriveExplorerView } from '../features/explorer/DriveExplorerView';
import { StorageAnalysisView } from '../features/analysis/StorageAnalysisView';
import { StorageIntelligenceView } from '../features/intelligence/StorageIntelligenceView';
import { DeveloperStorageView } from '../features/developer/DeveloperStorageView';
import { HiddenFilesView } from '../features/hidden/HiddenFilesView';
import { ApplicationsView } from '../features/applications/ApplicationsView';
import { DuplicateFinderView } from '../features/duplicates/DuplicateFinderView';
import { CleanupCenterView } from '../features/cleanup/CleanupCenterView';
import { StorageHistoryView } from '../features/history/StorageHistoryView';
import { PhotosView } from '../features/photos/PhotosView';
import { SettingsView } from '../features/settings/SettingsView';
import { DriveDetailsModal } from '../features/drives/DriveDetailsModal';
import { CleanupConfirmationModal } from '../components/cleanup/CleanupConfirmationModal';
import { FilePreview } from '../components/common/FilePreview';
import { ScanModal } from '../features/scanner/ScanModal';
import { useUIStore } from '../stores/uiStore';
import { useDriveStore } from '../stores/driveStore';
import { useScanStore } from '../stores/scanStore';
import { useBackButton } from '../utils/useBackButton';

export const App: React.FC = () => {
  const { activeTab, setActiveTab } = useUIStore();
  const { fetchDrives, fetchSystemInfo, fetchDbHealth } = useDriveStore();
  const setupEventListeners = useScanStore((state) => state.setupEventListeners);

  useBackButton();

  // Initial core system discovery
  useEffect(() => {
    fetchDrives();
    fetchSystemInfo();
    fetchDbHealth();
  }, [fetchDrives, fetchSystemInfo, fetchDbHealth]);

  // Global scan event listeners registered once on mount
  useEffect(() => {
    let unlistenFn: (() => void) | undefined;
    let isMounted = true;

    setupEventListeners().then((unlisten) => {
      if (isMounted) {
        unlistenFn = unlisten;
      } else {
        unlisten();
      }
    });

    return () => {
      isMounted = false;
      unlistenFn?.();
    };
  }, [setupEventListeners]);

  // Global keyboard shortcuts (Cmd+1 to Cmd+9, Cmd+0, Cmd+, and Cmd+R)
  useEffect(() => {
    const handleKeyNav = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey) {
        switch (e.key.toLowerCase()) {
          case '1':
            e.preventDefault();
            setActiveTab('dashboard');
            break;
          case '2':
            e.preventDefault();
            setActiveTab('explorer');
            break;
          case '3':
            e.preventDefault();
            setActiveTab('analysis');
            break;
          case '4':
            e.preventDefault();
            setActiveTab('intelligence');
            break;
          case '5':
            e.preventDefault();
            setActiveTab('developer');
            break;
          case '6':
            e.preventDefault();
            setActiveTab('hidden');
            break;
          case '7':
            e.preventDefault();
            setActiveTab('applications');
            break;
          case '8':
            e.preventDefault();
            setActiveTab('duplicates');
            break;
          case '9':
            e.preventDefault();
            setActiveTab('cleanup');
            break;
          case '0':
            e.preventDefault();
            setActiveTab('history');
            break;
          case ',':
            e.preventDefault();
            setActiveTab('settings');
            break;
          case 'r':
            e.preventDefault();
            fetchDrives();
            fetchSystemInfo();
            fetchDbHealth();
            break;
        }
      }
    };

    window.addEventListener('keydown', handleKeyNav);
    return () => window.removeEventListener('keydown', handleKeyNav);
  }, [setActiveTab, fetchDrives, fetchSystemInfo, fetchDbHealth]);

  const renderContent = () => {
    switch (activeTab) {
      case 'dashboard':
        return <DashboardView />;
      case 'explorer':
        return <DriveExplorerView />;
      case 'analysis':
        return <StorageAnalysisView />;
      case 'intelligence':
        return <StorageIntelligenceView />;
      case 'developer':
        return <DeveloperStorageView />;
      case 'hidden':
        return <HiddenFilesView />;
      case 'applications':
        return <ApplicationsView />;
      case 'duplicates':
        return <DuplicateFinderView />;
      case 'photos':
        return <PhotosView />;
      case 'cleanup':
        return <CleanupCenterView />;
      case 'history':
        return <StorageHistoryView />;
      case 'settings':
        return <SettingsView />;
      default:
        return <DashboardView />;
    }
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-canvas pt-[var(--safe-top)] text-primary">
      <CommandPalette />
      <NoticeBar />
      <DriveDetailsModal />
      <ScanModal />
      <CleanupConfirmationModal />
      <FilePreview />
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Header />
        <main key={activeTab} className="flex-1 overflow-y-auto px-4 py-5 md:px-8 md:py-7">
          <div className="page-enter mx-auto max-w-6xl">
            <ErrorBoundary>{renderContent()}</ErrorBoundary>
          </div>
        </main>
        <MobileNav />
      </div>
    </div>
  );
};
