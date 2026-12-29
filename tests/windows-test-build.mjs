// Writes the settings for a build that windows-app.mjs can control. Never release such a build.
import { readFileSync, writeFileSync } from 'node:fs';

const { app } = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
// The first part is what Tauri uses when nothing else is given.
const additionalBrowserArgs = '--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --remote-debugging-port=9222';
const windows = app.windows.map((window) => ({ ...window, additionalBrowserArgs }));
writeFileSync(process.argv[2], JSON.stringify({ app: { windows } }));
