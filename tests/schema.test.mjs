// Validates the {% schema %} JSON against Shopify's documented rules.
// Sources (checked 2026-12-13):
//   https://shopify.dev/docs/storefronts/themes/architecture/sections/section-schema
//   https://shopify.dev/docs/storefronts/themes/architecture/settings/input-settings
//   https://shopify.dev/docs/storefronts/themes/architecture/limits
//   https://shopify.dev/docs/storefronts/themes/tools/theme-check/checks/valid-range-step-count
//   https://shopify.dev/docs/storefronts/themes/tools/theme-check/checks/valid-range-default
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractSchema } from '../lib/mini-liquid.mjs';
import { readSection } from '../lib/preview-build.mjs';
import { SAMPLE_SETTINGS } from '../preview/sample-data.mjs';

const src = readSection();
const schema = extractSchema(src);
const markup = src.replace(/\{%-?\s*schema\s*-?%\}[\s\S]*?\{%-?\s*endschema\s*-?%\}/, '');

// input-settings docs, "basic" + "specialized" lists. color_scheme_group is
// left out on purpose: it only belongs in config/settings_schema.json.
const INPUT_TYPES = new Set([
  'checkbox', 'number', 'radio', 'range', 'select', 'text', 'textarea',
  'article', 'article_list', 'blog', 'collection', 'collection_list', 'color', 'color_background',
  'color_palette', 'color_scheme', 'font_picker', 'html', 'image_picker', 'inline_richtext',
  'link_list', 'liquid', 'metaobject', 'metaobject_list', 'page', 'product', 'product_list',
  'richtext', 'text_alignment', 'url', 'video', 'video_url',
]);
const SIDEBAR_TYPES = new Set(['header', 'paragraph']);
const NAME_LIMIT = 25; // limits page: section and block schema name
const MAX_BLOCKS = 50; // limits page: blocks per section
const MAX_RANGE_STEPS = 101; // theme check valid-range-step-count
const URL_DEFAULTS = new Set(['/', '/collections', '/collections/all']);

function inputSettings(settings) {
  return settings.filter((s) => !SIDEBAR_TYPES.has(s.type));
}

function validateSettings(settings, where) {
  const errors = [];
  const ids = new Set();
  for (const s of settings) {
    if (SIDEBAR_TYPES.has(s.type)) {
      if (typeof s.content !== 'string' || !s.content) errors.push(`${where}: ${s.type} needs content`);
      if ('id' in s) errors.push(`${where}: ${s.type} must not have an id`);
      continue;
    }
    if (!INPUT_TYPES.has(s.type)) errors.push(`${where}: unknown setting type "${s.type}"`);
    for (const attr of ['type', 'id', 'label']) {
      if (typeof s[attr] !== 'string' || !s[attr]) errors.push(`${where}: setting missing ${attr}`);
    }
    if (!/^[a-z0-9_]+$/.test(s.id ?? '')) errors.push(`${where}: id "${s.id}" should be snake_case`);
    if (ids.has(s.id)) errors.push(`${where}: duplicate id "${s.id}"`);
    ids.add(s.id);

    if (s.type === 'range') {
      for (const k of ['min', 'max', 'default']) {
        if (typeof s[k] !== 'number') errors.push(`${where}.${s.id}: ${k} must be a number`);
      }
      const step = s.step ?? 1;
      if (typeof step !== 'number' || step <= 0) errors.push(`${where}.${s.id}: step must be a positive number`);
      if (s.min >= s.max) errors.push(`${where}.${s.id}: min must be below max`);
      const steps = (s.max - s.min) / step + 1;
      if (steps > MAX_RANGE_STEPS) errors.push(`${where}.${s.id}: ${steps} steps (max ${MAX_RANGE_STEPS})`);
      if (!Number.isInteger(Math.round(steps * 1e6) / 1e6)) errors.push(`${where}.${s.id}: (max-min) is not a multiple of step`);
      if (s.default < s.min || s.default > s.max) errors.push(`${where}.${s.id}: default outside min/max`);
      const k = (s.default - s.min) / step;
      if (Math.abs(k - Math.round(k)) > 1e-9) errors.push(`${where}.${s.id}: default ${s.default} not on a step`);
      if (s.unit !== undefined && typeof s.unit !== 'string') errors.push(`${where}.${s.id}: unit must be a string`);
    }
    if (s.type === 'url' && 'default' in s && !URL_DEFAULTS.has(s.default)) {
      errors.push(`${where}.${s.id}: url default must be one of ${[...URL_DEFAULTS].join(', ')}`);
    }
    if (s.type === 'image_picker' && 'default' in s) errors.push(`${where}.${s.id}: image_picker does not support default`);
    if (s.type === 'richtext' && 'default' in s && !/^\s*<(p|ul)[\s>]/.test(s.default)) {
      errors.push(`${where}.${s.id}: richtext default must start with <p> or <ul>`);
    }
    if (s.type === 'inline_richtext' && 'default' in s && /<\/?p[\s>]/.test(s.default)) {
      errors.push(`${where}.${s.id}: inline_richtext default must not contain <p>`);
    }
    if (['text', 'textarea', 'inline_richtext', 'color_scheme'].includes(s.type) && 'default' in s && typeof s.default !== 'string') {
      errors.push(`${where}.${s.id}: default must be a string`);
    }
  }
  return errors;
}

