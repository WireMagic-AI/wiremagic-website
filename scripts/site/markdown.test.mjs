/**
 * @file markdown.test — The Markdown subset renders as content pages rely on it, and stays safe.
 * @module website/scripts/site
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseFrontMatter, renderInline, renderMarkdown, slugify } from './markdown.mjs';

test('front matter is split from the body and repeated or malformed keys are refused', () => {
  const { data, body } = parseFrontMatter('---\ntitle: "How a query runs"\ndate: 2026-12-01\n---\n# Hello\n');
  assert.deepEqual(data, { title: 'How a query runs', date: '2026-12-01' });
  assert.equal(body, '# Hello\n');
  assert.deepEqual(parseFrontMatter('No front matter\n'), { data: {}, body: 'No front matter\n' });
  assert.throws(() => parseFrontMatter('---\ntitle: a\n'), /not closed/);
  assert.throws(() => parseFrontMatter('---\ntitle: a\ntitle: b\n---\n'), /repeats/);
  assert.throws(() => parseFrontMatter('---\nnot a pair\n---\n'), /key: value/);
});

test('headings get stable ids, duplicates are numbered, and the outline is returned', () => {
  const { html, headings } = renderMarkdown('# Life of a query\n\n## Setup\n\ntext\n\n## Setup\n\n### `prepare` step\n');
  assert.match(html, /<h1 id="life-of-a-query">Life of a query<\/h1>/);
  assert.match(html, /<h2 id="setup">Setup<\/h2>[\s\S]*<h2 id="setup-2">Setup<\/h2>/);
  assert.match(html, /<h3 id="prepare-step"><code>prepare<\/code> step<\/h3>/);
  assert.deepEqual(headings.map((heading) => [heading.level, heading.id]), [
    [1, 'life-of-a-query'], [2, 'setup'], [2, 'setup-2'], [3, 'prepare-step']
  ]);
  assert.equal(slugify('  一张画布, You & Your Agent!  '), '一张画布-you-your-agent');
});

test('paragraphs join their lines and inline markup is rendered', () => {
  const { html } = renderMarkdown('First line\nsecond line with **strong**, *emphasis* and `code <b>`.\n\nNext.');
  assert.equal(
    html,
    '<p>First line second line with <strong>strong</strong>, <em>emphasis</em> and <code>code &lt;b&gt;</code>.</p>\n<p>Next.</p>'
  );
  // an asterisk inside a word or a lone one is left alone
  assert.equal(renderInline('2*3*4 and a * b'), '2*3*4 and a * b');
});

test('raw HTML in the source is shown as text, never passed through', () => {
  const { html } = renderMarkdown('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>');
  assert.equal(html.includes('<script>'), false);
  assert.equal(html.includes('<img'), false);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});

test('links keep only site paths, fragments, https and mail targets', () => {
  assert.equal(renderInline('[docs](/docs/)'), '<a href="/docs/">docs</a>');
  assert.equal(renderInline('[up](../gallery/)'), '<a href="../gallery/">up</a>');
  assert.equal(
    renderInline('[source](https://github.com/sqlite/sqlite/blob/abc/src/vdbe.c#L903)'),
    '<a href="https://github.com/sqlite/sqlite/blob/abc/src/vdbe.c#L903" rel="noopener">source</a>'
  );
  assert.equal(renderInline('[home](https://wiremagic.ai/pricing/)'), '<a href="https://wiremagic.ai/pricing/">home</a>');
  // a script or plain http target is not turned into a link
  assert.equal(renderInline('[x](javascript:alert(1))'), '[x](javascript:alert(1))');
  assert.equal(renderInline('[x](http://example.com)'), '[x](http://example.com)');
  assert.equal(renderInline('[a&b](/q?x=1&y=2)'), '<a href="/q?x=1&amp;y=2">a&amp;b</a>');
});

test('an image alone in a paragraph becomes a figure with its alt text as the caption', () => {
  const { html } = renderMarkdown('![The finished diagram](/gallery/sqlite/diagram.png)\n\nText with ![icon](/a.png) inside.');
  assert.match(
    html,
    /^<figure><img src="\/gallery\/sqlite\/diagram\.png" alt="The finished diagram" loading="lazy" decoding="async" \/><figcaption>The finished diagram<\/figcaption><\/figure>/
  );
  assert.match(html, /<p>Text with <img src="\/a\.png" alt="icon" loading="lazy" decoding="async" \/> inside\.<\/p>/);
});

test('lists nest one level, keep continuation lines, and do not mix bullet and numbered items', () => {
  const { html } = renderMarkdown(
    '- one\n  continues here\n- two\n  - nested a\n  - nested b\n- three\n\n1. first\n2. second\n'
  );
  assert.equal(
    html,
    '<ul><li>one continues here</li><li>two<ul><li>nested a</li><li>nested b</li></ul></li><li>three</li></ul>\n' +
      '<ol><li>first</li><li>second</li></ol>'
  );
});

test('fenced code keeps its text exactly and an unclosed fence is an error', () => {
  const { html } = renderMarkdown('```js\nconst a = "<b>" && 1 * 2\n  indented\n```\n');
  assert.equal(html, '<pre><code class="language-js">const a = &quot;&lt;b&gt;&quot; &amp;&amp; 1 * 2\n  indented</code></pre>');
  assert.throws(() => renderMarkdown('```\nnever closed\n'), /not closed/);
});

test('tables render with alignment, escaped pipes and short rows padded', () => {
  const { html } = renderMarkdown('| Arrow | Lines |\n| --- | ---: |\n| A \\| B | 12 |\n| only one |\n');
  assert.equal(
    html,
    '<div class="table-scroll"><table><thead><tr><th>Arrow</th><th style="text-align:right">Lines</th></tr></thead>' +
      '<tbody><tr><td>A | B</td><td style="text-align:right">12</td></tr><tr><td>only one</td><td style="text-align:right"></td></tr></tbody></table></div>'
  );
});

test('block quotes and rules render, and a quote may hold other blocks', () => {
  const { html } = renderMarkdown('> A quoted line\n> - with a list\n\n---\n\nAfter.');
  assert.equal(html, '<blockquote><p>A quoted line</p>\n<ul><li>with a list</li></ul></blockquote>\n<hr />\n<p>After.</p>');
});
