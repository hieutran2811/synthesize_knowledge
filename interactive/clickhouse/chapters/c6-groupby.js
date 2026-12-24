/* Chapter 6: GROUP BY and JOIN internals. Sources: query execution §2, §4; measurements E4, E4b, E9. */
{
const {T, box, chip, arrow, curve, g, fmt} = L;
const steps = [
 {t: 'Aggregate state: giữ đủ để gộp đúng',
  p: 'Với mỗi nhóm GROUP BY, ClickHouse giữ một <b>aggregate state</b>: thông tin tạm đủ để tính kết quả cuối. <code>sum</code> giữ một tổng. <code>avg</code> phải giữ <b>cả tổng và số lượng</b>: luồng 1 thấy trung bình 10 trên 100 dòng, luồng 2 thấy 90 trên 1 dòng; trung bình hai số trung bình là 50, nhưng đúng phải là (1000 + 90) / 101 ≈ 10,8.',
  trap: 'Kết quả trả về một dòng không có nghĩa là RAM chỉ giữ một dòng: <code>uniqExact</code> giữ mọi giá trị phân biệt.',
  src: 'Query execution §2.1 · Functions §1',
  draw: c => T(20, 30, 'avg(amount) cho tenant 7, hai luồng', {bold: true, size: 15}) +
    box(20, 50, 300, 90) + T(36, 78, 'Luồng 1: 100 dòng', {bold: true}) + T(36, 104, 'state = (tổng 1000, đếm 100)') + T(36, 126, 'avg riêng = 10', {fill: 'var(--mute)'}) +
    box(400, 50, 300, 90) + T(416, 78, 'Luồng 2: 1 dòng', {bold: true}) + T(416, 104, 'state = (tổng 90, đếm 1)') + T(416, 126, 'avg riêng = 90', {fill: 'var(--mute)'}) +
    g(c.anim, box(20, 190, 330, 70, {fill: 'var(--accbg)', stroke: 'var(--acc)', sw: 3}) + T(36, 218, 'Gộp state: (1090, 101)', {bold: true}) + T(36, 244, '→ 1090 / 101 ≈ 10,8 ✓', {fill: 'var(--ok)', bold: true}) +
      box(400, 190, 300, 70, {dash: true}) + T(416, 218, 'Trung bình hai avg', {bold: true}) + T(416, 244, '(10 + 90) / 2 = 50 ✗', {fill: 'var(--acc)', bold: true}))},
 {t: 'Mỗi luồng một hash table',
  p: 'Mỗi luồng đọc một phần dữ liệu và tự dựng <b>hash table riêng</b>: khóa nhóm → state. Không luồng nào phải khóa chờ luồng khác. Cuối cùng các hash table được gộp lại. Vì vậy RAM phụ thuộc vào <b>tổng số nhóm mà các luồng cùng giữ</b>, không chỉ số nhóm của kết quả.',
  trap: 'Nếu mỗi luồng gặp gần hết các nhóm (khóa rải đều), cùng một nhóm nằm trong nhiều bảng cùng lúc.',
  src: 'Query execution §2.2–2.4',
  draw: c => {
    let out = T(20, 30, '4 luồng, mỗi luồng một hash table', {bold: true, size: 15});
    [0, 1, 2, 3].forEach(i => out += g(c.anim, box(20 + i * 172, 52, 160, 150) + T(100 + i * 172, 76, `luồng ${i + 1}`, {anchor: 'middle', bold: true}) +
      ['7 → (…)', '9 → (…)', '12 → (…)', '…'].map((r, k) => T(40 + i * 172, 104 + k * 24, r, {size: 12})).join(''), i * 0.06));
    out += [0, 1, 2, 3].map(i => arrow(100 + i * 172, 206, 360, 262, {w: 2})).join('');
    out += box(250, 266, 220, 50, {fill: 'var(--accbg)', stroke: 'var(--acc)', sw: 3}) + T(360, 296, 'gộp → kết quả', {anchor: 'middle', bold: true});
    return out;
  }},
 {t: 'Hash table được chọn theo kiểu khóa',
  p: 'ClickHouse có nhiều biến thể hash table và chọn theo <b>kiểu của khóa GROUP BY</b>. Một cột <code>UInt8</code>: mảng tra trực tiếp, không cần hash. Một cột số: hash khóa số. Nhiều cột số tổng ≤ 8 byte: ghép thành một khóa 64 bit (<code>keys64</code>). Có cột chuỗi: hash chuỗi, hoặc serialize mọi cột (chậm nhất).',
  trap: '<code>GROUP BY tenant_id</code> nhanh hơn <code>GROUP BY toString(tenant_id)</code>. Hai cột UInt32 (8 byte) đi đường <code>keys64</code>.',
  src: 'Query execution §2.2 (AggregatedDataVariants.h, Aggregator.cpp)',
  draw: c => {
    const rows = [['UInt8 / UInt16', 'key8 / key16', 'mảng tra trực tiếp'], ['UInt32 / UInt64', 'key32 / key64', 'hash khóa số'],
      ['nhiều cột số ≤ 8 byte', 'keys64', 'ghép thành 1 số'], ['nhiều cột ≤ 16 / 32 byte', 'keys128 / keys256', 'ghép thành khóa cố định'],
      ['một String', 'key_string', 'hash chuỗi, copy vào arena'], ['còn lại', 'serialized', 'serialize mọi cột: chậm nhất']];
    let out = T(20, 30, 'Khóa GROUP BY → biến thể hash table', {bold: true, size: 15});
    rows.forEach(([a, b, d], i) => out += g(c.anim, box(20, 46 + i * 50, 680, 40, {sw: 1.5, fill: i === 5 ? 'var(--accbg)' : 'var(--panel)'}) +
      T(34, 72 + i * 50, a) + T(300, 72 + i * 50, b, {bold: true, fill: 'var(--acc)'}) + T(470, 72 + i * 50, d, {size: 12, fill: 'var(--mute)'}), i * 0.05));
    return out;
  }},
 {t: 'Two-level: chia 256 ngăn để gộp song song',
  p: 'Gộp một hash table khổng lồ trên một luồng thì chậm. Khi số nhóm vượt <b>100.000</b> hoặc state vượt <b>50 MB</b>, hash table chuyển sang dạng <b>two-level</b>: 256 bảng con, chia theo vài bit của hash. Cùng một khóa luôn rơi vào cùng ngăn, nên ngăn 0 của mọi luồng gộp với nhau mà không cần biết gì về ngăn 1.',
  trap: 'Đây cũng là nền cho spill: có thể đổ từng ngăn ra đĩa rồi gộp lại sau.',
  src: 'Query execution §2.3',
  draw: c => {
    let out = T(20, 30, 'Mỗi luồng: 256 ngăn', {bold: true, size: 15});
    for (let t = 0; t < 3; t++){
      out += T(20, 66 + t * 40, `luồng ${t + 1}`, {size: 12, bold: true});
      for (let k = 0; k < 16; k++) out += box(100 + k * 38, 48 + t * 40, 32, 28, {r: 3, sw: 1.5, fill: k === 0 ? 'var(--accbg)' : 'var(--panel)', stroke: k === 0 ? 'var(--acc)' : 'currentColor'});
      out += T(712, 66 + t * 40, '…', {anchor: 'end'});
    }
    out += g(c.anim, curve(116, 160, 200, 230) + box(130, 230, 160, 44, {fill: 'var(--accbg)', stroke: 'var(--acc)', sw: 3}) + T(210, 258, 'gộp ngăn 0', {anchor: 'middle', bold: true}) +
      box(320, 230, 160, 44) + T(400, 258, 'gộp ngăn 1', {anchor: 'middle'}) + box(510, 230, 190, 44) + T(605, 258, '… ngăn 255', {anchor: 'middle'}));
    out += T(20, 310, '256 việc gộp độc lập → chạy song song trên nhiều luồng', {fill: 'var(--acc)', bold: true});
    return out;
  }},
 {t: 'RAM theo số nhóm và cách dữ liệu phân bố',
  p: 'Số đo trên 30 triệu dòng: 1.000 nhóm tốn khoảng 2 MB; 1 triệu nhóm 350–600 MB; 10 triệu nhóm khoảng 1,35 GB. Với cùng 10 triệu nhóm: bảng <b>sắp theo khóa</b> tốn khoảng 680 MB cho cả 8 và 2 luồng; bảng <b>khóa rải</b> tốn khoảng 1,35 GB với 8 luồng, gấp đôi 2 luồng.',
  trap: 'Mô hình "tổng số nhóm mỗi luồng thấy" đúng về chiều nhưng thô về độ lớn: 2 luồng trên khóa rải tốn bằng bảng sắp xếp, trong khi mô hình dự đoán cao hơn. RAM đỉnh dao động mạnh giữa các lần chạy.',
  src: 'Số đo E4, E4b · Query execution §2.4',
  draw: c => {
    const bars = [['Sắp theo khóa, 8 luồng', 687], ['Sắp theo khóa, 2 luồng', 675], ['Khóa rải, 8 luồng', 1352], ['Khóa rải, 2 luồng', 675]];
    let out = T(20, 30, '10 triệu nhóm, 30 triệu dòng: RAM đỉnh (trung vị)', {bold: true, size: 15});
    bars.forEach(([n, v], i) => out += g(c.anim, T(20, 76 + i * 56, n) + box(230, 56 + i * 56, Math.max(6, v / 1352 * 400), 30, {r: 4, fill: i === 2 ? 'var(--acc)' : 'var(--soft)', stroke: 'none'}) +
      T(240 + Math.max(6, v / 1352 * 400), 76 + i * 56, fmt(v) + ' MB', {size: 12, bold: true}), i * 0.06));
    out += T(20, 300, 'Dữ liệu sắp theo khóa GROUP BY: mỗi luồng gặp một vùng khóa riêng → RAM không đổi theo số luồng', {size: 12, fill: 'var(--mute)'});
    return out;
  }},
 {t: 'Spill: không chắc giảm RAM đỉnh',
  p: 'Khi GROUP BY dùng tới 50% RAM khả dụng (<code>max_bytes_ratio_before_external_group_by</code> = 0,5), các ngăn được đổ ra đĩa. Trong số đo với ngưỡng ép 100 MB cho 10 triệu nhóm: query chậm hơn khoảng 2,5 lần, ghi khoảng 252 MB ra đĩa, nhưng RAM đỉnh lại <b>cao hơn</b> (2,8–3,2 GB so với 1,35 GB).',
  trap: 'Nguyên nhân chưa được kiểm chứng. Bài học: giảm số nhóm hay dùng state nhỏ hơn trước; đừng mặc định bật spill là RAM sẽ giảm.',
  src: 'Số đo E4 · Query execution §2.4',
  draw: c => {
    let out = T(20, 30, '10 triệu nhóm, 8 luồng', {bold: true, size: 15});
    [['Không spill', 701, 1353], ['Ép spill (ngưỡng 100 MB)', 1739, 3088]].forEach(([n, ms, mb], i) => {
      const y = 60 + i * 110;
      out += g(c.anim, T(20, y + 4, n, {bold: true}) +
        T(20, y + 34, 'thời gian') + box(130, y + 16, ms / 1739 * 500, 26, {r: 4, fill: i ? 'var(--acc)' : 'var(--soft)', stroke: 'none'}) + T(140 + ms / 1739 * 500, y + 34, fmt(ms) + ' ms', {size: 12, bold: true}) +
        T(20, y + 70, 'RAM đỉnh') + box(130, y + 52, mb / 3088 * 500, 26, {r: 4, fill: i ? 'var(--acc)' : 'var(--soft)', stroke: 'none'}) + T(140 + mb / 3088 * 500, y + 70, fmt(mb) + ' MB', {size: 12, bold: true}), i * 0.1);
    });
    return out;
  }},
 {t: 'JOIN: dựng bảng từ một phía, tra từ phía kia',
  p: 'Hash join đọc toàn bộ một phía (<b>build side</b>) để dựng hash table trong RAM, rồi đọc phía kia (<b>probe side</b>) theo luồng và tra từng dòng. RAM tỉ lệ với kích thước <b>phía build</b>, gần như không phụ thuộc phía probe.',
  trap: 'Khóa phía build bị trùng thì mỗi dòng phía probe khớp nhiều lần: kết quả nở ra, <code>sum</code> gấp đôi. Đổi thuật toán không sửa được lỗi này.',
  src: 'Query execution §4.1, §4.3',
  draw: c => box(20, 50, 220, 120, {fill: 'var(--accbg)', stroke: 'var(--acc)', sw: 3}) + T(130, 80, 'build side', {anchor: 'middle', bold: true}) + T(130, 104, 'customers', {anchor: 'middle'}) + T(130, 128, '→ hash table trong RAM', {anchor: 'middle', size: 12}) +
    box(480, 50, 220, 120) + T(590, 80, 'probe side', {anchor: 'middle', bold: true}) + T(590, 104, 'orders (rất lớn)', {anchor: 'middle'}) + T(590, 128, 'đọc theo luồng', {anchor: 'middle', size: 12}) +
    g(c.anim, arrow(476, 110, 244, 110) + T(360, 100, 'tra từng dòng', {anchor: 'middle', size: 12})) +
    T(20, 220, 'RAM ≈ kích thước phía build', {bold: true, fill: 'var(--acc)', size: 15})},
 {t: 'Chọn đúng build side',
  p: 'Truyền thống, bảng viết <b>bên phải</b> là build side. Bản 25.8 có <code>query_plan_join_swap_table = auto</code>: planner có thể tự đổi để bảng nhỏ làm build side (chỉ với <code>ALL … JOIN ON</code>). Số đo: bảng 10.000 dòng JOIN bảng 5 triệu dòng, để bảng lớn làm build tốn <b>670 MB, 263 ms</b>; để bảng nhỏ làm build chỉ <b>4,4 MB, 13 ms</b>.',
  trap: 'Không trông vào planner: kiểm tra bằng EXPLAIN. Cách an toàn là viết bảng nhỏ bên phải. Build side vẫn quá lớn thì grace hash giảm RAM khoảng 3 lần, chậm hơn khoảng 2,3 lần.',
  src: 'Số đo E9 · Query execution §4.1–4.2',
  draw: c => {
    let out = T(20, 30, 'small (10.000 dòng) JOIN big (5 triệu dòng)', {bold: true, size: 15});
    [['big làm build (swap = false)', 670, 263], ['small làm build (swap = auto)', 4.4, 13]].forEach(([n, mb, ms], i) => {
      const y = 60 + i * 110;
      out += g(c.anim, T(20, y + 4, n, {bold: true}) +
        T(20, y + 34, 'RAM') + box(130, y + 16, Math.max(4, mb / 670 * 520), 26, {r: 4, fill: i ? 'var(--ok)' : 'var(--acc)', stroke: 'none'}) + T(140 + Math.max(4, mb / 670 * 520), y + 34, mb + ' MB', {size: 12, bold: true}) +
        T(20, y + 70, 'thời gian') + box(130, y + 52, Math.max(4, ms / 263 * 520), 26, {r: 4, fill: i ? 'var(--ok)' : 'var(--acc)', stroke: 'none'}) + T(140 + Math.max(4, ms / 263 * 520), y + 70, ms + ' ms', {size: 12, bold: true}), i * 0.1);
    });
    out += T(20, 300, 'Chênh lệch lớn nhất trong cả bộ số đo: khoảng 150× RAM, 20× thời gian', {fill: 'var(--acc)', bold: true});
    return out;
  }},
];

/* RAM model: bytes per group calibrated so that 10M groups on key-sorted data ≈ 680 MB (E4b). */
const BPG = 68, ROWS = 30e6;
const MEAS = {'7-8-sorted': 687, '7-2-sorted': 675, '7-8-spread': 1352, '7-2-spread': 675};
let st = {lg: 7, th: 8, spread: true};
function upd(root){
  const G = 10 ** st.lg, per = ROWS / st.th;
  const seen = st.spread ? G * (1 - Math.exp(-per / G)) * st.th : Math.min(G, ROWS);
  const mb = seen * BPG / 1e6;
  root.querySelector('#c6gV').textContent = fmt(G);
  root.querySelector('#c6tV').textContent = st.th;
  root.querySelectorAll('[data-d]').forEach(b => b.setAttribute('aria-pressed', (b.dataset.d === 'spread') === st.spread));
  const m = MEAS[`${st.lg}-${st.th}-${st.spread ? 'spread' : 'sorted'}`];
  const h = v => v >= 1000 ? (v / 1000).toFixed(2).replace('.', ',') + ' GB' : (v < 10 ? v.toFixed(1).replace('.', ',') : fmt(Math.round(v))) + ' MB';
  root.querySelector('#c6out').innerHTML = `<p class="big">${h(mb)}</p><p>Mô hình: ${fmt(Math.round(seen))} cặp (luồng, nhóm) × khoảng ${BPG} byte</p>` +
    (m ? `<p class="status">Đo thật (E4b): ${h(m)}</p><p class="note">${Math.abs(mb - m) / m > 0.25 ? 'Mô hình lệch đáng kể ở điểm này: đúng về chiều, chưa đúng về độ lớn.' : 'Mô hình khá gần số đo ở điểm này.'}</p>`
       : '<p class="note">Chưa có số đo cho cấu hình này. Các điểm đã đo: 10 triệu nhóm, 2 hoặc 8 luồng.</p>');
}

CH.push({
  id: 'groupby', short: 'GROUP BY và JOIN', title: 'GROUP BY và JOIN',
  hook: 'Trạng thái tạm, hash table theo luồng, RAM, spill và build side',
  lede: 'Một query trả về vài dòng vẫn có thể cần hàng GB RAM. Chương này lần theo những gì GROUP BY và JOIN giữ trong bộ nhớ, và vì sao cách dữ liệu được sắp xếp hay thứ tự bảng trong JOIN thay đổi con số đó tới hàng trăm lần.',
  steps,
  need: [{"src": "Chương 1", "t": "xử lý theo khối, nhiều luồng"}, {"src": "Chương 3", "t": "granule và dữ liệu đã sắp xếp"}],
  goals: ["Giải thích aggregate state và vì sao avg cần cả tổng lẫn số lượng", "Ước lượng RAM của GROUP BY và JOIN, và biết mô hình lệch ở đâu", "Chọn đúng build side và biết giới hạn của spill"],
  next: "Phép tổng hợp đúng còn phụ thuộc dữ liệu đầu vào. Khi dữ liệu CDC liên tục cập nhật cùng một đơn hàng, làm sao tổng không bị cộng trùng?",
  extra: () => `
  <section class="band dark"><div class="wrap two">
    <div>
      <h2>Thử: ước lượng RAM của GROUP BY</h2>
      <p class="lede">30 triệu dòng đầu vào, <code>sum</code> theo một khóa số. Mô hình thô, được hiệu chỉnh theo một điểm đo thật.</p>
      <label for="c6g">Số nhóm: <span class="val" id="c6gV"></span></label><input type="range" id="c6g" min="3" max="8" step="1">
      <label for="c6t">Số luồng: <span class="val" id="c6tV"></span></label><input type="range" id="c6t" min="1" max="16" step="1">
      <p style="margin-top:12px"><b>Dữ liệu</b></p>
      <div class="row"><button data-d="sorted">Sắp theo khóa</button><button data-d="spread">Khóa rải đều</button></div>
    </div>
    <div class="card" id="c6out"></div>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Tăng max_threads từ 2 lên 8. Query chắc nhanh gấp 4 không?', '<b>Không chắc.</b> Bước gộp cuối, đĩa bão hòa hay quá ít part để chia việc đều giới hạn mức tăng. RAM có thể tăng nếu khóa rải đều (đo được gấp đôi), hoặc không đổi nếu dữ liệu sắp theo khóa.', 'Bước 2, 5'],
       ['Đổi avg thành uniqExact(user_id) trên 5 triệu user. RAM thay đổi thế nào?', '<b>Tăng mạnh.</b> uniqExact giữ mọi giá trị phân biệt: số đo E5 cho 280–518 MB cho một nhóm, so với khoảng 3 MB của uniq (sai số dưới 0,5%).', 'Bước 1'],
       ['Bảng dimension có 2 dòng cùng id = 5. LEFT JOIN từ orders rồi sum(amount). Sai ở đâu?', 'Mỗi order của khách 5 khớp 2 lần, nên tổng tiền của khách đó gấp đôi. Phải sửa dữ liệu hoặc grain của dimension; đổi thuật toán JOIN không sửa được.', 'Bước 7']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c6) st = extra.c6;
    const gS = root.querySelector('#c6g'), tS = root.querySelector('#c6t');
    gS.value = st.lg; tS.value = st.th;
    gS.addEventListener('input', () => { st.lg = +gS.value; upd(root); save(); });
    tS.addEventListener('input', () => { st.th = +tS.value; upd(root); save(); });
    root.querySelectorAll('[data-d]').forEach(b => b.addEventListener('click', () => { st.spread = b.dataset.d === 'spread'; upd(root); save(); }));
    upd(root);
  },
  state: () => ({c6: st}),
});
}
