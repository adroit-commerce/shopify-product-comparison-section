// Renders sections/adroit-product-comparison.liquid with the synthetic sample
// data (preview/sample-data.mjs) and writes the result into the "After"
// template of preview/before-after.html.
//
// Usage (from the project folder):  node scripts/build-preview.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PREVIEW_URL, readPreview, renderAfterFragment, injectAfterFragment } from '../lib/preview-build.mjs';

const fragment = renderAfterFragment();
const next = injectAfterFragment(readPreview(), fragment);
writeFileSync(PREVIEW_URL, next, 'utf8');
console.log(`Wrote After markup (${fragment.length} chars) to ${fileURLToPath(PREVIEW_URL)}`);
