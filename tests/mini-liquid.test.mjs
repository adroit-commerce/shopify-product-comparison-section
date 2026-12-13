// Sanity tests for the local Liquid test renderer, so the render-based tests
// rest on behaviour that matches documented Liquid semantics.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render, LiquidError } from '../lib/mini-liquid.mjs';

test('whitespace control trims on the dash side only', () => {
  assert.equal(render('a  {{- "b" -}}  c', {}), 'abc');
  assert.equal(render('a  {{ "b" }}  c', {}), 'a  b  c');
  assert.equal(render('x\n  {%- if true -%}\n  y\n  {%- endif -%}\n z', {}), 'xyz');
});

test('and/or evaluate right to left without precedence', () => {
  // Liquid reads "true or false and false" as true or (false and false) = true
  assert.equal(render('{% if true or false and false %}T{% else %}F{% endif %}', {}), 'T');
  assert.equal(render('{% if false and true or true %}T{% else %}F{% endif %}', {}), 'F');
});

test('nil comparisons are falsy; blank matches nil, false, empty and whitespace strings', () => {
  assert.equal(render('{% if x > 1 %}T{% else %}F{% endif %}', { x: null }), 'F');
  assert.equal(render('{% if x == blank %}B{% endif %}', { x: '  ' }), 'B');
  assert.equal(render('{% if x == blank %}B{% endif %}', { x: null }), 'B');
  assert.equal(render('{% if x != blank %}N{% endif %}', { x: 'a' }), 'N');
});

test('assign inside a for loop persists after the loop', () => {
  const tpl = '{% liquid\n assign n = 0\n for i in list\n assign n = n | plus: 1\n endfor\n %}{{ n }}';
  assert.equal(render(tpl, { list: [1, 2, 3] }), '3');
});

test('default, escape, where, append filters', () => {
  assert.equal(render("{{ x | default: 'd' }}", { x: '' }), 'd');
  assert.equal(render("{{ x | default: 'd' }}", { x: 'v' }), 'v');
  assert.equal(render('{{ x | escape }}', { x: `<a href="x">'&` }), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;');
  assert.equal(render("{% assign l = list | where: 'type', 'b' %}{{ l.size }}", { list: [{ type: 'a' }, { type: 'b' }] }), '1');
  assert.equal(render("{{ 'a' | append: ' vs ' | append: b }}", { b: 'c' }), 'a vs c');
});

test('unknown filters and unbalanced tags throw instead of rendering silently', () => {
  assert.throws(() => render('{{ x | money }}', { x: 1 }), LiquidError);
  assert.throws(() => render('{% if x %}', { x: 1 }), LiquidError);
  assert.throws(() => render('{% endif %}', {}), LiquidError);
  assert.throws(() => render('{% case x %}{% endcase %}', {}), LiquidError);
});

test('comment and schema bodies are not rendered', () => {
  assert.equal(render('a{% comment %}{{ boom }}{% endcomment %}b{% schema %}{"x":1}{% endschema %}', {}), 'ab');
});
