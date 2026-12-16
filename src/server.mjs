#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { writeFile } from 'node:fs/promises';
import { loadCatalog, writeCatalog, catalogDiff, SOURCE_URL, p, KIND_LIST } from './catalog.mjs';
import { rank } from './rank.mjs';
import { fetchPage } from './extract.mjs';
import { renderPage } from './render.mjs';

const ok = (o) => ({ content: [{ type: 'text', text: JSON.stringify(o, null, 2) }] });
const fail = (m) => ({ isError: true, content: [{ type: 'text', text: String(m) }] });
const guard = (fn) => async (a) => { try { return await fn(a); } catch (e) { return fail(e?.cause?.message ?? e?.message ?? e); } };

const kind = z.enum(KIND_LIST);
const server = new McpServer({ name: 'design-refs', version: '0.1.0' });

server.registerTool('design_find_sources', {
  description: 'Rank curated design-reference sites for a query (offline, no network). Returns best sources with matched terms; then call design_browse.',
  inputSchema: { query: z.string(), kinds: z.array(kind).optional(),
    access: z.array(z.enum(['open', 'login', 'blocked'])).optional().describe('open = renders in the browser; login = sign-in wall; blocked = bot wall (Cloudflare)'),
    limit: z.number().int().positive().max(50).default(5) },
}, guard(async ({ query, kinds, access, limit }) => ok(rank((await loadCatalog()).sources, query, { kinds, access, limit }))));

server.registerTool('design_list_sources', {
  description: 'Compact list of all curated sources, optionally by kind.',
  inputSchema: { kind: kind.optional() },
}, guard(async ({ kind }) => ok((await loadCatalog()).sources.filter((s) => !kind || s.kind === kind)
  .map((s) => ({ id: s.id, name: s.name, kind: s.kind, access: s.access, hasSearch: !!s.search, description: s.description })))));

const device = z.enum(['desktop', 'mobile']).default('desktop').describe('viewport: desktop 1440x900 or mobile 390x844');
const fast = z.boolean().default(false).describe('plain HTML only: no browser, no screenshots (quick text scan)');

// One JSON block, then each screenshot as an image with a caption naming where it came from.
function reply(r) {
  const { images = [], ...rest } = r;
  const content = [{ type: 'text', text: JSON.stringify({ ...rest, screenshots: images.map((i) => i.meta) }, null, 2) }];
  for (const { data, meta } of images) {
    content.push({ type: 'text', text: `[${meta.kind}] ${[meta.text, meta.selector, meta.href, meta.file].filter(Boolean).join(' | ')}` });
    content.push({ type: 'image', data, mimeType: 'image/jpeg' });
  }
  return { content };
}

function withHint(r, access) {
  const out = { ...r, access };
  if (access === 'login') out.hint = 'Source needs a login: content is likely a sign-in wall; pick another source of the same kind.';
  else if (access === 'blocked' || (r.rendered && [403, 429].includes(r.status)))
    out.hint = 'Source blocks automated browsers: try mcp__firecrawl_scrape on the same URL, or pick another source of the same kind.';
  else if (!r.items.length) out.hint = r.rendered ? 'No links found after rendering (often a single-page tool or demo): look at the screenshot, or use design_fetch with screenshot "full".'
    : 'No items extracted (likely client-rendered): call again without fast.';
  else if (r.status >= 400) out.hint = `HTTP ${r.status}: try another source.`;
  return out;
}

// Browser first; if Chromium fails, fall back to plain HTML so the call still answers.
async function open(url, { fast, maxItems, ...opts }) {
  if (fast) return fetchPage(url, maxItems);
  try { return await renderPage(url, { maxItems, ...opts }); } catch (e) {
    if (/blocked|only http|selector/.test(e.message)) throw e;
    return { ...(await fetchPage(url, maxItems)), renderError: e.message.split('\n')[0] };
  }
}

server.registerTool('design_browse', {
  description: 'Open a catalog source in a real browser (its search page when query is given and the source has a search template, else its home). Returns the gallery items (cards with thumbnails first) and screenshots of the top cards so you can SEE the designs.',
  inputSchema: { source_id: z.string(), query: z.string().optional(), max_items: z.number().int().positive().max(200).default(30),
    shots: z.number().int().min(0).max(8).default(4).describe('screenshots of the first N visual cards (0 = none)'), device, fast },
}, guard(async ({ source_id, query, max_items, shots, device, fast }) => {
  const s = (await loadCatalog()).sources.find((x) => x.id === source_id);
  if (!s) return fail(`unknown source_id "${source_id}"; use design_find_sources`);
  const url = query && s.search ? s.search.replace('{q}', encodeURIComponent(query)) : s.browse ?? s.url;
  const r = withHint(await open(url, { fast, maxItems: max_items, shots, device }), s.access);
  if (query && !s.search) r.note = `${s.name} has no search URL; showing its home page. Filter the items yourself.`;
  return reply(r);
}));

server.registerTool('design_fetch', {
  description: 'Open any http(s) page (a reference site, a component demo, an item found by design_browse) in a real browser and screenshot it. Use selector to capture one element (e.g. "header", "nav", "footer", ".pricing").',
  inputSchema: { url: z.string().url(), max_items: z.number().int().positive().max(200).default(20),
    screenshot: z.enum(['viewport', 'full', 'none']).default('viewport').describe('full = whole page up to 6000px tall'),
    selector: z.string().optional().describe('CSS selector to screenshot instead of the page'),
    shots: z.number().int().min(0).max(8).default(0).describe('also screenshot the first N visual cards on the page'), device, fast },
}, guard(async ({ url, max_items, screenshot, selector, shots, device, fast }) => {
  const r = await open(url, { fast, maxItems: max_items, page: screenshot, selector, shots, device });
  return reply(r.items.length || r.rendered ? r : { ...r, hint: 'No items extracted (likely client-rendered): call again without fast.' });
}));

server.registerTool('design_refresh_catalog', {
  description: 'Re-download recursos.md, rebuild catalog.json, report added/removed sources.',
  inputSchema: {},
}, guard(async () => {
  const res = await fetch(SOURCE_URL, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) return fail(`HTTP ${res.status} fetching ${SOURCE_URL}`);
  const md = await res.text();
  const before = await loadCatalog();
  await writeFile(p('recursos.md'), md);
  const cat = await writeCatalog();
  return ok({ total: cat.sources.length, ...catalogDiff(before, cat) });
}));

// Chromium keeps the event loop alive; leave when the client hangs up.
process.stdin.on('close', () => process.exit(0));
await server.connect(new StdioServerTransport());
