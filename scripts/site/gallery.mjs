#!/usr/bin/env node
/**
 * @file gallery — Generate the gallery index and one page per piece from content/gallery.
 * @module website/scripts/site
 *
 * A piece is a folder `content/gallery/<slug>/` with `page.md` (front matter and the write-up) and
 * `evidence.json` (written by the evidence check that ran before the drawing was accepted). Its
 * public files live in `gallery/<slug>/`: `diagram.png`, `poster.jpg`, `replay.mp4` and
 * `<slug>-architecture.wiremagic`. The pages, and the gallery's block of analytics surfaces, are
 * written from those; nothing about a piece is typed twice.
 *
 *   node scripts/site/gallery.mjs           # write the pages
 *   node scripts/site/gallery.mjs --check   # exit 1 if they are out of date
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseFrontMatter, renderMarkdown } from './markdown.mjs';
import { ROOT, SITE, crumbs, downloadCta, escapeHtml as e, longDate, pageBottom, pageTop, plural, withSurfaces, writeOutputs } from './page.mjs';

/** Read every piece, in the order its front matter asks for. Throws on anything missing. */
export function readPieces(root = ROOT) {
  const base = join(root, 'content/gallery');
  const pieces = readdirSync(base, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const slug = entry.name;
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) throw new Error(`Gallery folder name is not a slug: ${slug}`);
      const { data, body } = parseFrontMatter(readFileSync(join(base, slug, 'page.md'), 'utf8'));
      for (const key of ['title', 'project', 'order', 'drawn', 'summary', 'description']) {
        if (!data[key]) throw new Error(`content/gallery/${slug}/page.md has no "${key}"`);
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(data.drawn)) throw new Error(`${slug}: "drawn" must be YYYY-MM-DD`);
      const evidence = JSON.parse(readFileSync(join(base, slug, 'evidence.json'), 'utf8'));
      const files = {
        diagram: 'diagram.png',
        poster: 'poster.jpg',
        replay: 'replay.mp4',
        source: `${slug}-architecture.wiremagic`
      };
      for (const file of Object.values(files)) {
        if (!existsSync(join(root, 'gallery', slug, file))) throw new Error(`gallery/${slug}/${file} is missing`);
      }
      const proofs = [...evidence.nodes, ...evidence.edges].reduce((sum, item) => sum + item.evidence.length, 0);
      if (!/^[0-9a-f]{40}$/.test(evidence.repo.commit)) throw new Error(`${slug}: evidence has no full commit`);
      for (const item of [...evidence.nodes, ...evidence.edges]) {
        for (const proof of item.evidence) {
          const expected = `${evidence.repo.url}/blob/${evidence.repo.commit}/${proof.file}#L${proof.line}`;
          if (proof.url !== expected) throw new Error(`${slug}: a proof does not point at the pinned commit: ${proof.url}`);
        }
      }
      return { slug, data, order: Number(data.order), body: renderMarkdown(body), evidence, files, proofs };
    })
    .sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug));
  if (!pieces.length) throw new Error('content/gallery has no pieces');
  return pieces;
}

const counts = (piece) =>
  `${piece.evidence.nodes.length} ${piece.evidence.nodes.length === 1 ? 'box' : 'boxes'}, ` +
  `${plural(piece.evidence.edges.length, 'arrow')}, ${plural(piece.proofs, 'source line')}`;

function proofList(items) {
  return `<ul class="proofs">${items
    .map(
      (proof) =>
        `<li><a href="${e(proof.url)}" rel="noopener">${e(proof.file)}:${proof.line}</a>${proof.note ? `<span>${e(proof.note)}</span>` : ''}<code>${e(proof.code)}</code></li>`
    )
    .join('')}</ul>`;
}

