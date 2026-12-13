// Accessibility semantics (static) and Liquid behaviour (rendered with the
// local test renderer and the synthetic sample data).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../lib/mini-liquid.mjs';
import { readSection } from '../lib/preview-build.mjs';
import { extractLiquidStyle } from '../lib/css.mjs';
import { sampleContext, colorScheme, makeRow, makeTrust, SAMPLE_BLOCKS, SECTION_ID } from '../preview/sample-data.mjs';

const src = readSection();
const markup = src.replace(/\{%-?\s*schema\s*-?%\}[\s\S]*?\{%-?\s*endschema\s*-?%\}/, '');
const css = extractLiquidStyle(src);
const run = (overrides) => render(src, sampleContext(overrides));
const count = (html, re) => (html.match(re) || []).length;

// ---------------------------------------------------------------- static

test('image goes through image_url + image_tag with widths, sizes, loading and alt', () => {
  assert.doesNotMatch(markup, /<img[\s>]/i, 'no hand-written <img>');
  assert.match(markup, /\|\s*image_url:\s*width:\s*\d+/);
  const tag = markup.match(/\|\s*image_tag:([\s\S]*?)-?\}\}/);
  assert.ok(tag, 'image_tag filter not found');
  for (const param of ['widths:', 'sizes:', 'loading: image_loading', 'alt: image_alt', 'fetchpriority:']) {
    assert.ok(tag[1].includes(param), `image_tag is missing ${param}`);
  }
  // escape must not be chained after image_tag: it would escape the whole <img> tag
  assert.doesNotMatch(tag[0], /\|\s*escape/);
  assert.match(markup, /assign image_loading = 'lazy'/);
});

test('table semantics: caption, three column headers, row headers', () => {
  assert.match(markup, /<table class="apc__table">\s*<caption /);
  assert.equal(count(markup, /<th scope="col"/g), 3);
  assert.equal(count(markup, /<th scope="row"/g), 1);
  assert.match(markup, /<thead>[\s\S]*<\/thead>\s*<tbody>/);
});

test('table sits in a labelled, keyboard-focusable scroll region', () => {
  const wrap = markup.match(/<div\s+class="apc__table-wrap"([\s\S]*?)>/);
  assert.ok(wrap);
  assert.match(wrap[1], /role="region"/);
  assert.match(wrap[1], /aria-labelledby="ApcCaption-\{\{ section\.id \}\}"/);
  assert.match(wrap[1], /tabindex="0"/);
  assert.match(css, /\.apc__table-wrap\s*\{[^}]*overflow-x:\s*auto/);
});

