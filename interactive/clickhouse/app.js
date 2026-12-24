/* Course engine: hash routing, step-through diagrams, document reader, glossary popovers,
   chapter guidance, state across republish. Documents come from docs/ (built by build_docs.py). */
{
const $ = i => document.getElementById(i);
const {esc} = L;
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const view = $('view');
const steps = {};            // chapter id -> current step index
let current = null;          // current chapter object
let cur = 0;
let DOCS = null;             // index.json once loaded
let lastChapter = null;      // for "back to the chapter" in the reader
let pendingExtra = null;

const opened = new Set();     // chapters whose widgets were initialised this session
function save(){
  window.claude?.hot?.snapshot?.(() => {
    const extra = Object.assign({}, pendingExtra || {});
    CH.forEach(c => { if (opened.has(c.id)) Object.assign(extra, c.state?.() || {}); });
    return {steps, extra, last: lastChapter};
  });
}

/* ---------- Document index and reference resolution ---------- */
const NAMES = [
  ['Cluster internals', 'cluster-internals'], ['Source walkthrough', 'source-walkthrough'], ['Storage internals', 'storage-internals'],
  ['Query execution', 'query-execution'], ['Reasoning cases', 'reasoning-cases'], ['Write path', 'write-consistency'],
  ['Fundamentals', 'fundamentals'], ['Engines', 'engines'], ['Functions', 'functions'], ['Performance', 'performance'],
  ['Lifecycle', 'lifecycle-internals'], ['SQL/types', 'sql'], ['Ingestion', 'ingestion-formats'], ['Operations', 'operations'],
  ['Security', 'security'], ['Production', 'production'], ['Số đo', 'measurements'], ['Lab', 'internals-lab'], ['Glossary', 'glossary'],
];
const docOf = k => DOCS?.docs.find(d => d.key === k);
function sectionHref(key, tok){
  const d = docOf(key);
  if (!d) return null;
  if (key === 'internals-lab' && /^[SC]\d/.test(tok)) return `#doc-${key}--quan-sat-that-ngay-2026-12-10`;
  if (key === 'reasoning-cases' && /^[A-D]$/.test(tok)){
    const s = d.sections.find(x => x.text.includes('Tình huống ' + tok));
    return s ? `#doc-${key}--${s.id}` : `#doc-${key}`;
  }
  const s = d.sections.find(x => x.num === tok) || d.sections.find(x => x.num && x.num.startsWith(tok + '.'));
  return s ? `#doc-${key}--${s.id}` : `#doc-${key}`;
}
/* "Storage internals §5.1, §9 · Số đo E1 · Chương 3" -> links */
function refs(src){
  return src.split('·').map(piece => {
    piece = piece.trim();
    const ch = piece.match(/^Chương\s+(\d+)$/);
    if (ch){ const c = CH[+ch[1] - 1]; return c ? `<a href="#${c.id}">Chương ${ch[1]}: ${esc(c.title)}</a>` : esc(piece); }
    const st = piece.match(/^Bước\s+([\d,\s–]+)$/);
    if (st && current) return 'Bước ' + st[1].replace(/\d+/g, n => `<a href="#${current.id}" data-step="${n}">${n}</a>`);
    const hit = NAMES.find(([n]) => piece.startsWith(n));
    if (!hit || !DOCS) return esc(piece);
    const [name, key] = hit;
    const rest = piece.slice(name.length);
    const toks = [...rest.matchAll(/§\s?(\d+(?:\.\d+)*)|\b(E\d+b?)\b|\b([SC]\d{2})\b|\b([A-D])\b/g)].map(m => m[1] || m[2] || m[3] || m[4]);
    if (!toks.length) return `<a href="#doc-${key}">${esc(piece)}</a>`;
    const extra = rest.match(/\(([^)]*)\)/);
    return `<a href="${sectionHref(key, toks[0])}">${esc(name)} ${esc(rest.trim().split(',')[0].replace(/\(.*$/, '').trim())}</a>` +
      toks.slice(1).map(t => `, <a href="${sectionHref(key, t)}">${/^\d/.test(t) ? '§' + t : t}</a>`).join('') +
      (extra ? ` <span class="muted">(${esc(extra[1])})</span>` : '');
  }).join(' · ');
}

CH.refs = refs;