test('schema JSON parses and has a name of at most 25 characters', () => {
  assert.equal(typeof schema.name, 'string');
  assert.ok(schema.name.length > 0 && schema.name.length <= NAME_LIMIT, `name "${schema.name}" is ${schema.name.length} chars`);
});

test('section settings: valid types, required attributes, unique ids, range math', () => {
  assert.ok(Array.isArray(schema.settings) && schema.settings.length > 0);
  assert.deepEqual(validateSettings(schema.settings, 'section'), []);
});

test('section has the settings the spec asks for', () => {
  const byId = Object.fromEntries(inputSettings(schema.settings).map((s) => [s.id, s]));
  const expected = {
    heading: 'text',
    intro: 'inline_richtext',
    image: 'image_picker',
    color_scheme: 'color_scheme',
    feature_label: 'text',
    our_label: 'text',
    alt_label: 'text',
    cta_label: 'text',
    cta_url: 'url',
    padding_top: 'range',
    padding_bottom: 'range',
  };
  for (const [id, type] of Object.entries(expected)) {
    assert.ok(byId[id], `missing setting ${id}`);
    assert.equal(byId[id].type, type, `${id} should be ${type}`);
  }
});

test('blocks: names <= 25 chars, unique types and names, limits set, settings valid', () => {
  assert.ok(Array.isArray(schema.blocks) && schema.blocks.length >= 2);
  const types = new Set();
  const names = new Set();
  for (const b of schema.blocks) {
    assert.ok(!b.type.startsWith('@'), `block ${b.type}: this section uses local blocks only`);
    assert.ok(b.name && b.name.length <= NAME_LIMIT, `block name "${b.name}" too long or empty`);
    assert.ok(!types.has(b.type), `duplicate block type ${b.type}`);
    assert.ok(!names.has(b.name), `duplicate block name ${b.name}`);
    types.add(b.type);
    names.add(b.name);
    assert.ok(Number.isInteger(b.limit) && b.limit > 0, `block ${b.type} needs a positive integer limit`);
    assert.deepEqual(validateSettings(b.settings ?? [], `block ${b.type}`), []);
  }
  assert.ok(types.has('comparison_row') && types.has('trust_item'));
});

test('max_blocks is within the 50-block platform limit and covers the block limits', () => {
  assert.ok(Number.isInteger(schema.max_blocks) && schema.max_blocks > 0 && schema.max_blocks <= MAX_BLOCKS);
  const sumLimits = schema.blocks.reduce((n, b) => n + b.limit, 0);
  assert.ok(sumLimits <= schema.max_blocks, `block limits (${sumLimits}) exceed max_blocks (${schema.max_blocks})`);
});

test('enabled_on/disabled_on: only one is used and group values are valid', () => {
  assert.ok(!(schema.enabled_on && schema.disabled_on), 'use only one of enabled_on / disabled_on');
  const rule = schema.enabled_on || schema.disabled_on;
  if (!rule) return;
  for (const g of rule.groups ?? []) {
    assert.ok(['header', 'footer', 'aside', '*'].includes(g) || /^custom\.[\w-]+$/.test(g), `bad group ${g}`);
  }
});

