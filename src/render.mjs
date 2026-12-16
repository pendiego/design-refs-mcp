import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { assertPublicHost, fetchBytes } from './extract.mjs';
import { startGateProxy } from './proxy.mjs';

const run = promisify(execFile);
const MAX_VIDEO_BYTES = 40 * 1024 * 1024;
// the CLI of the playwright-core this package resolved, so it installs the browser revision that version expects
const PLAYWRIGHT_CLI = join(dirname(createRequire(import.meta.url).resolve('playwright-core/package.json')), 'cli.js');

const DEVICES = {
  desktop: { viewport: { width: 1440, height: 900 } },
  mobile: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' },
};
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const MAX_FULL_HEIGHT = 6000;
const IDLE_MS = 30_000;

let browserP = null, proxyP = null;
function getBrowser() {
  proxyP ??= startGateProxy();
  browserP ??= proxyP.then(async ({ port }) => (await import('playwright-core')).chromium.launch({
    executablePath: process.env.DESIGN_REFS_CHROMIUM || undefined,
    args: ['--disable-blink-features=AutomationControlled', `--proxy-server=http://127.0.0.1:${port}`, '--proxy-bypass-list=<-loopback>'],
  })).catch((e) => { browserP = null; throw new Error(`could not start Chromium (${e.message.split('\n')[0]}). Run: node "${PLAYWRIGHT_CLI}" install chromium-headless-shell`); });
  return browserP;
}

// Calls `close` once nothing has been acquired for `ms`; a release while others are still active never arms the timer.
export function idleCloser(ms, close) {
  let active = 0, timer = null;
  return {
    acquire() { active++; clearTimeout(timer); timer = null; },
    release() {
      if (--active > 0) return;
      timer = setTimeout(close, ms);
      timer.unref?.();
    },
  };
}
const lifetime = idleCloser(IDLE_MS, async () => { const b = browserP; browserP = null; (await b?.catch(() => null))?.close(); });

// Runs in the page: scroll through four viewports so lazy images load, waiting only while images in range are still loading.
async function settle() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // images with a source that haven't finished, rendered, between the top of the viewport and `screens` viewports down
  // (hidden lazy images, e.g. in closed menus, never load, so they must not hold the wait)
  const loaded = (screens) => [...document.images].every((i) => {
    const r = i.getBoundingClientRect();
    return i.complete || !(i.currentSrc || i.getAttribute('src')) || r.bottom < 0 || r.top > innerHeight * screens || !i.checkVisibility();
  });
  const until = async (ms, screens = 1) => { for (const end = performance.now() + ms; !loaded(screens) && performance.now() < end;) await sleep(50); };
  await until(800);
  for (let i = 0; i < 4; i++) { scrollBy(0, innerHeight); await sleep(80); await until(400); }
  scrollTo(0, 0);
  await sleep(80);
  await until(1500, 5);
  // late-mounted media (e.g. <video> swapped in after a thumbnail): wait for 300 ms without DOM changes, at most 1.5 s
  let last = performance.now();
  const mo = new MutationObserver(() => { last = performance.now(); });
  mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'srcset', 'poster'] });
  for (const end = performance.now() + 1500; performance.now() - last < 300 && performance.now() < end;) await sleep(50);
  mo.disconnect();
}

export const shotsDir = () => process.env.DESIGN_REFS_SHOTS || join(homedir(), 'design-refs', new Date().toISOString().slice(0, 10));
const fileSlug = (s) => s.toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[^a-z0-9]+/g, '-').slice(0, 60).replace(/-$/, '');

