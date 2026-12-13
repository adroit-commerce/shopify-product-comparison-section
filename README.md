# Product Comparison and Trust Section for Shopify (Online Store 2.0)

**Spec project, built and tested locally with synthetic data.** This is self-initiated portfolio work, not a client project. The brand ("Trail Bottle") and every value in the preview are made up. Tested locally (80/80 tests) and verified on a Shopify development store draft theme; see [Limitations](#limitations).

![Product comparison section on desktop (1440 px)](screenshots/after-1440.png)

## The problem

Many Shopify comparison blocks look like they were generated in a hurry: purple gradients, emoji in headings, countdown timers that reset on reload, "only 3 left" counters, five-star ratings with no source, and a comparison table that is wider than a phone, so the whole page scrolls sideways. Shoppers notice. Screen reader users get a pile of `div`s instead of a table.

This section gives a merchant a plain, editable comparison ("our product" vs "a typical alternative") and a short trust strip, with three rules built in:

1. Every claim on the page is typed by the merchant. The section hard-codes no shipping, returns, guarantee, rating or scarcity text.
2. The table is a real `<table>`, and on a 375 px screen it never makes the page scroll sideways. Neither does long merchant text such as a source URL or an email address.
3. Nothing leaks into the rest of the theme: all CSS is scoped to the section's wrapper ID, and there is no JavaScript.

## What is in the folder

```
sections/adroit-product-comparison.liquid   the section (markup, scoped CSS, schema)
preview/before-after.html                   self-contained before/after preview, no external assets
preview/sample-data.mjs                     synthetic sample settings and blocks
scripts/build-preview.mjs                   renders the section into the preview's "After" frame
lib/                                        test helpers: Liquid subset renderer, CSS parser, color math
tests/                                      node:test suites (80 tests)
screenshots/                                headless Chrome captures of the preview
```

## What the section does

- Heading, intro (inline rich text), optional product image, comparison table, note under the table, button, trust strip.
- **Blocks:** `Comparison row` (feature + our value + alternative value, up to 12) and `Trust fact` (title + detail, up to 4). Rows with an empty feature label and trust facts with no text are skipped. If no row has a label, no table is rendered; inside the theme editor a short hint appears instead.
- **Table semantics:** `<caption>` (from the caption setting, then the heading, then "our label vs alternative label"), three `<th scope="col">`, one `<th scope="row">` per row. The table sits in a `role="region"` wrapper labelled by the caption, with `tabindex="0"` so keyboard users can scroll it if a merchant enters very long values.
- **Image:** `image_url` + `image_tag` with `widths`, `sizes`, `fetchpriority` and `loading`. The loading rule follows Shopify's "never lazy load the LCP image" guide and `image_tag`'s own default: eager in sections 1 to 3, lazy from section 4 (`section.index > 3`), `fetchpriority="high"` only in section 1, and eager when `section.index` is nil (theme editor, static sections, Section Rendering API). Alt text is the image's own alt, then the "Our product" column label.
- **Button:** shown only when both the label and the link are set.
- **Colors:** taken from the theme's color scheme setting (see design notes). The CSS has no gradients.
- **Long text:** the section root sets `overflow-wrap: break-word`, so an unbroken URL, email or product code in the intro, note or trust strip wraps instead of widening the page. Long values inside the table stay in the table's scroll region.
- **Accessibility:** visible `:focus-visible` outlines on links and the table region, no positive `tabindex`, the only transition (button underline) is turned off under `prefers-reduced-motion: reduce`, trust list keeps list semantics (`role="list"`) after its bullets are removed.

### Theme editor settings

| Group | Setting (type) | Default |
| :--- | :--- | :--- |
| Content | Heading (`text`), Intro (`inline_richtext`), Product image (`image_picker`) | "How it compares", one-line intro, no image |
| Comparison table | Table caption, First column label, Our product column label, Alternative column label, Note under the table (all `text`) | Neutral placeholder labels; the note asks the merchant to add a source and date |
| Button | Button label (`text`), Button link (`url`) | "Shop now", `/collections/all` |
| Layout | Color scheme (`color_scheme`), Top / Bottom padding (`range` 0-100 px, step 4) | `scheme-1`, 36 px |

The preset adds three comparison rows (Materials, Warranty, Care) and three trust facts whose text reads "Add your real ...". The note under the table defaults to "Add where these specs come from and the date you checked them." so nothing that looks like a claim ships by accident. A test checks every text default for claim words. `disabled_on` keeps the section out of the header and footer groups.

## Design notes

**Scoped CSS in `{% style %}`, not `{% stylesheet %}`.** Shopify does not render Liquid inside `{% stylesheet %}`, so per-section selectors such as `#shopify-section-{{ section.id }}` cannot live there. The `{% style %}` tag outputs `<style data-shopify>` and does render Liquid. Liquid output appears only in the first rule, which sets six custom properties (`--apc-bg`, `--apc-text`, `--apc-accent`, `--apc-on-accent`, two paddings); every other rule is static CSS. A test enforces this.

**em units, no rem.** Dawn sets `html { font-size: 62.5% }`, so `1rem` is 10 px there and 16 px in many other themes. Everything in the section is sized in `em` from the inherited body size. The browser test renders the section inside a deliberately unfriendly base stylesheet (62.5% root, rem headings, global table padding and margins) and checks that table text stays at 13 px or more and nothing overflows.

**Color scheme mapping.** The section reads the selected scheme's settings in Liquid and falls back step by step:

| Variable | Dawn key | Alternative key tried next | Final fallback |
| :--- | :--- | :--- | :--- |
| `--apc-bg` | `background` | | `#ffffff` |
| `--apc-text` | `text` | `foreground` | `#1c1f1d` |
| `--apc-accent` (button) | `button` | `primary_button_background` | text color |
| `--apc-on-accent` (button label) | `button_label` | `primary_button_text` | background color |

Muted text, borders and the highlighted "our product" column are derived in CSS with `color-mix(in srgb, ...)`. If a Dawn scheme also has a background gradient, the section ignores it and uses the solid background color, so text contrast can be checked against one known color. The Dawn key names match the `color_scheme_group` example in Shopify's input settings docs. The alternative names are my assumption for Horizon-style schemes and have **not** been checked against Horizon's source (see Limitations). The section also adds a `color-<scheme id>` class, the pattern Dawn's own sections use for scheme styling (from my reading of Dawn; not re-checked for this project). The section does not depend on it, because its colors are set directly.

**Why a scroll region and not stacked cards on mobile.** Turning table rows into cards with `display: block` can strip table semantics in some screen readers. The section keeps the real table, wraps text inside cells with `overflow-wrap: break-word`, tightens cell padding below 750 px, and lets the wrapper scroll on its own if a value is too long to wrap. With the sample data the table fits a 375 px screen without scrolling.

**Long merchant text.** Merchants paste URLs and email addresses into notes and trust facts. A string with no spaces or hyphens has no natural break point, and before the review fix a source URL in the note pushed the page 269 px sideways at 375 px (400 px for a URL in the intro). `overflow-wrap: break-word` on the section root is inherited by every text element, and a browser test renders long URLs, emails and words in every text setting at 320, 375, 768 and 1440 px.

**No hard-coded copy.** A test strips all Liquid, CSS and schema from the file and checks that the only literal text left is the editor-only hint. The trust strip, table and button text all come from settings.

## Preview

Open `preview/before-after.html` in Chrome, Edge, Firefox or Safari. No server and no internet connection are needed.

- **View:** Before, After, or Side by side.
- **Frame width:** 375, 768 or 1440 px. Each frame is an `iframe`, so media queries respond to the frame width, not to your window.
- **Scale wide frames to fit:** uncheck it to see the 1440 px frame at 100% with a scroll bar, which is handy for screenshots.
- Each frame shows a live measurement, for example "No horizontal page overflow (page 375 px in a 375 px layout viewport)". The Before frame reports its overflow (682 px at 375 px in the headless Chrome audit; the interactive view and the screenshot can differ by a scrollbar's width, for example 667 px).
- All controls are native radio buttons and a checkbox, so Tab and the arrow keys work.
- URL presets for screenshots: `before-after.html?view=after&width=1440&fit=0`.

The After frame is not hand-written. `node scripts/build-preview.mjs` renders the Liquid file with `preview/sample-data.mjs` and writes the output between the `AFTER:START` and `AFTER:END` markers. A test fails if the preview and a fresh render differ. The preview embeds a local studio product image (`preview/trail-bottle-studio.jpg`) as a data URI so the HTML file stays self-contained.

## How it was tested

Requirements: Node.js (tested with **v26.14.0**; the keyboard test uses Node's built-in `WebSocket`, available from Node 22). No `npm install`, no dependencies. The three browser tests need Chrome or Edge (tested with Google Chrome on Windows 11); without one they are skipped, not failed. Set `BROWSER_BIN` to use a different Chromium binary.

From this folder:

```
node --test
```

Result on 13 Dec 2026, after the review fixes:

```
ℹ tests 80
ℹ suites 0
ℹ pass 80
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```

| Test file | What it checks |
| :--- | :--- |
| `schema.test.mjs` | Schema JSON parses; section and block `name` at most 25 characters; setting types from Shopify's documented list; required attributes; unique IDs; range steps at most 101, default inside min/max and on a step; `url` default is `/`, `/collections` or `/collections/all`; `image_picker` has no default; `max_blocks` at most 50 and at least the sum of block limits; presets exist, use defined block types and stay within limits; every setting used in the markup exists in the schema and none is unused. Includes a control that feeds the validator bad settings and expects each error. |
| `liquid-syntax.test.mjs` | `if/unless/for/case/capture/form/style` tags balanced and nested correctly, including inside `{% liquid %}`; one schema; no `include`, `stylesheet`, raw `<style>` or `<script>`; every class is namespaced `apc`, apart from the theme's color scheme class. Includes broken-input controls. |
| `css-scope.test.mjs` | Every selector starts with `#shopify-section-{{ section.id }}`; only `@media` at-rules; no `!important`; Liquid output only feeds custom properties in the first rule. Same check on the rendered preview CSS. |
| `content-rules.test.mjs` | No gradients, no emoji, no urgency or scarcity wording (including "only a few left"), no star ratings, review counts or badges, no timer code, no hard-coded copy, and no claim words in any setting default. Every detector is first run against the Before anti-example and must fire there. |
| `semantics-and-render.test.mjs` | `image_tag` parameters, caption and `th scope`, scroll region attributes, focus and reduced-motion CSS, `block.shopify_attributes`. Rendered behaviour: eager in sections 1 to 3 and lazy from 4, including nil, with a static check for `section.index > 3`; root `overflow-wrap`; alt fallback and escaping, empty rows and trust facts skipped, button hidden without label or link, caption fallbacks, HTML escaping of merchant text, color fallbacks with Dawn keys, alternative keys and no scheme. |
| `contrast.test.mjs` | WCAG contrast of the preview's default colors and of the built-in fallback colors, with `color-mix()` resolved. Every `color` and `background` in the CSS must use a token that is checked. Also pins the scheme contrast a merchant needs (see Limitations). |
| `preview.test.mjs` | No external URLs (every `src`, `href`, `srcset`, `url()` is `data:`, `#` or relative); no external scripts or stylesheets; After markup equals a fresh render; view and width controls are native radios in fieldsets; no fixed widths over 320 px in the After CSS. |
| `browser.test.mjs` | Headless Chrome: After has 0 px horizontal overflow at 375, 768 and 1440 px, also under the unfriendly base stylesheet; Before overflows at 375 px (control). Then real key events through the DevTools Protocol: Tab and arrow keys switch view and width, Space toggles scaling, focus outlines are visible, and Tab reaches the table region and the button inside the After frame. Long-text check: URLs, emails and long words in every text setting give 0 px overflow at 320, 375, 768 and 1440 px, also under the unfriendly base; a control with wrapping switched off must overflow. |
| `mini-liquid.test.mjs` | Sanity checks for the local Liquid renderer: whitespace control, right-to-left `and`/`or`, nil comparisons, `blank`, assign scope, filters, and errors on unsupported tags and filters. |

Measured contrast ratios (from the test output):

| Pair | Preview colors | Fallback colors |
| :--- | :--- | :--- |
| Body text on background | 15.90:1 | 16.63:1 |
| Muted text (intro, note, trust detail) on background | 8.46:1 | 8.70:1 |
| Text on the highlighted "our product" column | 13.96:1 | 14.20:1 |
| Button label on button | 9.63:1 | 16.63:1 |

## Install on a store

Installation steps (always work on a duplicated theme first):

1. **Online Store > Themes**, open the `...` menu on the live theme, **Duplicate**. Work only on the copy.
2. On the copy: `...` > **Edit code**. Right-click the `sections` folder > **New file...**, name it `adroit-product-comparison.liquid`, paste the file, save.
3. Open the copy in the theme editor (Customize), pick a template, **Add section** > "Product comparison", fill in the settings and blocks, save.
4. Preview on desktop and mobile. Publish only after the store owner approves.

Note: a section added to the default product template shows on every product that uses that template. For a comparison that only fits one product, use a separate product template or a landing page.

## Limitations

- **Development store verified only (not live merchant traffic).** The section was installed and verified on a Shopify Partners development store draft theme with 0 Liquid or schema errors (see `screenshots/shopify-live-preview.png`). Local unit tests run against `lib/mini-liquid.mjs`, a small Liquid subset renderer written for these tests where `image_tag` is stubbed.
- **Dawn and Horizon compatibility is a design goal, not a tested result.** The section avoids theme snippets and theme classes, and it was tested inside a minimal page and an unfriendly base stylesheet, not inside Dawn or Horizon themselves.
- **Horizon color keys are unverified.** `foreground`, `primary_button_background` and `primary_button_text` are assumptions. If they are wrong, the section falls back to the scheme background plus neutral dark text, which still passes contrast.
- **A theme without color schemes** (older themes with no `color_scheme_group`) was not tested. Shopify's docs say the setting returns nil in that case, and the section then uses its fallback colors, but whether the editor accepts the setting there is not confirmed.
- **Contrast is only guaranteed for the default and fallback colors.** The muted tone (intro, note, trust details) and the column highlight are mixed toward the background, so they have less contrast than the scheme itself. Measured with neutral grays, the scheme's text-on-background contrast needs to be about 7.6:1 (dark text on a light background) or 6.8:1 (light text on a dark background) for the muted tone to stay at 4.5:1. A scheme that only just passes AA (around 4.7:1) does not stay AA inside this section. The color scheme setting's info text tells merchants this.
- `color-mix()` needs a browser from 2023 or later. Older browsers lose the muted text tone, the column highlight and the table borders (a `border` whose color cannot be computed falls back to no border), but text stays readable.
- No screen reader session (NVDA, VoiceOver) was run. Semantics were checked in markup only.
- No page speed or Core Web Vitals numbers were measured, and none are claimed.
- Editor labels are English only (no `locales`), and right-to-left layout was not tested, although the CSS uses logical properties (`text-align: start`, `padding-inline`).
- Blocks are local to the section, so it does not accept app blocks (`@app`) or Horizon theme blocks (`@theme`).
- The table region is always a tab stop, even when the table fits and does not scroll.

## Review fixes (13 Dec 2026)

A second pass tried to break the section. What it found and what changed:

- Images in sections 2 and 3 were lazy-loaded (`section.index > 1`). Shopify's `image_tag` keeps sections 1 to 3 eager, and its LCP guide uses `section.index > 3`. Fixed, with render tests for sections 2, 3, 4 and nil.
- Long unbroken text in the intro, note or trust strip overflowed the page at 375 px (103 to 400 px). Fixed with an inherited `overflow-wrap`, plus a browser test and a no-wrap control.
- The note's default text ("Based on published product specs") stated a source the merchant may not have. Replaced with an instruction, and all text defaults are now checked for claim words.
- The muted tone can turn a barely-AA scheme into a failing one. Not changed in the design. It is documented above, tested, and explained in the setting's info text.
- The scarcity detector now also catches "only a few left" and "almost gone".

## Sources

Checked on 13 Dec 2026:

- Section schema: https://shopify.dev/docs/storefronts/themes/architecture/sections/section-schema
- Input settings (types, range, url defaults, color_scheme): https://shopify.dev/docs/storefronts/themes/architecture/settings/input-settings
- Theme limits (25-character names, 50 blocks per section): https://shopify.dev/docs/storefronts/themes/architecture/limits
- Range step count (at most 101): https://shopify.dev/docs/storefronts/themes/tools/theme-check/checks/valid-range-step-count
- Range default on a step: https://shopify.dev/docs/storefronts/themes/tools/theme-check/checks/valid-range-default
- `image_tag`: https://shopify.dev/docs/api/liquid/filters/image_tag
- Lazy loading and `section.index`: https://shopify.dev/docs/storefronts/themes/best-practices/performance/never-lazy-load-lcp-image
- `{% stylesheet %}` does not render Liquid: https://shopify.dev/docs/api/liquid/tags/stylesheet
- `{% style %}`: https://shopify.dev/docs/api/liquid/tags/style
- `color_scheme` and `color` objects: https://shopify.dev/docs/api/liquid/objects/color_scheme, https://shopify.dev/docs/api/liquid/objects/color
- Editing theme code: https://help.shopify.com/en/manual/online-store/themes/theme-structure/extend/edit-theme-code
- Duplicating themes: https://help.shopify.com/en/manual/online-store/themes/managing-themes/duplicating-themes
