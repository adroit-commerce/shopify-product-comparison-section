// Anti-slop rules: no purple gradients, no emoji, no invented urgency, no
// fake ratings or badges, no hard-coded trust claims. Each detector is first
// proven against the deliberately bad Before template.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSection, readPreview, extractTemplate, extractAfterFragment } from '../lib/preview-build.mjs';
import { findEmoji, findGradients, findPurpleGradients, findUrgency, findFakeRatings, htmlToText } from '../lib/slop-detectors.mjs';
import { literalMarkupText } from '../lib/liquid-lint.mjs';
import { extractSchema } from '../lib/mini-liquid.mjs';

const src = readSection();
const preview = readPreview();
const before = extractTemplate(preview, 'before');
const after = extractAfterFragment(preview);
const beforeText = htmlToText(before);
const afterText = htmlToText(after);
const schemaText = JSON.stringify(extractSchema(src));

test('positive control: every detector fires on the Before anti-example', () => {
  assert.ok(findEmoji(before).length >= 5, 'emoji detector');
  assert.ok(findPurpleGradients(before).length >= 1, 'purple gradient detector');
  assert.ok(findUrgency(beforeText).length >= 4, `urgency detector found ${findUrgency(beforeText).length}`);
  assert.ok(findFakeRatings(beforeText).length >= 4, `rating detector found ${findFakeRatings(beforeText).length}`);
});

test('urgency detector also catches vague scarcity ("only a few left", "almost gone")', () => {
  assert.ok(findUrgency('Only a few left!').length > 0);
  assert.ok(findUrgency('Only few remaining').length > 0);
  assert.ok(findUrgency('Almost sold out').length > 0);
  assert.ok(findUrgency('Almost gone').length > 0);
  assert.deepEqual(findUrgency('Lid and seal sold separately. Left-handed grip.'), []);
});

test('purple detector ignores non-purple gradients and catches named/hsl purples', () => {
  assert.equal(findPurpleGradients('a{background:linear-gradient(#ffffff,#1f4d3a)}').length, 0);
  assert.equal(findPurpleGradients('a{background:linear-gradient(90deg, rebeccapurple, white)}').length, 1);
  assert.equal(findPurpleGradients('a{background:radial-gradient(hsl(280, 70%, 50%), #000)}').length, 1);
});

test('section file: no gradients at all, so none can be purple', () => {
  assert.deepEqual(findGradients(src), []);
  assert.deepEqual(findPurpleGradients(src), []);
});

test('section file and rendered After: no emoji anywhere (markup, CSS, schema defaults)', () => {
  assert.deepEqual(findEmoji(src), []);
  assert.deepEqual(findEmoji(after), []);
});

test('section file and rendered After: no urgency or scarcity language', () => {
  assert.deepEqual(findUrgency(src), []);
  assert.deepEqual(findUrgency(schemaText), []);
  assert.deepEqual(findUrgency(afterText), []);
});

test('section file and rendered After: no star ratings, review counts, or badges', () => {
  assert.deepEqual(findFakeRatings(src), []);
  assert.deepEqual(findFakeRatings(afterText), []);
});

test('no timers or countdown code in the section', () => {
  assert.doesNotMatch(src, /setInterval|setTimeout|countdown|data-countdown|<time/i);
});

test('no hard-coded copy in the markup: all visible text comes from settings, except the editor-only hint', () => {
  const literal = literalMarkupText(src);
  assert.equal(literal, 'Add a "Comparison row" block to show the table.');
  // and that hint is only rendered inside the theme editor
  assert.match(src, /\{%-?\s*elsif request\.design_mode\s*-?%\}\s*<p class="apc__hint">/);
});

test('schema defaults for trust facts ask for real data instead of making claims', () => {
  const schema = extractSchema(src);
  const trust = schema.blocks.find((b) => b.type === 'trust_item');
  const textDefault = trust.settings.find((s) => s.id === 'text').default;
  assert.match(textDefault, /^Add your real/);
  for (const p of schema.presets) {
    for (const b of p.blocks.filter((x) => x.type === 'trust_item')) {
      assert.match(b.settings.text, /^Add your real/, `preset trust text "${b.settings.text}" reads like a claim`);
    }
  }
});

test('schema defaults that reach the storefront are instructions, not claims', () => {
  // Regression: the note under the table defaulted to "Based on published
  // product specs", a sourcing claim that shipped if the merchant left it.
  const schema = extractSchema(src);
  const byId = Object.fromEntries(schema.settings.filter((s) => s.id).map((s) => [s.id, s]));
  assert.match(byId.footnote.default, /^Add /, 'footnote default should ask for a source, not state one');
  const claimy = /\b(based on|published|tested|certified|proven|guaranteed|best|most|#1|shoppers (?:ask|love|prefer))\b/i;
  for (const s of schema.settings) {
    if (typeof s.default === 'string' && s.type !== 'url' && s.type !== 'color_scheme') {
      assert.doesNotMatch(s.default, claimy, `${s.id} default "${s.default}" reads like a claim`);
    }
  }
  for (const b of schema.blocks) {
    for (const s of b.settings) {
      if (typeof s.default === 'string') assert.doesNotMatch(s.default, claimy, `${b.type}.${s.id} default reads like a claim`);
    }
  }
  assert.ok(claimy.test('Based on published product specs.'), 'positive control: the old footnote default is caught');
});

test('no forbidden buzzwords in the section source', () => {
  const banned = /\b(delve|leverage|seamless|game-changer|look no further|robust|cutting-edge|elevate|unlock|streamline|thrilled|excited)\b/i;
  assert.doesNotMatch(src, banned);
  assert.doesNotMatch(afterText, banned);
});
