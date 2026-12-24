/* Chapter 3: sparse primary index, marks, exclusion search, skip indexes.
   Sources: storage internals §3-4, source walkthrough §4, performance §2, measurements E3 and E7. */
{
const {T, box, chip, arrow, curve, g, fmt} = L;
const ROWS = [[1, '10:00', 10], [1, '10:01', 20], [1, '10:02', 30], [1, '10:03', 40], [2, '10:00', 5], [2, '10:01', 6], [2, '10:02', 7], [2, '10:03', 8]];

function grid(sel, c, note){
  let out = T(20, 26, 'Part đã sắp xếp theo (tenant_id, event_time). Granule minh họa = 2 dòng (thật: 8.192)', {bold: true});
  out += T(150, 52, 'tenant', {size: 12, fill: 'var(--mute)'}) + T(220, 52, 'time', {size: 12, fill: 'var(--mute)'}) + T(300, 52, 'amount', {size: 12, fill: 'var(--mute)'});
  for (let k = 0; k < 4; k++){
    const y = 62 + k * 74, on = sel ? sel[k] : null;
    const fill = on === 'read' ? 'var(--accbg)' : on === 'skip' ? 'var(--panel)' : 'var(--panel)';
    out += g(on ? c.anim : '', box(140, y, 240, 64, {fill, stroke: on === 'read' ? 'var(--acc)' : 'currentColor', op: on === 'skip' ? 0.35 : 1, sw: on === 'read' ? 3 : 1.5}), k * 0.06);
    out += T(84, y + 38, 'G' + k, {bold: true, size: 15});
    [0, 1].forEach(j => { const r = ROWS[k * 2 + j];
      out += T(160, y + 26 + j * 24, r[0], {op: on === 'skip' ? 0.35 : 1}) + T(220, y + 26 + j * 24, r[1], {op: on === 'skip' ? 0.35 : 1}) + T(310, y + 26 + j * 24, r[2], {op: on === 'skip' ? 0.35 : 1}); });
    if (on) out += T(392, y + 38, on === 'read' ? 'đọc' : 'bỏ qua', {bold: true, fill: on === 'read' ? 'var(--acc)' : 'var(--mute)'});
  }
  out += box(500, 62, 200, 290, {fill: 'var(--panel)'}) + T(514, 86, 'primary index', {bold: true});
  for (let k = 0; k < 4; k++){ const r = ROWS[k * 2]; out += chip(514, 102 + k * 60, 172, `G${k}: (${r[0]}, ${r[1]})`, {fill: 'var(--panel)', stroke: 'currentColor'}); }
  if (note) out += T(20, 372, note, {fill: 'var(--acc)', bold: true});
  return out;
}

const steps = [
 {t: 'Dữ liệu được chia thành granule',
  p: 'Trong mỗi part, các dòng đã sắp xếp được chia thành từng nhóm liên tiếp gọi là <b>granule</b>, mặc định 8.192 dòng. <b>Primary index</b> chỉ lưu khóa của <b>dòng đầu</b> mỗi granule. Ở đây minh họa granule 2 dòng để vẽ được bằng tay.',
  trap: 'Index không trỏ tới từng dòng. 1 tỷ dòng chỉ có khoảng 122.000 mục index (khoảng 1 MB), nên index nằm gọn trong RAM.',
  src: 'Storage internals §3.1 · Fundamentals §5.1',
  draw: c => grid(null, c)},
 {t: 'Lọc tenant = 2: tìm nhị phân trên index',
  p: 'Index đã sắp xếp theo <code>tenant_id</code>, nên ClickHouse tìm nhị phân để tìm khoảng granule có thể chứa tenant 2. G0 bị loại. <b>G1 vẫn phải đọc</b>: nó bắt đầu bằng tenant 1, nhưng granule kế tiếp bắt đầu bằng tenant 2, nên cuối G1 <i>có thể</i> có tenant 2.',
  trap: 'Index thưa chỉ chọn <b>ứng viên</b>. Đọc G1 xong, lọc từng dòng thì không dòng nào khớp: đó là phần đọc thừa, đổi lấy một index nhỏ.',
  src: 'Storage internals §3.1 · Source walkthrough §4.1',
  draw: c => grid(['skip', 'read', 'read', 'read'], c, 'Đọc 3/4 granule; trên dữ liệu thật thường chỉ thừa khoảng 1 granule ở mỗi đầu')},
 {t: 'Mark: hai con số để nhảy tới đúng chỗ',
  p: 'Mỗi cột có file dữ liệu <code>.bin</code> gồm các <b>block nén</b> (64 KiB – 1 MiB trước khi nén). Mỗi granule của mỗi cột có một <b>mark</b> gồm <b>hai offset</b>: block nén bắt đầu ở byte nào trong file, và granule bắt đầu ở byte nào sau khi giải nén block. File mark còn lưu số dòng của granule.',
  trap: 'Granule (đếm theo dòng) khác block nén (đếm theo byte). Cột <code>UInt32</code> có thể 2 granule chung một block; cột chuỗi dài thì một granule trải qua nhiều block.',
  src: 'Storage internals §3.2–3.3',
  draw: c => {
    let out = T(20, 28, 'tenant_id.bin: chuỗi block nén', {bold: true, size: 15});
    const bl = [[20, 'block 1'], [200, 'block 2'], [380, 'block 3'], [560, 'block 4']];
    bl.forEach(([x, n], i) => out += box(x, 50, 170, 70, {fill: i === 2 ? 'var(--accbg)' : 'var(--panel)', stroke: i === 2 ? 'var(--acc)' : 'currentColor', sw: i === 2 ? 3 : 1.5}) +
      T(x + 85, 74, n, {anchor: 'middle', bold: true}) + T(x + 85, 98, i === 2 ? 'G4 | G5' : 'G' + (2 * i) + ' | G' + (2 * i + 1), {anchor: 'middle', size: 12}));
    out += g(c.anim, box(20, 190, 330, 96, {fill: 'var(--panel)', stroke: 'var(--acc)', sw: 3}) +
      T(36, 216, 'mark[G5] của tenant_id', {bold: true}) +
      T(36, 242, 'offset trong file nén = byte đầu block 3', {size: 13}) +
      T(36, 266, 'offset sau giải nén = nửa sau block', {size: 13}) +
      curve(350, 238, 470, 124) + curve(350, 262, 520, 100));
    out += T(20, 330, '1. seek tới block 3  →  2. giải nén  →  3. bỏ nửa đầu (G4)  →  4. đọc G5', {fill: 'var(--acc)', bold: true});
    out += T(20, 356, 'Không phải giải nén cả file; nhưng đọc một granule có thể phải giải nén cả block', {fill: 'var(--mute)'});
    return out;
  }},
 {t: 'Lọc theo cột thứ hai: chia 8 đoạn rồi loại dần',
  p: 'Lọc chỉ theo <code>event_time</code> thì không có một khoảng khóa liền, nên không tìm nhị phân được. ClickHouse dùng <b>generic exclusion search</b>: lấy cả khoảng granule, xem khóa ở hai đầu, nếu điều kiện <i>chắc chắn sai</i> thì bỏ cả đoạn; nếu không thì chia đoạn đó thành <b>8</b> đoạn con (<code>merge_tree_coarse_index_granularity</code> = 8) và lặp lại.',
  trap: 'Đây đúng là code ở <code>MergeTreeDataSelectExecutor::markRangesFromPKRange</code> (tag 25.8.1.5101-lts): một ngăn xếp các đoạn, chia nhỏ tới khi còn 1 granule.',
  src: 'Source walkthrough §4.2',
  draw: c => {
    let out = T(20, 28, '64 granule, lọc event_time trong 1 giờ', {bold: true, size: 15});
    out += box(20, 46, 680, 30, {fill: 'var(--panel)'}) + T(360, 66, '[0, 64): có thể khớp → chia 8 đoạn', {anchor: 'middle', size: 13});
    const res = ['no', 'yes', 'no', 'no', 'yes', 'no', 'no', 'no'];
    res.forEach((r, i) => {
      const x = 20 + i * 86;
      out += g(c.anim, box(x, 110, 80, 34, {fill: r === 'yes' ? 'var(--accbg)' : 'var(--panel)', stroke: r === 'yes' ? 'var(--acc)' : 'currentColor', op: r === 'yes' ? 1 : 0.4, sw: 1.5}) +
        T(x + 40, 132, r === 'yes' ? 'chia tiếp' : 'bỏ cả 8', {anchor: 'middle', size: 12, bold: r === 'yes'}), i * 0.05);
    });
    [1, 4].forEach((i, j) => {
      const x0 = 20 + i * 86;
      out += arrow(x0 + 40, 146, 40 + j * 340, 186, {w: 2});
      for (let k = 0; k < 8; k++){
        const on = (j === 0 && (k === 5 || k === 6)) || (j === 1 && k === 2);
        out += g(c.anim, box(20 + j * 340 + k * 40, 192, 34, 30, {r: 4, fill: on ? 'var(--acc)' : 'var(--panel)', stroke: on ? 'var(--acc)' : 'currentColor', op: on ? 1 : 0.4, sw: 1.5}), 0.3 + k * 0.03);
      }
    });
    out += T(20, 262, 'Kết quả: đọc 3/64 granule thay vì 64', {fill: 'var(--acc)', bold: true});
    out += T(20, 288, 'Mỗi lần xét một đoạn chỉ dùng khóa ở hai đầu đoạn: rất rẻ, không đọc dữ liệu', {fill: 'var(--mute)'});
    return out;
  }},
 {t: 'Khi cột đứng trước có quá nhiều giá trị',
  p: 'Exclusion search chỉ loại được đoạn khi khóa ở hai đầu cho thấy điều kiện chắc chắn sai. Nếu cột đứng trước là <code>tenant_id</code> với 1.000 giá trị, trong đoạn của mỗi tenant thời gian vẫn tăng dần, nên vẫn loại được nhiều. Nếu cột đứng trước là <code>user_id</code> với hàng trăm triệu giá trị, granule nào cũng trải qua gần hết khoảng thời gian, nên gần như không loại được gì.',
  trap: 'Lời khuyên "đặt cột ít giá trị lên trước" là heuristic, không phải định lý. Query quan trọng nhất của bạn mới quyết định.',
  src: 'Storage internals §4 · Performance §1.2',
  draw: c => {
    let out = T(20, 28, 'Khóa (tenant_id, time), 1.000 tenant: mỗi tenant là một đoạn thời gian tăng dần', {bold: true});
    for (let t = 0; t < 4; t++) for (let k = 0; k < 6; k++){
      const on = k === 3;
      out += box(20 + t * 172 + k * 26, 44, 22, 30, {r: 3, sw: 1.5, fill: on ? 'var(--acc)' : 'var(--panel)', stroke: on ? 'var(--acc)' : 'currentColor', op: on ? 1 : 0.4});
    }
    out += T(20, 96, 'Mỗi tenant có nhiều granule thì loại được phần lớn. E3: ~2,4 granule/tenant nên chỉ loại 27%', {fill: 'var(--acc)'});
    out += g(c.anim, T(20, 160, 'Khóa (user_id, time), 100 triệu user: mỗi granule chứa nhiều user, thời gian trải khắp ngày', {bold: true}) +
      [...Array(24)].map((_, k) => box(20 + k * 28, 176, 22, 30, {r: 3, sw: 1.5, fill: 'var(--accbg)', stroke: 'var(--acc)'})).join('') +
      T(20, 228, 'Khóa ở hai đầu granule không cho biết gì về thời gian → gần như phải đọc hết', {fill: 'var(--acc)'}));
    return out;
  }},
 {t: 'Skip index: tóm tắt từng vùng',
  p: 'Với cột không nằm trong khóa, có thể thêm <b>skip index</b>: mỗi vùng lưu một bản tóm tắt (min/max, tập giá trị, hay bloom filter) để kết luận vùng nào <i>chắc chắn không</i> chứa giá trị cần tìm. Bloom filter chỉ nói được "chắc chắn không có" hoặc "có thể có".',
  trap: 'Bloom filter chỉ giúp với giá trị <b>hiếm</b>. Giá trị có mặt ở mọi granule thì không loại được vùng nào. Số đo E7: <code>trace_id</code> hiếm đọc 67/2.442 granule; <code>tag</code> phổ biến đọc 2.442/2.442.',
  src: 'Performance §2 · Số đo E7',
  draw: c => {
    let out = T(20, 28, 'bloom_filter trên trace_id (mỗi giá trị xuất hiện 1 lần)', {bold: true});
    for (let k = 0; k < 24; k++){ const on = k === 9;
      out += g(on ? c.anim : '', box(20 + k * 28, 44, 22, 30, {r: 3, sw: 1.5, fill: on ? 'var(--acc)' : 'var(--panel)', stroke: on ? 'var(--acc)' : 'currentColor', op: on ? 1 : 0.3})); }
    out += T(20, 96, 'Gần như mọi vùng trả lời "chắc chắn không có" → byte đọc giảm khoảng 36 lần', {fill: 'var(--acc)'});
    out += T(20, 160, 'bloom_filter trên tag (10 giá trị, có ở mọi vùng)', {bold: true});
    for (let k = 0; k < 24; k++) out += box(20 + k * 28, 176, 22, 30, {r: 3, sw: 1.5, fill: 'var(--accbg)', stroke: 'var(--acc)'});
    out += T(20, 228, 'Mọi vùng trả lời "có thể có" → không bỏ được vùng nào', {fill: 'var(--acc)'});
    return out;
  }},
];

const E3 = {tenant_first: {one_tenant_one_day: 1, all_tenants_one_hour: 1772}, time_first: {one_tenant_one_day: 82, all_tenants_one_hour: 4}};
let st = {key: 'tenant_first', q: 'one_tenant_one_day'};
function upd(root){
  const n = E3[st.key][st.q], tot = 2443;
  root.querySelector('#c3out').innerHTML =
    `<div class="bar"><b>Granule đọc</b><span class="track"><span class="fill" style="width:${Math.max(0.6, n / tot * 100)}%"></span></span><span class="num">${fmt(n)} / ${fmt(tot)}</span></div>`;
  const other = E3[st.key === 'tenant_first' ? 'time_first' : 'tenant_first'][st.q];
  root.querySelector('#c3exp').textContent = n <= other
    ? `Khóa này khớp với query: đọc ít hơn ${Math.round(other / n)} lần so với thứ tự còn lại.`
    : `Khóa này không khớp: đọc nhiều hơn ${Math.round(n / other)} lần so với thứ tự còn lại.`;
  root.querySelectorAll('[data-k]').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === st.key));
  root.querySelectorAll('[data-q]').forEach(b => b.setAttribute('aria-pressed', b.dataset.q === st.q));
}

