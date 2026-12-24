import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { isDesktopApp } from '../utils/platform';
import './index.css';

async function start() {
  // In a plain browser there is no Rust backend, so development shows made-up data instead.
  if (import.meta.env.DEV && !isDesktopApp) {
    const { installDemoBackend } = await import('../demo/mockBackend');
    installDemoBackend();
  }

  ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}

void start();
