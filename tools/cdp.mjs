// Drive headless Chrome over CDP against the dev server (screenshots / probes of the PLAY page).
//   node tools/cdp.mjs <url> <steps...>
//   steps: wait:<ms> | key:<Key> | shot:<file.png> | eval:<js>
// e.g. node tools/cdp.mjs "http://localhost:5173/?dev&play=game&block=1&at=200" wait:15000 shot:/tmp/x.png
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [url, ...steps] = process.argv.slice(2);
const port = Number(process.env.CDP_PORT ?? 9333);
const profile = mkdtempSync(join(tmpdir(), 'cdp-'));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', `--remote-debugging-port=${port}`, '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  '--window-size=1280,960', `--user-data-dir=${profile}`, 'about:blank',
], { stdio: 'ignore' });
// stopped early (a caller's time limit, Ctrl-C) or stuck: the browser goes too
const stop = (code) => {
  chrome.kill('SIGKILL');
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch {}
  process.exit(code);
};
for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(sig, () => stop(1));
setTimeout(() => (console.log('[error] over the time limit'), stop(1)), Number(process.env.CDP_LIMIT ?? 180000)).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 50; i++) {
  try {
    targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    if (targets.length) break;
  } catch {}
  await sleep(200);
}
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0;
const pending = new Map();
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m);
    pending.delete(m.id);
  }
  if (m.method === 'Runtime.consoleAPICalled') console.log('[console]', m.params.args.map((a) => a.value ?? a.description).join(' '));
  if (m.method === 'Runtime.exceptionThrown') console.log('[exception]', m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
});
const send = (method, params = {}) => new Promise((r) => {
  const i = ++id;
  pending.set(i, r);
  ws.send(JSON.stringify({ id: i, method, params }));
});
await send('Runtime.enable');
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: Number(process.env.CDP_W ?? 1280), height: Number(process.env.CDP_H ?? 960), deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url });
for (const s of steps) {
  const [k, ...rest] = s.split(':');
  const v = rest.join(':');
  if (k === 'wait') await sleep(Number(v));
  else if (k === 'key') {
    const code = v === 'Enter' ? 13 : v === 'Escape' ? 27 : 0;
    for (const type of ['keyDown', 'keyUp'])
      await send('Input.dispatchKeyEvent', { type, key: v, code: v, windowsVirtualKeyCode: code, ...(v === 'Enter' && type === 'keyDown' ? { text: '\r' } : v.length === 1 && type === 'keyDown' ? { text: v } : {}) });
  } else if (k === 'shot') {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(v, Buffer.from(r.result.data, 'base64'));
    console.log('shot', v);
  } else if (k === 'eval') {
    const r = await send('Runtime.evaluate', { expression: v, returnByValue: true, awaitPromise: true });
    console.log('[eval]', JSON.stringify(r.result.result?.value ?? r.result.exceptionDetails?.text));
  }
}
ws.close();
const gone = new Promise((r) => chrome.once('exit', r));
chrome.kill();
await Promise.race([gone, sleep(3000)]);
// the throwaway profile (~90 MB each)
rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
process.exit(0);
