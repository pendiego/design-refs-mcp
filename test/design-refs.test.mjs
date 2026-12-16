import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseRecursos, buildCatalog, catalogDiff, p } from '../src/catalog.mjs';
import { rank } from '../src/rank.mjs';
import { extract, fetchPage, isPrivate } from '../src/extract.mjs';
import { renderPage, idleCloser } from '../src/render.mjs';

const md = await readFile(p('recursos.md'), 'utf8');
let overrides = {};
try { overrides = JSON.parse(await readFile(p('overrides.json'), 'utf8')); } catch {}
const catalog = buildCatalog(md, overrides);

test('parses every bullet with category and kind', () => {
  const bullets = md.split('\n').filter((l) => /^- \[[^\]]+\]\(http/.test(l));
  const src = parseRecursos(md);
  assert.equal(src.length, bullets.length);
  const nav = src.find((s) => s.name === 'navbar gallery');
  assert.equal(nav.category, 'Inspiração');
  assert.equal(nav.kind, 'inspiration');
  assert.equal(src.find((s) => s.name === 'shadcn/ui').kind, 'component');
  assert.equal(src.find((s) => s.name === 'shadcn/ui').categoryDescription, 'De onde copio componentes de interface.');
  assert.equal(new Set(catalog.sources.map((s) => s.id)).size, src.length);
});

test('local extra.md adds sources, skips ones already upstream, keeps ids unique', () => {
  const extra = `## Inspiração\n- [Noiced](https://noiced.com/): Curadoria diária de sites.\n- [navbar gallery](https://www.navbar.gallery/): dup\n`;
  const cat = buildCatalog(md, {}, extra);
  const added = cat.sources.filter((s) => s.local);
  assert.deepEqual(added.map((s) => [s.id, s.kind]), [['noiced', 'inspiration']]);
  assert.equal(new Set(cat.sources.map((s) => s.id)).size, cat.sources.length);
});

test('refresh diff ignores local extras: unchanged upstream reports nothing, real upstream change does', async () => {
  const extra = await readFile(p('extra.md'), 'utf8');
  const before = buildCatalog(md, overrides, extra);
  assert.deepEqual(catalogDiff(before, buildCatalog(md, overrides, extra)), { added: [], removed: [] });
  const changed = md.replace(/^- \[navbar gallery\].*$/m, '') + '\n## Inspiração\n- [Novo](https://novo.example/): x\n';
  assert.deepEqual(catalogDiff(before, buildCatalog(changed, overrides, extra)),
    { added: ['https://novo.example/'], removed: [before.sources.find((s) => s.id === 'navbar-gallery').url] });
});

test('ranks navbar gallery first for "navbar"', () => {
  assert.equal(rank(catalog.sources, 'navbar')[0].id, 'navbar-gallery');
});

test('specific terms beat common stack terms', () => {
  assert.equal(rank(catalog.sources, 'navbar minimalista react')[0].id, 'navbar-gallery');
  assert.ok(rank(catalog.sources, 'page transition', { limit: 2 }).some((r) => r.id === 'transitions-dev'));
});

test('ranks Fonts In Use / typography for "tipografia serifada"', () => {
  const top = rank(catalog.sources, 'tipografia serifada', { limit: 3 });
  assert.ok(top.some((r) => r.id === 'fonts-in-use'), JSON.stringify(top));
  assert.ok(top.every((r) => r.kind === 'typography' || r.id === 'fonts-in-use'));
});

test('accent-insensitive match and kind filter', () => {
  const r = rank(catalog.sources, 'inspiracao', { kinds: ['inspiration'] });
  assert.ok(r.length && r.every((x) => x.kind === 'inspiration'));
});

test('extract returns absolute hrefs, images, skips noise', () => {
  const html = `<html><head><title>T &amp; Co</title><meta property="og:image" content="/og.png">
  <meta name="description" content="desc"></head><body>
  <header><a href="/menu">Menu</a></header><nav><a href="/nav">Nav</a></nav>
  <a href="/text">Text only</a>
  <a href="/a/1"><img src="/img/1.png" alt="First"></a>
  <a href="/a/1">dup</a><a href="#top">top</a><a href="mailto:x@y.z">m</a>
  <a href="https://twitter.com/foo">tw</a>
  <a href="https://other.com/x?y=1">Other site</a>
  <script><a href="/s">no</a></script></body></html>`;
  const r = extract(html, 'https://ex.com/gallery');
  assert.equal(r.title, 'T & Co');
  assert.equal(r.description, 'desc');
  assert.equal(r.ogImage, 'https://ex.com/og.png');
  assert.deepEqual(r.items, [
    { text: 'First', href: 'https://ex.com/a/1', image: 'https://ex.com/img/1.png' },
    { text: 'Text only', href: 'https://ex.com/text' },
    { text: 'Other site', href: 'https://other.com/x?y=1' },
  ]);
});

test('fetchPage refuses loopback, private, tailscale and DNS-to-private targets', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '100.101.102.103', '169.254.169.254', '::1', '::ffff:127.0.0.1', 'fd00::1'])
    assert.ok(isPrivate(ip), ip);
  assert.ok(!isPrivate('93.184.216.34'));
  for (const url of ['http://127.0.0.1:8080/', 'http://[::1]/', 'http://[::ffff:7f00:1]/', 'http://2130706433/',
    'http://100.100.100.100/', 'http://localhost/', 'file:///etc/passwd', 'http://localtest.me/'])
    await assert.rejects(fetchPage(url), (e) => /blocked|only http/.test(e.message + e.cause?.message), url);
});

test('browser render refuses private targets before opening a page', async () => {
  for (const url of ['http://127.0.0.1/', 'http://localhost:3000/', 'http://100.100.100.100/', 'file:///etc/passwd'])
    await assert.rejects(renderPage(url), /blocked|only http/, url);
});

test('browser idle close waits for every overlapping render, not the first to finish', async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let closed = 0;
  const life = idleCloser(30, () => { closed++; });
  life.acquire();            // slow call (e.g. downloading a video)
  life.acquire();            // fast call
  life.release();            // fast call ends
  await sleep(60);
  assert.equal(closed, 0, 'closed while the slow call was still running');
  life.release();            // slow call ends
  await sleep(60);
  assert.equal(closed, 1);
  life.acquire(); life.release(); life.acquire();   // reuse within the idle window cancels the pending close
  await sleep(60);
  assert.equal(closed, 1);
});
