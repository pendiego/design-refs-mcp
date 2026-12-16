import { writeCatalog } from '../src/catalog.mjs';
const c = await writeCatalog();
console.log(`catalog.json: ${c.sources.length} sources`);