/* ---------- Glossary popovers ---------- */
let TERMS = [];
function buildTerms(){
  TERMS = [];
  (DOCS?.glossary || []).forEach((g, i) => g.aliases.forEach(a => TERMS.push({a, i})));
  TERMS.sort((x, y) => y.a.length - x.a.length);
}
const isWord = ch => !!ch && /[\p{L}\p{N}_]/u.test(ch);
function markTerms(root){
  if (!TERMS.length) return;
  const used = new Set();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: n => n.parentElement.closest('code,a,button,.trap b,.stepno,.src') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT});
  const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
  let count = 0;
  for (const node of nodes){
    if (count >= 6) break;
    const text = node.nodeValue, low = text.toLowerCase();
    for (const {a, i} of TERMS){
      if (used.has(i)) continue;
      const at = low.indexOf(a.toLowerCase());
      if (at < 0 || isWord(text[at - 1]) || isWord(text[at + a.length])) continue;
      used.add(i); count++;
      const after = node.splitText(at); after.splitText(a.length);
      const b = document.createElement('button');
      b.className = 'term'; b.dataset.g = i; b.textContent = after.nodeValue; b.type = 'button';
      b.setAttribute('aria-haspopup', 'dialog');
      after.replaceWith(b);
      break;   // one term per text node keeps offsets simple
    }
  }
}
const tip = document.createElement('div');
tip.id = 'tip'; tip.setAttribute('role', 'dialog'); tip.hidden = true;
document.body.append(tip);
function showTip(btn){
  const g = DOCS.glossary[+btn.dataset.g];
  tip.innerHTML = `<p><b>${esc(g.term)}</b></p><p>${esc(g.meaning)}</p>` +
    (g.confuse ? `<p class="muted small">Dễ nhầm với: ${esc(g.confuse)}</p>` : '') +
    (g.link ? `<p><a href="${g.link}">Đọc giải thích đầy đủ →</a></p>` : '') + `<button type="button" id="tipx" aria-label="Đóng">Đóng</button>`;
  tip.hidden = false;
  const r = btn.getBoundingClientRect();
  const w = Math.min(340, innerWidth - 24);
  tip.style.width = w + 'px';
  tip.style.left = Math.max(12, Math.min(innerWidth - w - 12, r.left + scrollX)) + 'px';
  tip.style.top = (r.bottom + scrollY + 8) + 'px';
  $('tipx').addEventListener('click', hideTip);
  tip.querySelector('a')?.focus();
}
function hideTip(){ tip.hidden = true; }
document.addEventListener('click', e => {
  const t = e.target.closest('.term');
  if (t){ e.preventDefault(); showTip(t); return; }
  if (!e.target.closest('#tip')) hideTip();
});
addEventListener('keydown', e => { if (e.key === 'Escape') hideTip(); });

/* ---------- Home ---------- */
const PATH = [
  ['Bắt đầu', 'Chương 1–2: dữ liệu nằm trên đĩa thế nào.'],
  ['Đọc', 'Chương 3: vì sao một query đọc ít hay nhiều.'],
  ['Ghi', 'Chương 4–5: OK nghĩa là gì, replica và Keeper.'],
  ['Tính', 'Chương 6–7: RAM của GROUP BY, JOIN, và số liệu mới nhất.'],
];
function home(){
  current = null;
  document.title = 'ClickHouse từ đầu';
  const ORDER = ['roadmap', 'fundamentals', 'storage-internals', 'write-consistency', 'engines', 'query-execution', 'performance',
    'lifecycle-internals', 'cluster-internals', 'sql', 'functions', 'ingestion-formats', 'operations', 'security', 'production',
    'measurements', 'reasoning-cases', 'source-walkthrough', 'internals-lab', 'glossary'];
  const rank = k => { const i = ORDER.indexOf(k); return i < 0 ? ORDER.length : i; };
  const docs = DOCS ? [...DOCS.docs].sort((a, b) => rank(a.key) - rank(b.key)) : [];
  view.innerHTML = `
  <section class="band hero"><div class="wrap">
    <h1>ClickHouse từ đầu</h1>
    <p class="lede">Một khóa học bằng sơ đồ: mỗi ý tưởng là một hình bạn bấm qua từng bước. Khóa học là lối vào có dẫn dắt; khi muốn đi sâu, mỗi bước có link "Đọc thêm" tới đúng mục trong bộ tài liệu đầy đủ ngay trong trang này.</p>
    <div class="grid4">${PATH.map(([a, b], i) => `<div class="card"><p class="stepno">${i + 1}. ${a}</p><p class="small">${b}</p></div>`).join('')}</div>
  </div></section>
  <section class="band" style="padding-top:0"><div class="wrap">
    <h2>Các chương</h2>
    <div class="chapters">${CH.map((c, i) => `
      <a class="chap" href="#${c.id}"><span class="num">${i + 1}</span>
        <span><b>${esc(c.title)}</b><br><span class="muted">${esc(c.hook)}</span></span>
        <span class="muted small">${c.steps.length} bước${steps[c.id] != null ? ' · đang ở bước ' + (steps[c.id] + 1) : ''}</span></a>`).join('')}</div>
  </div></section>
  <section class="band dark"><div class="wrap">
    <h2>Tài liệu đầy đủ</h2>
    <p class="lede">Dựng từ chính các file Markdown của bộ tài liệu (docs/clickhouse), cùng anchor với site tài liệu. Đọc theo thứ tự lộ trình, hoặc tra khi khóa học trỏ tới.</p>
    <div class="doclist">${docs.length ? docs.map(d => `<a href="#doc-${d.key}">${esc(d.title)}</a>`).join('') : '<p>Đang tải danh sách tài liệu…</p>'}</div>
    <p class="note">Mốc phiên bản 25.8.1.5101-lts. Tài liệu và khóa học đều đã qua review độc lập. Thư viện xếp theo thứ tự nên đọc, bắt đầu từ lộ trình.</p>
  </div></section>`;
  window.scrollTo(0, 0);
}

