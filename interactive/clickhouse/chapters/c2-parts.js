/* Chapter 2: parts and merges. Sources: storage internals §5, §7; fundamentals §4.2; measurements E0, E1. */
{
const {T, box, chip, curve, g, esc, fmt} = L;
const A = {name: '202612_1_1_0', lane: 0, rows: ['7 · 09:00', '7 · 09:01', '9 · 09:02']};
const B = {name: '202612_2_2_0', lane: 0, rows: ['7 · 10:00', '9 · 10:01']};
const C = {name: '202612_1_2_1', lane: 0, rows: ['7 · 09:00', '7 · 09:01', '7 · 10:00', '9 · 09:02', '9 · 10:01']};
const D = {name: '202612_3_3_0', lane: 0, rows: ['7 · 31/12']};
const E = {name: '202701_4_4_0', lane: 1, rows: ['7 · 01/01']};
const F = {name: '202612_1_3_2', lane: 0, rows: ['7 · 09:00', '7 · 09:01', '7 · 10:00', '7 · 31/12', '9 · 09:02', '9 · 10:01']};
const LANE_Y = [150, 330], CW = 150, GAP = 22;

function part(p, x, y, cls, showName){
  const h = 30 + p.rows.length * 17, st = p.st;
  const label = {new: 'Active · mới', act: 'Active', src: 'đang merge', old: 'Outdated'}[st];
  let name = esc(p.name);
  if (showName){
    const [pa, mi, ma, lv] = p.name.split('_');
    name = `<tspan fill="var(--acc)">${pa}</tspan>_${mi}_${ma}_<tspan fill="var(--acc)">${lv}</tspan>`;
  }
  return g(cls, `<g opacity="${st === 'old' ? 0.45 : 1}">` +
    box(x, y, CW, h, {stroke: st === 'new' ? 'var(--acc)' : 'currentColor', sw: st === 'new' ? 3 : 2, dash: st === 'old'}) +
    T(x + 12, y + 20, name, {bold: true, raw: true}) +
    L.line(x, y + 28, x + CW, y + 28, {op: 0.25, w: 1}) +
    p.rows.map((r, k) => T(x + 12, y + 44 + k * 17, r)).join('') +
    T(x, y + h + 16, label + (p.note ? ' · ' + p.note : ''), {size: 12, fill: st === 'new' ? 'var(--acc)' : 'var(--mute)'}) + '</g>');
}
function scene(s, c){
  let out = '';
  ['Partition 202612 (tháng 12/2026)', 'Partition 202701 (tháng 1/2027)'].forEach((t, k) =>
    out += `<rect x="8" y="${LANE_Y[k] - 26}" width="704" height="${k ? 82 : 170}" rx="10" fill="var(--bg)" opacity=".6"/>` +
      T(20, LANE_Y[k] - 8, t, {size: 12, fill: 'var(--mute)'}));
  if (s.batch){
    out += g(c.anim, T(20, 28, s.batch.label + ' gửi tới server', {bold: true}) +
      s.batch.rows.map((r, k) => chip(20 + k * 104, 40, 96, r, {size: 13})).join('') +
      T(36 + s.batch.rows.length * 104, 58, '→ sắp xếp → part', {fill: 'var(--mute)'}));
  }
  const xs = [0, 0];
  const pos = s.parts.map(p => { const x = 20 + xs[p.lane] * (CW + GAP); xs[p.lane]++; return [x, LANE_Y[p.lane]]; });
  if (s.merge){
    const [a, b, t] = s.merge, [tx, ty] = pos[t];
    [a, b].forEach(i => { const [x, y] = pos[i]; out += g(c.anim, curve(x + CW, y + 40, tx - 4, ty + 40)); });
    out += T(tx, ty - 8, 'merge', {size: 12, bold: true, fill: 'var(--acc)'});
  }
  out += s.parts.map((p, i) => part(p, pos[i][0], pos[i][1], p.st === 'new' ? c.anim : '', s.name)).join('');
  return out;
}
const S = (o) => Object.assign(o, {draw: c => scene(o, c)});
const steps = [
 S({t: 'Một INSERT tạo một part',
  p: 'Client gửi 3 dòng chưa theo thứ tự. Server sắp xếp theo <code>ORDER BY (tenant_id, event_time)</code>, ghi vào thư mục tạm <code>tmp_insert_…</code>, rồi đổi tên thành part <b>202612_1_1_0</b> ở trạng thái Active. Từ lúc đó SELECT mới thấy dữ liệu.',
  trap: 'Part <b>không bao giờ bị sửa tại chỗ</b>. Mọi thay đổi về sau đều tạo part mới.', src: 'Storage internals §5.1',
  batch: {label: 'INSERT #1', rows: ['9 · 09:02', '7 · 09:00', '7 · 09:01']}, parts: [{...A, st: 'new'}]}),
 S({t: 'INSERT thứ hai tạo part thứ hai',
  p: 'Lần ghi tiếp không chèn vào part cũ mà tạo part <b>202612_2_2_0</b> riêng, cũng đã sắp xếp. Mỗi part tự sắp xếp, nhưng giữa hai part <b>không có thứ tự chung</b>.',
  trap: 'Bảng không phải một file đã sắp xếp. SELECT phải đọc mọi part còn Active.', src: 'Storage internals §1, §5',
  batch: {label: 'INSERT #2', rows: ['9 · 10:01', '7 · 10:00']}, parts: [{...A, st: 'act'}, {...B, st: 'new'}]}),
 S({t: 'Đọc tên part',
  p: 'Tên có 4 phần: <b>partition</b> (tháng 12/2026), <b>block nhỏ nhất</b>, <b>block lớn nhất</b>, và <b>level</b> (số lần đã merge). Mỗi INSERT nhận một số block tăng dần; part mới từ INSERT có level 0.',
  trap: 'Đã chạy thật trên 25.8.1.5101: hai INSERT cho đúng <code>202612_1_1_0</code> và <code>202612_2_2_0</code>.', src: 'Fundamentals §4.2 · Số đo E0',
  name: true, parts: [{...A, st: 'act'}, {...B, st: 'act'}]}),
 S({t: 'Merge trộn hai luồng đã sắp xếp',
  p: 'Ở nền, merge đọc A và B <b>song song</b>, trộn như bước cuối của merge sort, rồi ghi <b>202612_1_2_1</b>: phủ block 1 tới 2, level tăng lên 1. Các dòng của tenant 7 từ hai part giờ nằm liền nhau.',
  trap: 'Merge cần chỗ trống: A, B và C cùng tồn tại trong lúc merge chạy.', src: 'Storage internals §7.1',
  parts: [{...A, st: 'src'}, {...B, st: 'src'}, {...C, st: 'new'}], merge: [0, 1, 2]}),
 S({t: 'Part cũ chưa biến mất ngay',
  p: 'Sau merge, C là Active; A và B chuyển sang <b>Outdated</b>. SELECT đang chạy vẫn đọc A và B từ ảnh chụp lúc nó bắt đầu, nên không sai. Part Outdated bị xóa sau khoảng <b>480 giây</b> (<code>old_parts_lifetime</code>).',
  trap: 'Đừng xóa tay part Outdated khi đĩa đầy: một query có thể đang đọc nó, và server sẽ tự dọn.', src: 'Storage internals §5.2',
  parts: [{...A, st: 'old'}, {...B, st: 'old'}, {...C, st: 'act'}]}),
 S({t: 'Một INSERT chạm hai tháng tạo hai part',
  p: 'INSERT #3 có một dòng ngày 31/12 và một dòng ngày 01/01. Một part <b>chỉ thuộc một partition</b>, nên server tách làm hai: <b>202612_3_3_0</b> và <b>202701_4_4_0</b>.',
  trap: 'Không có quy tắc "một INSERT = một part". Số part phụ thuộc số partition và kích thước block.', src: 'Storage internals §5.1',
  batch: {label: 'INSERT #3', rows: ['7 · 01/01', '7 · 31/12']}, parts: [{...C, st: 'act'}, {...D, st: 'new'}, {...E, st: 'new'}]}),
 S({t: 'Merge chỉ gộp part liền nhau, cùng partition',
  p: 'C (block 1–2) và D (block 3) liền nhau trong cùng partition, nên được gộp thành <b>202612_1_3_2</b>. Part tháng 01/2027 ở partition khác, nên <b>không bao giờ</b> được merge với chúng.',
  trap: 'Partition quá vụn (ví dụ mỗi tenant một partition) làm mỗi partition có ít part để gộp, và tổng số part vẫn cao.', src: 'Storage internals §7.1, §7.2',
  parts: [{...C, st: 'src'}, {...D, st: 'src'}, {...E, st: 'act', note: 'khác partition'}, {...F, st: 'new'}], merge: [0, 1, 3]}),
 {t: 'Quá nhiều part',
  p: 'Ghi lẻ tẻ thì part sinh ra nhanh hơn merge kịp gộp. Khi một partition có hơn <b>1.000</b> part Active, INSERT bị làm chậm có chủ ý. Hơn <b>3.000</b> thì INSERT bị từ chối với lỗi <code>Too many parts</code>. Phần mô phỏng ở dưới cho bạn tự thấy.',
  trap: 'Tăng ngưỡng không sửa được gì: merge vẫn tụt lại. Hãy gom batch.', src: 'Storage internals §5.3 · Số đo E1',
  draw: c => {
    let out = T(20, 30, 'Mỗi ô là một part nhỏ. Một partition, hàng trăm INSERT mỗi giây.', {bold: true, size: 15});
    for (let k = 0; k < 120; k++)
      out += g(k > 100 ? c.anim : '', box(20 + (k % 24) * 28, 56 + Math.floor(k / 24) * 26, 22, 18, {r: 3, sw: 1.5, stroke: k > 100 ? 'var(--acc)' : 'currentColor'}), (k - 100) * 0.02);
    out += T(20, 210, '1.000 part → INSERT bị làm chậm (parts_to_delay_insert)', {fill: 'var(--warn)', bold: true});
    out += T(20, 236, '3.000 part → INSERT bị từ chối (parts_to_throw_insert)', {fill: 'var(--acc)', bold: true});
    out += T(20, 280, 'Số đo thật: 200.000 dòng theo batch 100 dòng → 2.000 part, chậm hơn khoảng 36 lần ghi một lần.', {size: 13});
    return out;
  }},
];

/* ---------- simulation ---------- */
const TMAX = 120, DELAY = 1000, THROW = 3000, YMAX = 3600;
let sim, timer = null, st = {rate: 200, cap: 117, batch: false}, root = null, save = () => {};
function newSim(){ sim = {t: 0, parts: 1, hist: [1]}; }
function tick(){
  if (sim.t >= TMAX){ stop(); return; }
  let r = st.batch ? 1 : st.rate, state = 'ok';
  if (sim.parts >= THROW){ r = 0; state = 'bad'; } else if (sim.parts >= DELAY){ r /= 2; state = 'warn'; }
  sim.parts = Math.max(1, sim.parts + r - Math.min(st.cap, sim.parts - 1));
  sim.t++; sim.hist.push(sim.parts);
  draw(state);
}
function draw(state){
  if (!root) return;
  const svg = root.querySelector('#c2chart'), w = 600, h = 300, Lm = 46, Bm = 26;
  const x = t => Lm + (w - Lm - 10) * t / TMAX, y = v => h - Bm - (h - Bm - 10) * Math.min(v, YMAX) / YMAX;
  let out = L.line(Lm, h - Bm, w - 10, h - Bm, {op: 0.5});
  [[DELAY, '1.000: INSERT bị làm chậm', 'var(--warn)'], [THROW, '3.000: INSERT bị từ chối', 'var(--acc)']].forEach(([v, t, c]) =>
    out += L.line(Lm, y(v), w - 10, y(v), {c, dash: true}) + T(Lm + 6, y(v) - 6, t, {fill: c}));
  [0, 30, 60, 90, 120].forEach(t => out += T(x(t), h - 6, t + 's', {anchor: t === 120 ? 'end' : t === 0 ? 'start' : 'middle', size: 12, op: 0.7}));
  [0, 1000, 2000, 3000].forEach(v => out += T(Lm - 6, y(v) + 4, fmt(v), {anchor: 'end', size: 12, op: 0.7}));
  out += `<polyline points="${sim.hist.map((v, t) => x(t).toFixed(1) + ',' + y(v).toFixed(1)).join(' ')}" fill="none" stroke="currentColor" stroke-width="3"/>`;
  svg.innerHTML = out;
  const p = Math.round(sim.parts), s = root.querySelector('#c2status');
  s.textContent = state === 'bad' ? `${fmt(p)} part: INSERT bị từ chối` : state === 'warn' ? `${fmt(p)} part: INSERT đang bị làm chậm` : `${fmt(p)} part: bình thường`;
  s.style.color = state === 'bad' ? 'var(--acc)' : state === 'warn' ? 'var(--warn)' : '';
  root.querySelector('#c2rateV').textContent = st.batch ? '1 (đã gom batch)' : st.rate;
  root.querySelector('#c2capV').textContent = st.cap;
  const net = (st.batch ? 1 : st.rate) - st.cap;
  root.querySelector('#c2exp').textContent = st.batch
    ? 'Gom batch: chỉ 1 part mới mỗi giây, merge theo kịp dễ dàng. Đổi lại dữ liệu trễ thêm tối đa khoảng 1 giây.'
    : net > 0 ? `Mỗi giây sinh ${st.rate} part, merge chỉ giảm được ${st.cap}: số part tăng khoảng ${net} mỗi giây tới khi chạm ngưỡng.`
      : 'Merge giảm được nhiều hơn tốc độ sinh part, nên số part không tích tụ.';
}
function start(){ if (!timer){ timer = setInterval(tick, 120); root.querySelector('#c2play').textContent = 'Tạm dừng'; } }
function stop(){ clearInterval(timer); timer = null; if (root) root.querySelector('#c2play').textContent = sim.t >= TMAX ? 'Hết 2 phút' : 'Tiếp tục'; }

const E1 = [['Batch 100 dòng', 2000, 6.59], ['Batch 1.000', 200, 0.72], ['Batch 10.000', 20, 0.23], ['Một lần 200.000', 1, 0.18]];
CH.push({
  id: 'parts', short: 'Part và merge', title: 'Part và merge',
  hook: 'Mỗi INSERT là một part; merge gộp dần; quá nhiều part thì bị chặn',
  lede: 'Mỗi lần ghi, ClickHouse không sửa dữ liệu cũ mà đặt thêm một <b>part</b> mới đã sắp xếp. Ở nền, các part nhỏ được trộn thành part lớn. Điều đó quyết định cách bạn phải ghi dữ liệu.',
  steps,
  need: [{"src": "Chương 1", "t": "lưu theo cột và sắp xếp theo ORDER BY"}],
  goals: ["Đọc tên một part và nói nó từ đâu ra", "Giải thích merge gộp gì và vì sao cần chỗ trống", "Chọn cách ghi để tránh lỗi Too many parts"],
  next: "Mỗi part đã được sắp xếp, nhưng một part có thể chứa hàng triệu dòng. Làm sao ClickHouse biết vùng nào cần đọc mà không đọc hết?",
  extra: () => `
  <section class="band dark"><div class="wrap two">
    <div>
      <h2>Thử: ghi nhanh hơn merge thì sao?</h2>
      <p class="lede">Số part active của <b>một partition</b> trong 2 phút.</p>
      <label for="c2rate">INSERT mỗi giây: <span class="val" id="c2rateV"></span></label><input type="range" id="c2rate" min="1" max="500">
      <label for="c2cap">Merge giảm được (part mỗi giây): <span class="val" id="c2capV"></span></label><input type="range" id="c2cap" min="0" max="400">
      <label class="check"><input type="checkbox" id="c2batch"> Gom batch phía client: 1 INSERT mỗi giây</label>
      <div class="row"><button id="c2play" class="pri">Tạm dừng</button><button id="c2reset">Chạy lại</button></div>
      <p class="status" id="c2status"></p><p id="c2exp"></p>
    </div>
    <div class="hscroll"><svg id="c2chart" viewBox="0 0 600 300" role="img" aria-label="Số part active theo thời gian, ngưỡng 1.000 và 3.000" style="width:100%;height:auto"></svg>
      <p class="note">Mô hình đơn giản để thấy xu hướng, không phải ClickHouse thật: bỏ qua kích thước part, I/O, nhiều partition và việc merge chậm dần khi part lớn lên. Ngưỡng 1.000 và 3.000 là default thật của 25.8.</p></div>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Số đo thật: cùng 200.000 dòng, các kích thước batch</h2>
    <div class="bars">${E1.map(([n, p, s]) => `<div class="bar"><b>${n}</b><span class="track"><span class="fill" style="width:${Math.max(0.6, s / 6.59 * 100)}%"></span></span><span class="num">${s.toFixed(2)} s · ${fmt(p)} part</span></div>`).join('')}</div>
    <p class="note">ClickHouse 25.8.1.5101, một node, 8 CPU, 8 GB. Thí nghiệm E1, lần chạy r3. Thanh = thời gian ghi tổng.</p>
    <h2 style="margin-top:28px">Tình huống: 500 INSERT mỗi giây, mỗi INSERT 1 dòng</h2>
    <p>Log báo <code>Too many parts</code>. Đồng nghiệp đề xuất tăng <code>parts_to_throw_insert</code> lên 10.000. Viết câu trả lời trước khi mở.</p>
    <details><summary>Đối chiếu</summary>
      <p>500 INSERT mỗi giây là 500 part mỗi giây cho một partition. Merge không theo kịp, nên tới 1.000 part thì bị làm chậm, tới 3.000 thì bị từ chối.</p>
      <p><b>Không tăng ngưỡng:</b> ngưỡng chỉ là chuông báo. Merge vẫn tụt lại, số part tiếp tục tăng, và mọi SELECT phải mở nhiều part hơn.</p>
      <p><b>Sửa:</b> (1) gom batch ở client, ví dụ mỗi giây hoặc mỗi 10.000 dòng; (2) bật <code>async_insert = 1</code>, giữ <code>wait_for_async_insert = 1</code>. Async insert chỉ gom được khi có nhiều INSERT <b>đồng thời</b>: số đo E2 cho thấy một client gửi tuần tự vẫn tạo mỗi INSERT một part.</p>
    </details>
    <h2 style="margin-top:28px">Tự kiểm tra</h2>
    ${[['Một INSERT chứa dữ liệu của 3 tháng. Tối thiểu bao nhiêu part?', '<b>3 part</b>: một part chỉ thuộc một partition. INSERT lớn hơn một block (khoảng 1 triệu dòng) thì còn nhiều hơn.', 'Bước 6'],
       ['Sau khi merge A, B thành C, đĩa trống thêm ngay bằng A + B?', '<b>Không.</b> A và B chuyển Outdated, còn trên đĩa khoảng 480 giây. Trong lúc merge, dung lượng còn tăng vì A, B và C cùng tồn tại.', 'Bước 4, 5'],
       ['Có 1_1, 2_2, 3_3. Merge gộp được 1_1 với 3_3 mà bỏ qua 2_2 không?', '<b>Không.</b> Part ghi khoảng block liên tục mà nó phủ, nên merge chỉ gộp các part có số block liền nhau.', 'Bước 3, 7']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(r, sv, extra){
    root = r; save = sv;
    if (extra && extra.c2) st = extra.c2;
    const rate = r.querySelector('#c2rate'), cap = r.querySelector('#c2cap'), b = r.querySelector('#c2batch');
    rate.value = st.rate; cap.value = st.cap; b.checked = st.batch;
    const upd = () => { st = {rate: +rate.value, cap: +cap.value, batch: b.checked}; draw('ok'); save(); };
    [rate, cap, b].forEach(e => e.addEventListener('input', upd));
    r.querySelector('#c2play').addEventListener('click', () => timer ? stop() : sim.t < TMAX && start());
    r.querySelector('#c2reset').addEventListener('click', () => { stop(); newSim(); draw('ok'); start(); });
    newSim(); draw('ok'); start();
  },
  destroy(){ clearInterval(timer); timer = null; root = null; },
  state: () => ({c2: st}),
});
}