test('presets exist, use known block types, respect limits, and reference real settings', () => {
  assert.ok(Array.isArray(schema.presets) && schema.presets.length > 0, 'presets are required to appear in Add section');
  const blockDefs = Object.fromEntries(schema.blocks.map((b) => [b.type, b]));
  const sectionIds = new Set(inputSettings(schema.settings).map((s) => s.id));
  for (const p of schema.presets) {
    assert.ok(p.name && p.name.length <= NAME_LIMIT, `preset name "${p.name}"`);
    for (const key of Object.keys(p.settings ?? {})) assert.ok(sectionIds.has(key), `preset setting ${key} unknown`);
    const blocks = p.blocks ?? [];
    assert.ok(Array.isArray(blocks) && blocks.length > 0, 'preset should ship default blocks');
    assert.ok(blocks.length <= schema.max_blocks);
    const counts = {};
    for (const b of blocks) {
      const def = blockDefs[b.type];
      assert.ok(def, `preset block type ${b.type} not defined`);
      counts[b.type] = (counts[b.type] ?? 0) + 1;
      const ids = new Set((def.settings ?? []).map((s) => s.id));
      for (const key of Object.keys(b.settings ?? {})) assert.ok(ids.has(key), `preset block ${b.type} setting ${key} unknown`);
    }
    for (const [type, n] of Object.entries(counts)) {
      assert.ok(n <= blockDefs[type].limit, `preset has ${n} ${type} blocks, limit ${blockDefs[type].limit}`);
    }
    assert.ok(counts.comparison_row >= 1 && counts.trust_item >= 1, 'preset should show both block types');
  }
});

test('every setting used in the markup exists in the schema, and every schema setting is used', () => {
  const sectionIds = new Set(inputSettings(schema.settings).map((s) => s.id));
  const blockIds = new Set(schema.blocks.flatMap((b) => (b.settings ?? []).map((s) => s.id)));
  const usedSection = new Set([...markup.matchAll(/section\.settings\.([a-z0-9_]+)/g)].map((m) => m[1]));
  const usedBlock = new Set([...markup.matchAll(/block\.settings\.([a-z0-9_]+)/g)].map((m) => m[1]));
  for (const id of usedSection) assert.ok(sectionIds.has(id), `markup uses section.settings.${id}, not in schema`);
  for (const id of usedBlock) assert.ok(blockIds.has(id), `markup uses block.settings.${id}, not in schema`);
  for (const id of sectionIds) assert.ok(usedSection.has(id), `schema setting ${id} is never used`);
  for (const id of blockIds) assert.ok(usedBlock.has(id), `block setting ${id} is never used`);
});

test('the validator itself rejects bad input (positive control)', () => {
  const bad = [
    { type: 'range', id: 'a', label: 'A', min: 0, max: 200, step: 1, default: 10 }, // 201 steps
    { type: 'range', id: 'b', label: 'B', min: 0, max: 160, step: 8, default: 60 }, // off-step
    { type: 'range', id: 'c', label: 'C', min: 10, max: 60, step: 2, default: 0 }, // out of range
    { type: 'colour', id: 'd', label: 'D' }, // unknown type
    { type: 'text', id: 'e', label: 'E' },
    { type: 'text', id: 'e', label: 'E again' }, // duplicate
    { type: 'url', id: 'f', label: 'F', default: 'https://example.com' },
    { type: 'image_picker', id: 'g', label: 'G', default: 'x.png' },
    { type: 'richtext', id: 'h', label: 'H', default: 'no wrapper' },
  ];
  const errors = validateSettings(bad, 'control');
  for (const needle of ['201 steps', 'not on a step', 'outside min/max', 'unknown setting type', 'duplicate id', 'url default', 'does not support default', 'richtext default']) {
    assert.ok(errors.some((e) => e.includes(needle)), `validator missed: ${needle}`);
  }
});

test('preview sample settings are values the theme editor could actually save', () => {
  const ranges = inputSettings(schema.settings).filter((s) => s.type === 'range');
  for (const r of ranges) {
    const v = SAMPLE_SETTINGS[r.id];
    assert.ok(v >= r.min && v <= r.max, `${r.id} sample ${v} out of range`);
    assert.equal((v - r.min) % r.step, 0, `${r.id} sample ${v} not on a step`);
  }
});
