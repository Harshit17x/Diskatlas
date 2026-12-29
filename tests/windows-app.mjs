// Uses the installed Windows app the way a person does: scan, preview, delete, look around.
// Usage: node tests/windows-app.mjs <DiskAtlas.exe> <folder for screenshots>
// The app must be built with the settings from windows-test-build.mjs.
// It makes its own sample folder and deletes only from there. Meant for a test computer.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const [exe, shots] = process.argv.slice(2);
const PORT = 9222;
const samples = path.join(homedir(), 'DiskAtlas test ü');
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function makeSamples() {
  rmSync(samples, { recursive: true, force: true });
  for (const dir of ['Photos', 'Movies', 'shop/node_modules/lib']) mkdirSync(path.join(samples, dir), { recursive: true });
  const pixels = 320 * 200 * 3;
  const bmp = Buffer.alloc(54 + pixels);
  bmp.write('BM');
  bmp.writeUInt32LE(bmp.length, 2);
  bmp.writeUInt32LE(54, 10);
  bmp.writeUInt32LE(40, 14);
  bmp.writeInt32LE(320, 18);
  bmp.writeInt32LE(200, 22);
  bmp.writeUInt16LE(1, 26);
  bmp.writeUInt16LE(24, 28);
  for (let i = 54; i < bmp.length; i += 3) bmp.set([200, (i / 300) % 255, 60], i);
  writeFileSync(path.join(samples, 'Photos', 'holiday.bmp'), bmp);
  writeFileSync(path.join(samples, 'Movies', 'trip.mp4'), Buffer.alloc(40_000_000, 1));
  writeFileSync(path.join(samples, 'shop', 'package.json'), '{"name":"shop"}');
  writeFileSync(path.join(samples, 'shop', 'node_modules', 'lib', 'index.js'), Buffer.alloc(12_000_000, 32));
  writeFileSync(path.join(samples, 'shopping list.txt'), 'milk and coffee\n'.repeat(80_000));
}

async function connect() {
  for (let i = 0; i < 60; i++) {
    const pages = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json(), () => []);
    const page = pages.find((p) => p.type === 'page' && p.url.includes('tauri.localhost'));
    if (page) {
      const socket = new WebSocket(page.webSocketDebuggerUrl);
      await new Promise((done, fail) => Object.assign(socket, { onopen: done, onerror: fail }));
      return socket;
    }
    await sleep(1000);
  }
  // What runs on the computer tells why.
  const list = "Get-CimInstance Win32_Process | Where-Object Name -match 'diskatlas|webview2' | ForEach-Object CommandLine";
  console.error(execFileSync('powershell', ['-NoProfile', '-Command', list], { encoding: 'utf8' }));
  throw new Error('Could not reach the page of the app.');
}

makeSamples();
mkdirSync(shots, { recursive: true });
const app = spawn(exe, { stdio: 'inherit' });
const socket = await connect();
const waiting = new Map();
const problems = [];
let lastId = 0;
socket.onmessage = ({ data }) => {
  const message = JSON.parse(data);
  if (message.id) waiting.get(message.id)?.(message);
  if (message.method === 'Runtime.exceptionThrown') problems.push(message.params.exceptionDetails.exception?.description);
};
const send = (method, params = {}) =>
  new Promise((done, fail) => {
    const id = ++lastId;
    waiting.set(id, ({ result, error }) => (error ? fail(new Error(error.message)) : done(result)));
    socket.send(JSON.stringify({ id, method, params }));
  });