/* ---------- Chapter ---------- */
function chapter(c){
  current?.destroy?.();
  current = c; lastChapter = c.id;
  cur = steps[c.id] ?? 0;
  const i = CH.indexOf(c), prev = CH[i - 1], next = CH[i + 1];
  document.title = c.title + ' · ClickHouse từ đầu';
  view.innerHTML = `
  <section class="band"><div class="wrap">
    <p class="crumb"><a href="#home">ClickHouse từ đầu</a> · Chương ${i + 1}</p>
    <h1>${esc(c.title)}</h1>
    <p class="lede">${c.lede}</p>
    ${c.need ? `<div class="guide">
      <div><p class="stepno">Cần biết trước</p><ul>${c.need.map(n => `<li>${n.src ? refs(n.src) + ': ' : ''}${esc(n.t)}</li>`).join('')}</ul></div>
      <div><p class="stepno">Học xong bạn làm được</p><ul>${c.goals.map(gl => `<li>${esc(gl)}</li>`).join('')}</ul></div>
    </div>` : ''}
  </div></section>
  <section class="band" style="padding-top:0" aria-label="Sơ đồ từng bước"><div class="wrap stage">
    <div><figure class="fig"><svg id="svg" viewBox="${c.vb || '0 0 720 420'}" role="img"></svg></figure><p class="note mobhint">Vuốt ngang trên sơ đồ để xem hết.</p></div>
    <div class="side">
      <div class="dots" id="dots" role="tablist" aria-label="Các bước">
        ${c.steps.map((s, k) => `<button role="tab" data-i="${k}" aria-label="Bước ${k + 1}: ${esc(s.t)}">${k + 1}</button>`).join('')}
      </div>
      <div id="text" aria-live="polite"></div>
      <div class="row">
        <button id="prev">← Trước</button><button id="next" class="pri">Bước tiếp →</button>
        <button id="replay" title="Phát lại bước này (R)">Phát lại</button>
      </div>
      <p class="note">Từ có gạch chân chấm là thuật ngữ: bấm để xem nghĩa. Phím <span class="kbd">←</span> <span class="kbd">→</span> chuyển bước.</p>
    </div>
  </div></section>
  ${c.extra ? c.extra() : ''}
  ${c.next ? `<section class="band"><div class="wrap"><div class="card nextq">
    <p class="stepno">Câu hỏi tiếp theo</p><p style="font-size:19px">${c.next}</p>
    ${next ? `<a class="btnlink" href="#${next.id}">Chương ${i + 2}: ${esc(next.title)} →</a>` : (c.nextSrc ? `<p>${refs(c.nextSrc)}</p>` : '')}
  </div></div></section>` : ''}
  <nav class="band pager wrap" aria-label="Chương">
    ${prev ? `<a href="#${prev.id}">← ${esc(prev.title)}</a>` : '<a href="#home">← Trang chủ</a>'}
    ${next ? `<a href="#${next.id}">${esc(next.title)} →</a>` : '<a href="#home">Về trang chủ</a>'}
  </nav>`;
  $('dots').addEventListener('click', e => { const b = e.target.closest('button'); if (b) go(+b.dataset.i); });
  $('prev').addEventListener('click', () => go(cur - 1));
  $('next').addEventListener('click', () => go(cur + 1));
  $('replay').addEventListener('click', () => render(true));
  render(false);
  c.init?.(view, save, pendingExtra);
  opened.add(c.id);
  if (pendingExtra) Object.keys(c.state?.() || {}).forEach(k => delete pendingExtra[k]);  // restored once
  window.scrollTo(0, 0);
}
function stepLink(e){
  const a = e.target.closest('a[data-step]');
  if (!a || !current) return;
  e.preventDefault();
  go(+a.dataset.step - 1);
  document.querySelector('.stage')?.scrollIntoView({behavior: reduce ? 'auto' : 'smooth', block: 'start'});
}
function go(k){ if (!current || k < 0 || k >= current.steps.length) return; cur = k; render(true); }
function render(animate){
  const c = current, s = c.steps[cur];
  steps[c.id] = cur;
  $('text').innerHTML = `<p class="stepno">Bước ${cur + 1} / ${c.steps.length}</p><h3>${s.t}</h3><p>${s.p}</p>` +
    (s.trap ? `<p class="trap"><b>Dễ nhầm:</b> ${s.trap}</p>` : '') +
    (s.src ? `<p class="src">Đọc thêm: ${refs(s.src)}</p>` : '');
  markTerms($('text'));
  $('dots').querySelectorAll('button').forEach((b, k) => b.setAttribute('aria-current', k === cur));
  $('prev').disabled = cur === 0;
  $('next').disabled = cur === c.steps.length - 1;
  const svg = $('svg');
  try { svg.innerHTML = L.defs + s.draw({anim: animate && !reduce ? 'anim' : ''}); }
  catch (err) { svg.innerHTML = L.T(20, 30, 'Không vẽ được bước này: ' + err.message, {fill: 'var(--acc)'}); }
  svg.setAttribute('aria-label', `Bước ${cur + 1}: ${s.t}`);
  hideTip();
  save();
}

