// Real screenshots of a full Pro review (for the Pro offer), with both usernames replaced by
// "You" and "Opponent" in the page before each shot. Run by .github/workflows/pro-shots.yml.
// Env: SITE, TOKEN (a session for the account whose game it is), GAME (game id), AT (board FEN
// of the key moment), ME_NAME / OPP_NAME (the two usernames; never written to the output).
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';

const SITE = process.env.SITE || 'https://chessscout.net';
const OUT = process.env.OUT || '/tmp/shots';
mkdirSync(`${OUT}/pro`, { recursive: true });
const names = [[process.env.ME_NAME || '', 'You'], [process.env.OPP_NAME || '', 'Opponent']].filter(([n]) => n);
const log = [];

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'en-US',
  userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Mobile Safari/537.36 ChessScoutStoreShots' });
await ctx.addInitScript(([t, pairs]) => {
  try { localStorage.setItem('cs_lang', 'en'); localStorage.setItem('chess_coach_token', t); } catch {}
  // keep swapping the usernames out of every text node, as the page renders
  const swap = (node) => {
    const w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      let v = n.nodeValue, changed = false;
      for (const [from, to] of pairs) { const re = new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'); if (re.test(v)) { v = v.replace(re, to); changed = true; } }
      if (changed) n.nodeValue = v;
    }
    for (const el of node.querySelectorAll ? node.querySelectorAll('[title],[alt],[aria-label]') : []) for (const a of ['title', 'alt', 'aria-label']) {
      const v = el.getAttribute(a); if (!v) continue;
      let x = v; for (const [from, to] of pairs) x = x.replace(new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), to);
      if (x !== v) el.setAttribute(a, x);
    }
  };
  new MutationObserver(() => swap(document.body)).observe(document, { subtree: true, childList: true, characterData: true });
  document.addEventListener('DOMContentLoaded', () => swap(document.body));
}, [process.env.TOKEN || '', names]);

const page = await ctx.newPage();
const shot = async (name) => {
  await page.waitForTimeout(800);
  const leak = await page.evaluate((ns) => ns.some((n) => n && document.body.innerText.toLowerCase().includes(n.toLowerCase())), names.map(([n]) => n));
  if (leak) { log.push(`${name}: a username was still visible, shot skipped`); return; }
  await page.screenshot({ path: `${OUT}/pro/${name}.png` });
  log.push(`${name}: ok`);
};
const buttons = async () => page.evaluate(() => [...document.querySelectorAll('button,[role=tab],a')].map((b) => (b.getAttribute('aria-label') || b.textContent || '').trim().slice(0, 40)).filter(Boolean).slice(0, 80));

try {
  await page.goto(`${SITE}/games/${process.env.GAME}?cs_shot=1&at=${encodeURIComponent(process.env.AT || '')}`, { waitUntil: 'load', timeout: 60_000 });
  await page.waitForTimeout(9000);
  await shot('1-coach-on-move');
  // scroll the coach panel into view as a second take
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await shot('2-coach-scrolled');
  log.push('buttons on review: ' + JSON.stringify(await buttons()));
  const full = page.locator('[aria-label="Full analysis (Pro)"]').first();
  if (await full.count()) {
    await full.click(); await page.waitForTimeout(6000);
    await shot('3-full-analysis');
    log.push('buttons on full analysis: ' + JSON.stringify(await buttons()));
    const rep = page.getByRole('button', { name: /^Report$/ }).first();
    if (await rep.count()) { await rep.click(); await page.waitForTimeout(3000); await shot('4-report'); await page.evaluate(() => window.scrollTo(0, 700)); await shot('5-report-more'); }
    else log.push('no Report tab found');
  } else log.push('no Full analysis button found');
} catch (err) { log.push('failed: ' + String(err?.message ?? err).slice(0, 200)); }
writeFileSync(`${OUT}/pro/log.txt`, log.join('\n'));
console.log(log.filter((l) => !l.startsWith('buttons')).join('\n'));
await browser.close();