// Runs in the page, read-only: hide cookie/consent overlays visually (never click), collect visual cards (with page rects) and text links.
function collect({ maxItems, minArea }) {
  const consent = /cookie|consent|gdpr|onetrust|cookiebot|didomi|usercentrics|sp_message|qc-cmp|truste|cmp-/i;
  const label = (el) => `${el.id} ${el.getAttribute('class') ?? ''} ${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('title') ?? ''} ${el.getAttribute('src') ?? ''}`;
  let hid = false;
  for (const el of document.querySelectorAll('body *')) {
    const pos = getComputedStyle(el).position;
    if ((pos === 'fixed' || pos === 'sticky' || el.tagName === 'IFRAME') && consent.test(label(el))) { el.style.setProperty('display', 'none', 'important'); hid = true; }
  }
  // consent walls lock scrolling; unlock only when one was hidden
  if (hid) for (const el of [document.documentElement, document.body]) el.style.setProperty('overflow', 'auto', 'important');
  const meta = (k) => document.querySelector(`meta[property="${k}"],meta[name="${k}"]`)?.content ?? '';
  const isMedia = (el) => /^(IMG|VIDEO|CANVAS|PICTURE|IFRAME|svg)$/.test(el.tagName) || getComputedStyle(el).backgroundImage.startsWith('url(');
  const srcOf = (el) => el.currentSrc || el.src || el.querySelector?.('source[src]')?.src || el.poster || getComputedStyle(el).backgroundImage.match(/url\("?([^")]+)/)?.[1] || '';
  const chrome = (el) => el.closest('nav, header, footer, [role=navigation], [role=banner], [role=contentinfo]');
  const cards = [], items = [], texts = [], seen = new Set(), usedMedia = new Set();
  for (const a of document.querySelectorAll('a[href]')) {
    const href = a.href.split('#')[0];
    if (!/^https?:/.test(href) || href === location.href.split('#')[0] || seen.has(href)) continue;
    let boxEl = a, media = null, area = 0;
    const biggest = (root, skipAnchored, minSide = 80) => {
      for (const el of [root, ...root.querySelectorAll('*')]) {
        if (!isMedia(el) || (skipAnchored && el.closest('a[href]'))) continue;
        const r = el.getBoundingClientRect();
        if (r.width >= minSide && r.height >= minSide && r.width * r.height > area) { area = r.width * r.height; media = el; }
      }
    };
    biggest(a, false);
    // card whose image sits next to the link (e.g. <div class="frame"><img><a>) rather than inside it
    for (let up = a.parentElement, i = 0; area < minArea && up && i < 2 && up.querySelectorAll('a[href]').length <= 3; up = up.parentElement, i++) {
      biggest(up, true);
      if (area >= minArea) boxEl = up;
    }
    // logo/icon tile: a small mark inside a tile-sized link
    const ab = a.getBoundingClientRect();
    if (area < minArea && ab.width * ab.height >= minArea && ab.width <= 700 && ab.height <= 700) {
      media = null; area = 0; biggest(a, false, 32);
      if (media) { area = ab.width * ab.height; boxEl = a; }
    }
    const text = (a.innerText || '').replace(/\s+/g, ' ').trim() || a.querySelector('img')?.alt || a.getAttribute('aria-label') || a.title || '';
    if (media && area >= minArea && !chrome(a) && !usedMedia.has(media)) {
      seen.add(href);
      usedMedia.add(media);
      const box = boxEl.getBoundingClientRect();
      const r = (box.width * box.height >= area ? boxEl : media).getBoundingClientRect();
      const item = { text: text.slice(0, 160), href };
      const video = media.tagName === 'VIDEO' ? media : boxEl.querySelector('video');
      const videoSrc = video && srcOf(video);
      if (videoSrc && !videoSrc.startsWith('blob:')) item.video = videoSrc;
      const image = media.tagName === 'VIDEO' ? media.poster : srcOf(media);
      if (image && !image.startsWith('data:')) item.image = image;
      items.push(item);
      cards.push({ ...item, rect: { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height } });
    } else if (text && !chrome(a)) {
      seen.add(href);
      texts.push({ text: text.slice(0, 160), href });
    }
  }
  return {
    title: document.title, description: meta('og:description') || meta('description'), ogImage: meta('og:image'),
    cards: cards.slice(0, maxItems), items: [...items, ...texts].slice(0, maxItems),
    textExcerpt: document.body?.innerText.replace(/\s+/g, ' ').trim().slice(0, 1500) ?? '',
  };
}

