/* Chapter 4: statistics, estimates and plan choice. Sources: architecture §3.2, indexing §8, query optimization §3-4, lab L8. */
{
const {T, box, chip, arrow, g, fmt} = L;

function hist(c, o = {}){
  // a 10-bucket histogram of event times; o.newRows draws rows beyond the last bucket
  const x0 = 40, y0 = 300, w = 46;
  let out = L.line(x0, y0, 680, y0, {w: 1.5}) + L.line(x0, y0, x0, 60, {w: 1.5});
  const hs = [90, 120, 110, 130, 125, 140, 135, 150, 145, 160];
  hs.forEach((h, i) => { out += box(x0 + 6 + i * w, y0 - h, w - 8, h, {fill: 'var(--soft)', r: 3, sw: 1.5}); });
  out += T(x0 + 6, y0 + 22, 'EvTime cũ', {size: 12, fill: 'var(--mute)'}) + T(x0 + 6 + 9 * w, y0 + 22, 'bước cuối', {size: 12, fill: 'var(--mute)'});
  if (o.newRows) out += g(c.anim, box(x0 + 10 + 10 * w + 20, y0 - 150, 150, 150, {fill: 'var(--accbg)', stroke: 'var(--acc)', dash: true, r: 3}) +
    T(x0 + 10 + 10 * w + 95, y0 - 160, '50.000 dòng mới', {anchor: 'middle', size: 12, bold: true, fill: 'var(--acc)'}) +
    T(x0 + 10 + 10 * w + 95, y0 + 22, 'ngoài histogram', {anchor: 'middle', size: 12, fill: 'var(--acc)'}));
  return out;
}
function estBars(c, rows){
  let out = '';
  rows.forEach(([k, v], i) => {
    const w = Math.max(4, 520 * v / 50000);
    out += T(20, 74 + i * 64, k, {size: 13}) + g(c.anim, box(20, 84 + i * 64, w, 24, {fill: v >= 50000 ? 'var(--ok)' : 'var(--acc)', stroke: 'none', r: 4}), i * 0.1) +
      T(30 + w, 102 + i * 64, fmt(v) + ' dòng', {size: 13, bold: true});
  });
  return out;
}

const steps = [
 {t: 'Optimizer chọn plan theo chi phí ước lượng',
  p: 'Với một câu SQL có nhiều cách chạy (seek hay scan, nested loops hay hash join…), optimizer ước lượng chi phí từng cách và chọn cách rẻ nhất. Chi phí phụ thuộc trước hết vào <b>số dòng ước lượng</b> ở mỗi bước, và con số đó đến từ <b>thống kê</b>.',
  trap: 'Optimizer không chạy thử query. Ước lượng sai thì plan "tối ưu" cho dữ liệu tưởng tượng.',
  src: 'Architecture §3.2 · Indexing §8',
  draw: c => {
    let out = box(20, 60, 160, 60) + T(100, 96, 'Câu SQL', {anchor: 'middle', bold: true});
    out += arrow(184, 90, 250, 90) + box(254, 50, 200, 80, {stroke: 'var(--acc)', sw: 3}) + T(354, 84, 'Optimizer', {anchor: 'middle', bold: true}) + T(354, 106, 'ước lượng số dòng', {anchor: 'middle', size: 12});
    out += g(c.anim, box(254, 190, 200, 60, {fill: 'var(--soft)'}) + T(354, 226, 'Thống kê', {anchor: 'middle', bold: true}) + arrow(354, 188, 354, 134));
    out += g(c.anim, arrow(458, 90, 520, 90) + box(524, 50, 180, 80) + T(614, 84, 'Plan rẻ nhất', {anchor: 'middle', bold: true}) + T(614, 106, 'theo ước lượng', {anchor: 'middle', size: 12}), 0.2);
    return out;
  }},
 {t: 'Thống kê: histogram tối đa 200 bước',
  p: 'Mỗi thống kê có phần đầu (số dòng, số dòng lấy mẫu, ngày cập nhật), mật độ cho từng tiền tố của khóa, và một <b>histogram tối đa 200 bước</b> mô tả phân bố của <b>cột đầu tiên</b>. Optimizer đọc histogram để đoán điều kiện khớp bao nhiêu dòng.',
  trap: 'Histogram chỉ có cho cột đầu của khóa. Với cột thứ hai trở đi, optimizer chỉ biết mật độ trung bình, không biết phân bố.',
  src: 'Indexing §8.1',
  draw: c => T(20, 30, 'Histogram của EvTime (minh họa 10 bước)', {bold: true, size: 14}) + hist(c, {})},
 {t: 'Khóa tăng dần: dữ liệu mới nằm ngoài histogram',
  p: 'Bảng sự kiện 1 triệu dòng, thống kê FULLSCAN. Sau đó chèn thêm <b>50.000</b> sự kiện mới hơn bước cuối của histogram. Query <code>WHERE EvTime &gt;= &lt;mốc mới&gt;</code> hỏi đúng vùng histogram chưa biết.',
  trap: 'Đây là mẫu rất hay gặp: bảng nạp theo lô, cột thời gian hoặc ID tăng dần, query luôn hỏi "dữ liệu mới nhất".',
  src: 'Indexing §8.3',
  draw: c => T(20, 30, 'Lab L8: 50.000 dòng mới hơn bước cuối', {bold: true, size: 14}) + hist(c, {newRows: true})},
 {t: 'Hai mô hình ước lượng, hai con số',
  p: 'Compat level là mức tương thích của database (2022 là 160); nó quyết định optimizer dùng mô hình ước lượng số dòng (CE, cardinality estimator) nào. Lab L8 giữ nguyên histogram cũ (tắt tự cập nhật), chỉ đổi compat level. Compat 110 dùng mô hình ước lượng cũ (CE 70): vùng ngoài histogram coi như gần rỗng, ước lượng <b>1 dòng</b>. Compat 160 (CE 160): <b>15.000 dòng</b>. Thực tế là 50.000.',
  trap: 'Ước lượng 1 dòng dẫn tới plan kiểu nested loops hay seek + lookup cho 50.000 dòng. CE 160 vẫn thấp hơn thực tế hơn 3 lần, nhưng không còn sai tới mức đó.',
  src: 'Indexing §8.3',
  draw: c => T(20, 30, 'Lab L8, tắt tự cập nhật thống kê: ước lượng của toán tử seek', {bold: true, size: 14}) +
    estBars(c, [['Compat 110 (CE 70)', 1], ['Compat 160 (CE 160)', 15000], ['Thực tế', 50000]])},
 {t: 'Ngưỡng tự cập nhật: 200.500 hay 31.623 thay đổi',
  p: 'Bật tự cập nhật, thống kê chỉ được làm mới khi số thay đổi vượt ngưỡng. Quy tắc cũ: <code>500 + 20%</code> số dòng = <b>200.500</b> với bảng 1 triệu dòng. Từ compat 130, ngưỡng là số nhỏ hơn giữa quy tắc cũ và <code>√(1000 × số dòng)</code> = <b>31.623</b>.',
  trap: 'Bảng càng lớn khoảng cách càng xa: bảng 100 triệu dòng tự cập nhật sau khoảng 316.000 thay đổi thay vì 20 triệu. Phần thử ở dưới cho bạn đổi số dòng.',
  src: 'Indexing §8.2',
  draw: c => {
    let out = T(20, 30, 'Bảng 1 triệu dòng, 50.000 thay đổi: có vượt ngưỡng không?', {bold: true, size: 14});
    const sc = v => 20 + 620 * v / 220000;
    const row = (y, thr, label, ok, d) => T(20, y - 14, label, {size: 13}) + box(20, y, 620, 26, {fill: 'var(--panel)', r: 4}) +
      g(c.anim, box(20, y, sc(50000) - 20, 26, {fill: ok ? 'var(--ok)' : 'var(--acc)', stroke: 'none', r: 4}) + T(sc(50000) - 8, y + 18, '50.000', {size: 12, anchor: 'end', fill: '#fff', bold: true}), d) +
      L.line(sc(thr), y - 8, sc(thr), y + 34, {w: 3}) + T(sc(thr) + 6, y + 50, 'ngưỡng ' + fmt(thr), {size: 12, bold: true});
    out += row(80, 200500, 'Compat 110: 500 + 20% số dòng', false, 0) + T(20, 154, '50.000 chưa tới ngưỡng → không tự cập nhật', {size: 13, fill: 'var(--acc)', bold: true});
    out += row(220, 31623, 'Compat 160: min(500 + 20%, √(1000 × số dòng))', true, 0.15) + T(20, 294, '50.000 vượt ngưỡng → tự lấy mẫu lại trước khi biên dịch', {size: 13, fill: 'var(--ok)', bold: true});
    return out;
  }},
 {t: 'Tự cập nhật lấy mẫu: ước lượng tốt hơn, vẫn chưa đúng',
  p: 'Ở compat 160 với tự cập nhật bật, lab L8 thấy thống kê được <b>lấy mẫu lại ngay trước khi biên dịch</b>: lần chạy r11 lấy mẫu 472.860 trên 1.050.000 dòng. Ước lượng thành <b>20.141</b> dòng (r9) và <b>24.694</b> dòng (r11): khác nhau giữa các lần vì mẫu ngẫu nhiên, và đều thấp hơn 50.000.',
  trap: 'Không cơ chế tự động nào cho đúng 50.000. Với bảng nạp theo lô và query nhạy với số dòng, vẫn nên <code>UPDATE STATISTICS</code> chủ động sau mỗi đợt nạp.',
  src: 'Indexing §8.2, §8.3',
  draw: c => T(20, 30, 'Lab L8, compat 160: ước lượng', {bold: true, size: 14}) +
    estBars(c, [['Tắt tự cập nhật', 15000], ['Bật, lần chạy r9', 20141], ['Bật, lần chạy r11', 24694], ['Thực tế', 50000]])},
 {t: 'Parameter sniffing: plan của người gọi đầu tiên',
  p: 'Procedure có tham số được biên dịch theo <b>giá trị của lần gọi đầu</b>, rồi plan đó dùng lại cho mọi giá trị khác. Ví dụ tính tay ở Query optimization §3.1: bảng 10 triệu đơn hàng, tenant 1 có 3 triệu đơn, tenant 8842 có 12 đơn. Gọi tenant 8842 trước: plan seek + lookup. Tenant 1 dùng lại plan đó: <b>3 triệu lần key lookup</b>, khoảng 10 triệu page.',
  trap: 'Plan nào được cache phụ thuộc ai gọi đầu tiên sau mỗi lần plan bị bỏ, nên sự cố trông như ngẫu nhiên: "hôm qua nhanh, hôm nay chậm, không ai deploy gì".',
  src: 'Query optimization §3.1',
  draw: c => {
    let out = T(20, 30, 'Cùng một procedure, hai plan tùy ai gọi trước', {bold: true, size: 14});
    out += box(20, 60, 330, 120) + T(36, 88, 'Gọi đầu: tenant 8842 (12 dòng)', {bold: true, size: 13}) + T(36, 114, '→ seek + 12 key lookup', {size: 13}) + T(36, 140, 'tenant 1 dùng lại: 3 triệu lookup', {size: 13, fill: 'var(--acc)', bold: true}) + T(36, 162, '≈ 10 triệu page', {size: 13, fill: 'var(--acc)'});
    out += g(c.anim, box(370, 60, 330, 120) + T(386, 88, 'Gọi đầu: tenant 1 (3 triệu dòng)', {bold: true, size: 13}) + T(386, 114, '→ quét cả bảng', {size: 13}) + T(386, 140, 'tenant 8842 dùng lại: quét cả bảng', {size: 13, fill: 'var(--acc)', bold: true}) + T(386, 162, 'để trả 12 dòng', {size: 13, fill: 'var(--acc)'}));
    return out;
  }},
 {t: 'Chữa: RECOMPILE, PSP, Query Store',
  p: 'Các cách chính: <code>OPTION (RECOMPILE)</code> (biên dịch theo giá trị thật mỗi lần, tốn CPU), <code>OPTIMIZE FOR</code>, tách procedure theo nhóm. Ở compat 160, <b>PSP optimization</b> có thể giữ nhiều plan theo dải số dòng. <b>Query Store</b> lưu lịch sử plan và thời gian chạy, cho phép <b>force</b> plan tốt hoặc gắn hint mà không sửa code.',
  trap: 'Force plan là biện pháp tạm. <code>force_failure_count</code> tăng nghĩa là plan không áp được nữa và engine đã lặng lẽ bỏ qua. Hint gắn qua Query Store ẩn với developer: ghi lại ở nơi đội đọc được.',
  src: 'Query optimization §3.3, §3.4, §4.3, §4.5',
  draw: c => {
    const items = [['OPTION (RECOMPILE)', 'biết giá trị thật, tốn CPU mỗi lần'], ['PSP (compat 160)', 'nhiều plan theo dải số dòng'], ['Query Store: force plan', 'giữ plan tốt, cần theo dõi'], ['Query Store hints', 'gắn hint không sửa code (ORM)']];
    let out = T(20, 30, 'Công cụ chữa parameter sniffing', {bold: true, size: 14});
    items.forEach(([a, b], i) => { out += g(c.anim, chip(20, 60 + i * 64, 250, a, {size: 13}) + T(290, 78 + i * 64, b, {size: 13}), i * 0.08); });
    return out;
  }},
];

/* Lab L8 table, Indexing §8.3. */
const L8 = {'off-110': [1, false], 'off-160': [15000, false], 'on-110': [1, false], 'on-160': [20141, true]};
let st = {auto: 'on', compat: '160', rows: 1000000};
function upd(root){
  root.querySelectorAll('[data-auto]').forEach(b => b.setAttribute('aria-pressed', b.dataset.auto === st.auto));
  root.querySelectorAll('[data-compat]').forEach(b => b.setAttribute('aria-pressed', b.dataset.compat === st.compat));
  const [est, upd8] = L8[st.auto + '-' + st.compat];
  const bar = (name, v) => `<div class="bar"><span>${name}</span><span class="track"><span class="fill" style="width:${Math.max(1, 100 * v / 50000)}%;${v >= 50000 ? 'background:var(--ok)' : ''}"></span></span><span class="num">${fmt(v)}</span></div>`;
  root.querySelector('#c4bars').innerHTML = bar('Ước lượng', est) + bar('Thực tế', 50000);
  root.querySelector('#c4why').innerHTML = st.auto === 'off'
    ? `Thống kê giữ nguyên histogram cũ; chỉ mô hình ước lượng khác nhau (compat ${st.compat}).`
    : upd8 ? 'Thống kê được tự lấy mẫu lại trước khi biên dịch (50.000 > 31.623). Con số dao động giữa các lần chạy: 20.141 (r9), 24.694 (r11).'
           : 'Bật nhưng không tự cập nhật: 50.000 thay đổi chưa tới ngưỡng 200.500 của quy tắc cũ.';
  const n = st.rows, oldT = 500 + 0.2 * n, newT = Math.min(oldT, Math.sqrt(1000 * n));
  root.querySelector('#c4rows').value = Math.round(Math.log10(n) * 100);
  root.querySelector('#c4n').textContent = fmt(n);
  root.querySelector('#c4thr').innerHTML = `<table><thead><tr><th>Compat</th><th>Ngưỡng tự cập nhật</th></tr></thead><tbody>
    <tr><td>Dưới 130</td><td>${fmt(Math.round(oldT))} thay đổi</td></tr>
    <tr><td>130 trở lên</td><td class="yes">${fmt(Math.round(newT))} thay đổi</td></tr></tbody></table>`;
}

CH.push({
  id: 'stats', short: 'Thống kê', vb: '0 0 720 340', title: 'Thống kê và ước lượng của optimizer',
  hook: 'Histogram, khóa tăng dần, ngưỡng tự cập nhật, parameter sniffing, Query Store',
  lede: 'Optimizer chọn seek hay scan, nested loops hay hash join dựa vào số dòng nó đoán. Chương này cho thấy nó đoán từ đâu, và hai tình huống kinh điển nó đoán sai, kèm số đo lab.',
  steps,
  need: [{src: 'Chương 3', t: 'seek, scan, key lookup và cái giá của từng cách'}],
  goals: ['Đọc được thống kê có gì và optimizer dùng nó thế nào', 'Giải thích bài toán khóa tăng dần và vì sao compat level làm nó nhẹ đi', 'Nhận ra parameter sniffing và chọn cách chữa phù hợp'],
  next: 'Đến giờ mới chỉ có một người dùng. Khi hai session cùng đọc và ghi một dòng, ai phải chờ ai, và RCSI đổi điều đó thế nào?',
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: lab L8 với bốn tổ hợp</h2>
    <div class="row"><span>Tự cập nhật thống kê:</span><button data-auto="on">Bật</button><button data-auto="off">Tắt</button>
      <span style="margin-left:12px">Compat:</span><button data-compat="110">110</button><button data-compat="160">160</button></div>
    <div class="card bars" id="c4bars" style="margin-top:12px"></div>
    <p class="status" id="c4why" style="font-size:17px"></p>
    <h3 style="margin-top:20px">Ngưỡng tự cập nhật theo số dòng</h3>
    <label for="c4rows">Số dòng của bảng: <span class="val" id="c4n"></span></label>
    <input type="range" id="c4rows" min="400" max="1000" step="1">
    <div class="card tbl" id="c4thr"></div>
    <p class="note">Số đo lab L8 trên SQL Server 2022 CU28 (Indexing §8.3); công thức ngưỡng theo Indexing §8.2.</p>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Bảng nạp 50.000 dòng mỗi đêm; query sáng hỏi dữ liệu của đêm qua chạy rất chậm, chiều lại nhanh. Nghi ngờ gì?', 'Khóa tăng dần: dữ liệu mới nằm ngoài histogram, ước lượng quá thấp. Cập nhật thống kê ngay sau đợt nạp; kiểm tra compat level.', 'Bước 3–6'],
       ['Database đang ở compat 110. Nâng lên 160 có tự giải quyết hoàn toàn không?', '<b>Không hoàn toàn.</b> CE mới ước lượng 15.000 thay vì 1, và ngưỡng tự cập nhật thấp hơn nhiều, nhưng lab vẫn thấy ước lượng thấp hơn thực tế. Nâng compat là thay đổi hiệu năng: làm theo quy trình có Query Store làm bằng chứng và có đường lui.', 'Bước 4–6 · Query optimization §5'],
       ['Procedure lúc nhanh lúc chậm, không ai deploy gì. Kiểm tra gì đầu tiên?', 'Parameter sniffing: so các plan của query trong Query Store và giá trị tham số khi biên dịch. Nếu đúng, chọn RECOMPILE, tách procedure, PSP hoặc force plan tạm.', 'Bước 7–8']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c4) st = extra.c4;
    root.querySelectorAll('[data-auto]').forEach(b => b.addEventListener('click', () => { st.auto = b.dataset.auto; upd(root); save(); }));
    root.querySelectorAll('[data-compat]').forEach(b => b.addEventListener('click', () => { st.compat = b.dataset.compat; upd(root); save(); }));
    root.querySelector('#c4rows').addEventListener('input', e => { st.rows = Math.round(10 ** (+e.target.value / 100)); upd(root); save(); });
    upd(root);
  },
  state: () => ({c4: st}),
});
}