const run = async (expression) => {
  const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.exception?.value ?? 'script failed');
  return result.value;
};
const invoke = (command, args = {}) =>
  run(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(command)}, ${JSON.stringify(args)}).catch((e) => ({ failed: e }))`);
const until = async (what, expression, seconds = 30) => {
  for (let i = 0; i < seconds * 4; i++) {
    const value = await run(expression);
    if (value) return value;
    await sleep(250);
  }
  await screenshot('stuck');
  throw new Error(`Waited ${seconds} s for: ${what}`);
};
const seen = (text) => until(text, `document.body.innerText.includes(${JSON.stringify(text)})`);
/** Clicks the button whose name is or starts with `name`. The last one is the one in front. */
const click = async (name) => {
  const find = `[...document.querySelectorAll('button')].filter((b) => !b.disabled && b.offsetParent
    && [b.getAttribute('aria-label'), b.innerText.trim()].some((n) => n?.startsWith(${JSON.stringify(name)}))).at(-1)`;
  await until(`button "${name}"`, `Boolean(${find})`);
  await run(`(${find}).click()`);
  await sleep(500);
};
const type = (selector, text) =>
  run(`(() => {
    const field = [...document.querySelectorAll(${JSON.stringify(selector)})].at(-1);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, ${JSON.stringify(text)});
    field.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
let shotNumber = 0;
async function screenshot(name) {
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(path.join(shots, `${String(++shotNumber).padStart(2, '0')}-${name}.png`), Buffer.from(data, 'base64'));
}
const step = async (name, test) => {
  await test();
  await sleep(700);
  await screenshot(name);
  console.log(`ok  ${name}`);
};
const deleteForTest = (target, useRecycleBin = true) =>
  invoke('execute_direct_cleanup', {
    request: {
      batchId: 'test', sessionId: null, useRecycleBin, confirmationPhrase: 'CONFIRM_CLEANUP',
      items: [{ id: 'x', path: target, name: 'x', sizeBytes: 1, category: 'unknown', riskLevel: 'low' }],
    },
  });

try {
  await send('Runtime.enable');
  await step('dashboard', async () => {
    await seen('Storage');
    const [drive] = await invoke('get_drives');
    assert.match(drive.mountPoint, /^[A-Z]:\\/);
    assert.ok(drive.totalBytes > drive.availableBytes && drive.availableBytes > 0);
    const text = await run('document.body.innerText');
    assert.ok(!text.includes('⌘') && text.includes('Ctrl+K'), 'Windows shortcuts');
  });
  await step('scan', async () => {
    await click('Scan');
    await seen('Folder to scan');
    await type('input[placeholder^="e.g. C:"]', samples);
    await click('Start Scan');
    await seen('Scan complete');
  });
  await step('files', async () => {
    await click('See files');
    await seen('trip.mp4');
    const first = (name) => until(`${name} first`, `document.querySelector('tbody tr')?.innerText.includes(${JSON.stringify(name)})`);
    await first('trip.mp4');
    await click('Size');
    await first('package.json');
  });
  await step('search and preview a text', async () => {
    await click('Search or jump to');
    await type('input[type="text"]', 'shopping');
    await click(`Preview ${path.join(samples, 'shopping list.txt')}`);
    await seen('milk and coffee');
  });
  await step('picture', async () => {
    const preview = await invoke('preview_file', { path: path.join(samples, 'Photos', 'holiday.bmp') });
    assert.equal(preview.kind, 'image');
    assert.match(preview.dataUrl ?? '', /^data:image\/bmp;base64,/);
  });
  await step('delete question', async () => {
    await click('Delete…');
    await seen('Move to Recycle Bin');
    await run(`[...document.querySelectorAll('label')].find((l) => l.innerText.includes('I do not need this file')).click()`);
  });
  await step('deleted', async () => {
    await click('Move items');
    await seen('Recycle Bin.');
    assert.ok(!existsSync(path.join(samples, 'shopping list.txt')), 'the file is gone');
    const bin = execFileSync('powershell', ['-NoProfile', '-Command',
      "(New-Object -ComObject Shell.Application).Namespace(10).Items() | ForEach-Object { $_.Name }"], { encoding: 'utf8' });
    assert.match(bin, /shopping list/);
    await until('the search to forget the file', `!document.querySelector('button[aria-label^="Preview "][aria-label$="shopping list.txt"]')`);
    await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await until('the search to close', `!document.querySelector('input[type="text"]')?.closest('[role="dialog"]')`);
  });
  await step('system files stay', async () => {
    const hosts = 'C:\\Windows\\System32\\drivers\\etc\\hosts';
    for (const target of [hosts, `\\\\?\\${hosts}`, 'C:\\Windows', homedir()]) {
      const result = await deleteForTest(target);
      assert.equal(result.successfulCount ?? 0, 0, target);
    }
    assert.ok(existsSync(hosts));
  });
  await step('applications', async () => {
    const report = await invoke('inspect_installed_applications');
    assert.ok(report.apps.length > 0, 'installed programs');
    assert.ok(report.apps.some((app) => app.name === 'DiskAtlas'), 'finds itself');
    await click('Applications');
    await seen('Uninstall…');
  });
  await step('quick sweep', async () => {
    const report = await invoke('run_quick_sweep');
    assert.ok(!report.failed, JSON.stringify(report.failed));
    for (const item of report.items) assert.ok(!item.path.includes('/'), item.path);
    await click('Cleanup Center');
    await seen('Quick sweep');
    // It holds the file that was deleted above.
    await seen('The Recycle Bin holds');
  });
  for (const page of ['Storage Analysis', 'Recommendations', 'Developer Storage', 'Hidden Files', 'Duplicate Finder', 'History', 'Settings', 'Dashboard']) {
    await step(page.toLowerCase(), () => click(page));
  }
  assert.deepEqual(problems, [], 'errors in the page');
  console.log('Everything worked.');
} catch (error) {
  await screenshot('failed').catch(() => {});
  console.error(error);
  process.exitCode = 1;
} finally {
  socket.close();
  app.kill();
  rmSync(samples, { recursive: true, force: true, maxRetries: 5 });
}
