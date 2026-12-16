import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export const SOURCE_URL = 'https://harness.diegoruas.com.br/recursos.md';
export const DATA = new URL('../data/', import.meta.url);
export const p = (f) => fileURLToPath(new URL(f, DATA));

const KINDS = {
  'Componentes e designs': 'component', 'Movimento': 'motion', 'Inspiração': 'inspiration',
  'Diretórios': 'directory', 'Branding': 'branding', 'Tipografia': 'typography',
  'Ferramentas': 'tool', 'IAs e prompts': 'ai', 'Mockups': 'mockup',
  'Imagens e assets': 'asset', 'Guias e checklists': 'guide',
};
export const KIND_LIST = [...new Set(Object.values(KINDS))];

export const slug = (s) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Parse `## Category`, one description line, `- [Name](url): desc` bullets.
export function parseRecursos(md) {
  const out = [];
  let cat = null;
  for (const line of md.split(/\r?\n/)) {
    const h = line.match(/^## (.+?)\s*$/);
    if (h) { cat = { name: h[1], description: '' }; continue; }
    if (!cat) continue;
    const b = line.match(/^- \[([^\]]+)\]\((https?:[^)\s]+)\)(?::\s*(.*))?$/);
    if (b) {
      out.push({ name: b[1], url: b[2], description: b[3] ?? '', category: cat.name,
        categoryDescription: cat.description, kind: KINDS[cat.name] ?? slug(cat.name) });
    } else if (line.trim() && !cat.description && !line.startsWith('-')) {
      cat.description = line.trim();
      for (const s of out) if (s.category === cat.name) s.categoryDescription = cat.description;
    }
  }
  return out;
}

export function buildCatalog(md, overrides = {}, extraMd = '') {
  const seen = new Set();
  const upstream = parseRecursos(md);
  const key = (u) => u.toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
  const known = new Set(upstream.map((s) => key(s.url)));
  const extras = parseRecursos(extraMd).filter((s) => !known.has(key(s.url))).map((s) => ({ ...s, local: true }));
  const sources = [...upstream, ...extras].map((s) => {
    let id = slug(s.name), n = 2;
    while (seen.has(id)) id = `${slug(s.name)}-${n++}`;
    seen.add(id);
    const o = overrides[s.url] ?? {};
    return { id, ...s, tags: o.tags ?? [], search: o.search ?? null, browse: o.browse ?? null, access: o.access ?? 'open' };
  });
  return { source: SOURCE_URL, builtAt: new Date().toISOString(), sources };
}

async function readJson(file, fallback) {
  try { return JSON.parse(await readFile(file, 'utf8')); } catch { return fallback; }
}

// URLs added/removed between two built catalogs (upstream + local extras on both sides).
export function catalogDiff(before, after) {
  const a = new Set(before.sources.map((s) => s.url)), b = new Set(after.sources.map((s) => s.url));
  return { added: [...b].filter((u) => !a.has(u)), removed: [...a].filter((u) => !b.has(u)) };
}

// Rebuild catalog.json from data/recursos.md (upstream) + data/extra.md (local additions, same format) + data/overrides.json.
// Extras whose URL is already upstream are skipped, so refreshing never duplicates them.
export async function writeCatalog() {
  const md = await readFile(p('recursos.md'), 'utf8');
  const extra = await readFile(p('extra.md'), 'utf8').catch(() => '');
  const cat = buildCatalog(md, await readJson(p('overrides.json'), {}), extra);
  await writeFile(p('catalog.json'), JSON.stringify(cat, null, 2) + '\n');
  return cat;
}

export const loadCatalog = () => readJson(p('catalog.json'), { sources: [] });
