// Visual review: screenshots + automatic layout checks for a course.
// Usage: python interactive/engine/serve.py <topic> 8765, then
// NODE_PATH=<dir with playwright-core> node interactive/engine/tests/visual.js <outdir> [base]. Uses installed Edge (channel msedge).
// Output: screenshots + report.json (horizontal overflow, SVG text outside viewBox or overlapping, text < 8px, console errors).
const {chromium} = require('playwright-core');
const fs = require('fs');
const path = require('path');
const out = process.argv[2];
const base = process.argv[3] || 'http://127.0.0.1:8765/';
fs.mkdirSync(out, {recursive: true});

const VIEWS = [
  {name: 'desk', viewport: {width: 1440, height: 900}},
  {name: 'mob', viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, deviceScaleFactor: 2},
];

// Runs in the page: returns layout problems.
function audit(){
  const probs = [];
  const W = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth > W + 1) probs.push(`page scrolls horizontally: ${document.documentElement.scrollWidth} > ${W}`);
  // elements sticking out of the viewport (excluding scroll containers' children)
  const inScroller = el => { for (let p = el.parentElement; p; p = p.parentElement){ const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') return p !== document.documentElement && p !== document.body; } return false; };
  for (const el of document.querySelectorAll('body *')){
    const r = el.getBoundingClientRect();
    if (!r.width || getComputedStyle(el).visibility === 'hidden') continue;
    if ((r.right > W + 1 || r.left < -1) && !inScroller(el) && !el.closest('svg')) probs.push(`overflow x: <${el.tagName.toLowerCase()} class="${el.className}"> ${Math.round(r.left)}..${Math.round(r.right)} "${(el.textContent || '').trim().slice(0, 40)}"`);
  }
  // SVG: text outside viewBox, and text overlapping text
  for (const svg of document.querySelectorAll('svg')){
    const vb = svg.viewBox?.baseVal; if (!vb || !vb.width) continue;
    const texts = [...svg.querySelectorAll('text')].filter(t => t.textContent.trim());
    const boxes = texts.map(t => { try { const b = t.getBBox(); return {t, b}; } catch (e) { return null; } }).filter(Boolean);
    for (const {t, b} of boxes){
      if (b.x < vb.x - 1 || b.y < vb.y - 1 || b.x + b.width > vb.x + vb.width + 1 || b.y + b.height > vb.y + vb.height + 1)
        probs.push(`svg text outside viewBox (${Math.round(b.x)},${Math.round(b.y)},${Math.round(b.width)}x${Math.round(b.height)} vs ${vb.width}x${vb.height}): "${t.textContent.trim().slice(0, 50)}"`);
    }
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++){
      const a = boxes[i].b, c = boxes[j].b;
      const ox = Math.min(a.x + a.width, c.x + c.width) - Math.max(a.x, c.x);
      const oy = Math.min(a.y + a.height, c.y + c.height) - Math.max(a.y, c.y);
      if (ox > 3 && oy > 3) probs.push(`svg text overlap: "${boxes[i].t.textContent.trim().slice(0, 30)}" × "${boxes[j].t.textContent.trim().slice(0, 30)}"`);
    }
    // rendered size of the figure: too small text on mobile
    const r = svg.getBoundingClientRect();
    if (r.width) { const scale = r.width / vb.width; const fs = Math.min(...texts.map(t => parseFloat(getComputedStyle(t).fontSize) || 14)); if (fs * scale < 8) probs.push(`svg text renders at ${(fs * scale).toFixed(1)}px (scale ${scale.toFixed(2)})`); }
  }
  // text clipped inside fixed boxes (buttons, chips)
  for (const el of document.querySelectorAll('button, .chipx, .kbd, a.btnlink')){
    if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow !== 'visible') probs.push(`clipped: <${el.tagName.toLowerCase()}> "${el.textContent.trim().slice(0, 30)}"`);
  }
  return probs;
}

(async () => {
  const browser = await chromium.launch({channel: 'msedge'});
  const report = {};
  for (const scheme of ['light', 'dark']){
    for (const v of VIEWS){
      const ctx = await browser.newContext({...v, colorScheme: scheme});
      const page = await ctx.newPage();
      const errs = [];
      page.on('pageerror', e => errs.push('pageerror ' + e.message));
      page.on('console', m => { if (m.type() === 'error') errs.push('console ' + m.text()); });
      page.on('requestfailed', r => errs.push('requestfailed ' + r.url()));
      await page.goto(base + '#home'); await page.waitForTimeout(600);
      const ids = await page.evaluate(() => CH.map(c => [c.id, c.steps.length]));
      const shots = [['home', '#home', null]];
      for (const [id, n] of ids){ shots.push([id + '-s1', '#' + id, 0]); shots.push([id + '-s' + n, '#' + id, n - 1]); for (let k = 1; k < n - 1; k++) shots.push([id + '-s' + (k + 1), '#' + id, k]); }
      const docs = await page.evaluate(() => COURSE.order.slice(1, 3));
      shots.push(['doc-reader-anchor', '#' + await page.evaluate(() => COURSE.readerCheck), null]);
      for (const k of docs) shots.push(['doc-' + k, '#doc-' + k, null]);
      for (const [name, hash, step] of shots){
        await page.evaluate(h => { location.hash = h; }, hash); await page.waitForTimeout(250);
        if (step !== null){ await page.click(`#dots button[data-i="${step}"]`); await page.waitForTimeout(700); }
        const probs = await page.evaluate(audit);
        const key = `${scheme}-${v.name}-${name}`;
        if (probs.length) report[key] = [...new Set(probs)];
        // full-page only for first step / pages; viewport-only for other steps (stage)
        const full = step === null || step === 0;
        if (full || scheme === 'light') await page.screenshot({path: path.join(out, key + '.png'), fullPage: full});
      }
      // glossary popover
      await page.evaluate(() => { location.hash = '#' + CH[1].id; }); await page.waitForTimeout(300);
      const term = await page.$('#text .term');
      if (term){ await term.click(); await page.waitForTimeout(200); await page.screenshot({path: path.join(out, `${scheme}-${v.name}-tip.png`)}); report[`${scheme}-${v.name}-tip`] = await page.evaluate(() => { const t = document.getElementById('tip'); if (!t || t.hidden) return ['tip hidden']; const r = t.getBoundingClientRect(); return r.right > innerWidth + 1 || r.left < 0 || r.bottom > innerHeight + 1 ? [`tip off-screen ${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)}`] : []; }); }
      if (errs.length) report[`${scheme}-${v.name}-errors`] = [...new Set(errs)];
      await ctx.close();
    }
  }
  await browser.close();
  for (const k of Object.keys(report)) if (!report[k].length) delete report[k];
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 1));
  console.log(Object.keys(report).length ? Object.entries(report).map(([k, v]) => `${k}:\n  ${v.slice(0, 12).join('\n  ')}${v.length > 12 ? `\n  … +${v.length - 12}` : ''}`).join('\n') : 'NO LAYOUT PROBLEMS');
})().catch(e => { console.error(e); process.exit(1); });
