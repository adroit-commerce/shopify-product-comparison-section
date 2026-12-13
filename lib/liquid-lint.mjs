// Static Liquid checks independent of the renderer: tag balance and the
// literal (non-Liquid) text left in the markup.
import { tokenize } from './mini-liquid.mjs';

const BLOCK_TAGS = new Set(['if', 'unless', 'for', 'case', 'capture', 'form', 'style', 'paginate', 'tablerow']);
const MIDDLE_TAGS = {
  elsif: ['if'],
  else: ['if', 'unless', 'for', 'case'],
  when: ['case'],
};

// Returns a list of human-readable errors. Raw blocks (comment, schema, raw,
// doc, stylesheet, javascript) are checked by the tokenizer, which throws when
// their end tag is missing.
export function checkTagBalance(src) {
  const errors = [];
  let tokens;
  try {
    tokens = tokenize(src);
  } catch (e) {
    return [e.message];
  }
  const stack = [];
  for (const t of tokens) {
    if (t.type !== 'tag') continue;
    if (BLOCK_TAGS.has(t.name)) {
      stack.push(t.name);
    } else if (t.name.startsWith('end') && BLOCK_TAGS.has(t.name.slice(3))) {
      const open = stack.pop();
      if (open !== t.name.slice(3)) errors.push(`{% ${t.name} %} closes {% ${open ?? 'nothing'} %}`);
    } else if (MIDDLE_TAGS[t.name]) {
      const top = stack[stack.length - 1];
      if (!MIDDLE_TAGS[t.name].includes(top)) errors.push(`{% ${t.name} %} outside ${MIDDLE_TAGS[t.name].join('/')}`);
    }
  }
  for (const open of stack) errors.push(`{% ${open} %} is never closed`);
  return errors;
}

export function countRawBlocks(src, name) {
  return tokenize(src).filter((t) => t.type === 'raw' && t.name === name).length;
}

// Text that is hard-coded in the markup: everything outside Liquid tags,
// outputs, the style block, comments and schema, with HTML tags removed.
export function literalMarkupText(src) {
  const tokens = tokenize(src);
  let out = '';
  let inStyle = 0;
  for (const t of tokens) {
    if (t.type === 'tag' && t.name === 'style') inStyle++;
    else if (t.type === 'tag' && t.name === 'endstyle') inStyle--;
    else if (t.type === 'text' && !inStyle) out += ` ${t.value} `;
  }
  return out
    .replace(/<[^>]*>/g, ' ')
    .replace(/<[^>]*$/g, ' ') // a tag split by a Liquid output, e.g. <tr {{ ... }}>
    .replace(/^[^<]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
