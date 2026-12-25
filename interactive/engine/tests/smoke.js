/* Browser-free smoke test for an interactive course.
   Needs Node and jsdom (not part of CI):  npm install jsdom@24.1.3  in any folder, then
   NODE_PATH=<that folder>/node_modules node interactive/engine/tests/smoke.js interactive/<topic>
   Walks every chapter step, every reference link, every glossary popover and every bundled document. */
const {JSDOM, VirtualConsole} = require('jsdom');
const fs = require('fs'), path = require('path');
const dir = path.resolve(process.argv[2] || path.join(__dirname, '..', '..', 'clickhouse'));
const file = src => src.startsWith('engine/') ? path.join(__dirname, '..', src.slice(7)) : path.join(dir, src);   // engine/ is shared
const errors = [], warn = [];
const vc = new VirtualConsole();
vc.on('jsdomError', e => errors.push('jsdomError: ' + e.message));
vc.on('error', e => errors.push('console.error: ' + e));
let html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
html = html.replace(/<script src="([^"]+)"><\/script>/g, (m, src) => `<script>${fs.readFileSync(file(src), 'utf8')}</script>`).replace(/<link[^>]+>/g, '');
const dom = new JSDOM(html, {runScripts: 'dangerously', virtualConsole: vc, url: 'https://example.test/', pretendToBeVisual: true,
  beforeParse(w){
    w.matchMedia = () => ({matches: false, addEventListener(){}}); w.scrollTo = () => {}; w.HTMLElement.prototype.scrollIntoView = function(){};
    w.fetch = async u => { const p = path.join(dir, u); return fs.existsSync(p) ? {ok: true, status: 200, text: async () => fs.readFileSync(p, 'utf8'), json: async () => JSON.parse(fs.readFileSync(p, 'utf8'))} : {ok: false, status: 404}; };
  }});
const w = dom.window, d = w.document;
const wait = ms => new Promise(r => setTimeout(r, ms));
const idx = JSON.parse(fs.readFileSync(path.join(dir, 'docs/index.json'), 'utf8'));
const docHtml = k => fs.readFileSync(path.join(dir, 'docs', k + '.html'), 'utf8');
function checkHref(h, where){
  const m = h.match(/^#doc-([a-z0-9-]+?)(?:--(.+))?$/);
  if (m){
    if (!idx.docs.find(x => x.key === m[1])) return errors.push(`${where}: unknown doc ${h}`);
    if (m[2] && !docHtml(m[1]).includes(`id="${m[2]}"`)) errors.push(`${where}: missing anchor ${h}`);
    if (!m[2]) warn.push(`${where}: doc link without section ${h}`);
    return;
  }
  const id = h.slice(1);
  if (h.startsWith('#') && !w.CH.find(c => c.id === id) && id !== 'home') errors.push(`${where}: bad route ${h}`);
}
const go = async h => { w.location.hash = h; w.dispatchEvent(new w.HashChangeEvent('hashchange')); await wait(40); };
(async () => {
  await wait(100);
  if (d.querySelectorAll('.doclist a').length !== idx.docs.length) errors.push('home: doc list count ' + d.querySelectorAll('.doclist a').length);
  let links = 0, terms = 0;
  for (const c of w.CH){
    await go(c.id);
    d.querySelectorAll('.guide a, .nextq a').forEach(a => { links++; checkHref(a.getAttribute('href'), c.id + ' guide'); });
    if (!d.querySelector('.guide')) errors.push(c.id + ': no guide');
    if (!d.querySelector('.nextq')) errors.push(c.id + ': no next question');
    for (let i = 0; i < c.steps.length; i++){
      d.querySelector(`#dots button[data-i="${i}"]`).click();
      const src = d.querySelector('#text .src');
      if (!src) { errors.push(`${c.id} step ${i + 1}: no Đọc thêm`); continue; }
      const as = src.querySelectorAll('a');
      const pieces = src.textContent.replace(/^Đọc thêm:\s*/, '').split('·').length;
      if (as.length < pieces) errors.push(`${c.id} step ${i + 1}: ${pieces - as.length} reference(s) without link: ${src.textContent}`);
      as.forEach(a => { links++; checkHref(a.getAttribute('href'), `${c.id} step ${i + 1}`); });
      const t = d.querySelectorAll('#text .term'); terms += t.length;
      if (t[0]) { t[0].click(); if (d.getElementById('tip').hidden) errors.push(`${c.id}: tip not shown`); else d.querySelectorAll('#tip a').forEach(a => checkHref(a.getAttribute('href'), c.id + ' tip')); }
      if (/undefined|NaN/.test(d.getElementById('text').textContent)) errors.push(`${c.id} step ${i + 1}: undefined`);
    }
    // "Xem lại" in self-check answers: every piece linked; "Bước N" links jump to that step
    let reviews = 0;
    d.querySelectorAll('details .src').forEach(src => {
      reviews++;
      const pieces = src.textContent.replace(/^Xem lại:\s*/, '').split('·').length;
      const as = src.querySelectorAll('a');
      if (as.length < pieces) errors.push(`${c.id}: Xem lại without link: ${src.textContent}`);
      as.forEach(a => { links++; if (!a.dataset.step) checkHref(a.getAttribute('href'), c.id + ' review'); });
    });
    d.querySelectorAll('a[data-step]').forEach(a => { if (!(+a.dataset.step >= 1 && +a.dataset.step <= c.steps.length)) errors.push(`${c.id}: link to step ${a.dataset.step} of ${c.steps.length}`); });
    const sl = d.querySelector('details .src a[data-step]');
    if (sl) { sl.click(); const want = +sl.dataset.step; if (!d.querySelector(`#dots button[aria-current="true"][data-i="${want - 1}"]`)) errors.push(`${c.id}: step link to ${want} did not move`); }
    if (reviews && c !== w.CH[0] && !d.querySelector('details .src a')) errors.push(c.id + ': no review links');
  }
  for (const f of ['index.html', 'engine/course.css'])
    if (/fonts\.googleapis|https?:\/\/(?!www\.w3\.org)/.test(fs.readFileSync(file(f), 'utf8').replace(/<!--[\s\S]*?-->/g, ''))) errors.push(f + ': external resource');
  let docLinks = 0;
  for (const doc of idx.docs){
    await go('doc-' + doc.key);
    const art = d.getElementById('doc');
    if (!art || art.textContent.startsWith('Đang tải') || art.textContent.startsWith('Không tải')) { errors.push('reader ' + doc.key + ': ' + (art && art.textContent.slice(0, 60))); continue; }
    art.querySelectorAll('a[href^="#"]').forEach(a => { docLinks++; checkHref(a.getAttribute('href'), 'doc ' + doc.key); });
  }
  await go(w.COURSE.readerCheck);
  if (!d.querySelector('.hit')) errors.push('reader: anchor not highlighted ' + w.COURSE.readerCheck);
  const lastCh = w.CH[w.CH.length - 1].id;
  if (!d.querySelector(`.crumb a[href="#${lastCh}"]`)) errors.push('reader: back-to-chapter link missing');
  console.log(`checked ${links} course links, ${docLinks} in-doc links, ${terms} term buttons`);
  const cw = warn.filter(x => !x.startsWith("doc ")); console.log("course links without section:", cw.length, cw.slice(0, 20).join("\n"));
  console.log(errors.length ? 'ERRORS:\n' + [...new Set(errors)].join('\n') : 'NO ERRORS');
  w.close(); process.exit(0);
})();
