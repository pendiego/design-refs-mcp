import { lookup as dnsLookup } from 'node:dns';
import { lookup as dnsLookupAll } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { Agent, fetch } from 'undici';

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const MAX_BYTES = 2 * 1024 * 1024;
const SOCIAL = /(^|\.)(twitter|x|facebook|instagram|linkedin|youtube|tiktok|threads|discord|github|pinterest|t)\.(com|co|me)$/;

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1); return n ? String.fromCodePoint(n) : m; }
  return ENT[e.toLowerCase()] ?? m;
});
const clean = (s) => decode(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const attr = (tag, name) => decode(tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'))?.slice(1).find((x) => x !== undefined) ?? '');
const abs = (u, base) => { try { return new URL(u, base).href; } catch { return null; } };

function meta(html, key) {
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const k = attr(m[0], 'property') || attr(m[0], 'name');
    if (k.toLowerCase() === key) return attr(m[0], 'content');
  }
  return '';
}

export function extract(html, baseUrl, maxItems = 30) {
  const body = html.replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  const title = clean(body.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '');
  const description = meta(html, 'og:description') || meta(html, 'description');
  const ogImage = abs(meta(html, 'og:image'), baseUrl) ?? '';
  const base = new URL(baseUrl);
  // drop nav/header/footer chrome; image links (cards) come before text links
  const main = body.replace(/<(nav|footer|header)\b[\s\S]*?<\/\1>/gi, '');
  const items = []; const seen = new Set();
  for (const m of main.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const raw = attr(m[1], 'href').trim();
    if (!raw || /^(#|mailto:|tel:|javascript:)/i.test(raw)) continue;
    const href = abs(raw, baseUrl);
    if (!href || !/^https?:/.test(href)) continue;
    const u = new URL(href);
    if (SOCIAL.test(u.hostname.replace(/^www\./, '')) && u.hostname !== base.hostname) continue;
    if (u.href.split('#')[0] === base.href.split('#')[0]) continue;
    const img = m[2].match(/<img\b[^>]*>/i)?.[0];
    const src = img && (attr(img, 'src') || attr(img, 'data-src'));
    const text = clean(m[2]) || (img ? attr(img, 'alt').trim() : '') || attr(m[1], 'aria-label') || attr(m[1], 'title');
    if (!text) continue;
    const key = href.replace(/#.*/, '');
    if (seen.has(key)) continue;
    seen.add(key);
    const item = { text: text.slice(0, 160), href };
    const image = src && abs(src, baseUrl);
    if (image && !image.startsWith('data:')) item.image = image;
    items.push(item);
  }
  items.sort((a, b) => !!b.image - !!a.image);
  items.length = Math.min(items.length, maxItems);
  const textExcerpt = clean(body.replace(/<\/(p|div|li|h\d|section|article)>/gi, '$& ')).slice(0, 3000);
  return { title, description, ogImage, items, textExcerpt };
}

const PRIVATE = new BlockList();
for (const [a, p] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) PRIVATE.addSubnet(a, p, 'ipv4');
for (const [a, p] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) PRIVATE.addSubnet(a, p, 'ipv6');

export function isPrivate(ip) {
  const v4 = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)?.[1];
  if (v4) return PRIVATE.check(v4, 'ipv4');
  return PRIVATE.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4');
}

// every connection resolves through here, so DNS answers (and rebinding) are checked at connect time
const dispatcher = new Agent({ connect: { lookup(host, opts, cb) {
  dnsLookup(host, { ...opts, all: true }, (err, addrs) => {
    if (err) return cb(err);
    const bad = addrs.find((a) => isPrivate(a.address));
    if (bad) return cb(new Error(`blocked private address ${bad.address} for ${host}`));
    opts.all ? cb(null, addrs) : cb(null, addrs[0].address, addrs[0].family);
  });
} } });

export async function assertPublicHost(u) {
  assertPublic(u);
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) return;
  const addrs = await dnsLookupAll(host, { all: true });
  const bad = addrs.find((a) => isPrivate(a.address));
  if (bad) throw new Error(`blocked private address ${bad.address} for ${host}`);
}

export function assertPublic(u) {
  if (!/^https?:$/.test(u.protocol)) throw new Error(`only http(s) URLs: ${u.href}`);
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || (isIP(host) && isPrivate(host)))
    throw new Error(`blocked private address: ${u.href}`);
}

// Fetch through the SSRF gate, following at most 5 redirects, reading at most maxBytes.
export async function fetchBytes(url, maxBytes = MAX_BYTES, accept = 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8', timeoutMs = 15000) {
  let u = new URL(url), res;
  for (let hop = 0; ; hop++) {
    assertPublic(u);
    res = await fetch(u, {
      dispatcher, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs),
      headers: { 'User-Agent': UA, Accept: accept, 'Accept-Language': 'en,pt-BR;q=0.8' },
    });
    const loc = res.status >= 300 && res.status < 400 && res.headers.get('location');
    if (!loc) break;
    if (hop >= 5) throw new Error('too many redirects');
    await res.body?.cancel();
    u = new URL(loc, u);
  }
  const chunks = []; let n = 0;
  for await (const c of res.body ?? []) { chunks.push(c); n += c.length; if (n >= maxBytes) break; }
  return { url: u.href, status: res.status, body: Buffer.concat(chunks).subarray(0, maxBytes), truncated: n >= maxBytes };
}

export async function fetchPage(url, maxItems = 30) {
  const r = await fetchBytes(url);
  return { url: r.url, status: r.status, ...extract(r.body.toString('utf8'), r.url, maxItems) };
}
