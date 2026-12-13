// Small CSS parser for tests: enough for flat rules, @media/@supports nesting,
// and skipping @keyframes/@font-face bodies. Not a full CSS parser.

export function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function splitTop(str, sep) {
  const out = [];
  let depth = 0;
  let quote = null;
  let cur = '';
  for (const ch of str) {
    if (quote) {
      cur += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    if (ch === sep && depth === 0) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out.map((s) => s.trim()).filter(Boolean);
}

export function parseDeclarations(body) {
  return splitTop(body, ';').map((d) => {
    const idx = d.indexOf(':');
    if (idx === -1) throw new Error(`Bad declaration: ${d}`);
    return { prop: d.slice(0, idx).trim().toLowerCase(), value: d.slice(idx + 1).trim() };
  });
}

// Returns { rules: [{ selectors, declarations, at }], atRules: [{ name, prelude, at }] }
export function parseCss(input) {
  const s = stripComments(input);
  const rules = [];
  const atRules = [];
  let i = 0;

  function skipBlock() {
    let depth = 1;
    while (i < s.length && depth > 0) {
      if (s[i] === '{') depth++;
      else if (s[i] === '}') depth--;
      i++;
    }
  }

  function parseBlock(atStack) {
    for (;;) {
      while (i < s.length && /\s/.test(s[i])) i++;
      if (i >= s.length) return;
      if (s[i] === '}') {
        i++;
        return;
      }
      const start = i;
      let depth = 0;
      while (i < s.length && !(depth === 0 && (s[i] === '{' || s[i] === ';'))) {
        if (s[i] === '(') depth++;
        if (s[i] === ')') depth--;
        i++;
      }
      const prelude = s.slice(start, i).trim();
      if (i >= s.length) throw new Error(`Unterminated CSS near: ${prelude.slice(0, 60)}`);
      if (s[i] === ';') {
        i++;
        const name = (prelude.match(/^@([\w-]+)/) || [])[1] || '';
        atRules.push({ name, prelude, at: atStack });
        continue;
      }
      i++; // '{'
      if (prelude.startsWith('@')) {
        const name = prelude.match(/^@([\w-]+)/)[1].toLowerCase();
        atRules.push({ name, prelude, at: atStack });
        if (['media', 'supports', 'container', 'layer'].includes(name)) parseBlock([...atStack, prelude]);
        else skipBlock();
        continue;
      }
      const bodyStart = i;
      let d = 0;
      while (i < s.length && !(s[i] === '}' && d === 0)) {
        if (s[i] === '{') d++;
        if (s[i] === '}') d--;
        i++;
      }
      const body = s.slice(bodyStart, i);
      i++;
      rules.push({ selectors: splitTop(prelude, ','), declarations: parseDeclarations(body), at: atStack });
    }
  }

  parseBlock([]);
  return { rules, atRules };
}

// Extracts the CSS between {% style %} and {% endstyle %} (with or without dashes).
export function extractLiquidStyle(liquidSrc) {
  const m = liquidSrc.match(/\{%-?\s*style\s*-?%\}([\s\S]*?)\{%-?\s*endstyle\s*-?%\}/);
  if (!m) throw new Error('No {% style %} block found');
  return m[1];
}

// Extracts the CSS from the first <style data-shopify> in rendered HTML.
export function extractRenderedStyle(html) {
  const m = html.match(/<style data-shopify>([\s\S]*?)<\/style>/);
  if (!m) throw new Error('No <style data-shopify> found');
  return m[1];
}

// Collects custom property values from rules whose selectors all match the predicate.
export function collectCustomProperties(rules, selectorPredicate) {
  const vars = {};
  for (const r of rules) {
    if (r.at.length) continue;
    if (!r.selectors.every(selectorPredicate)) continue;
    for (const d of r.declarations) if (d.prop.startsWith('--')) vars[d.prop] = d.value;
  }
  return vars;
}