/* ---------- Document reader ---------- */
const docCache = {};
async function reader(key, anchor){
  current?.destroy?.(); current = null;
  const d = docOf(key);
  if (!d){ view.innerHTML = `<section class="band"><div class="wrap"><h1>Không tìm thấy tài liệu</h1><p><a href="#home">Về trang chủ</a></p></div></section>`; return; }
  document.title = d.title + ' · Tài liệu';
  const back = lastChapter && CH.find(c => c.id === lastChapter);
  view.innerHTML = `
  <section class="band" style="padding-bottom:0"><div class="wrap">
    <p class="crumb"><a href="#home">ClickHouse từ đầu</a> · Tài liệu${back ? ` · <a href="#${back.id}">← Quay lại chương "${esc(back.title)}" (bước ${(steps[back.id] ?? 0) + 1})</a>` : ''}</p>
  </div></section>
  <section class="band"><div class="wrap reader">
    <nav class="toc" aria-label="Mục lục"><details${matchMedia('(min-width: 861px)').matches ? ' open' : ''}><summary class="stepno">Mục lục (${d.sections.length} mục)</summary>
      ${d.sections.map(s => `<a class="l${s.level}" href="#doc-${key}--${s.id}">${esc(s.text)}</a>`).join('')}
      <p class="note">Nguồn: ${esc(d.file)}</p></details></nav>
    <article class="doc" id="doc">Đang tải…</article>
  </div></section>`;
  try {
    if (!docCache[key]){
      const r = await fetch(`docs/${key}.html`);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      docCache[key] = await r.text();
    }
    const art = $('doc');
    if (!art) return;
    art.innerHTML = docCache[key];   // the artifact's own pre-rendered file
    art.querySelectorAll('table').forEach(t => { const w = document.createElement('div'); w.className = 'tbl'; t.replaceWith(w); w.append(t); });
    const target = anchor && document.getElementById(anchor);
    if (target){ target.classList.add('hit'); target.scrollIntoView(); } else window.scrollTo(0, 0);
  } catch (err) {
    $('doc').textContent = 'Không tải được tài liệu: ' + err.message;
  }
}

/* ---------- Router ---------- */
function route(){
  const id = location.hash.slice(1);
  const m = id.match(/^doc-([a-z0-9-]+?)(?:--(.+))?$/);
  if (m){ reader(m[1], m[2]); save(); return; }
  const c = CH.find(x => x.id === id);
  if (c) chapter(c); else { current?.destroy?.(); home(); }
  save();
}
addEventListener('hashchange', route);
view.addEventListener('click', stepLink);
addEventListener('keydown', e => {
  if (!current || e.target.matches('input,textarea,select')) return;
  if (e.key === 'ArrowRight') go(cur + 1);
  else if (e.key === 'ArrowLeft') go(cur - 1);
  else if (e.key === 'r' || e.key === 'R') render(true);
});

async function boot(d){
  d = d || {};
  Object.assign(steps, d.steps || {});
  for (const k in steps){ const c = CH.find(x => x.id === k); if (!c || !(steps[k] >= 0 && steps[k] < c.steps.length)) delete steps[k]; }
  pendingExtra = d.extra || null;
  lastChapter = d.last || null;
  try { const r = await fetch('docs/index.json'); if (r.ok){ DOCS = await r.json(); buildTerms(); } } catch (e) { DOCS = null; }
  route();
}
window.claude?.hot?.ready ? window.claude.hot.ready(boot) : boot(window.claude?.hot?.data ?? {});
}
