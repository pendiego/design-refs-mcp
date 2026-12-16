// Open every catalog source in the browser and report what a designer would get from it.
// usage: node scripts/sweep.mjs [out.json]   (prints problem sources, writes full report)
import { writeFile } from 'node:fs/promises';
import { loadCatalog } from '../src/catalog.mjs';
import { renderPage } from '../src/render.mjs';

const { sources } = await loadCatalog();
const report = [];
let next = 0;
async function worker() {
  while (next < sources.length) {
    const s = sources[next++];
    const t = Date.now();
    try {
      const r = await renderPage(s.url, { maxItems: 60 });
      report.push({ id: s.id, access: s.access, status: r.status, title: r.title.slice(0, 80), url: r.url,
        cards: r.items.filter((i) => i.image).length, items: r.items.length, ms: Date.now() - t });
    } catch (e) {
      report.push({ id: s.id, access: s.access, error: e.message.split('\n')[0], ms: Date.now() - t });
    }
  }
}
await Promise.all(Array.from({ length: 4 }, worker));
report.sort((a, b) => a.id.localeCompare(b.id));
await writeFile(process.argv[2] ?? 'sweep.json', JSON.stringify(report, null, 2) + '\n');
for (const r of report) if (r.error || r.status >= 400 || !r.items) console.log(JSON.stringify(r));
console.log(`${report.length} sources, ${report.filter((r) => r.error || r.status >= 400).length} failing, ${report.filter((r) => r.cards >= 3).length} with 3+ visual cards`);
process.exit(0);