export function renderPiece(piece, pieces) {
  const path = `gallery/${piece.slug}`;
  const url = `${SITE}/${path}/`;
  const { repo } = piece.evidence;
  const short = repo.commit.slice(0, 7);
  const position = pieces.indexOf(piece);
  const next = pieces[(position + 1) % pieces.length];
  const previous = pieces[(position - 1 + pieces.length) % pieces.length];
  const graph = [
    crumbs([['Home', `${SITE}/`], ['Gallery', `${SITE}/gallery/`], [piece.data.project, url]]),
    {
      '@type': 'CreativeWork',
      '@id': `${url}#diagram`,
      name: piece.data.title,
      description: piece.data.description,
      url,
      image: `${url}diagram.png`,
      dateCreated: piece.data.drawn,
      isBasedOn: `${repo.url}/tree/${repo.commit}`,
      creator: { '@type': 'Organization', name: 'WireMagic', url: `${SITE}/` },
      video: {
        '@type': 'VideoObject',
        name: `${piece.data.title}: the page being drawn`,
        description: piece.data.summary,
        thumbnailUrl: `${url}poster.jpg`,
        contentUrl: `${url}replay.mp4`,
        uploadDate: `${piece.data.drawn}T00:00:00Z`
      }
    }
  ];
  const rows = piece.evidence.edges
    .map(
      (edge) =>
        `<tr><th scope="row">${e(edge.title)}${edge.label ? `<span class="arrow-label">${e(edge.label)}</span>` : ''}</th><td>${proofList(edge.evidence)}</td></tr>`
    )
    .join('\n              ');
  const boxes = piece.evidence.nodes
    .map(
      (node) =>
        `<tr><th scope="row">${e(node.name)}</th><td>${node.evidence.length ? proofList(node.evidence) : `<p class="outside">${e(node.outside ?? '')}</p>`}</td></tr>`
    )
    .join('\n              ');
  return `${pageTop({
    title: `${piece.data.title} · WireMagic gallery`,
    description: piece.data.description,
    path,
    image: { url: `${url}poster.jpg`, width: 1920, height: 1080 },
    styles: ['gallery'],
    graph
  })}
    <main id="main">
      <article class="piece">
        <header class="piece-head">
          <nav class="piece-crumbs" aria-label="Breadcrumb"><a href="../">Gallery</a><span aria-hidden="true">/</span><span>${e(piece.data.project)}</span></nav>
          <h1>${e(piece.data.title)}</h1>
          <p class="piece-lead">${e(piece.data.summary)}</p>
          <dl class="piece-facts">
            <div><dt>Source</dt><dd><a href="${e(repo.url)}/tree/${repo.commit}" rel="noopener">${e(repo.name)} @ ${short}</a></dd></div>
            <div><dt>Checked</dt><dd><a href="#evidence">${counts(piece)}</a></dd></div>
            <div><dt>Drawn</dt><dd><time datetime="${piece.data.drawn}">${longDate(piece.data.drawn)}</time>, by an AI agent</dd></div>
          </dl>
        </header>

        <section class="piece-stage" aria-label="The diagram">
          <figure class="piece-media">
            <video controls muted playsinline preload="none" poster="./${piece.files.poster}" width="1920" height="1080">
              <source src="./${piece.files.replay}" type="video/mp4" />
            </video>
            <figcaption>Press play to watch the page being drawn. The video has no sound.</figcaption>
          </figure>
          <div class="piece-actions">
            <a class="button button-primary" href="./${piece.files.source}" download>Download the WireMagic file</a>
            <a class="button button-secondary" href="./${piece.files.diagram}">Open the full image</a>
          </div>
        </section>

        <section class="piece-body">
          <h2>What it shows</h2>
          ${piece.body.html.replace(/\n/g, '\n          ')}
        </section>

        <section class="piece-evidence" id="evidence">
          <h2>Where every box and arrow comes from</h2>
          <p>
            Before this drawing was accepted, a script looked up each box and each arrow in
            <a href="${e(repo.url)}/tree/${repo.commit}" rel="noopener">${e(repo.name)} at commit ${short}</a>
            (${longDate(repo.commitDate)}) and failed if one was missing. These are the lines it found.
          </p>
          <div class="table-scroll">
            <table class="evidence">
              <caption>Arrows</caption>
              <thead><tr><th scope="col">From, to</th><th scope="col">Proof in the source</th></tr></thead>
              <tbody>
              ${rows}
              </tbody>
            </table>
          </div>
          <div class="table-scroll">
            <table class="evidence">
              <caption>Boxes</caption>
              <thead><tr><th scope="col">Box</th><th scope="col">Proof in the source</th></tr></thead>
              <tbody>
              ${boxes}
              </tbody>
            </table>
          </div>
        </section>

        <section class="piece-made">
          <h2>How it was made</h2>
          <p>
            An AI agent read the project's source at the commit above and drew this page on a WireMagic canvas
            through Agent Bridge, the same tools any agent gets when you connect it to the app. The result is an
            ordinary WireMagic file: download it, open it, and move things around.
          </p>
          <p>
            You can have your own agent do this for a codebase you know.
            <a href="../../help/agent-bridge/">Connect it</a>, then ask it to draw the architecture of the repository.
          </p>
          <div class="hero-actions">${downloadCta(path)}</div>
        </section>

        <nav class="piece-more" aria-label="More from the gallery">
          <a href="../${previous.slug}/"><span>Previous</span>${e(previous.data.title)}</a>
          <a href="../${next.slug}/"><span>Next</span>${e(next.data.title)}</a>
        </nav>
      </article>
    </main>

${pageBottom(path)}`;
}

