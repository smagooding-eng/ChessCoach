// Desktop screenshots of the live site, to check layouts at common desktop
// sizes. Run by .github/workflows/desktop-shots.yml. Signed-in pages are
// included only when DESKTOP_SHOT_TOKEN (a session token) is set.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'fs';

const SITE = process.env.SITE || 'https://chessscout.net';
const OUT = process.env.OUT || 'desktop-shots';
const TOKEN = process.env.DESKTOP_SHOT_TOKEN || '';
const PUBLIC = [
  ['home', '/'], ['pricing', '/pricing'], ['players', '/players'], ['player', '/players/hikaru'],
  ['openings-public', '/chess-openings'], ['traps-public', '/chess-traps'], ['learn', '/learn'], ['blog', '/blog'],
  ['download', '/download'], ['terms', '/terms'], ['vs-aimchess', '/vs/aimchess'], ['setup', '/setup'],
  ['tournaments', '/tournaments'], ['kids', '/kids'], ['beginner', '/beginner'], ['scan', '/scan'],
  ['analysis-board', '/analysis-board'],
];
const SIGNED_IN = [
  ['dashboard', '/'], ['games', '/games'], ['analysis', '/analysis'], ['play', '/play'], ['live', '/live'],
  ['practice', '/practice'], ['daily', '/daily'], ['puzzles', '/puzzles'], ['courses', '/courses'], ['openings', '/openings'],
  ['endgames', '/endgames'], ['traps', '/traps'], ['opponents', '/opponents'], ['friends', '/friends'],
  ['notifications', '/notifications'], ['profile', '/profile'], ['settings', '/settings'], ['subscription', '/subscription'],
  ['import', '/import'], ['lookup', '/lookup'], ['shop', '/shop'], ['tournaments-in', '/tournaments'], ['learning', '/learning'],
  ['scan-in', '/scan'], ['affiliate', '/affiliate'], ['beginner-in', '/beginner'], ['kids-in', '/kids'],
  ['trail', '/trail'], ['analysis-board-in', '/analysis-board'], ['more-credits', '/credits'],
  ['tactics', '/tactics'], ['tactic-drill', '/tactics/fork?tab=drill'], ['path', '/path'], ['path-step', '/path/step/L1-puzzles'], ['progress', '/progress'],
  ['puzzle-hub', '/puzzles/hub'], ['daily-scout', '/daily'], ['sprint', '/sprint'], ['legends', '/legends'], ['report-card', '/report-card'], ['field-notes', '/field-notes'], ['bot-challenge', '/bot-challenge'], ['coordinates', '/coordinates'], ['daily-three', '/daily-three'],
];
// SHOT_SIZES="390x844,1280x720" picks the sizes (phones get a phone screen and touch)
const SIZES = (process.env.SHOT_SIZES || '1280x720,1920x1080').split(',').map((v) => {
  const [w, h] = v.trim().split('x').map(Number);
  return { id: String(w), viewport: { width: w, height: h }, mobile: w < 600 };
});
const browser = await chromium.launch();
const report = [];
async function run(list0, signedIn) {
  let list = list0;
  for (const s of SIZES) {
    mkdirSync(`${OUT}/${s.id}`, { recursive: true });
    const ctx = await browser.newContext({ viewport: s.viewport, deviceScaleFactor: s.mobile ? 2 : 1, isMobile: !!s.mobile, hasTouch: !!s.mobile, locale: 'en-US',
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36 ChessScoutStoreShots' });
    await ctx.addInitScript((t) => { try { localStorage.setItem('cs_lang', 'en'); if (t) localStorage.setItem('chess_coach_token', t); } catch {} }, signedIn ? TOKEN : '');
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e?.message ?? e).slice(0, 200)));
    // A real game for the review page: the first one on /games.
    if (signedIn && !list.some(([n]) => n === 'review')) {
      try {
        await page.goto(`${SITE}/games?cs_shot=1`, { waitUntil: 'load', timeout: 45_000 });
        await page.waitForTimeout(5000);
        const href = await page.evaluate(() => { const all = [...document.querySelectorAll('a[href]')].filter((a) => /^\/games\/\d+/.test(a.getAttribute('href') || '')); const rev = all.find((a) => /reviewed/i.test(a.textContent || '')); return (rev ?? all[0])?.getAttribute('href') ?? null; });
        if (href) list = [...list, ['review', href]];
      } catch {}
    }
    for (const [name, path] of list) {
      errors.length = 0;
      try {
        await page.goto(`${SITE}${path}${path.includes('?') ? '&' : '?'}cs_shot=1`, { waitUntil: 'load', timeout: 45_000 });
        // Live pages keep sockets open, so wait a fixed time instead of for network idle.
        await page.waitForTimeout(6000);
        // Layout facts: horizontal overflow, elements cut off at the right edge, page height.
        const facts = await page.evaluate(() => {
          const W = document.documentElement.clientWidth;
          const over = [];
          for (const el of document.querySelectorAll('body *')) {
            const r = el.getBoundingClientRect();
            if (r.width > 0 && r.height > 0 && r.right > W + 2 && getComputedStyle(el).position !== 'fixed') {
              over.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} right=${Math.round(r.right)}`);
              if (over.length > 8) break;
            }
          }
          return { url: location.pathname, scrollW: document.documentElement.scrollWidth, W, H: document.documentElement.scrollHeight, over };
        });
        await page.screenshot({ path: `${OUT}/${s.id}/${signedIn ? 'in-' : ''}${name}.png`, fullPage: true });
        report.push({ size: s.id, name, signedIn, ...facts, errors: [...errors] });
        console.log('ok', s.id, name);
      } catch (err) { report.push({ size: s.id, name, signedIn, failed: String(err?.message ?? err).slice(0, 200) }); }
    }
    await ctx.close();
  }
}
if (!process.env.SIGNED_IN_ONLY) await run(PUBLIC, false);
const only = (process.env.ONLY_PAGES || '').split(',').filter(Boolean);
if (TOKEN) await run(only.length ? SIGNED_IN.filter(([n]) => only.includes(n)).concat(only.includes('review') ? [] : []) : SIGNED_IN, true);
await browser.close();
writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 1));
