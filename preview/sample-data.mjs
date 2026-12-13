// Synthetic sample data for the preview and the tests.
// "Trail Bottle" and "Demo Brand" are made-up names. No real store, product,
// review, or metric is represented here.
import { readFileSync } from 'node:fs';

const BOTTLE_JPEG_B64 = readFileSync(new URL('./trail-bottle-studio.jpg', import.meta.url)).toString('base64');

export const SAMPLE_IMAGE = Object.freeze({
  src: `data:image/jpeg;base64,${BOTTLE_JPEG_B64}`,
  width: 1080,
  height: 1080,
  alt: '', // left empty on purpose: the section falls back to the "Our product" label
});

export const SECTION_ID = 'template--demo__comparison';

// Shopify prints a color_scheme object as its ID; the mock does the same.
export function colorScheme(id, settings) {
  return { id, settings, toString: () => id };
}

// Dawn-style scheme keys (background / text / button / button_label).
export const SAMPLE_SCHEME = colorScheme('scheme-1', {
  background: '#FAFAF7',
  text: '#1C1F1D',
  button: '#1F4D3A',
  button_label: '#FFFFFF',
});

export const SAMPLE_SETTINGS = Object.freeze({
  heading: 'How the Trail Bottle compares',
  intro: 'The specs people ask about before buying a daily-carry bottle, side by side. Sample data for a synthetic brand.',
  image: SAMPLE_IMAGE,
  table_caption: 'Trail Bottle 750 ml compared with a typical single-wall bottle',
  feature_label: 'Feature',
  our_label: 'Trail Bottle',
  alt_label: 'Typical single-wall bottle',
  footnote: 'Sample comparison for a synthetic product. Replace with your own specs and their source.',
  cta_label: 'View the Trail Bottle',
  cta_url: '/products/trail-bottle-sample',
  color_scheme: SAMPLE_SCHEME,
  padding_top: 48,
  padding_bottom: 48,
});

const row = (id, label, ours, theirs) => ({
  id,
  type: 'comparison_row',
  settings: { label, ours, theirs },
  shopify_attributes: '',
});
const trust = (id, title, text) => ({ id, type: 'trust_item', settings: { title, text }, shopify_attributes: '' });

export const SAMPLE_BLOCKS = Object.freeze([
  row('row-1', 'Wall construction', 'Double wall, vacuum insulated', 'Single wall'),
  row('row-2', 'Capacity', '750 ml', 'Usually 500 to 750 ml'),
  row('row-3', 'Lid', 'Screw cap with carry loop', 'Push cap or flip straw'),
  row('row-4', 'Dishwasher', 'Lid only; hand-wash the body', 'Varies by model'),
  row('row-5', 'Replacement parts', 'Lid and seal sold separately', 'Rarely sold separately'),
  row('row-6', 'Weight, empty', '340 g', 'Around 250 to 300 g'),
  trust('trust-1', 'Shipping', 'Ships within 2 business days. Sample policy.'),
  trust('trust-2', 'Returns', '30 days on unused items. Sample policy.'),
  trust('trust-3', 'Warranty', '1 year on the lid and seal. Sample policy.'),
]);

// Build the Liquid render context. Overrides let tests vary one thing at a time.
export function sampleContext(overrides = {}) {
  return {
    section: {
      id: SECTION_ID,
      index: Object.prototype.hasOwnProperty.call(overrides, 'index') ? overrides.index : 3,
      settings: { ...SAMPLE_SETTINGS, ...(overrides.settings || {}) },
      blocks: overrides.blocks ? overrides.blocks : SAMPLE_BLOCKS,
    },
    request: { design_mode: overrides.designMode === true },
  };
}

export { row as makeRow, trust as makeTrust };
