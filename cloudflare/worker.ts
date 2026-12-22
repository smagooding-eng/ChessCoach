// ChessScout.net on Cloudflare Workers (static assets + this small Worker).
//
// It does what vercel.json and the api/ functions do on Vercel, in the same order:
//   1. redirects (/ig, /tt, /yt, /fb, /blog, one-letter campaign links)
//   2. rewrites  (SEO pages, link previews for bots, sitemap, API pass-throughs)
//   3. everything else: the built app (static files, index.html for app routes)
// The page/og/sitemap/geo handlers are the same files Vercel runs (api/*.ts),
// called through a tiny stand-in for Vercel's req/res.
//
// Static files never reach this Worker (wrangler.jsonc `run_worker_first` lists
// only the paths below), so they stay free and unlimited on Cloudflare.

import geo from '../api/geo';
import og from '../api/og';
import page from '../api/page';
import sitemap from '../api/sitemap';
import { previewGames } from './api/previewGames';
// The Android app's link to this site (served by the Worker itself, so it can't go
// missing even if the folder starting with a dot isn't uploaded with the files).
import assetlinks from '../artifacts/chess-coach/public/.well-known/assetlinks.json';

import { runMonitor, type MonitorEnv } from './api/monitor';
interface Env extends MonitorEnv {
  ASSETS: { fetch: (req: Request) => Promise<Response> };
  STRIPE_SECRET_KEY?: string;
  API_URL?: string;
}
type Ctx = { waitUntil: (p: Promise<unknown>) => void };
type Handler = (req: any, res: any) => unknown;

const RENDER = 'https://api.chessscout.net';
const BOT = /.*(bot|Bot|BOT|crawler|spider|facebookexternalhit|Facebot|WhatsApp|Slack|Discord|Telegram|Twitter|LinkedIn|Pinterest|Embedly|Iframely|Quora|Skype|redditbot|Applebot|vkShare|Google-PageRenderer|Snapchat|Viber|Line\/|KakaoTalk|Mastodon|preview|Preview).*/;
const LANGS = 'es|pt|fr|de|it|nl|pl|ru|uk|tr|ro|cs|hu|el|sv|ar|fa|hi|bn|id|vi|th|tl|zh-cn|zh-tw|ja|ko';
// Every page in SEO_PAGES (artifacts/api-server/src/lib/seoPages.ts) except home and pricing.
const SEO_KEYS = 'play-chess-online|chess-for-kids|learn-chess|chess-puzzles|chess-tournaments|chess-game-analysis|scout-chess-opponent|review-chess-com-games-free|analyze-lichess-games|best-free-chess-game-review|how-to-stop-blundering|find-chess-weaknesses|chess-com-review-extension|chess-puzzles-from-your-games|learn-chess-step-by-step|chess-improvement-plan|where-to-get-chess-games-reviewed';

// ── Redirects (vercel.json "redirects", all temporary) ──────────────────────
function redirectFor(path: string): string | null {
  const bio: Record<string, string> = { '/ig': 'instagram', '/tt': 'tiktok', '/yt': 'youtube', '/fb': 'facebook' };
  // Instagram's bio link: its own page (see your games first, sign-up that works inside Instagram).
  if (bio[path]) return `${path === '/ig' ? '/instagram' : '/'}?utm_source=${bio[path]}&utm_medium=bio&utm_campaign=bio_link`;
  let m = path.match(/^\/blog\/([^/]+)$/);
  if (m) return `/learn/${m[1]}`;
  if (path === '/blog') return '/learn';
  m = path.match(/^\/([a-z0-9])$/);
  if (m) return `/?utm_source=heycatch&utm_campaign=${m[1]}`;
  return null;
}

