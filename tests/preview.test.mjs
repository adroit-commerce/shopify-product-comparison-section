// preview/before-after.html: self-contained, in sync with the Liquid, and
// its controls are native, keyboard-operable form inputs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readPreview, extractAfterFragment, renderAfterFragment, extractTemplate } from '../lib/preview-build.mjs';
import { parseCss, extractRenderedStyle } from '../lib/css.mjs';

const html = readPreview();

function resourceUrls(doc) {
  const urls = [];
  for (const m of doc.matchAll(/\s(?:src|href|action|poster|data|formaction|background)\s*=\s*("([^"]*)"|'([^']*)')/gi)) {
    urls.push(m[2] ?? m[3]);
  }
  for (const m of doc.matchAll(/\ssrcset\s*=\s*"([^"]*)"/gi)) {
    for (const cand of m[1].split(/,\s+(?=\S)/)) urls.push(cand.trim().split(/\s+/)[0]);
  }
  for (const m of doc.matchAll(/url\(\s*(['"]?)([^'")]*)\1\s*\)/gi)) urls.push(m[2]);
  for (const m of doc.matchAll(/@import\s+(?:url\()?\s*['"]?([^'");]+)/gi)) urls.push(m[1]);
  return urls;
}

test('no external URLs: every src/href/srcset/url() is local (data:, #, or relative)', () => {
  const urls = resourceUrls(html);
  assert.ok(urls.length > 0, 'expected some resource attributes to check');
  const external = urls.filter((u) => /^\s*(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(u) && !u.startsWith('data:'));
  assert.deepEqual(external, []);
  const schemes = urls.map((u) => (u.match(/^([a-z][a-z0-9+.-]*):/i) || [])[1]).filter(Boolean);
  for (const s of schemes) assert.equal(s.toLowerCase(), 'data', `unexpected URL scheme ${s}:`);
});

test('no external scripts, stylesheets, fonts, or iframes with src', () => {
  assert.doesNotMatch(html, /<script[^>]+src=/i);
  assert.doesNotMatch(html, /<link[^>]+rel=["']?stylesheet/i);
  assert.doesNotMatch(html, /<link[^>]+href=/i);
  assert.doesNotMatch(html, /<iframe[^>]+\ssrc=/i, 'frames use srcdoc only');
});

test('external-URL check catches a remote asset (positive control)', () => {
  const urls = resourceUrls('<img src="https://cdn.example.com/a.png"><div style="background:url(//example.com/x.png)"></div>');
  assert.equal(urls.filter((u) => /^\s*(?:[a-z]+:)?\/\//i.test(u)).length, 2);
});

test('the After markup is exactly what the Liquid section renders (no drift)', () => {
  assert.equal(extractAfterFragment(html), renderAfterFragment(), 'run: node scripts/build-preview.mjs');
});

test('the After CSS is the section CSS, not a hand-tuned copy', () => {
  const css = extractRenderedStyle(extractAfterFragment(html));
  const { rules } = parseCss(css);
  assert.ok(rules.length > 20);
  assert.doesNotMatch(extractTemplate(html, 'after').replace(/<style data-shopify>[\s\S]*?<\/style>/, ''), /<style/);
});

test('view toggle: Before / After / Side by side as native radio inputs in a fieldset', () => {
  const values = [...html.matchAll(/<input type="radio" name="view" value="(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(values, ['before', 'after', 'split']);
  assert.match(html, /<fieldset>\s*<legend>View<\/legend>/);
});

test('width control: 375 / 768 / 1440 frames as native radio inputs in a fieldset', () => {
  const values = [...html.matchAll(/<input type="radio" name="width" value="(\d+)"/g)].map((m) => Number(m[1]));
  assert.deepEqual(values, [375, 768, 1440]);
  assert.match(html, /<fieldset>\s*<legend>Frame width/);
});

test('controls stay keyboard-operable: inputs are not display:none, focus is visible, no positive tabindex', () => {
  assert.doesNotMatch(html, /\.seg input\s*\{[^}]*display:\s*none/);
  assert.match(html, /\.seg input:focus-visible \+ span\s*\{[^}]*outline:/);
  assert.doesNotMatch(html, /tabindex\s*=\s*["']?[1-9]/);
  for (const m of html.matchAll(/<iframe([^>]*)>/g)) assert.match(m[1], /title="[^"]+"/, 'every iframe needs a title');
});

test('After CSS has no fixed widths wider than a 375 px phone', () => {
  const css = extractRenderedStyle(extractAfterFragment(html));
  for (const m of css.matchAll(/(?:^|[;{\s])(min-width|width)\s*:\s*(\d+)px/g)) {
    assert.ok(Number(m[2]) <= 320, `${m[1]}: ${m[2]}px can overflow a 375 px screen`);
  }
});

test('the Before frame is labelled as an anti-example on the page', () => {
  assert.match(html, /Before <small>anti-example<\/small>/);
  assert.match(html, /invented on purpose and must never ship/);
});