// Chromium builds lack H.264, so mp4 cards render black; grab three frames across the clip with ffmpeg instead.
async function videoStrip(url) {
  if (!/\.(mp4|mov|m4v|webm)(\?|$)/i.test(url)) return null;
  const r = await fetchBytes(url, MAX_VIDEO_BYTES, 'video/*', 45_000);
  if (r.status >= 400) return null;
  const dir = await mkdtemp(join(tmpdir(), 'design-refs-'));
  try {
    const input = join(dir, 'in'), output = join(dir, 'out.jpg');
    await writeFile(input, r.body);
    const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', input], { timeout: 10_000 });
    const d = Math.max(parseFloat(stdout) || 3, 0.5);
    await run('ffmpeg', ['-v', 'error', '-ss', String(d * 0.15), '-i', input, '-vf', `fps=${3 / (d * 0.8)},scale=480:-2,tile=3x1:padding=6`,
      '-frames:v', '1', '-q:v', '4', output], { timeout: 20_000 });
    return await readFile(output);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * Open url in headless Chromium. shots: number of card screenshots; page: 'none'|'viewport'|'full';
 * selector: CSS selector to screenshot instead of the page.
 */
export async function renderPage(url, { maxItems = 30, shots = 0, page: pageShot = 'none', selector, device = 'desktop' } = {}) {
  const target = new URL(url);
  await assertPublicHost(target);
  let ctx;
  lifetime.acquire();
  try {
    const browser = await getBrowser();
    ctx = await browser.newContext({ userAgent: UA, ...DEVICES[device], serviceWorkers: 'block', locale: 'en-US' });
    const page = await ctx.newPage();
    let status = 0, blocked = false;
    page.on('response', (r) => {
      if (!r.request().isNavigationRequest() || r.frame() !== page.mainFrame()) return;
      status = r.status();
      blocked = !!r.headers()['x-design-refs-blocked'];
    });
    await page.goto(target.href, { waitUntil: 'domcontentloaded', timeout: 25_000 }).catch((e) => {
      throw /ERR_TUNNEL_CONNECTION_FAILED|ERR_PROXY/.test(e.message) ? new Error(`blocked or unreachable: ${target.href} (private address or DNS failure)`) : e;
    });
    if (blocked) throw new Error(`blocked: ${target.href} redirects to a private address`);
    // bot checkpoints (Vercel, Cloudflare) clear themselves after a few seconds of JS
    await page.waitForFunction(() => !/checkpoint|just a moment|checking your browser|attention required/i.test(document.title), null, { timeout: 12_000 }).catch(() => {});
    // short cap: busy analytics never go idle, but SPAs need a moment to fetch their grid
    await page.waitForLoadState('networkidle', { timeout: 2000 }).catch(() => {});
    await page.evaluate(settle);
    const minArea = device === 'mobile' ? 90 * 90 : 110 * 110;
    const data = await page.evaluate(collect, { maxItems, minArea });
    const out = { url: page.url(), status, rendered: true, device, title: data.title, description: data.description,
      ogImage: data.ogImage, items: data.items, textExcerpt: data.textExcerpt };
    const images = [];
    const dir = shotsDir(), stamp = Date.now().toString(36);
    const save = async (buf, label, meta) => {
      await mkdir(dir, { recursive: true });
      const file = join(dir, `${fileSlug(out.url)}-${label}-${stamp}.jpg`);
      await writeFile(file, buf);
      images.push({ data: buf.toString('base64'), meta: { ...meta, file } });
    };
    if (selector) {
      const el = page.locator(`${selector} >> visible=true`).first();
      if (!(await el.count())) throw new Error(`selector "${selector}" matched nothing visible on ${out.url}`);
      const buf = await el.screenshot({ type: 'jpeg', quality: 75, timeout: 8000 })
        .catch((e) => { throw new Error(`selector "${selector}" could not be captured: ${e.message.split('\n')[0]}`); });
      await save(buf, 'element', { kind: 'element', selector });
    } else if (pageShot !== 'none') {
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      const full = pageShot === 'full';
      const buf = await page.screenshot({ type: 'jpeg', quality: 70, fullPage: full,
        clip: full ? { x: 0, y: 0, width: DEVICES[device].viewport.width, height: Math.min(height, MAX_FULL_HEIGHT) } : undefined });
      await save(buf, pageShot, { kind: pageShot });
    }
    for (const { rect, ...card } of data.cards.slice(0, shots)) {
      const n = images.length + 1;
      const strip = card.video && await videoStrip(card.video).catch(() => null);
      if (strip) { await save(strip, `video${n}`, { kind: 'video: 3 frames start→end', ...card }); continue; }
      if (rect.width < 1 || rect.height < 1) continue;
      const buf = await page.screenshot({ type: 'jpeg', quality: 70, fullPage: true, clip: rect, timeout: 8000 }).catch(() => null);
      if (buf) await save(buf, `card${n}`, { kind: 'card', ...card });
    }
    if (shots && !images.length) {
      await save(await page.screenshot({ type: 'jpeg', quality: 70 }), 'viewport', { kind: 'viewport', note: 'no visual cards found; showing the viewport' });
    }
    return { ...out, images };
  } finally {
    await ctx?.close().catch(() => {});
    lifetime.release();
  }
}
