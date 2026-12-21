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
  try { localStorage.setItem('cs_lang', 'en'); localStorage.setItem('chess_coach_token', t); localStorage.setItem('cs_board_style_tip_seen', '1'); } catch {}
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
  // avatar letters: a leaf element holding just a username's first letter, in a roughly square box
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
  const leak = await page.evaluate((ns) => ns.some((n) => n && document.body.innerText.toLowerCase().includes(n.toLowerCase())), names.map(([n]) => n));
  if (leak) { log.push(`${name}: a username was still visible, shot skipped`); return; }
  await page.screenshot({ path: `${OUT}/pro/${name}.png` });
  log.push(`${name}: ok`);
};
const buttons = async () => page.evaluate(() => [...document.querySelectorAll('button,[role=tab],a')].map((b) => (b.getAttribute('aria-label') || b.textContent || '').trim().slice(0, 40)).filter(Boolean).slice(0, 80));

try {
  await page.goto(`${SITE}/games/${process.env.GAME}?cs_shot=1`, { waitUntil: 'load', timeout: 60_000 });
  await page.waitForTimeout(9000);
  // the guided review: start it, then step through, taking each step (the coach card shows on key moves)
  const nextBtn = () => page.getByRole('button', { name: /^(Start review|Next)$/ }).first();
  if (await nextBtn().count()) {
    for (let i = 1; i <= 8; i++) {
      await nextBtn().click().catch(() => {});
      await page.waitForTimeout(1800);
      await shot(`1-step-${i}`);
      if (!(await nextBtn().count())) break;
    }
  } else log.push('no Start review button');
  // the full analysis: the move of interest, then the report
  await page.goto(`${SITE}/games/${process.env.GAME}?cs_shot=1`, { waitUntil: 'load', timeout: 60_000 });
  await page.waitForTimeout(7000);
  const full = page.locator('[aria-label="Full analysis (Pro)"]').first();
  if (await full.count()) {
    await full.click(); await page.waitForTimeout(6000);
    const board = page.getByRole('button', { name: /^Board$/ }).first();
    if (await board.count()) { await board.click(); await page.waitForTimeout(1500); }
    const mv = page.getByRole('button', { name: new RegExp('^\\s*' + (process.env.MOVE || 'Qf3').replace(/[+]/g, '\\+') + '\\b') });
    log.push('move buttons found: ' + (await mv.count()));
    if (await mv.count()) {
      await mv.last().scrollIntoViewIfNeeded(); await mv.last().click(); await page.waitForTimeout(2500);
      await page.evaluate(() => window.scrollTo(0, 0)); await shot('3-move-board');
      await page.evaluate(() => window.scrollTo(0, 520)); await shot('3-move-coach');
    }
    log.push('buttons on full analysis: ' + JSON.stringify(await buttons()));
    const rep = page.getByRole('button', { name: /^Report$/ }).first();
    if (await rep.count()) {
      await rep.click(); await page.waitForTimeout(3000);
      for (const [y, n] of [[0, '4-report-top'], [640, '4-report-mid'], [1280, '4-report-summary'], [1920, '4-report-end']]) { await page.evaluate((v) => window.scrollTo(0, v), y); await shot(n); }
    } else log.push('no Report tab found');
  } else log.push('no Full analysis button found');
} catch (err) { log.push('failed: ' + String(err?.message ?? err).slice(0, 200)); }
writeFileSync(`${OUT}/pro/log.txt`, log.join('\n'));
console.log(log.filter((l) => !l.startsWith('buttons')).join('\n'));
await browser.close();
