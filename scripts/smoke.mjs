import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { fileURLToPath } from 'node:url';

const c = new Client({ name: 'smoke', version: '0' });
await c.connect(new StdioClientTransport({ command: 'node', args: [fileURLToPath(new URL('../src/server.mjs', import.meta.url))] }));
const show = (t, r) => console.log(`\n## ${t}\n` + r.content[0].text.slice(0, 1200) +
  `\n(${r.content.filter((c) => c.type === 'image').length} images${r.isError ? ', isError' : ''})`);
console.log('tools:', (await c.listTools()).tools.map((t) => t.name).join(', '));
show('find navbar', await c.callTool({ name: 'design_find_sources', arguments: { query: 'navbar menu' } }));
show('find serif', await c.callTool({ name: 'design_find_sources', arguments: { query: 'tipografia serifada', limit: 3 } }));
show('browse navbar-gallery', await c.callTool({ name: 'design_browse', arguments: { source_id: 'navbar-gallery', max_items: 3, shots: 2 } }));
show('fetch stripe header', await c.callTool({ name: 'design_fetch', arguments: { url: 'https://stripe.com', selector: 'header', max_items: 2 } }));
show('fetch private', await c.callTool({ name: 'design_fetch', arguments: { url: 'http://127.0.0.1/' } }));
show('browse unknown', await c.callTool({ name: 'design_browse', arguments: { source_id: 'nope' } }));
await c.close();
