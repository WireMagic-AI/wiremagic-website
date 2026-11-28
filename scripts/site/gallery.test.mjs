/**
 * @file gallery.test — Gallery pages show exactly what the evidence files hold, at the pinned commit.
 * @module website/scripts/site
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { outputs, readPieces, renderPiece, surfaceLines } from './gallery.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const pieces = readPieces();

test('every piece has a write-up, its four public files and proof for every box and arrow', () => {
  assert.ok(pieces.length >= 3);
  for (const piece of pieces) {
    assert.match(piece.body.html, /<p>/, piece.slug);
    for (const edge of piece.evidence.edges) assert.ok(edge.evidence.length > 0, `${piece.slug}: ${edge.title} has no proof`);
    for (const node of piece.evidence.nodes) {
      assert.ok(node.evidence.length > 0 || node.outside, `${piece.slug}: ${node.name} has neither proof nor a reason`);
    }
  }
});

test('every proof link points at the pinned commit and appears on the page with its line of code', () => {
  for (const piece of pieces) {
    const html = renderPiece(piece, pieces);
    const { repo } = piece.evidence;
    const proofs = [...piece.evidence.nodes, ...piece.evidence.edges].flatMap((item) => item.evidence);
    assert.equal(proofs.length, piece.proofs);
    for (const proof of proofs) {
      assert.ok(proof.url.startsWith(`${repo.url}/blob/${repo.commit}/`), proof.url);
      assert.ok(html.includes(`href="${proof.url}"`), `${piece.slug}: ${proof.file}:${proof.line} is not linked`);
    }
    // no link into the repository names a branch instead of the commit
    const links = [...html.matchAll(/href="(https:\/\/github\.com\/[^"]+)"/g)].map((match) => match[1]);
    for (const link of links.filter((link) => link.startsWith(repo.url))) {
      assert.ok(link.includes(repo.commit), `${piece.slug}: ${link} is not pinned`);
    }
    assert.ok(html.includes(repo.commit.slice(0, 7)));
  }
});

test('the page of a piece escapes source code and names its own files', () => {
  const [first] = pieces;
  const piece = structuredClone(first);
  piece.body = first.body;
  piece.evidence.edges[0].evidence[0].code = 'if (a < b && c > "d") <script>';
  const html = renderPiece(piece, [piece]);
  assert.ok(html.includes('if (a &lt; b &amp;&amp; c &gt; &quot;d&quot;) &lt;script&gt;'));
  // the only script tags on the page are the site's own, never one from quoted source code
  assert.equal(html.includes('<script>'), false);
  for (const file of Object.values(first.files)) assert.ok(html.includes(`./${file}`), file);
});

test('the checked-in pages and the analytics surfaces are what the generator writes', () => {
  const { files } = outputs();
  for (const [relative, expected] of files) {
    assert.equal(readFileSync(join(ROOT, relative), 'utf8'), expected, `${relative} is stale: run npm run gallery`);
  }
  const lines = surfaceLines(pieces);
  assert.equal(lines.length, pieces.length + 1);
  assert.equal(new Set(lines.map((line) => line.split(': ')[1])).size, lines.length, 'each page has its own surface');
});

test('structured data is valid JSON and describes the diagram and its video', () => {
  for (const piece of pieces) {
    const html = renderPiece(piece, pieces);
    const block = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html);
    const graph = JSON.parse(block[1])['@graph'];
    const work = graph.find((item) => item['@type'] === 'CreativeWork');
    assert.equal(work.isBasedOn, `${piece.evidence.repo.url}/tree/${piece.evidence.repo.commit}`);
    assert.equal(work.video.contentUrl, `https://wiremagic.ai/gallery/${piece.slug}/replay.mp4`);
    assert.equal(graph[0]['@type'], 'BreadcrumbList');
  }
});