// ── Rewrites (vercel.json "rewrites"): which handler, with which query ──────
type Target = { fn: 'og' | 'page' | 'sitemap'; q: Record<string, string> } | { proxy: string } | null;
function rewriteFor(path: string, ua: string): Target {
  let m: RegExpMatchArray | null;
  if (path === '/push-rotate') return { proxy: '/api/push/rotate' };
  if ((m = path.match(/^\/t\/(.*)$/))) return { proxy: `/api/t/${m[1]}` };
  // A file saved from the app on a phone (see api-server routes/downloads.ts): served on
  // this site, so the Android app keeps it in-app and Chrome's downloads save it.
  if ((m = path.match(/^\/dl\/([\w-]{20,64})$/))) return { proxy: `/api/downloads/${m[1]}` };
  const bot = BOT.test(ua);
  if (bot && (m = path.match(/^\/challenge\/([^/]+)$/))) return { fn: 'og', q: { kind: 'challenge', code: m[1] } };
  if (bot && (m = path.match(/^\/share\/([^/]+)$/))) return { fn: 'og', q: { kind: 'share', data: m[1] } };
  if (path === '/players') return { fn: 'page', q: { kind: 'players' } };
  if ((m = path.match(/^\/players\/([^/]+)$/))) return { fn: 'page', q: { kind: 'player', slug: m[1] } };
  if (path === '/learn') return { fn: 'page', q: { kind: 'learn' } };
  if ((m = path.match(/^\/learn\/([^/]+)$/))) return { fn: 'page', q: { kind: 'article', slug: m[1] } };
  if (path === '/sitemap.xml') return { fn: 'sitemap', q: {} };
  if (bot && (m = path.match(/^\/tournaments\/([^/]+)$/))) return { fn: 'og', q: { kind: 'tournament', id: m[1] } };
  if (bot && path === '/tournaments') return { fn: 'og', q: { kind: 'page', p: 'tournaments' } };
  if (bot && /^\/beginner(\/[^/]+\/[^/]+)?$/.test(path)) return { fn: 'og', q: { kind: 'page', p: 'beginner' } };
  if (bot && /^\/kids(\/[^/]+(\/[^/]+)?)?$/.test(path)) return { fn: 'og', q: { kind: 'page', p: 'kids' } };
  if (path === '/pricing') return { fn: 'page', q: { kind: 'seo', key: 'pricing' } };
  if ((m = path.match(new RegExp(`^/(${SEO_KEYS})$`)))) return { fn: 'page', q: { kind: 'seo', key: m[1] } };
  if ((m = path.match(new RegExp(`^/(${LANGS})$`)))) return { fn: 'page', q: { kind: 'seo', key: 'home', lang: m[1] } };
  if ((m = path.match(new RegExp(`^/(${LANGS})/(${SEO_KEYS}|pricing)$`)))) return { fn: 'page', q: { kind: 'seo', key: m[2], lang: m[1] } };
  if ((m = path.match(/^\/vs\/([^/]+)$/))) return { fn: 'page', q: { kind: 'vs', path: `/vs/${m[1]}` } };
  if (path === '/chess-openings') return { fn: 'page', q: { kind: 'openings' } };
  if ((m = path.match(/^\/chess-openings\/([^/]+)$/))) return { fn: 'page', q: { kind: 'opening', slug: m[1] } };
  if (path === '/chess-traps') return { fn: 'page', q: { kind: 'traps' } };
  if ((m = path.match(/^\/chess-traps\/([^/]+)$/))) return { fn: 'page', q: { kind: 'trap', slug: m[1] } };
  if (path === '/chess-tactics') return { fn: 'page', q: { kind: 'tactics' } };
  if ((m = path.match(/^\/chess-tactics\/([^/]+)$/))) return { fn: 'page', q: { kind: 'tactic', slug: m[1] } };
  return null;
}

// ── A stand-in for Vercel's req/res, so api/*.ts run unchanged ──────────────
function runVercel(fn: Handler, request: Request, query: Record<string, string>, url: string): Promise<Response> {
  const cf = ((request as unknown as { cf?: Record<string, unknown> }).cf ?? {}) as Record<string, string | undefined>;
  const headers: Record<string, string> = {};
  request.headers.forEach((v, k) => { headers[k.toLowerCase()] = v; });
  headers['x-forwarded-for'] = request.headers.get('cf-connecting-ip') ?? headers['x-forwarded-for'] ?? '';
  // Vercel's location headers, from Cloudflare's own (same idea: worked out from the connection).
  if (cf.country) headers['x-vercel-ip-country'] = cf.country;
  if (cf.regionCode) headers['x-vercel-ip-country-region'] = cf.regionCode;
  if (cf.city) headers['x-vercel-ip-city'] = encodeURIComponent(cf.city);
  if (cf.timezone) headers['x-vercel-ip-timezone'] = cf.timezone;
  const req = { method: request.method, url, headers, query };

  return new Promise<Response>((resolve, reject) => {
    let code = 200;
    const out = new Headers();
    const finish = (body: BodyInit | null) => resolve(new Response(body, { status: code, headers: out }));
    const res = {
      status(n: number) { code = n; return res; },
      setHeader(k: string, v: string) { out.set(k, String(v)); return res; },
      json(o: unknown) { if (!out.has('Content-Type')) out.set('Content-Type', 'application/json; charset=utf-8'); finish(JSON.stringify(o)); return res; },
      send(b: unknown) { finish(typeof b === 'string' || b instanceof Uint8Array ? (b as BodyInit) : JSON.stringify(b)); return res; },
      end(b?: unknown) { finish((b as BodyInit) ?? null); return res; },
      redirect(a: number | string, b?: string) { const [c, to] = typeof a === 'number' ? [a, b!] : [302, a]; code = c; out.set('Location', to); finish(null); return res; },
    };
    Promise.resolve(fn(req, res)).catch(reject);
  });
}

