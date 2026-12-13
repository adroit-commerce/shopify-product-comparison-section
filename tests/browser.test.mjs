// Real-browser checks in headless Chrome or Edge (no packages: the browser is
// driven through its command line and the DevTools Protocol over Node's
// built-in WebSocket). All three tests skip, not fail, when no Chromium browser
// is installed; set BROWSER_BIN to point at one.
//
// 1. Layout: opens the preview with ?audit, which renders both views at
//    375 / 768 / 1440 px in iframes and reports scrollWidth vs clientWidth.
// 2. Keyboard: sends real key events (Tab, arrows, Space) to the preview and
//    checks that the view and width controls respond and show focus.
// 3. Long text: renders long URLs, emails and words in every text setting at
//    320 / 375 / 768 / 1440 px and checks for zero page overflow.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { PREVIEW_URL, readSection, wrapSection } from '../lib/preview-build.mjs';
import { render } from '../lib/mini-liquid.mjs';
import { sampleContext, makeRow, makeTrust } from '../preview/sample-data.mjs';

const CANDIDATES = [
  process.env.BROWSER_BIN,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);

const browser = CANDIDATES.find((p) => existsSync(p));
const skip = browser ? false : 'no Chrome/Edge found (set BROWSER_BIN)';
const previewFileUrl = pathToFileURL(fileURLToPath(PREVIEW_URL)).href;
const BASE_FLAGS = ['--headless', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-extensions'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function cleanup(dir) {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  } catch {
    // a browser helper process can hold a file for a moment on Windows; the OS temp cleaner will take it
  }
}

// ------------------------------------------------------------------ layout

function runAudit() {
  const profile = mkdtempSync(join(tmpdir(), 'apc-audit-'));
  try {
    const res = spawnSync(
      browser,
      [...BASE_FLAGS, `--user-data-dir=${profile}`, '--virtual-time-budget=5000', '--dump-dom', `${previewFileUrl}?audit=1`],
      { encoding: 'utf8', timeout: 90_000, maxBuffer: 20 * 1024 * 1024 },
    );
    const m = (res.stdout || '').match(/AUDIT_JSON_START(\[[\s\S]*?\])AUDIT_JSON_END/);
    if (!m) throw new Error(`No audit output. exit=${res.status} stderr=${(res.stderr || '').slice(-400)}`);
    return JSON.parse(m[1]);
  } finally {
    cleanup(profile);
  }
}

test('After has zero horizontal overflow at 375, 768 and 1440 px (also under a hostile theme base); Before overflows at 375 px', { skip }, (t) => {
  const results = runAudit();
  t.diagnostic(`browser: ${browser}`);
  for (const r of results) {
    t.diagnostic(`${r.view} @ ${r.width}px: page ${r.pageWidth}px / viewport ${r.viewportWidth}px, overflow ${r.overflow}px, table scrolls inside: ${r.tableScrollsInside}, table text ${r.cellFontPx}px`);
  }
  const get = (view, width) => results.find((r) => r.view === view && r.width === width);
  for (const w of [375, 768, 1440]) {
    const r = get('after', w);
    assert.ok(r, `missing after@${w}`);
    assert.equal(r.viewportWidth, w, `after@${w}: layout viewport should be the full frame width (no vertical scrollbar)`);
    assert.equal(r.overflow, 0, `after@${w} overflows by ${r.overflow}px`);
  }
  // positive control: the anti-example must be caught by the same measurement
  assert.ok(get('before', 375).overflow > 0, 'measurement failed to detect the Before overflow');

  // Same section inside a hostile theme base (62.5% root font size, global
  // table/padding/margin rules): still no overflow, and text does not shrink,
  // because the section sizes everything in em from the inherited body size.
  for (const w of [375, 768, 1440]) {
    const r = get('after-hostile', w);
    assert.ok(r, `missing after-hostile@${w}`);
    assert.equal(r.overflow, 0, `after-hostile@${w} overflows by ${r.overflow}px`);
    assert.ok(r.cellFontPx >= 13, `after-hostile@${w}: table text ${r.cellFontPx}px is too small`);
  }
});

// ---------------------------------------------------------------- keyboard

