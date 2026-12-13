// Detectors for "AI slop" and dark-pattern content. Each one is checked
// against the deliberately bad Before template in the tests (positive
// control), so a detector that silently stops matching fails the suite.
import { parseColor, isPurple } from './color.mjs';

export function decodeEntities(text) {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

// Visible text of an HTML fragment (drops <style>, <script>, tags).
export function htmlToText(html) {
  return decodeEntities(
    html
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

const EMOJI_RE = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{2B50}\u{2B55}\u{231A}-\u{231B}\u{23E9}-\u{23FA}]/gu;

export function findEmoji(text) {
  return [...decodeEntities(text).matchAll(EMOJI_RE)].map((m) => m[0]);
}

const GRADIENT_RE = /(?:repeating-)?(?:linear|radial|conic)-gradient\(/gi;

// Returns the argument text of every CSS gradient function.
export function findGradients(css) {
  const out = [];
  for (const m of css.matchAll(GRADIENT_RE)) {
    let depth = 1;
    let k = m.index + m[0].length;
    const start = k;
    while (k < css.length && depth > 0) {
      if (css[k] === '(') depth++;
      if (css[k] === ')') depth--;
      k++;
    }
    out.push(css.slice(start, k - 1));
  }
  return out;
}

const COLOR_TOKEN_RE = /#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)|\b[a-z]+\b/gi;

export function findPurpleGradients(css) {
  return findGradients(css).filter((args) =>
    [...args.matchAll(COLOR_TOKEN_RE)].some((t) => parseColor(t[0]) && isPurple(t[0])),
  );
}

const URGENCY_PATTERNS = [
  /limited[\s-]+time/i,
  /\bonly\s+(?:\d+|a\s+few|few)\s+(?:left|remaining)\b/i,
  /\balmost\s+(?:gone|sold\s+out)\b/i,
  /\b\d+\s+(?:left|remaining)\s+in\s+stock\b/i,
  /\bsale\s+ends\b/i,
  /\bends\s+(?:in|tonight|soon)\b/i,
  /\bhurry\b/i,
  /\bselling\s+fast\b/i,
  /\bact\s+now\b/i,
  /\blast\s+chance\b/i,
  /\bbefore\s+it'?s\s+gone\b/i,
  /\b\d+\s+people\s+(?:are\s+)?(?:viewing|watching|looking)\b/i,
  /\b\d{1,2}:\d{2}:\d{2}\b/, // countdown clock
  /countdown/i,
];

export function findUrgency(text) {
  const t = decodeEntities(text);
  return URGENCY_PATTERNS.filter((re) => re.test(t)).map((re) => re.source);
}

const RATING_PATTERNS = [
  /[★☆⭐]/u, // star characters
  /\b\d(?:\.\d)?\s*\/\s*5\b/, // "4.9/5"
  /\b\d[\d,.]*\+?\s+(?:reviews|ratings|happy\s+customers|customers)\b/i,
  /\bbest[\s-]?seller\b/i,
  /#1\b/,
  /\baward[\s-]winning\b/i,
  /\b100%\s+guaranteed\b/i,
];

export function findFakeRatings(text) {
  const t = decodeEntities(text);
  return RATING_PATTERNS.filter((re) => re.test(t)).map((re) => re.source);
}
