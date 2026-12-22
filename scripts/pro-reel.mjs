// Frames for a reel of one full Pro review: every guided-review step, every move of the game in
// the full analysis, the key moments with their coach notes, and the whole Report. Both usernames
// are replaced by "You" and "Opponent" in the page before each frame; a frame where a name is
// still visible is skipped. Run by .github/workflows/pro-shots.yml with reel=true.
// Env: SITE, TOKEN, GAME, ME_NAME / OPP_NAME (never written to the output), KEYS (comma-separated
// ply numbers to stop on, e.g. "49,50,86").
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';

const SITE = process.env.SITE || 'https://chessscout.net';
const OUT = `${process.env.OUT || '/tmp/shots'}/reel`;
for (const d of ['guided', 'play', 'keys', 'report']) mkdirSync(`${OUT}/${d}`, { recursive: true });
const names = [[process.env.ME_NAME || '', 'You'], [process.env.OPP_NAME || '', 'Opponent']].filter(([n]) => n);
const KEYS = (process.env.KEYS || '').split(',').map((s) => parseInt(s, 10)).filter((n) => n > 0);
const log = [];

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'en-US',
  userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Mobile Safari/537.36 ChessScoutStoreShots' });
await ctx.addInitScript(([t, pairs]) => {
  try { localStorage.setItem('cs_lang', 'en'); localStorage.setItem('chess_coach_token', t); localStorage.setItem('cs_board_style_tip_seen', '1'); localStorage.setItem('cs_pro_preview_day', '9999-12-31'); } catch {}
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const swap = (node) => {
    const w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      let v = n.nodeValue, changed = false;
      for (const [from, to] of pairs) { const re = new RegExp(esc(from), 'gi'); if (re.test(v)) { v = v.replace(re, to); changed = true; } }
      if (changed) n.nodeValue = v;
    }
    for (const el of node.querySelectorAll ? node.querySelectorAll('[title],[alt],[aria-label]') : []) for (const a of ['title', 'alt', 'aria-label']) {
      const v = el.getAttribute(a); if (!v) continue;
      let x = v; for (const [from, to] of pairs) x = x.replace(new RegExp(esc(from), 'gi'), to);
      if (x !== v) el.setAttribute(a, x);
    }
  };
  new MutationObserver(() => swap(document.body)).observe(document, { subtree: true, childList: true, characterData: true });
  document.addEventListener('DOMContentLoaded', () => swap(document.body));
}, [process.env.TOKEN || '', names]);

const page = await ctx.newPage();
const clean = async () => {
  await page.evaluate((pairs) => {
    for (const el of document.querySelectorAll('body *')) {
      if (el.children.length) continue;
      const t = (el.textContent || '').trim();
      if (t.length !== 1) continue;
      const r = el.getBoundingClientRect(); const box = el.parentElement?.getBoundingClientRect();
      const b = box && box.width >= 24 && Math.abs(box.width - box.height) < 8 ? box : (r.width >= 24 && Math.abs(r.width - r.height) < 8 ? r : null);
      if (!b) continue;
      for (const [from, to] of pairs) if (from && t.toUpperCase() === from[0].toUpperCase()) { el.textContent = to[0]; break; }
    }
  }, names);
  return !(await page.evaluate((ns) => ns.some((n) => n && document.body.innerText.toLowerCase().includes(n.toLowerCase())), names.map(([n]) => n)));
};
let count = 0;
const shot = async (path, opts = {}) => {
  await page.waitForTimeout(opts.wait ?? 700);
  if (!(await clean())) { log.push(`${path}: a username was still visible, skipped`); return false; }
  await page.screenshot({ path: `${OUT}/${path}.jpg`, type: 'jpeg', quality: opts.q ?? 92, fullPage: !!opts.full });
  count++; return true;
};
const pad = (n) => String(n).padStart(3, '0');
const open = async () => { await page.goto(`${SITE}/games/${process.env.GAME}?cs_shot=1`, { waitUntil: 'load', timeout: 60_000 }); await page.waitForTimeout(8000); };

try {
  // 1. the game page, then every step of the guided review
  await open();
  await shot('guided/000-open');
  const nextBtn = () => page.getByRole('button', { name: /^(Start review|Next)$/ }).first();
  let steps = 0;
  if (await nextBtn().count()) {
    for (let i = 1; i <= 90; i++) {
      await nextBtn().click().catch(() => {});
      await shot(`guided/${pad(i)}`, { wait: 1700 });
      steps = i;
      if (!(await nextBtn().count())) break;
    }
    // whatever the review ends on (summary card), and lower down it
    await page.waitForTimeout(1500); await shot(`guided/${pad(steps + 1)}-end`);
    await page.evaluate(() => window.scrollTo(0, 99999)); await shot(`guided/${pad(steps + 2)}-end-low`);
  } else log.push('no Start review button');
  log.push(`guided steps: ${steps}`);

  // 2. the full analysis: every move, then the key moments, then the report
  await open();
  const full = page.locator('[aria-label="Full analysis (Pro)"]').first();
  if (!(await full.count())) throw new Error('no Full analysis button');
  await full.click(); await page.waitForTimeout(6000);
  const board = page.getByRole('button', { name: /^Board$/ }).first();
  if (await board.count()) { await board.click(); await page.waitForTimeout(1500); }
  const moveBtns = page.locator('div[class*="grid-cols-[30px_1fr_1fr]"] > button');
  const total = await moveBtns.count();
  log.push(`moves: ${total}`);
  await page.evaluate(() => window.scrollTo(0, 0)); await shot('play/000', { q: 85 });
  for (let i = 0; i < total; i++) {
    await moveBtns.nth(i).evaluate((b) => b.click());
    await page.evaluate(() => window.scrollTo(0, 0));
    await shot(`play/${pad(i + 1)}`, { wait: 450, q: 85 });
  }
  for (const p of KEYS) {
    if (p < 1 || p > total) continue;
    await moveBtns.nth(p - 1).evaluate((b) => b.click()); await page.waitForTimeout(1800);
    await page.evaluate(() => window.scrollTo(0, 0)); await shot(`keys/${pad(p)}-a`);
    await shot(`keys/${pad(p)}-full`, { full: true, wait: 300 });
  }
  const rep = page.getByRole('button', { name: /^Report$/ }).first();
  if (await rep.count()) {
    await rep.click(); await page.waitForTimeout(3500);
    await page.evaluate(() => window.scrollTo(0, 0)); await shot('report/top');
    await shot('report/full', { full: true, wait: 400 });
  } else log.push('no Report tab');
} catch (err) { log.push('failed: ' + String(err?.message ?? err).slice(0, 200)); }
log.push(`frames: ${count}`);
writeFileSync(`${OUT}/log.txt`, log.join('\n'));
console.log(log.join('\n'));
await browser.close();