// Vercel cached these at its edge (s-maxage); do the same with Cloudflare's cache so
// SEO pages and previews don't ask the API server on every visit.
// Each good page is also kept as a "last good copy" for 30 days. When the API can't answer
// (Render restarting after a deploy, or busy), the page would be a 503: that copy is served
// instead, so Google and visitors still get the page. (Vercel's CDN did this on its own;
// Cloudflare's cache drops a page once it expires, which is when Search Console started
// counting "Server error (5xx)".)
const LAST_GOOD_S = 30 * 86400;
async function cached(request: Request, ctx: Ctx, make: () => Promise<Response>): Promise<Response> {
  if (request.method !== 'GET') return make();
  const cache = (caches as unknown as { default: Cache }).default;
  const kind = BOT.test(request.headers.get('user-agent') ?? '') ? 'bot' : 'human';
  const key = new Request(request.url, { method: 'GET', headers: { 'x-ua-kind': kind } });
  const lastGoodUrl = new URL(request.url); lastGoodUrl.searchParams.set('__cs_last_good', '1');
  const lastGoodKey = new Request(lastGoodUrl.toString(), { method: 'GET', headers: { 'x-ua-kind': kind } });
  const hit = await cache.match(key);
  if (hit) return hit;
  let res: Response;
  try { res = await make(); } catch { res = new Response('Service temporarily unavailable', { status: 503, headers: { 'Retry-After': '120' } }); }
  if (res.status >= 500) {
    const good = await cache.match(lastGoodKey);
    if (good) {
      const copy = new Response(good.body, good);
      copy.headers.set('Cache-Control', 'public, max-age=60');
      copy.headers.set('X-CS-Served', 'last-good-copy');
      return copy;
    }
    return res;
  }
  const cc = res.headers.get('Cache-Control') ?? '';
  const s = cc.match(/s-maxage=(\d+)/);
  if (res.status === 200 && s && !/no-store|private/.test(cc)) {
    const copy = new Response(res.clone().body, res);
    copy.headers.set('Cache-Control', `public, max-age=${s[1]}`);
    ctx.waitUntil(cache.put(key, copy));
    const keep = new Response(res.clone().body, res);
    keep.headers.set('Cache-Control', `public, max-age=${LAST_GOOD_S}`);
    ctx.waitUntil(cache.put(lastGoodKey, keep));
  }
  return res;
}

// Stripe products for the Subscription page (Vercel had this to dodge a Render
// network issue). Same reply shape: { data: [{ id, name, description, active, prices: [...] }] }.
async function stripeProducts(env: Env): Promise<Response> {
  const key = env.STRIPE_SECRET_KEY;
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });
  if (!key) return json({ error: 'STRIPE_SECRET_KEY is not set on Cloudflare' }, 500);
  const get = async (path: string) => {
    const r = await fetch(`https://api.stripe.com/v1/${path}`, { headers: { Authorization: `Bearer ${key}`, 'Stripe-Version': '2025-08-27.basil' } });
    if (!r.ok) throw new Error(`Stripe ${r.status}`);
    return r.json() as Promise<{ data: any[] }>;
  };
  try {
    const products = await get('products?active=true&limit=10');
    const data = [];
    for (const p of products.data) {
      const prices = await get(`prices?product=${encodeURIComponent(p.id)}&active=true&limit=10`);
      data.push({
        id: p.id, name: p.name, description: p.description, active: p.active,
        prices: prices.data.map((x) => ({ id: x.id, unit_amount: x.unit_amount, currency: x.currency, recurring: x.recurring, active: x.active })),
      });
    }
    return json({ data });
  } catch (err) {
    return json({ error: 'Failed to list products', _debug: { message: err instanceof Error ? err.message : String(err) } }, 500);
  }
}

