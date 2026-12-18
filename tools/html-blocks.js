/* tools/html-blocks.js — split an HTML fragment into its top-level nodes (elements, comments,
   text), tracking nesting so a set page's preserved content can be regrouped without a DOM.
   Good enough for the site's own generated/hand-edited markup: void elements, comments and
   <script>/<style> bodies are handled; attributes may contain ">" only inside quotes. */
'use strict';
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const TAG = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;
function blocks(html) {
  const out = [];
  let depth = 0, start = -1, top = null, i = 0, m;
  TAG.lastIndex = 0;
  const pushText = (a, b) => { const t = html.slice(a, b); if (t.trim()) out.push({ type: 'text', html: t }); };
  while ((m = TAG.exec(html))) {
    const [all, close, nameRaw, attrs, selfClose] = m;
    if (all.startsWith('<!--')) {
      if (depth === 0) { pushText(i, m.index); out.push({ type: 'comment', html: all }); i = m.index + all.length; }
      continue;
    }
    const name = nameRaw.toLowerCase();
    if (!close) {
      if (depth === 0) { pushText(i, m.index); start = m.index; top = { name, attrs }; }
      if (name === 'script' || name === 'style') {           /* skip the body */
        const end = html.toLowerCase().indexOf('</' + name, TAG.lastIndex);
        if (end < 0) throw new Error('unclosed <' + name + '>');
        const gt = html.indexOf('>', end);
        TAG.lastIndex = gt + 1;
        if (depth === 0) { out.push(node(html, start, TAG.lastIndex, top)); i = TAG.lastIndex; }
        continue;
      }
      if (VOID.has(name) || selfClose) {
        if (depth === 0) { out.push(node(html, start, TAG.lastIndex, top)); i = TAG.lastIndex; }
        continue;
      }
      depth++;
    } else {
      depth--;
      if (depth < 0) throw new Error('stray </' + name + '> at ' + m.index);
      if (depth === 0) { out.push(node(html, start, TAG.lastIndex, top)); i = TAG.lastIndex; }
    }
  }
  if (depth !== 0) throw new Error('unbalanced markup (depth ' + depth + ')');
  pushText(i, html.length);
  return out;
}
function node(html, a, b, top) {
  const cls = (top.attrs.match(/\sclass="([^"]*)"/) || [, ''])[1];
  const h = html.slice(a, b);
  const h2 = (h.match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/) || [, ''])[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  return { type: 'el', tag: top.name, cls, html: h, h2, attrs: top.attrs };
}
module.exports = { blocks };