export function renderIndex(pieces) {
  const url = `${SITE}/gallery/`;
  const title = 'Gallery: real codebases, drawn by an AI agent · WireMagic';
  const description =
    'Architecture diagrams of well-known open-source projects, drawn by an AI agent on a WireMagic canvas. Every arrow is a call checked against the source at a pinned commit.';
  const graph = [
    crumbs([['Home', `${SITE}/`], ['Gallery', url]]),
    {
      '@type': 'CollectionPage',
      '@id': `${url}#collection`,
      name: 'WireMagic gallery',
      description,
      url,
      hasPart: pieces.map((piece) => ({ '@type': 'CreativeWork', name: piece.data.title, url: `${url}${piece.slug}/` }))
    }
  ];
  const cards = pieces
    .map(
      (piece) => `<li>
            <a class="piece-card" href="./${piece.slug}/">
              <img src="./${piece.slug}/${piece.files.poster}" alt="" width="1920" height="1080" loading="lazy" decoding="async" />
              <span class="piece-card-project">${e(piece.data.project)}</span>
              <strong>${e(piece.data.title)}</strong>
              <span class="piece-card-summary">${e(piece.data.summary)}</span>
              <span class="piece-card-counts">${counts(piece)} · ${e(piece.evidence.repo.name)} @ ${piece.evidence.repo.commit.slice(0, 7)}</span>
            </a>
          </li>`
    )
    .join('\n          ');
  return `${pageTop({
    title,
    description,
    path: 'gallery',
    image: { url: `${url}${pieces[0].slug}/${pieces[0].files.poster}`, width: 1920, height: 1080 },
    styles: ['gallery'],
    graph
  })}
    <main id="main">
      <section class="page-hero">
        <div class="page-hero-inner">
          <p class="section-label">Gallery</p>
          <h1>Real codebases, drawn by an AI agent</h1>
          <p>
            Each picture here was drawn on a WireMagic canvas by an agent that read the source first. Every box is
            real code and every arrow is a call, checked against a pinned commit. Open one to watch it being drawn
            and to see the lines behind it.
          </p>
        </div>
      </section>

      <section class="section">
        <ul class="piece-grid">
          ${cards}
        </ul>
      </section>

      <section class="section">
        <div class="content prose">
          <section>
            <h2>How these are made</h2>
            <p>
              An agent reads a project at one commit and drafts the picture: which parts exist and what calls what.
              A script then looks up every box and every arrow in that commit. If one cannot be found the drawing is
              rejected, so a wrong arrow is caught before anyone sees it. What passes is drawn through
              <a href="../help/agent-bridge/">Agent Bridge</a> as an ordinary WireMagic file that you can download and edit.
            </p>
            <p>
              Found a mistake in one? Write to <a href="mailto:support@wiremagic.ai?subject=WireMagic%20gallery">support@wiremagic.ai</a>.
            </p>
          </section>
        </div>
      </section>
    </main>

${pageBottom('gallery')}`;
}

/** The analytics surfaces of the gallery pages, as lines for the table in assets/analytics.js. */
export function surfaceLines(pieces) {
  return [
    '    "/gallery/": "gallery",',
    ...pieces
      .map((piece) => piece.slug)
      .sort()
      .map((slug) => `    "/gallery/${slug}/": "gallery_${slug.replace(/-/g, '_')}",`)
  ];
}

/** The gallery's public files, for the reviewed inventory of what may be published. */
export function publicPaths(root = ROOT) {
  return [
    'gallery/index.html',
    ...readPieces(root).flatMap((piece) =>
      ['index.html', ...Object.values(piece.files)].map((file) => `gallery/${piece.slug}/${file}`)
    )
  ];
}

export function outputs(root = ROOT) {
  const pieces = readPieces(root);
  const files = new Map([['gallery/index.html', renderIndex(pieces)]]);
  for (const piece of pieces) files.set(`gallery/${piece.slug}/index.html`, renderPiece(piece, pieces));
  const analyticsPath = 'assets/analytics.js';
  files.set(analyticsPath, withSurfaces(readFileSync(join(root, analyticsPath), 'utf8'), 'gallery', surfaceLines(pieces)));
  return { pieces, files };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  const { pieces, files } = outputs();
  const stale = writeOutputs(files, check);
  if (check && stale.length) {
    console.error(`Gallery output is stale. Run npm run gallery:\n${stale.join('\n')}`);
    process.exitCode = 1;
  } else {
    console.log(check ? `Gallery pages are up to date (${pieces.length} pieces).` : `Wrote ${stale.length} gallery file(s) for ${pieces.length} pieces.`);
  }
}