async function withDevTools(fn) {
  const profile = mkdtempSync(join(tmpdir(), 'apc-kbd-'));
  const proc = spawn(browser, [...BASE_FLAGS, `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'], {
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  const exited = new Promise((r) => proc.once('exit', r));
  let ws;
  try {
    const wsUrl = await new Promise((resolve, reject) => {
      let buf = '';
      const timer = setTimeout(() => reject(new Error('DevTools endpoint not announced')), 30_000);
      proc.stderr.on('data', (d) => {
        buf += d;
        const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
        if (m) {
          clearTimeout(timer);
          resolve(m[1]);
        }
      });
      proc.once('exit', (code) => reject(new Error(`browser exited early (${code})`)));
    });
    ws = new WebSocket(wsUrl);
    await new Promise((res, rej) => {
      ws.onopen = res;
      ws.onerror = () => rej(new Error('WebSocket error'));
    });
    let nextId = 0;
    const pending = new Map();
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    };
    const send = (method, params = {}, sessionId) =>
      new Promise((resolve, reject) => {
        const id = ++nextId;
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      });
    return await fn(send);
  } finally {
    try {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ id: 999_999, method: 'Browser.close' }));
      }
    } catch {
      // ignore
    }
    await Promise.race([exited, sleep(5000)]);
    if (proc.exitCode === null) proc.kill();
    await Promise.race([exited, sleep(3000)]);
    cleanup(profile);
  }
}

test('preview controls work with the keyboard alone and show a focus outline', { skip, timeout: 90_000 }, async (t) => {
  await withDevTools(async (send) => {
    const { targetId } = await send('Target.createTarget', { url: `${previewFileUrl}?view=split&width=375` });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    await send('Page.enable', {}, sessionId);
    await send('Page.bringToFront', {}, sessionId);
    await send('Emulation.setFocusEmulationEnabled', { enabled: true }, sessionId);
    await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false }, sessionId);

    const js = async (expression) => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
      if (r.exceptionDetails) throw new Error(`page error: ${r.exceptionDetails.text}`);
      return r.result.value;
    };
    // Polls until the expression is truthy. Errors while the page is still
    // navigating (e.g. elements not there yet) count as "not ready".
    const waitFor = async (expression, label) => {
      let lastError = null;
      for (let k = 0; k < 150; k++) {
        try {
          if (await js(expression)) return;
        } catch (e) {
          lastError = e;
        }
        await sleep(100);
      }
      throw new Error(`timed out waiting for ${label}${lastError ? ` (last error: ${lastError.message})` : ''}`);
    };
    const KEYS = { Tab: 9, Space: 32, ArrowLeft: 37, ArrowRight: 39 };
    const press = async (name) => {
      const base = { key: name === 'Space' ? ' ' : name, code: name, windowsVirtualKeyCode: KEYS[name], nativeVirtualKeyCode: KEYS[name] };
      await send('Input.dispatchKeyEvent', { type: name === 'Space' ? 'keyDown' : 'rawKeyDown', ...base, ...(name === 'Space' ? { text: ' ' } : {}) }, sessionId);
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base }, sessionId);
      await sleep(150);
    };
    const active = () => js('(() => { const a = document.activeElement; return a ? (a.name || a.id || a.tagName) + ":" + (a.value || "") : ""; })()');
    const focusRingVisible = () =>
      js('(() => { const a = document.activeElement; const s = a && a.nextElementSibling; return !!s && getComputedStyle(s).outlineStyle === "solid"; })()');

    await waitFor(`document.querySelector('[data-card="after"] [data-status]').textContent.length > 0`, 'frames to load');

    // Tab 1: lands on the checked radio of the View group
    await press('Tab');
    assert.equal(await active(), 'view:split');
    assert.ok(await focusRingVisible(), 'focus outline on the View control');

    // ArrowLeft: Side by side -> After
    await press('ArrowLeft');
    assert.equal(await active(), 'view:after');
    assert.equal(await js('document.getElementById("frames").dataset.view'), 'after');
    assert.equal(await js('document.querySelector("[data-card=before]").hidden'), true);

    // Tab 2: Width group; ArrowRight: 375 -> 768
    await press('Tab');
    assert.equal(await active(), 'width:375');
    await press('ArrowRight');
    assert.equal(await active(), 'width:768');
    await waitFor(`document.querySelector('[data-card="after"] iframe').style.width === '768px'`, 'after frame at 768px');
    await waitFor(`/No horizontal page overflow/.test(document.querySelector('[data-card="after"] [data-status]').textContent)`, 'status update');

    // Tab 3: Fit checkbox; Space toggles it
    await press('Tab');
    assert.equal(await active(), 'fit:on');
    await press('Space');
    assert.equal(await js('document.getElementById("fit").checked'), false);

    // Tab 4: into the After frame, where the table's scroll region is the first stop
    await press('Tab');
    const inFrame = await js(`(() => {
      const f = document.querySelector('[data-card="after"] iframe');
      const a = f.contentDocument.activeElement;
      return { frameFocused: document.activeElement === f, cls: a && a.className, outline: a ? getComputedStyle(a).outlineStyle : '' };
    })()`);
    t.diagnostic(`focus inside After frame: ${JSON.stringify(inFrame)}`);
    assert.equal(inFrame.frameFocused, true);
    assert.equal(inFrame.cls, 'apc__table-wrap');
    assert.equal(inFrame.outline, 'solid', 'table region shows a focus outline');

    // Tab 5: the CTA link inside the section
    await press('Tab');
    const cta = await js(`(() => { const a = document.querySelector('[data-card="after"] iframe').contentDocument.activeElement; return a && a.className; })()`);
    assert.equal(cta, 'apc__cta');
  });
});

// --------------------------------------------------------- long merchant text
// Regression: a source URL in "Note under the table", an email in a trust
// fact, or a long intro pushed the page 100-400 px sideways at 375 px. Only
// the table was protected (by its scroll region). These strings have no
// hyphens or spaces, so the browser has no natural place to break them.

const LONG_URL = 'https://example.com/specs/TrailBottle750mlDoubleWallVacuumInsulated2026EditionSpecSheet.pdf';
const LONG_EMAIL = 'returnsdepartment@adroitdemostoreexamplereturns.example.com';
const LONG_WORD = 'DoubleWallVacuumInsulatedStainlessSteelBottle';
const SHELL = 'body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;font-size:16px;line-height:1.5}';
const HOSTILE = 'html{font-size:62.5%}body{font-size:1.5rem;letter-spacing:.06rem;line-height:1.8}p{margin:3rem 0}ul{padding-left:4rem}';
const NO_WRAP = '.apc,.apc *{overflow-wrap:normal!important}';

function stressDoc(extraCss = '') {
  const html = wrapSection(
    render(
      readSection(),
      sampleContext({
        settings: {
          heading: `Compare ${LONG_WORD}`,
          intro: `Specs from ${LONG_URL}`,
          table_caption: LONG_URL,
          our_label: LONG_WORD,
          footnote: `Source: ${LONG_URL}`,
          cta_label: LONG_WORD,
        },
        blocks: [
          makeRow('r1', LONG_WORD, LONG_URL, LONG_EMAIL),
          makeRow('r2', 'Lid', 'Screw cap', 'Push cap'),
          makeTrust('t1', LONG_EMAIL, `Write to ${LONG_EMAIL}`),
          makeTrust('t2', 'Returns', LONG_URL),
        ],
      }),
    ),
  );
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${SHELL}${extraCss}</style></head><body>${html}</body></html>`;
}

test('long unbreakable merchant text (URL, email, long word) never makes the page scroll sideways', { skip, timeout: 90_000 }, async (t) => {
  const docs = { stress: stressDoc(), 'stress-hostile': stressDoc(HOSTILE), 'control-no-wrap': stressDoc(NO_WRAP) };
  const widths = [320, 375, 768, 1440];
  const results = await withDevTools(async (send) => {
    // about:blank: no navigation, so the execution context stays put; the
    // srcdoc frames inherit its origin, so their documents are readable.
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const expression = `(async () => {
      const DOCS = ${JSON.stringify(docs)};
      const out = [];
      for (const [name, doc] of Object.entries(DOCS)) {
        for (const w of ${JSON.stringify(widths)}) {
          const f = document.createElement('iframe');
          f.style.cssText = 'display:block;border:0;width:' + w + 'px;height:900px';
          const loaded = new Promise((r) => { f.onload = r; });
          f.srcdoc = doc;
          document.body.appendChild(f);
          await loaded;
          const d = f.contentDocument;
          const root = d.documentElement;
          f.style.height = Math.ceil(d.body.getBoundingClientRect().height) + 'px';
          const page = Math.max(root.scrollWidth, d.body.scrollWidth);
          out.push({ name, w, viewport: root.clientWidth, overflow: Math.max(0, page - root.clientWidth) });
          f.remove();
        }
      }
      return out;
    })()`;
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
    if (r.exceptionDetails) throw new Error(`page error: ${r.exceptionDetails.text}`);
    return r.result.value;
  });
  for (const r of results) t.diagnostic(`${r.name} @ ${r.w}px: overflow ${r.overflow}px (viewport ${r.viewport}px)`);
  for (const name of ['stress', 'stress-hostile']) {
    for (const w of widths) {
      const r = results.find((x) => x.name === name && x.w === w);
      assert.ok(r, `missing ${name}@${w}`);
      assert.equal(r.overflow, 0, `${name}@${w} overflows by ${r.overflow}px`);
    }
  }
  // positive control: with wrapping switched off the same content must overflow
  const control = results.find((x) => x.name === 'control-no-wrap' && x.w === 375);
  assert.ok(control.overflow > 0, 'the measurement did not detect overflow with wrapping disabled');
});
