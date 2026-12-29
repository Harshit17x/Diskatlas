import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { isDesktopApp, isIOS } from '../utils/platform';
import './index.css';

async function start() {
  // In a plain browser there is no Rust backend, so development shows made-up data instead.
  if (import.meta.env.DEV && !isDesktopApp) {
    const { installDemoBackend } = await import('../demo/mockBackend');
    installDemoBackend();
  }

  if (isIOS) {
    // Use the whole screen, and do not zoom in when a text field is tapped.
    document.querySelector<HTMLMetaElement>('meta[name=viewport]')!.content += ', viewport-fit=cover, maximum-scale=1';
    document.documentElement.classList.add('ios');
  }

  ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}

void start();
