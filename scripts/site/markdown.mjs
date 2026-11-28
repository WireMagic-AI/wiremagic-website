/**
 * @file markdown — Render the Markdown subset used by blog, gallery and docs pages.
 * @module website/scripts/site
 *
 * The site is built without dependencies, so this is a small renderer for the subset its content
 * uses: front matter, headings, paragraphs, lists (two levels), fenced code, block quotes, tables,
 * rules, images, links, emphasis, strong and inline code. Raw HTML in the source is escaped, never
 * passed through. Anything outside the subset stays visible as text instead of being guessed at.
 */

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

/** Only these link targets are written into pages: site paths, fragments, https and mail links. */
function safeUrl(url) {
  const value = url.trim();
  return /^(https:\/\/|mailto:|\/|#|\.\.?\/)/i.test(value) ? value : null;
}

/** A stable fragment id for a heading: lower case, words joined by hyphens. */
export function slugify(text) {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{Letter}\p{Number}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
}

/** Split `key: value` front matter between `---` lines from the body. Values stay strings. */
export function parseFrontMatter(source) {
  const text = source.replace(/\r\n?/g, '\n');
  if (!text.startsWith('---\n')) return { data: {}, body: text };
  const end = text.indexOf('\n---\n', 4);
  if (end < 0) throw new Error('Front matter is not closed with ---');
  const data = {};
  for (const line of text.slice(4, end).split('\n')) {
    if (!line.trim()) continue;
    const match = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (!match) throw new Error(`Front matter line is not "key: value": ${line}`);
    if (match[1] in data) throw new Error(`Front matter repeats "${match[1]}"`);
    data[match[1]] = match[2].replace(/^(["'])(.*)\1$/, '$2');
  }
  return { data, body: text.slice(end + 5) };
}

/** Inline markup. Code spans are taken out first so nothing inside them is interpreted. */
export function renderInline(text) {
  const codes = [];
  let out = text.replace(/`([^`]+)`/g, (_, code) => {
    codes.push(`<code>${escapeHtml(code)}</code>`);
    return `\u0000${codes.length - 1}\u0000`;
  });
  out = escapeHtml(out);
  out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (whole, alt, url) => {
    const safe = safeUrl(url.replace(/&amp;/g, '&'));
    return safe ? `<img src="${escapeHtml(safe)}" alt="${alt}" loading="lazy" decoding="async" />` : whole;
  });
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (whole, label, url) => {
    const safe = safeUrl(url.replace(/&amp;/g, '&'));
    if (!safe) return whole;
    const external = /^https:\/\//i.test(safe) && !/^https:\/\/wiremagic\.ai(\/|$)/i.test(safe);
    return `<a href="${escapeHtml(safe)}"${external ? ' rel="noopener"' : ''}>${label}</a>`;
  });
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(^|[^*\w])\*([^*\s][^*]*)\*(?!\w)/g, '$1<em>$2</em>');
  return out.replace(/\u0000(\d+)\u0000/g, (_, index) => codes[Number(index)]);
}

const isRule = (line) => /^(-{3,}|\*{3,})\s*$/.test(line);
const listItem = (line) => /^(\s*)([-*]|\d+\.)\s+(.*)$/.exec(line);
const tableCells = (line) =>
  line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, '|'));

function renderList(lines, start, indent) {
  const first = listItem(lines[start]);
  const ordered = /\d/.test(first[2]);
  const items = [];
  let index = start;
  while (index < lines.length) {
    const match = listItem(lines[index]);
    if (!match || match[1].length < indent) break;
    if (match[1].length > indent) {
      // a deeper list belongs to the item before it
      const nested = renderList(lines, index, match[1].length);
      items[items.length - 1] += nested.html;
      index = nested.next;
      continue;
    }
    if (/\d/.test(match[2]) !== ordered) break;
    let text = match[3];
    index += 1;
    // continuation lines of the same item: indented, not a new item, not blank
    while (index < lines.length && lines[index].trim() && !listItem(lines[index]) && /^\s+/.test(lines[index])) {
      text += ` ${lines[index].trim()}`;
      index += 1;
    }
    items.push(renderInline(text));
  }
  const tag = ordered ? 'ol' : 'ul';
  return { html: `<${tag}>${items.map((item) => `<li>${item}</li>`).join('')}</${tag}>`, next: index };
}

/**
 * Render a Markdown body to HTML. Returns the HTML and the headings found (level, text, id), so
 * a page can build a table of contents. Duplicate heading ids get a numeric suffix.
 */
export function renderMarkdown(source) {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const html = [];
  const headings = [];
  const usedIds = new Map();
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) {
      index += 1;
      continue;
    }
    const fence = /^```([\w-]*)\s*$/.exec(line);
    if (fence) {
      const code = [];
      index += 1;
      while (index < lines.length && !/^```\s*$/.test(lines[index])) code.push(lines[index++]);
      if (index >= lines.length) throw new Error('A code block is not closed with ```');
      index += 1;
      const language = fence[1] ? ` class="language-${escapeHtml(fence[1])}"` : '';
      html.push(`<pre><code${language}>${escapeHtml(code.join('\n'))}</code></pre>`);
      continue;
    }
    const heading = /^(#{1,4})\s+(.+?)\s*#*$/.exec(line);
    if (heading) {
      const text = heading[2];
      const base = slugify(text.replace(/[`*]/g, '')) || 'section';
      const seen = usedIds.get(base) ?? 0;
      usedIds.set(base, seen + 1);
      const id = seen ? `${base}-${seen + 1}` : base;
      headings.push({ level: heading[1].length, text: text.replace(/[`*]/g, ''), id });
      html.push(`<h${heading[1].length} id="${id}">${renderInline(text)}</h${heading[1].length}>`);
      index += 1;
      continue;
    }
    if (isRule(line)) {
      html.push('<hr />');
      index += 1;
      continue;
    }
    if (/^>\s?/.test(line)) {
      const quote = [];
      while (index < lines.length && /^>\s?/.test(lines[index])) quote.push(lines[index++].replace(/^>\s?/, ''));
      html.push(`<blockquote>${renderMarkdown(quote.join('\n')).html}</blockquote>`);
      continue;
    }
    if (listItem(line)) {
      const list = renderList(lines, index, listItem(line)[1].length);
      html.push(list.html);
      index = list.next;
      continue;
    }
    if (line.includes('|') && index + 1 < lines.length && /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(lines[index + 1])) {
      const head = tableCells(line);
      const aligns = tableCells(lines[index + 1]).map((cell) =>
        cell.startsWith(':') && cell.endsWith(':') ? 'center' : cell.endsWith(':') ? 'right' : '');
      index += 2;
      const rows = [];
      while (index < lines.length && lines[index].includes('|') && lines[index].trim()) rows.push(tableCells(lines[index++]));
      const cell = (tag, value, column) =>
        `<${tag}${aligns[column] ? ` style="text-align:${aligns[column]}"` : ''}>${renderInline(value ?? '')}</${tag}>`;
      html.push(
        `<div class="table-scroll"><table><thead><tr>${head.map((value, column) => cell('th', value, column)).join('')}</tr></thead>` +
          `<tbody>${rows.map((row) => `<tr>${head.map((_, column) => cell('td', row[column], column)).join('')}</tr>`).join('')}</tbody></table></div>`
      );
      continue;
    }
    const paragraph = [];
    while (
      index < lines.length && lines[index].trim() && !/^```/.test(lines[index]) && !/^#{1,4}\s/.test(lines[index]) &&
      !/^>\s?/.test(lines[index]) && !listItem(lines[index]) && !isRule(lines[index])
    ) paragraph.push(lines[index++].trim());
    // a paragraph that is only an image becomes a figure, with the alt text as its caption
    const figure = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(paragraph.join(' '));
    if (figure && safeUrl(figure[2])) {
      html.push(`<figure>${renderInline(paragraph.join(' '))}${figure[1] ? `<figcaption>${escapeHtml(figure[1])}</figcaption>` : ''}</figure>`);
    } else html.push(`<p>${renderInline(paragraph.join(' '))}</p>`);
  }
  return { html: html.join('\n'), headings };
}