CH.push({
  id: 'index', short: 'Index thưa', title: 'Index thưa',
  hook: 'Bỏ qua vùng mà không đọc: granule, mark, và thứ tự khóa',
  lede: 'ClickHouse không đánh index cho từng dòng. Nó chia dữ liệu đã sắp xếp thành granule và chỉ nhớ khóa đầu mỗi granule. Cách này rất rẻ, nhưng chỉ hiệu quả khi điều kiện lọc khớp với thứ tự sắp xếp.',
  steps,
  need: [{"src": "Chương 2", "t": "part và thứ tự sắp xếp trong part"}],
  goals: ["Lần tay một query qua primary index, mark và block nén", "Dự đoán query nào đọc ít, query nào đọc nhiều chỉ từ ORDER BY", "Biết khi nào skip index có ích, khi nào vô ích"],
  next: "Phía đọc đã rõ. Còn phía ghi: khi INSERT trả OK, dữ liệu đã thật sự an toàn tới đâu?",
  extra: () => `
  <section class="band dark"><div class="wrap two">
    <div>
      <h2>Thử: thứ tự khóa và loại query</h2>
      <p class="lede">20 triệu dòng, 1.000 tenant, 30 ngày, 2.443 granule. Số liệu đo thật (E3).</p>
      <p><b>ORDER BY</b></p>
      <div class="row"><button data-k="tenant_first">(tenant_id, ts)</button><button data-k="time_first">(ts, tenant_id)</button></div>
      <p style="margin-top:14px"><b>Query</b></p>
      <div class="row"><button data-q="one_tenant_one_day">1 tenant, 1 ngày</button><button data-q="all_tenants_one_hour">Mọi tenant, 1 giờ</button></div>
    </div>
    <div><div class="bars" id="c3out"></div><p class="status" id="c3exp"></p>
      <p class="note">ClickHouse 25.8.1.5101, một node; số granule giống hệt nhau qua 5 lần chạy. Bất ngờ phụ: bảng sắp theo thời gian nhỏ hơn 35% (108 so với 164 MB) vì dữ liệu thử nén tốt hơn theo thứ tự đó.</p></div>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['"Primary key trỏ tới đúng một dòng, nên chèn trùng khóa sẽ bị từ chối." Đúng hay sai?', '<b>Sai.</b> Primary index chỉ đánh dấu vùng (granule). MergeTree không kiểm tra trùng: hai dòng cùng khóa đều được lưu.', 'Bước 1'],
       ['Cột UInt32, granule 8.192 dòng. Đọc một granule tốn đúng 32 KiB I/O?', '<b>Không.</b> Block nén thường chứa 2 granule của cột này, nên phải giải nén cả block; còn byte đọc từ đĩa là kích thước <i>sau nén</i>, và có thể đã nằm trong cache.', 'Bước 3'],
       ['Thêm bloom filter cho user_id, mỗi granule có khoảng 3.000 user khác nhau. Query WHERE user_id = 42 nhanh hơn không?', '<b>Gần như không.</b> User 42 có thể có mặt ở rất nhiều granule, cộng thêm false positive. Bloom chỉ có ích với giá trị hiếm. Cần bảng phụ hay projection sắp theo user_id.', 'Bước 6']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c3) st = extra.c3;
    root.querySelectorAll('[data-k]').forEach(b => b.addEventListener('click', () => { st.key = b.dataset.k; upd(root); save(); }));
    root.querySelectorAll('[data-q]').forEach(b => b.addEventListener('click', () => { st.q = b.dataset.q; upd(root); save(); }));
    upd(root);
  },
  state: () => ({c3: st}),
});
}
