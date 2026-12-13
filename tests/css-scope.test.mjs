// Every CSS selector must be scoped to #shopify-section-{{ section.id }}.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCss, extractLiquidStyle, extractRenderedStyle } from '../lib/css.mjs';
import { readSection, readPreview, extractAfterFragment } from '../lib/preview-build.mjs';
import { SECTION_ID } from '../preview/sample-data.mjs';

const LIQUID_SCOPE = '#shopify-section-{{ section.id }}';
const src = readSection();

function liquidCss() {
  const raw = extractLiquidStyle(src);
  assert.doesNotMatch(raw, /\{%/, 'no Liquid tags inside the style block; values only');
  const scoped = raw.split(LIQUID_SCOPE).join('#SCOPE');
  assert.doesNotMatch(scoped, /\{\{\s*section\.id\s*\}\}/, 'section.id used outside the scope prefix');
  return scoped.replace(/\{\{[\s\S]*?\}\}/g, '__LIQUID__');
}

function assertScoped(css, prefix) {
  const { rules, atRules } = parseCss(css);
  assert.ok(rules.length > 10, 'expected the section CSS to be parsed into rules');
  const bad = [];
  for (const r of rules) {
    for (const sel of r.selectors) {
      const ok = sel === prefix || sel.startsWith(`${prefix} `) || sel.startsWith(`${prefix}:`) || sel.startsWith(`${prefix}.`);
      if (!ok) bad.push(sel);
      if (sel.includes('__LIQUID__')) bad.push(`Liquid output in selector: ${sel}`);
    }
  }
  assert.deepEqual(bad, [], 'unscoped selectors');
  const allowedAt = new Set(['media']);
  for (const a of atRules) assert.ok(allowedAt.has(a.name), `@${a.name} is not allowed (global side effects)`);
  return rules;
}

test('every selector in the Liquid {% style %} block starts with the section ID scope', () => {
  assertScoped(liquidCss(), '#SCOPE');
});

test('no !important, no @import, no @font-face, no @keyframes in the section CSS', () => {
  const css = liquidCss();
  assert.doesNotMatch(css, /!important/);
  assert.doesNotMatch(css, /@import|@font-face|@keyframes/);
});

test('Liquid output appears only in the first rule (custom properties), so the rest is static CSS', () => {
  const { rules } = parseCss(liquidCss());
  rules.forEach((r, idx) => {
    for (const d of r.declarations) {
      if (d.value.includes('__LIQUID__')) {
        assert.equal(idx, 0, `Liquid value outside the first rule: ${d.prop}`);
        assert.ok(d.prop.startsWith('--apc-'), `Liquid value must feed a custom property, got ${d.prop}`);
      }
    }
  });
});

test('the rendered CSS in the preview is scoped to the preview section ID', () => {
  const css = extractRenderedStyle(extractAfterFragment(readPreview()));
  assertScoped(css, `#shopify-section-${SECTION_ID}`);
});

test('scope checker catches a leaking selector (positive control)', () => {
  assert.throws(() => assertScoped(`${'#SCOPE .a{color:red}'.repeat(11)} .b{color:red}`, '#SCOPE'));
  assert.throws(() => assertScoped(`${'#SCOPE .a{color:red}'.repeat(11)} #SCOPE .c, h2{color:red}`, '#SCOPE'));
});
