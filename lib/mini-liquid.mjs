// Minimal Liquid subset renderer used ONLY for local tests and for building the
// preview. It is not Shopify's renderer. It supports the tags and filters this
// section uses and throws on anything else, so a new tag or filter in the
// section fails loudly instead of rendering silently wrong.
//
// Supported tags: if/elsif/else, unless, for/else, assign, capture, liquid,
// echo, style, schema, comment, doc, raw, inline comment (#).
// Supported filters: escape, default, where, plus, append, image_url, image_tag.

export class LiquidError extends Error {}

const RAW_BLOCKS = new Set(['comment', 'schema', 'raw', 'doc', 'javascript', 'stylesheet']);

// ---------------------------------------------------------------- tokenizer

export function tokenize(src) {
  const tokens = [];
  let pos = 0;
  let trimNext = false;

  const pushText = (text) => {
    if (trimNext) {
      text = text.replace(/^\s+/, '');
      trimNext = false;
    }
    if (text) tokens.push({ type: 'text', value: text });
  };
  const trimPrevText = () => {
    const prev = tokens[tokens.length - 1];
    if (prev && prev.type === 'text') {
      prev.value = prev.value.replace(/\s+$/, '');
      if (!prev.value) tokens.pop();
    }
  };

  while (pos < src.length) {
    const nextOut = src.indexOf('{{', pos);
    const nextTag = src.indexOf('{%', pos);
    const candidates = [nextOut, nextTag].filter((n) => n !== -1);
    if (!candidates.length) {
      pushText(src.slice(pos));
      break;
    }
    const start = Math.min(...candidates);
    pushText(src.slice(pos, start));
    const isOutput = start === nextOut;
    const close = isOutput ? '}}' : '%}';
    const end = src.indexOf(close, start + 2);
    if (end === -1) throw new LiquidError(`Unclosed ${isOutput ? '{{' : '{%'} at offset ${start}`);
    const raw = src.slice(start, end + 2);
    const trimLeft = raw[2] === '-';
    const trimRight = raw[raw.length - 3] === '-';
    const inner = raw.slice(trimLeft ? 3 : 2, raw.length - (trimRight ? 3 : 2)).trim();
    if (trimLeft) trimPrevText();
    pos = end + 2;

    if (isOutput) {
      tokens.push({ type: 'output', markup: inner, offset: start });
      trimNext = trimRight;
      continue;
    }

    const m = inner.match(/^(#|[a-z_]+)\s*([\s\S]*)$/);
    if (!m) throw new LiquidError(`Bad tag at offset ${start}: ${raw}`);
    const name = m[1];
    const markup = m[2].trim();

    if (name === '#') {
      trimNext = trimRight;
      continue; // inline comment
    }

    if (RAW_BLOCKS.has(name)) {
      const endRe = new RegExp(`\\{%-?\\s*end${name}\\s*-?%\\}`, 'g');
      endRe.lastIndex = pos;
      const em = endRe.exec(src);
      if (!em) throw new LiquidError(`Missing end${name} for ${name} at offset ${start}`);
      tokens.push({ type: 'raw', name, body: src.slice(pos, em.index), offset: start });
      const endTrimRight = em[0][em[0].length - 3] === '-';
      pos = em.index + em[0].length;
      trimNext = endTrimRight;
      continue;
    }

    if (name === 'liquid') {
      for (const line of markup.split(/\r?\n/)) {
        const l = line.trim();
        if (!l || l.startsWith('#')) continue;
        const lm = l.match(/^([a-z_]+)\s*([\s\S]*)$/);
        if (!lm) throw new LiquidError(`Bad line in liquid tag: ${l}`);
        if (lm[1] === 'echo') tokens.push({ type: 'output', markup: lm[2].trim(), offset: start });
        else tokens.push({ type: 'tag', name: lm[1], markup: lm[2].trim(), offset: start });
      }
      trimNext = trimRight;
      continue;
    }

    if (name === 'echo') tokens.push({ type: 'output', markup, offset: start });
    else tokens.push({ type: 'tag', name, markup, offset: start });
    trimNext = trimRight;
  }
  return tokens;
}

// ------------------------------------------------------------------- parser

export function parse(src) {
  const tokens = tokenize(src);
  let i = 0;

  function parseUntil(ends) {
    const nodes = [];
    while (i < tokens.length) {
      const t = tokens[i];
      if (t.type === 'tag' && ends.includes(t.name)) return { nodes, end: t };
      i++;
      if (t.type === 'tag') nodes.push(parseTag(t));
      else nodes.push(t);
    }
    if (ends.length) throw new LiquidError(`Missing {% ${ends[ends.length - 1]} %}`);
    return { nodes, end: null };
  }

  function parseTag(t) {
    switch (t.name) {
      case 'if':
      case 'unless': {
        const endName = `end${t.name}`;
        const branches = [];
        let cond = t.markup;
        let negate = t.name === 'unless';
        let elseNodes = null;
        for (;;) {
          const { nodes, end } = parseUntil(['elsif', 'else', endName]);
          i++;
          branches.push({ cond, negate, nodes });
          negate = false;
          if (end.name === 'elsif') {
            cond = end.markup;
            continue;
          }
          if (end.name === 'else') {
            elseNodes = parseUntil([endName]).nodes;
            i++;
          }
          break;
        }
        return { type: 'if', branches, elseNodes };
      }
      case 'for': {
        const m = t.markup.match(/^([\w-]+)\s+in\s+(.+)$/);
        if (!m) throw new LiquidError(`Bad for: ${t.markup}`);
        const body = parseUntil(['else', 'endfor']);
        i++;
        let elseNodes = null;
        if (body.end.name === 'else') {
          elseNodes = parseUntil(['endfor']).nodes;
          i++;
        }
        return { type: 'for', varName: m[1], collection: m[2].trim(), nodes: body.nodes, elseNodes };
      }
      case 'capture': {
        const body = parseUntil(['endcapture']);
        i++;
        return { type: 'capture', name: t.markup.trim(), nodes: body.nodes };
      }
      case 'style': {
        const body = parseUntil(['endstyle']);
        i++;
        return { type: 'style', nodes: body.nodes };
      }
      case 'assign': {
        const m = t.markup.match(/^([\w-]+)\s*=\s*([\s\S]+)$/);
        if (!m) throw new LiquidError(`Bad assign: ${t.markup}`);
        return { type: 'assign', name: m[1], expr: m[2] };
      }
      default:
        throw new LiquidError(`Unsupported or unbalanced tag: {% ${t.name} %}`);
    }
  }

  const { nodes } = parseUntil([]);
  return nodes;
}

// -------------------------------------------------------------- expressions

const BLANK = Symbol('blank');
const EMPTY = Symbol('empty');

function splitTopLevel(str, sep) {
  const parts = [];
  let cur = '';
  let quote = null;
  for (let k = 0; k < str.length; k++) {
    const ch = str[k];
    if (quote) {
      cur += ch;
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === sep) {
      parts.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  parts.push(cur);
  return parts;
}

export function isBlank(v) {
  if (v === null || v === undefined || v === false) return true;
  if (typeof v === 'string') return v.trim() === '';
  if (Array.isArray(v)) return v.length === 0;
  return false;
}

function isTruthy(v) {
  return v !== null && v !== undefined && v !== false;
}

function getProp(obj, key) {
  if (obj === null || obj === undefined) return null;
  if (Array.isArray(obj) || typeof obj === 'string') {
    if (key === 'size') return obj.length;
    if (Array.isArray(obj) && key === 'first') return obj[0] ?? null;
    if (Array.isArray(obj) && key === 'last') return obj[obj.length - 1] ?? null;
    if (/^\d+$/.test(String(key))) return obj[Number(key)] ?? null;
    return null;
  }
  if (typeof obj === 'object' && Object.prototype.hasOwnProperty.call(obj, key)) {
    const v = obj[key];
    return v === undefined ? null : v;
  }
  return null;
}

function evalValue(expr, ctx) {
  const e = expr.trim();
  if (/^'[^']*'$/.test(e) || /^"[^"]*"$/.test(e)) return e.slice(1, -1);
  if (/^-?\d+(\.\d+)?$/.test(e)) return Number(e);
  if (e === 'true') return true;
  if (e === 'false') return false;
  if (e === 'nil' || e === 'null') return null;
  if (e === 'blank') return BLANK;
  if (e === 'empty') return EMPTY;
  const parts = [];
  const re = /([A-Za-z_][\w-]*)|\[(\d+)\]|\['([^']*)'\]|\["([^"]*)"\]|(\.)/g;
  let m;
  let consumed = 0;
  while ((m = re.exec(e))) {
    if (m.index !== consumed) throw new LiquidError(`Bad expression: ${expr}`);
    consumed = m.index + m[0].length;
    if (m[5]) continue;
    parts.push(m[1] ?? m[2] ?? m[3] ?? m[4]);
  }
  if (consumed !== e.length || !parts.length) throw new LiquidError(`Bad expression: ${expr}`);
  let v = ctx.lookup(parts[0]);
  for (const p of parts.slice(1)) v = getProp(v, p);
  return v;
}

function evalFiltered(markup, ctx) {
  const segs = splitTopLevel(markup, '|');
  let value = evalValue(segs[0], ctx);
  for (const seg of segs.slice(1)) {
    const s = seg.trim();
    const colon = s.indexOf(':');
    const name = (colon === -1 ? s : s.slice(0, colon)).trim();
    const argStr = colon === -1 ? '' : s.slice(colon + 1);
    const positional = [];
    const named = {};
    if (argStr.trim()) {
      for (const a of splitTopLevel(argStr, ',')) {
        const at = a.trim();
        const nm = at.match(/^([\w-]+)\s*:\s*([\s\S]+)$/);
        if (nm && !/^['"]/.test(at)) named[nm[1]] = evalValue(nm[2], ctx);
        else positional.push(evalValue(at, ctx));
      }
    }
    const fn = FILTERS[name];
    if (!fn) throw new LiquidError(`Unsupported filter: ${name}`);
    value = fn(value, positional, named);
  }
  return value;
}

function compare(a, op, b) {
  if (b === BLANK || a === BLANK) {
    const other = b === BLANK ? a : b;
    if (op === '==') return isBlank(other);
    if (op === '!=' || op === '<>') return !isBlank(other);
    throw new LiquidError(`Operator ${op} not valid with blank`);
  }
  if (b === EMPTY || a === EMPTY) {
    const other = b === EMPTY ? a : b;
    const empty = other === '' || (Array.isArray(other) && other.length === 0);
    if (op === '==') return empty;
    if (op === '!=' || op === '<>') return !empty;
    throw new LiquidError(`Operator ${op} not valid with empty`);
  }
  switch (op) {
    case '==':
      return a === b || (a == null && b == null);
    case '!=':
    case '<>':
      return !(a === b || (a == null && b == null));
    case 'contains':
      if (typeof a === 'string') return a.includes(String(b));
      if (Array.isArray(a)) return a.includes(b);
      return false;
    default: {
      // Shopify docs: comparisons with nil are falsy.
      if (a == null || b == null) return false;
      if (typeof a !== typeof b) throw new LiquidError(`Cannot compare ${typeof a} with ${typeof b}`);
      if (op === '>') return a > b;
      if (op === '<') return a < b;
      if (op === '>=') return a >= b;
      if (op === '<=') return a <= b;
      throw new LiquidError(`Unknown operator ${op}`);
    }
  }
}

function evalComparison(expr, ctx) {
  // find the first operator outside quotes
  const ops = ['==', '!=', '<>', '>=', '<=', '>', '<', ' contains '];
  let quote = null;
  for (let k = 0; k < expr.length; k++) {
    const ch = expr[k];
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    for (const op of ops) {
      if (expr.startsWith(op, k)) {
        const left = evalValue(expr.slice(0, k), ctx);
        const right = evalValue(expr.slice(k + op.length), ctx);
        return compare(left, op.trim(), right);
      }
    }
  }
  const v = evalValue(expr, ctx);
  if (v === BLANK || v === EMPTY) return true;
  return isTruthy(v);
}

export function evalCondition(markup, ctx) {
  // Liquid has no precedence: and/or are evaluated right to left.
  const parts = [];
  const ops = [];
  let cur = '';
  let quote = null;
  for (let k = 0; k < markup.length; k++) {
    const ch = markup[k];
    if (quote) {
      cur += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      continue;
    }
    const rest = markup.slice(k);
    const m = rest.match(/^\s+(and|or)\s+/);
    if (m) {
      parts.push(cur);
      ops.push(m[1]);
      cur = '';
      k += m[0].length - 1;
      continue;
    }
    cur += ch;
  }
  parts.push(cur);
  let result = evalComparison(parts[parts.length - 1], ctx);
  for (let k = parts.length - 2; k >= 0; k--) {
    const left = evalComparison(parts[k], ctx);
    result = ops[k] === 'and' ? left && result : left || result;
  }
  return result;
}

// ------------------------------------------------------------------ filters

export function escapeHtml(v) {
  if (v === null || v === undefined) return '';
  return String(toOutput(v))
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const FILTERS = {
  escape: (v) => escapeHtml(v),
  default: (v, [fallback]) => {
    if (v === null || v === undefined || v === false || v === '') return fallback ?? null;
    if (Array.isArray(v) && v.length === 0) return fallback ?? null;
    return v;
  },
  where: (arr, [prop, value]) => {
    if (!Array.isArray(arr)) return [];
    return arr.filter((item) => {
      const v = getProp(item, prop);
      return value === undefined ? isTruthy(v) : v === value;
    });
  },
  plus: (a, [b]) => Number(a ?? 0) + Number(b ?? 0),
  append: (a, [b]) => `${toOutput(a)}${toOutput(b)}`,
  image_url: (img, _pos, named) => {
    if (!img || typeof img !== 'object' || !img.src) throw new LiquidError('image_url needs an image object');
    const width = named.width ?? img.width;
    return { __imageUrl: true, image: img, width, toString: () => img.src };
  },
  // Stub of Shopify's image_tag: same attribute set (src, alt, srcset, width,
  // height, loading, fetchpriority, sizes, class) but a single srcset
  // candidate, because the preview image is one inline SVG, not a CDN file.
  image_tag: (url, _pos, named) => {
    if (!url || !url.__imageUrl) throw new LiquidError('image_tag needs image_url output');
    const img = url.image;
    const w = Math.min(url.width, img.width);
    const h = Math.round((w * img.height) / img.width);
    const alt = named.alt !== undefined && named.alt !== null ? named.alt : img.alt ?? '';
    const attrs = [
      ['src', img.src],
      ['alt', alt],
      ['srcset', `${img.src} ${w}w`],
      ['width', w],
      ['height', h],
    ];
    for (const key of ['loading', 'fetchpriority', 'sizes', 'class']) {
      if (named[key] !== undefined && named[key] !== null) attrs.push([key, named[key]]);
    }
    return `<img ${attrs.map(([k, v]) => `${k}="${escapeHtml(v)}"`).join(' ')}>`;
  },
};

// ------------------------------------------------------------------- render

function toOutput(v) {
  if (v === null || v === undefined || v === BLANK || v === EMPTY) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return v.map(toOutput).join('');
  if (typeof v === 'object' && typeof v.toString === 'function' && v.toString !== Object.prototype.toString) {
    return v.toString();
  }
  throw new LiquidError('Tried to output an object without a string form');
}

class Context {
  constructor(vars) {
    this.scopes = [{ ...vars }];
  }
  lookup(name) {
    for (let k = this.scopes.length - 1; k >= 0; k--) {
      if (Object.prototype.hasOwnProperty.call(this.scopes[k], name)) return this.scopes[k][name];
    }
    return null;
  }
  assign(name, value) {
    this.scopes[0][name] = value; // Liquid assign writes to the outermost scope
  }
}

function renderNodes(nodes, ctx) {
  let out = '';
  for (const n of nodes) {
    switch (n.type) {
      case 'text':
        out += n.value;
        break;
      case 'output':
        out += toOutput(evalFiltered(n.markup, ctx));
        break;
      case 'raw':
        if (n.name === 'raw') out += n.body;
        break;
      case 'assign':
        ctx.assign(n.name, evalFiltered(n.expr, ctx));
        break;
      case 'capture':
        ctx.assign(n.name, renderNodes(n.nodes, ctx));
        break;
      case 'style':
        out += `<style data-shopify>${renderNodes(n.nodes, ctx)}</style>`;
        break;
      case 'if': {
        let done = false;
        for (const b of n.branches) {
          let ok = evalCondition(b.cond, ctx);
          if (b.negate) ok = !ok;
          if (ok) {
            out += renderNodes(b.nodes, ctx);
            done = true;
            break;
          }
        }
        if (!done && n.elseNodes) out += renderNodes(n.elseNodes, ctx);
        break;
      }
      case 'for': {
        const coll = evalFiltered(n.collection, ctx);
        const items = Array.isArray(coll) ? coll : [];
        if (!items.length) {
          if (n.elseNodes) out += renderNodes(n.elseNodes, ctx);
          break;
        }
        items.forEach((item, idx) => {
          ctx.scopes.push({
            [n.varName]: item,
            forloop: { index: idx + 1, index0: idx, first: idx === 0, last: idx === items.length - 1, length: items.length },
          });
          out += renderNodes(n.nodes, ctx);
          ctx.scopes.pop();
        });
        break;
      }
      default:
        throw new LiquidError(`Cannot render node ${n.type}`);
    }
  }
  return out;
}

export function render(src, vars) {
  return renderNodes(parse(src), new Context(vars));
}

// Returns the JSON inside {% schema %} ... {% endschema %} (parsed).
export function extractSchema(src) {
  const raws = tokenize(src).filter((t) => t.type === 'raw' && t.name === 'schema');
  if (raws.length !== 1) throw new LiquidError(`Expected exactly one schema tag, found ${raws.length}`);
  return JSON.parse(raws[0].body);
}