test('no positive tabindex anywhere', () => {
  assert.doesNotMatch(src, /tabindex\s*=\s*["']?[1-9]/);
});

test('visible focus styles and reduced-motion handling exist', () => {
  assert.match(css, /a:focus-visible[\s\S]*?\{[^}]*outline:\s*2px solid/);
  assert.match(css, /\.apc__table-wrap:focus-visible/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\s*\{[^@]*transition:\s*none/);
  assert.doesNotMatch(css, /outline:\s*(none|0)\b/);
});

test('long merchant text wraps: the section root sets an inherited overflow-wrap', () => {
  // Regression: a source URL in the note or an email in a trust fact pushed
  // the page 100-400 px sideways at 375 px. The browser test measures it.
  const root = css.match(/#shopify-section-\{\{ section\.id \}\} \.apc \{([^}]*)\}/);
  assert.ok(root, 'root .apc rule not found');
  assert.match(root[1], /overflow-wrap:\s*(break-word|anywhere)/);
  assert.doesNotMatch(css, /overflow-wrap:\s*normal|white-space:\s*nowrap|word-break:\s*keep-all/);
});

test('theme editor attributes on every block element', () => {
  assert.match(markup, /<tr \{\{ block\.shopify_attributes \}\}>/);
  assert.match(markup, /<li class="apc__trust-item" \{\{ block\.shopify_attributes \}\}>/);
});

test('trust strip is a list that keeps list semantics without bullets', () => {
  assert.match(markup, /<ul class="apc__trust" role="list">/);
});

// ------------------------------------------------------------ rendered

test('sample render (section 3): 6 rows, caption, CTA, 3 trust facts, eager image', () => {
  const html = run();
  assert.equal(count(html, /<th scope="row">/g), 6);
  assert.match(html, /<caption id="ApcCaption-template--demo__comparison" class="apc__caption">Trail Bottle 750 ml compared/);
  assert.match(html, /<a href="\/products\/trail-bottle-sample" class="apc__cta">View the Trail Bottle<\/a>/);
  assert.equal(count(html, /<li class="apc__trust-item"/g), 3);
  assert.match(html, /<img [^>]*loading="eager"/);
  assert.match(html, /<section\s+class="apc color-scheme-1" aria-labelledby="ApcHeading-template--demo__comparison"/);
  assert.match(html, new RegExp(`#shopify-section-${SECTION_ID} \\{`));
});

test('image loading follows section position; nil index (editor, Section Rendering API) stays eager', () => {
  const first = run({ index: 1 });
  assert.match(first, /loading="eager"/);
  assert.match(first, /fetchpriority="high"/);
  // Sections 2 and 3 are eager, like image_tag's own default (shopify.dev:
  // never lazy load the LCP image). Regression: they were lazy when the
  // section used "section.index > 1".
  for (const index of [2, 3]) {
    const html = run({ index });
    assert.match(html, /loading="eager"/, `section ${index} should be eager`);
    assert.match(html, /fetchpriority="auto"/, `only section 1 gets high priority (section ${index})`);
  }
  for (const index of [4, 9]) {
    const html = run({ index });
    assert.match(html, /loading="lazy"/, `section ${index} should be lazy`);
    assert.match(html, /fetchpriority="auto"/);
  }
  const nil = run({ index: null });
  assert.match(nil, /loading="eager"/);
  assert.match(nil, /fetchpriority="auto"/);
});

test('lazy threshold uses Shopify\'s documented "section.index > 3" comparison, never "<=" (nil safety)', () => {
  assert.match(markup, /elsif section\.index > 3\s*\n\s*assign image_loading = 'lazy'/);
  assert.doesNotMatch(markup, /section\.index\s*<=?\s*\d/, '"<=" sends a nil index to the wrong branch');
  assert.equal(count(markup, /assign image_priority = 'high'/g), 1, 'one fetchpriority=high candidate at most');
});

test('alt text: image alt wins, then the "our product" label; values are escaped once', () => {
  const withAlt = run({ settings: { image: { src: 'data:image/svg+xml,x', width: 800, height: 600, alt: 'Bottle "Trail" & cap' } } });
  assert.match(withAlt, /alt="Bottle &quot;Trail&quot; &amp; cap"/);
  assert.match(withAlt, /width="800" height="600"/);
  const fallback = run();
  assert.match(fallback, /alt="Trail Bottle"/);
});

test('no image selected: no <img>, single-column body', () => {
  const html = run({ settings: { image: null } });
  assert.doesNotMatch(html, /<img/);
  assert.doesNotMatch(html, /class="apc__body apc__body--with-media"/);
  assert.match(html, /class="apc__body"/);
});

test('rows with an empty label are skipped; no rows means no table', () => {
  const blocks = [makeRow('r1', 'Lid', 'Screw', 'Push'), makeRow('r2', '   ', 'x', 'y'), makeRow('r3', '', 'x', 'y')];
  const html = run({ blocks });
  assert.equal(count(html, /<th scope="row">/g), 1);
  const none = run({ blocks: [makeRow('r1', '', 'a', 'b')] });
  assert.doesNotMatch(none, /<table/);
  assert.doesNotMatch(none, /<p class="apc__hint">/, 'hint is editor-only');
  const editor = run({ blocks: [], designMode: true });
  assert.match(editor, /<p class="apc__hint">/);
});

test('CTA is hidden when the label or the URL is empty', () => {
  assert.doesNotMatch(run({ settings: { cta_url: '' } }), /class="apc__cta"/);
  assert.doesNotMatch(run({ settings: { cta_label: '' } }), /class="apc__cta"/);
  assert.match(run(), /class="apc__cta"/);
});

test('caption falls back to the heading, then to "<our> vs <alternative>"', () => {
  assert.match(run({ settings: { table_caption: '' } }), /class="apc__caption">How the Trail Bottle compares</);
  assert.match(
    run({ settings: { table_caption: '', heading: '' } }),
    /class="apc__caption">Trail Bottle vs Typical single-wall bottle</,
  );
});

test('no heading: no h2 and no dangling aria-labelledby', () => {
  const html = run({ settings: { heading: '' } });
  assert.doesNotMatch(html, /<h2/);
  assert.doesNotMatch(html, /aria-labelledby="ApcHeading/);
});

test('merchant text is HTML-escaped', () => {
  const blocks = [makeRow('r1', '<script>alert(1)</script>', 'a & b', '"quoted"'), ...SAMPLE_BLOCKS.slice(6)];
  const html = run({ blocks, settings: { heading: '<b>Hi</b>' } });
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /a &amp; b/);
  assert.match(html, /&lt;b&gt;Hi&lt;\/b&gt;/);
});

test('trust facts: empty blocks are skipped, zero facts means no list', () => {
  const blocks = [makeRow('r1', 'Lid', 'a', 'b'), makeTrust('t1', '', ''), makeTrust('t2', 'Returns', '')];
  const html = run({ blocks });
  assert.equal(count(html, /<li class="apc__trust-item"/g), 1);
  assert.doesNotMatch(html, /<p class="apc__trust-text">/);
  const none = run({ blocks: [makeRow('r1', 'Lid', 'a', 'b'), makeTrust('t1', ' ', '')] });
  assert.doesNotMatch(none, /<ul/);
});

test('colors: Dawn-style keys, alternative keys, and safe defaults when no scheme exists', () => {
  const dawn = run();
  assert.match(dawn, /--apc-bg: #FAFAF7;/);
  assert.match(dawn, /--apc-accent: #1F4D3A;/);
  const alt = run({
    settings: {
      color_scheme: colorScheme('scheme-2', {
        background: '#101820',
        foreground: '#F4F4F0',
        primary_button_background: '#F4F4F0',
        primary_button_text: '#101820',
      }),
    },
  });
  assert.match(alt, /--apc-text: #F4F4F0;/);
  assert.match(alt, /--apc-on-accent: #101820;/);
  const none = run({ settings: { color_scheme: null } });
  assert.match(none, /--apc-bg: #ffffff;/);
  assert.match(none, /--apc-text: #1c1f1d;/);
  assert.match(none, /--apc-accent: #1c1f1d;/);
  assert.match(none, /--apc-on-accent: #ffffff;/);
});

test('padding settings flow into CSS custom properties', () => {
  const html = run({ settings: { padding_top: 0, padding_bottom: 100 } });
  assert.match(html, /--apc-pad-top: 0px;/);
  assert.match(html, /--apc-pad-bottom: 100px;/);
});
