import { useEffect } from 'react';
import { onBackButtonPress } from '@tauri-apps/api/app';
import { useUIStore } from '../stores/uiStore';
import { isAndroid, isDesktopApp } from './platform';
import { safeInvoke } from './tauri';

/** Android's back button closes what is open, then returns to the dashboard, then leaves the app. */
export function useBackButton() {
  useEffect(() => {
    if (!isAndroid || !isDesktopApp) return;
    const listener = onBackButtonPress(() => {
      const { activeTab, setActiveTab } = useUIStore.getState();
      if (document.querySelector('[role="dialog"], [role="menu"]')) {
        // Every dialog already closes on Escape. Sent through the page like a real key, so that only
        // the dialog in front gets it.
        const target = document.querySelector('[role="menu"]') ?? document.body;
        target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      } else if (activeTab !== 'dashboard') {
        setActiveTab('dashboard');
      } else {
        void safeInvoke('leave_app');
      }
    });
    return () => void listener.then((l) => l.unregister());
  }, []);
}