const FNS: Record<'og' | 'page' | 'sitemap', Handler> = { og, page, sitemap };

const CANONICAL: Record<string, string> = {
  '/privacy': 'https://chessscout.net/privacy.html',
  '/terms': 'https://chessscout.net/terms',
};
declare const HTMLRewriter: {
  new (): { on(selector: string, handlers: { element(el: { setAttribute(k: string, v: string): void }): void }): { transform(r: Response): Response } };
};

// The page/og handlers fetch https://chessscout.net/index.html to fill in. Here that
// file comes straight from the static assets (no trip out and back in).
let assets: Env['ASSETS'] | null = null;
const outFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  if (assets && /^(www\.)?chessscout\.net$/.test(u.hostname) && u.pathname === '/index.html') {
    return assets.fetch(new Request(u.toString(), init));
  }
  return outFetch(input as RequestInfo, init);
}) as typeof fetch;

export default {
  // every minute (wrangler.jsonc triggers): uptime alerts, see api/monitor.ts
  async scheduled(_event: unknown, env: Env, ctx: Ctx): Promise<void> {
    ctx.waitUntil(runMonitor(env));
  },

  async fetch(request: Request, env: Env, ctx: Ctx): Promise<Response> {
    assets = env.ASSETS;
    const url = new URL(request.url);
    const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;

    if (path === '/.well-known/assetlinks.json') {
      return new Response(JSON.stringify(assetlinks), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' } });
    }

    // The Instagram page's game lookup, answered here (see api/previewGames.ts)
    if (path === '/api/preview-games') return previewGames(url);
    // The functions Vercel ran under /api
    if (path === '/api/geo') return runVercel(geo, request, {}, url.pathname + url.search);
    if (path === '/api/stripe/products') {
      if (request.method !== 'GET') return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405 });
      // Straight from Stripe when the Worker has a key that can read products/prices;
      // otherwise (no key, wrong permissions, Stripe hiccup) the API server's own copy,
      // which also falls back to its saved list. Plans must never fail to show.
      const direct = await stripeProducts(env).catch(() => null);
      if (direct?.ok) {
        const body = await direct.clone().json().catch(() => null) as { data?: unknown[] } | null;
        if (body?.data?.length) return direct;
      }
      const viaApi = await fetch(new URL('/api/stripe/products', env.API_URL || RENDER).toString(), { headers: { Accept: 'application/json' } }).catch(() => null);
      if (viaApi) return new Response(viaApi.body, { status: viaApi.status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      return direct ?? new Response(JSON.stringify({ error: 'Failed to list products' }), { status: 502, headers: { 'Content-Type': 'application/json' } });
    }
    if (path === '/api/og' || path === '/api/page' || path === '/api/sitemap') {
      const q = Object.fromEntries(url.searchParams);
      return cached(request, ctx, () => runVercel(FNS[path.slice(5) as 'og' | 'page' | 'sitemap'], request, q, url.pathname + url.search));
    }

    const to = redirectFor(path);
    if (to) return Response.redirect(new URL(to, url).toString(), 307);

    const rw = rewriteFor(path, request.headers.get('user-agent') ?? '');
    if (rw && 'proxy' in rw) {
      const target = new URL(rw.proxy + url.search, env.API_URL || RENDER);
      return fetch(new Request(target.toString(), request));
    }
    if (rw) {
      const q = { ...Object.fromEntries(url.searchParams), ...rw.q };
      const fakeUrl = `/api/${rw.fn}?${new URLSearchParams(q)}`;
      return cached(request, ctx, () => runVercel(FNS[rw.fn], request, q, fakeUrl));
    }

    // App pages listed in the sitemap: the app shell names the home page as canonical,
    // which makes Google treat them as copies of it. Name the right address instead
    // (the privacy policy's is the plain privacy.html page, same text).
    const canonical = CANONICAL[path];
    if (canonical && request.method === 'GET') {
      const res = await env.ASSETS.fetch(request);
      if (!(res.headers.get('Content-Type') ?? '').includes('text/html')) return res;
      return new HTMLRewriter()
        .on('link[rel="canonical"]', { element(el) { el.setAttribute('href', canonical); } })
        .transform(res);
    }

    // Everything else: the app itself (index.html for app routes; see wrangler.jsonc).
    return env.ASSETS.fetch(request);
  },
};
