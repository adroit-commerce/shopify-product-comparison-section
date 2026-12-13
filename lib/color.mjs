// Color math for tests: parsing, WCAG 2.x contrast, color-mix(in srgb, ...),
// and a "purple hue" detector for gradient checks.

const NAMED = {
  white: '#ffffff',
  black: '#000000',
  purple: '#800080',
  violet: '#ee82ee',
  magenta: '#ff00ff',
  fuchsia: '#ff00ff',
  indigo: '#4b0082',
  orchid: '#da70d6',
  plum: '#dda0dd',
  blueviolet: '#8a2be2',
  darkviolet: '#9400d3',
  darkorchid: '#9932cc',
  mediumpurple: '#9370db',
  rebeccapurple: '#663399',
};

export function parseColor(input) {
  const s = String(input).trim().toLowerCase();
  if (NAMED[s]) return parseColor(NAMED[s]);
  let m = s.match(/^#([0-9a-f]{3,8})$/);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join('');
    if (h.length !== 6 && h.length !== 8) return null;
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
      a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1,
    };
  }
  m = s.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/);
  if (m) {
    let a = 1;
    if (m[4] !== undefined) a = m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return { r: +m[1], g: +m[2], b: +m[3], a };
  }
  m = s.match(/^hsla?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/);
  if (m) {
    const [r, g, b] = hslToRgb(+m[1], +m[2] / 100, +m[3] / 100);
    return { r, g, b, a: 1 };
  }
  return null;
}

function hslToRgb(h, s, l) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [Math.round(255 * f(0)), Math.round(255 * f(8)), Math.round(255 * f(4))];
}

export function toHsl({ r, g, b }) {
  const rr = r / 255;
  const gg = g / 255;
  const bb = b / 255;
  const max = Math.max(rr, gg, bb);
  const min = Math.min(rr, gg, bb);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === rr) h = (gg - bb) / d + (gg < bb ? 6 : 0);
  else if (max === gg) h = (bb - rr) / d + 2;
  else h = (rr - gg) / d + 4;
  return { h: h * 60, s, l };
}

// Purple/violet/magenta family: hue 250-330 degrees with visible saturation.
export function isPurple(color) {
  const c = typeof color === 'string' ? parseColor(color) : color;
  if (!c) return false;
  const { h, s, l } = toHsl(c);
  return h >= 250 && h <= 330 && s >= 0.25 && l >= 0.1 && l <= 0.9;
}

function channel(v) {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(color) {
  const c = typeof color === 'string' ? parseColor(color) : color;
  return 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
}

export function contrastRatio(fg, bg) {
  const a = relativeLuminance(fg);
  const b = relativeLuminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

// color-mix(in srgb, A p%, B): interpolates gamma-encoded sRGB channels.
export function mixSrgb(a, pct, b) {
  const p = pct / 100;
  return {
    r: a.r * p + b.r * (1 - p),
    g: a.g * p + b.g * (1 - p),
    b: a.b * p + b.b * (1 - p),
    a: 1,
  };
}

// Resolves a CSS color expression using custom properties (var(--x)) and
// color-mix(in srgb, X p%, Y). Returns {r,g,b,a} or throws.
export function resolveColor(expr, vars, depth = 0) {
  if (depth > 20) throw new Error(`Custom property loop resolving ${expr}`);
  const e = expr.trim();
  const v = e.match(/^var\(\s*(--[\w-]+)\s*(?:,\s*([\s\S]+))?\)$/);
  if (v) {
    if (vars[v[1]] !== undefined) return resolveColor(vars[v[1]], vars, depth + 1);
    if (v[2]) return resolveColor(v[2], vars, depth + 1);
    throw new Error(`Undefined custom property ${v[1]}`);
  }
  const mix = e.match(/^color-mix\(\s*in\s+srgb\s*,\s*([\s\S]+?)\s+([\d.]+)%\s*,\s*([\s\S]+)\)$/);
  if (mix) {
    return mixSrgb(resolveColor(mix[1], vars, depth + 1), parseFloat(mix[2]), resolveColor(mix[3], vars, depth + 1));
  }
  const c = parseColor(e);
  if (!c) throw new Error(`Cannot parse color: ${expr}`);
  return c;
}

export function toHex({ r, g, b }) {
  return `#${[r, g, b].map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')}`;
}
