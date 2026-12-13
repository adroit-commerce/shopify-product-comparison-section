// WCAG 2.x contrast of the default colors used by the After CSS in the
// preview, plus the section's built-in fallback colors (no color scheme).
// Text pairs must reach 4.5:1 (AA, normal text). The focus outline must
// reach 3:1 against the section background (WCAG 1.4.11 non-text contrast).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCss, extractRenderedStyle } from '../lib/css.mjs';
import { resolveColor, contrastRatio, toHex } from '../lib/color.mjs';
import { readPreview, extractAfterFragment, renderAfterFragment } from '../lib/preview-build.mjs';
import { SECTION_ID, colorScheme } from '../preview/sample-data.mjs';

const SCOPE = `#shopify-section-${SECTION_ID}`;
const AA_TEXT = 4.5;
const AA_NON_TEXT = 3;

// Foreground/background pairs that actually occur in the section.
const PAIRS = [
  { what: 'heading, caption, table text, trust titles on section background', fg: '--apc-text', bg: '--apc-bg', min: AA_TEXT },
  { what: 'intro, footnote, trust details (muted) on section background', fg: '--apc-muted', bg: '--apc-bg', min: AA_TEXT },
  { what: 'text in the highlighted "our product" column', fg: '--apc-text', bg: '--apc-highlight', min: AA_TEXT },
  { what: 'button label on button', fg: '--apc-on-accent', bg: '--apc-accent', min: AA_TEXT },
  { what: 'focus outline (text color) against section background', fg: '--apc-text', bg: '--apc-bg', min: AA_NON_TEXT },
];

function customProps(css) {
  const { rules } = parseCss(css);
  const vars = {};
  for (const r of rules) {
    if (r.at.length) continue;
    if (!r.selectors.every((s) => s === SCOPE || s === `${SCOPE} .apc`)) continue;
    for (const d of r.declarations) if (d.prop.startsWith('--')) vars[d.prop] = d.value;
  }
  return { vars, rules };
}

function checkPairs(css, label) {
  const { vars } = customProps(css);
  const report = [];
  for (const p of PAIRS) {
    const fg = resolveColor(`var(${p.fg})`, vars);
    const bg = resolveColor(`var(${p.bg})`, vars);
    const ratio = contrastRatio(fg, bg);
    report.push(`${label}: ${p.what}: ${toHex(fg)} on ${toHex(bg)} = ${ratio.toFixed(2)}:1`);
    assert.ok(ratio >= p.min, `${label}: ${p.what} is ${ratio.toFixed(2)}:1, needs ${p.min}:1`);
  }
  return report;
}

test('preview After CSS: every default text pair is at least 4.5:1', (t) => {
  const css = extractRenderedStyle(extractAfterFragment(readPreview()));
  for (const line of checkPairs(css, 'preview')) t.diagnostic(line);
});

test('built-in fallback colors (theme without color schemes) also pass', (t) => {
  const css = extractRenderedStyle(renderAfterFragment({ settings: { color_scheme: null } }));
  for (const line of checkPairs(css, 'fallback')) t.diagnostic(line);
});

test('every color and background in the CSS uses a token covered by the pairs above', () => {
  const css = extractRenderedStyle(extractAfterFragment(readPreview()));
  const { rules } = customProps(css);
  const COLOR_OK = new Set(['var(--apc-text)', 'var(--apc-muted)', 'var(--apc-on-accent)']);
  const BG_OK = new Set(['var(--apc-bg)', 'var(--apc-highlight)', 'var(--apc-accent)', 'transparent']);
  for (const r of rules) {
    for (const d of r.declarations) {
      if (d.prop === 'color') assert.ok(COLOR_OK.has(d.value), `${r.selectors[0]}: color ${d.value} is not covered`);
      if (d.prop === 'background' || d.prop === 'background-color') {
        assert.ok(BG_OK.has(d.value), `${r.selectors[0]}: background ${d.value} is not covered`);
      }
    }
  }
});

test('muted text never sits on the highlighted column', () => {
  const css = extractRenderedStyle(extractAfterFragment(readPreview()));
  const { rules } = customProps(css);
  const muted = rules.filter((r) => r.declarations.some((d) => d.prop === 'color' && d.value === 'var(--apc-muted)'));
  for (const r of muted) for (const s of r.selectors) assert.doesNotMatch(s, /col-ours|table/);
});

// The muted tone and the column highlight mix toward the background, so they
// lower contrast. This pins down how much contrast a merchant's scheme needs
// (the number README and the color_scheme setting's info text rely on).
function ratiosFor(bg, text) {
  const scheme = colorScheme('scheme-test', { background: bg, text, button: text, button_label: bg });
  const css = extractRenderedStyle(renderAfterFragment({ settings: { color_scheme: scheme } }));
  const { vars } = customProps(css);
  const r = (a, b) => contrastRatio(resolveColor(`var(${a})`, vars), resolveColor(`var(${b})`, vars));
  return { base: r('--apc-text', '--apc-bg'), muted: r('--apc-muted', '--apc-bg'), highlight: r('--apc-text', '--apc-highlight') };
}
const passesAll = (x) => x.base >= AA_TEXT && x.muted >= AA_TEXT && x.highlight >= AA_TEXT;

test('scheme threshold: dark text on white needs about 7.6:1, light text on black about 6.8:1', (t) => {
  const darkOk = ratiosFor('#ffffff', '#545454');
  const darkBad = ratiosFor('#ffffff', '#555555');
  const lightOk = ratiosFor('#000000', '#929292');
  const lightBad = ratiosFor('#000000', '#919191');
  for (const [n, x] of Object.entries({ darkOk, darkBad, lightOk, lightBad })) {
    t.diagnostic(`${n}: base ${x.base.toFixed(2)} muted ${x.muted.toFixed(2)} highlight ${x.highlight.toFixed(2)}`);
  }
  assert.ok(darkOk.base >= 7.5 && darkOk.base < 7.6 && passesAll(darkOk));
  assert.ok(!passesAll(darkBad), 'just below the threshold the muted tone must fail (otherwise the README number is wrong)');
  assert.ok(lightOk.base >= 6.7 && lightOk.base < 6.8 && passesAll(lightOk));
  assert.ok(!passesAll(lightBad));
  // A scheme that only just passes AA does NOT stay AA inside this section.
  assert.ok(!passesAll(ratiosFor('#ffffff', '#737373')), 'a 4.7:1 scheme should be reported as too weak');
});

test('contrast math matches known reference values (positive control)', () => {
  assert.equal(contrastRatio('#000000', '#ffffff').toFixed(2), '21.00');
  assert.equal(contrastRatio('#777777', '#ffffff').toFixed(2), '4.48'); // classic just-below-AA gray
  assert.ok(contrastRatio('#767676', '#ffffff') >= 4.5);
  const mixed = resolveColor('color-mix(in srgb, #000000 50%, #ffffff)', {});
  assert.equal(toHex(mixed), '#808080');
});
