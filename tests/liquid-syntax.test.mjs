// Static Liquid checks: balanced block tags, one schema, no deprecated or
// theme-coupled tags.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkTagBalance, countRawBlocks } from '../lib/liquid-lint.mjs';
import { readSection } from '../lib/preview-build.mjs';

const src = readSection();

test('block tags are balanced and correctly nested (if/unless/for/case/capture/form/style)', () => {
  assert.deepEqual(checkTagBalance(src), []);
});

test('exactly one schema block, comments closed, schema is the last thing in the file', () => {
  assert.equal(countRawBlocks(src, 'schema'), 1);
  assert.ok(countRawBlocks(src, 'comment') >= 1);
  assert.match(src.trimEnd(), /\{%\s*endschema\s*%\}$/);
});

test('balance checker catches broken input (positive control)', () => {
  assert.ok(checkTagBalance('{% if a %}{% for x in y %}{% endif %}{% endfor %}').length > 0);
  assert.ok(checkTagBalance('{% if a %}open').length > 0);
  assert.ok(checkTagBalance('{% else %}').length > 0);
  assert.ok(checkTagBalance('{% liquid\n if a\n assign b = 1\n %}').length > 0, 'unclosed if inside liquid tag');
  assert.ok(checkTagBalance('{% schema %}{}').length > 0, 'missing endschema');
  assert.deepEqual(checkTagBalance('{% liquid\n if a\n assign b = 1\n endif\n %}{% style %}x{% endstyle %}'), []);
});

test('output tags are closed', () => {
  const opens = (src.match(/\{\{/g) || []).length;
  const closes = (src.match(/\}\}/g) || []).length;
  assert.equal(opens, closes);
});

test('no include, no stylesheet/javascript tags, no raw <style> or <script> tags', () => {
  assert.doesNotMatch(src, /\{%-?\s*include\s/, 'use render, not include');
  // {% stylesheet %} does not render Liquid, so per-section-ID CSS cannot live there.
  assert.doesNotMatch(src, /\{%-?\s*stylesheet\s*-?%\}/);
  assert.doesNotMatch(src, /\{%-?\s*javascript\s*-?%\}/);
  assert.doesNotMatch(src, /<style[\s>]/i, 'CSS goes through {% style %}');
  assert.doesNotMatch(src, /<script[\s>]/i, 'the section needs no JavaScript');
});

test('self-contained: no theme snippets, sections, or theme utility classes', () => {
  assert.doesNotMatch(src, /\{%-?\s*(render|section|sections)\s/, 'must not depend on theme snippets or sections');
  const classAttrs = [...src.matchAll(/class="([^"]*)"/g)].map((m) => m[1]);
  for (const attr of classAttrs) {
    for (const cls of attr.replace(/\{%[\s\S]*?%\}|\{\{[\s\S]*?\}\}/g, ' ').split(/\s+/).filter(Boolean)) {
      assert.ok(/^apc(__|$|-)/.test(cls) || cls === 'color-', `class "${cls}" is not namespaced to this section`);
    }
  }
});
