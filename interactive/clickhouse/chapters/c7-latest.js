/* Chapter 7: latest state vs aggregates. Sources: engines §1, §3; lifecycle §1, §6; measurements E6; lab S02. */
{
const {T, box, chip, arrow, curve, g, fmt} = L;
const row = (x, y, v, amt, o = {}) => box(x, y, 200, 34, {fill: o.fill || 'var(--panel)', stroke: o.stroke || 'currentColor', op: o.op ?? 1, dash: o.dash, sw: o.sw ?? 2}) +
  T(x + 12, y + 22, `id=7  v${v}  amount=${amt}${o.del ? '  xóa' : ''}`, {size: 13, op: o.op ?? 1});

const steps = [
 {t: 'Ba dòng, ba câu hỏi, ba đáp án',
  p: 'Đơn hàng 7 được tạo với 100, sửa thành 120, rồi consumer gửi lại dòng thứ hai. "Đúng" tùy câu hỏi: <b>lịch sử</b> (đã nhận những sự kiện nào), <b>trạng thái mới nhất</b> (bây giờ là bao nhiêu: 120), hay <b>tổng</b> (doanh thu: 120, không phải 340 hay 220).',
  trap: 'Engine không biết nghiệp vụ của bạn. Nó chỉ áp một quy tắc gộp cố định khi merge. Chọn sai nghĩa thì engine "đúng" vẫn ra số sai.',
  src: 'Engines §1',
  draw: c => {
    let out = T(20, 30, 'Dữ liệu tới', {bold: true, size: 15}) + row(20, 44, 1, 100) + row(20, 88, 2, 120) + row(20, 132, 2, 120, {dash: true}) + T(232, 154, '← gửi lại', {size: 12, fill: 'var(--mute)'});
    [['Lịch sử', '3 sự kiện (hoặc 2 nếu loại bản gửi lại)'], ['Mới nhất', '120'], ['Tổng doanh thu', '120']].forEach(([a, b], i) =>
      out += g(c.anim, box(340, 44 + i * 60, 360, 48, {fill: 'var(--accbg)', stroke: 'var(--acc)'}) + T(356, 74 + i * 60, a, {bold: true}) + T(500, 74 + i * 60, b, {fill: 'var(--acc)', bold: true}), i * 0.1));
    return out;
  }},
 {t: 'ReplacingMergeTree trước merge: thấy mọi bản',
  p: 'Bảng <code>ReplacingMergeTree(version)</code>, <code>ORDER BY id</code>. Ba INSERT tạo ba part. Trước khi merge, <code>SELECT</code> thường thấy <b>cả ba dòng</b> và cộng ra 340.',
  trap: 'Số đo E6: trước merge, đọc thường cho 251 triệu thay vì 102 triệu. Mọi query cần "mới nhất" phải hòa giải lúc đọc.',
  src: 'Engines §3.1 · Số đo E6',
  draw: c => T(20, 30, '3 part, chưa merge', {bold: true, size: 15}) +
    [0, 1, 2].map(i => box(20 + i * 230, 50, 210, 90, {sw: 1.5}) + T(30 + i * 230, 72, `part ${i + 1}`, {size: 12, fill: 'var(--mute)'}) + row(25 + i * 230, 86, i ? 2 : 1, i ? 120 : 100, {dash: i === 2})).join('') +
    g(c.anim, chip(20, 170, 300, 'SELECT sum(amount) → 340 ✗', {size: 14}))},
 {t: 'FINAL: gộp ngay lúc đọc',
  p: '<code>SELECT … FINAL</code> áp quy tắc của engine khi đọc: với mỗi giá trị sorting key, giữ dòng có <b>version lớn nhất</b>. Version bằng nhau thì giữ dòng <b>đến sau</b>: source so sánh bằng <code>&gt;=</code>. Kết quả: 120.',
  trap: 'FINAL không nhất thiết chậm hơn argMax. Số đo E6 (2 triệu id, 5 part): FINAL nhanh hơn khoảng 2,8 lần và tốn RAM ít hơn khoảng 6 lần, vì nó trộn các luồng đã sắp xếp thay vì dựng hash table. Đo trên bảng của bạn.',
  src: 'Engines §3.1–3.2 · Source walkthrough §5',
  draw: c => T(20, 30, 'FINAL: gom theo id, giữ version lớn nhất', {bold: true, size: 15}) +
    row(20, 50, 1, 100, {op: 0.35}) + row(20, 94, 2, 120, {op: 0.35}) + row(20, 138, 2, 120, {stroke: 'var(--acc)', sw: 3}) +
    g(c.anim, curve(222, 155, 330, 110) + box(336, 86, 260, 48, {fill: 'var(--accbg)', stroke: 'var(--acc)', sw: 3}) + T(352, 116, 'id=7 → amount 120 ✓', {bold: true}) +
      T(20, 210, 'v2 bằng nhau: giữ bản đến sau (so sánh >=)', {fill: 'var(--mute)'}))},
 {t: 'Merge nền: gộp vật lý, không có hạn chót',
  p: 'Ở nền, merge cũng áp quy tắc đó và chỉ ghi lại một dòng. Nhưng merge <b>không có thời hạn</b> và không bắt buộc gộp hết: hai part rất lớn có thể không bao giờ được merge với nhau. Merge cũng <b>không gộp qua partition</b>.',
  trap: 'Đặt cột hay đổi (như <code>status</code>) vào <code>ORDER BY</code>, hay partition theo <code>updated_at</code>, thì các phiên bản của cùng đơn hàng không bao giờ gặp nhau.',
  src: 'Engines §3.1, §3.4',
  draw: c => T(20, 30, 'Sau merge', {bold: true, size: 15}) + box(20, 50, 260, 70, {fill: 'var(--accbg)', stroke: 'var(--acc)'}) + row(30, 68, 2, 120) +
    g(c.anim, T(20, 170, 'Bây giờ SELECT thường cũng ra 120.', {bold: true, fill: 'var(--ok)'}) +
      T(20, 196, 'Nhưng bạn không biết khi nào merge xảy ra, nên query vẫn phải dùng FINAL hoặc argMax.', {fill: 'var(--mute)'}))},
 {t: 'MV cộng từng block: bảng đích không tự sửa',
  p: 'Một materialized view cộng <code>amount</code> vào bảng tổng. MV chạy trên <b>từng block vừa insert</b>: nó cộng 100, rồi 120, rồi 120 lần nữa. Bảng đích có 340. Khi bảng nguồn merge chỉ còn v2, <b>không có gì gửi sang bảng đích</b> để trừ lại.',
  trap: 'Lab S02 trên 25.8.1.5101: sau merge, nguồn còn 200 nhưng MV vẫn 300. Đổi Summing thành AggregatingMergeTree không sửa được: lỗi nằm ở dữ liệu đầu vào của MV.',
  src: 'Lifecycle §1 · Lab S02',
  draw: c => {
    let out = T(20, 30, 'INSERT → MV → bảng tổng', {bold: true, size: 15});
    [[1, 100, '+100 → 100'], [2, 120, '+120 → 220'], [2, 120, '+120 → 340']].forEach(([v, a, s], i) =>
      out += g(c.anim, row(20, 50 + i * 50, v, a, {dash: i === 2}) + arrow(222, 67 + i * 50, 300, 67 + i * 50) + chip(304, 54 + i * 50, 140, s, {size: 13}), i * 0.15));
    out += box(480, 60, 220, 110, {fill: 'var(--accbg)', stroke: 'var(--acc)', sw: 3}) + T(590, 100, 'bảng tổng', {anchor: 'middle', bold: true}) + T(590, 130, '340', {anchor: 'middle', size: 26, bold: true, fill: 'var(--acc)'});
    out += T(20, 230, 'Nguồn merge còn v2 = 120, nhưng bảng tổng vẫn 340: không có "trừ ngược"', {fill: 'var(--acc)', bold: true});
    return out;
  }},
 {t: 'Xóa: giữ tombstone để chặn bản cũ',
  p: 'Với <code>ReplacingMergeTree(version, is_deleted)</code>, xóa là ghi một dòng mới nhất có <code>is_deleted = 1</code> (tombstone). FINAL ẩn entity đó. Merge thường <b>giữ</b> tombstone: nếu một bản v1 cũ đến muộn, v3 (xóa) vẫn thắng vì version lớn hơn.',
  trap: 'Dọn tombstone quá sớm thì bản cũ đến muộn một mình (retry lẻ, restore snapshot cũ) làm entity <b>sống lại vĩnh viễn</b>. Tombstone phải sống lâu hơn khoảng thời gian dài nhất mà một bản cũ có thể tới.',
  src: 'Engines §3.3 · Lifecycle §6',
  draw: c => T(20, 30, 'v1 → v2 → v3 xóa → v1 cũ đến muộn', {bold: true, size: 15}) +
    row(20, 50, 1, 100, {op: 0.4}) + row(20, 94, 2, 120, {op: 0.4}) + row(20, 138, 3, 120, {del: true, stroke: 'var(--acc)', sw: 3}) + row(20, 182, 1, 100, {dash: true, op: 0.6}) +
    g(c.anim, box(300, 110, 400, 56, {fill: 'var(--accbg)', stroke: 'var(--acc)'}) + T(316, 144, 'FINAL: v3 thắng (version lớn nhất) → đã xóa ✓', {bold: true}) +
      T(20, 260, 'Nếu v3 đã bị dọn: chỉ còn v1 → đơn hàng sống lại ✗', {fill: 'var(--acc)', bold: true}))},
 {t: 'Ba cách làm đúng số liệu tổng hợp',
  p: '(1) <b>Tính lúc đọc</b> từ bảng mới nhất bằng FINAL: luôn đúng, tốn công mỗi lần đọc. (2) <b>Snapshot định kỳ</b> (refreshable MV từ bảng mới nhất): đúng tới chu kỳ chạy. (3) <b>Delta</b> từ pipeline: −100, +120; gần thời gian thực, nhưng pipeline phải giữ giá trị cũ và không được gửi trùng delta.',
  trap: 'Bắt đầu bằng cách (1) làm đối chứng đúng, đo chi phí, rồi mới chọn tối ưu và so với đối chứng. MV cộng thẳng mọi bản insert không phải cách nào trong ba cách trên.',
  src: 'Lifecycle §1.3 · Reasoning cases C',
  draw: c => {
    const opts = [['Tính lúc đọc (FINAL)', 'Luôn đúng', 'Tốn công mỗi query'], ['Snapshot định kỳ', 'Đúng tới chu kỳ', 'Trễ bằng chu kỳ chạy'], ['Delta có state', 'Gần thời gian thực', 'Phải chống gửi trùng delta']];
    let out = T(20, 30, 'Chọn theo độ trễ chấp nhận được và khả năng giữ state', {bold: true, size: 15});
    opts.forEach(([a, b, d], i) => out += g(c.anim, box(20 + i * 232, 50, 220, 150) + T(34 + i * 232, 80, a, {bold: true}) + T(34 + i * 232, 112, b, {fill: 'var(--ok)'}) + T(34 + i * 232, 140, d, {fill: 'var(--acc)', size: 12}), i * 0.1));
    return out;
  }},
];

/* Hand-trace bench: events in arrival order. */
const KINDS = {
  create: {n: 'Tạo v1 = 100', e: {v: 1, a: 100, d: 0}},
  update: {n: 'Sửa v2 = 120', e: {v: 2, a: 120, d: 0}},
  replay: {n: 'Gửi lại bản cuối', e: null},
  del: {n: 'Xóa (v3)', e: {v: 3, a: 120, d: 1}},
  stale: {n: 'Bản v1 cũ đến muộn', e: {v: 1, a: 100, d: 0}},
};
let st = {ev: [{v: 1, a: 100, d: 0}, {v: 2, a: 120, d: 0}, {v: 2, a: 120, d: 0}]};
function upd(root){
  const ev = st.ev;
  const plain = ev.filter(e => !e.d).reduce((s, e) => s + e.a, 0);
  const mv = ev.reduce((s, e) => s + e.a, 0);   // MV sum(amount) sees every inserted row, tombstones included
  let best = null;
  ev.forEach(e => { if (!best || e.v >= best.v) best = e; });   // same rule as ReplacingSortedAlgorithm (>=)
  const fin = best && !best.d ? best.a : 0;
  root.querySelector('#c7ev').innerHTML = ev.length ? ev.map((e, i) => `<span class="chipx">${i + 1}. v${e.v} ${e.d ? 'xóa' : '= ' + e.a}</span>`).join(' ') : '<span class="note">Chưa có sự kiện</span>';
  root.querySelector('#c7out').innerHTML = `<table><thead><tr><th>Cách đọc</th><th>Kết quả</th></tr></thead><tbody>
    <tr><td>SELECT thường, trước merge (bỏ dòng xóa)</td><td class="${plain === fin ? 'yes' : 'no'}">${fmt(plain)}</td></tr>
    <tr><td>MV sum(amount) cộng từng block insert (không biết dòng nào là bản xóa)</td><td class="${mv === fin ? 'yes' : 'no'}">${fmt(mv)}</td></tr>
    <tr><td>FINAL (version lớn nhất, bằng nhau lấy bản sau, ẩn bản xóa)</td><td class="yes">${fmt(fin)}</td></tr>
  </tbody></table><p class="note">Màu đỏ: khác với trạng thái mới nhất. Mô hình một đơn hàng, một partition, theo quy tắc của ReplacingMergeTree(version, is_deleted).</p>`;
}

CH.push({
  id: 'latest', short: 'Mới nhất và tổng', title: 'Mới nhất và tổng hợp',
  hook: 'ReplacingMergeTree, FINAL, MV không tự sửa, và tombstone',
  lede: 'Dữ liệu từ CDC liên tục cập nhật cùng một đơn hàng. ClickHouse không sửa dòng cũ mà giữ nhiều phiên bản và gộp dần. Chương này cho thấy vì sao một materialized view "đúng" vẫn có thể cộng sai doanh thu.',
  steps,
  need: [{"src": "Chương 2", "t": "merge"}, {"src": "Chương 4", "t": "retry và bản trùng"}, {"src": "Chương 6", "t": "aggregate state"}],
  goals: ["Chọn engine theo nghĩa của số liệu: lịch sử, mới nhất hay tổng", "Giải thích vì sao MV không tự sửa khi bảng nguồn merge", "Chọn cách làm đúng số liệu tổng hợp và giữ tombstone đủ lâu"],
  next: "Bạn đã đi hết lộ trình cơ bản. Bước tiếp theo là tự giải các tình huống có thật: số part tăng không ngừng, chọn thứ tự khóa, số liệu mới nhất, và có nên dùng ClickHouse hay không.",
  nextSrc: "Reasoning cases A · Production §9",
  extra: () => `
  <section class="band dark"><div class="wrap two">
    <div>
      <h2>Thử: lần tay một đơn hàng</h2>
      <p class="lede">Thêm sự kiện theo thứ tự tới, rồi so các cách đọc.</p>
      <div class="row">${Object.entries(KINDS).map(([k, o]) => `<button data-ev="${k}">${o.n}</button>`).join('')}</div>
      <div class="row" style="margin-top:8px"><button id="c7undo">Bỏ sự kiện cuối</button><button id="c7clear">Xóa hết</button></div>
      <p style="margin-top:12px" id="c7ev"></p>
    </div>
    <div class="card tbl" id="c7out"></div>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Số đo E6: đọc trạng thái mới nhất</h2>
    <div class="grid3">
      <div class="card"><div class="big">2,5×</div><p>Đọc thường trước merge cộng mọi version: 251 triệu thay vì 102 triệu.</p></div>
      <div class="card"><div class="big">38 ms</div><p>FINAL trước merge, RAM khoảng 76 MB. Sau merge: 2 ms.</p></div>
      <div class="card"><div class="big">106 ms</div><p>argMax + GROUP BY trước merge, RAM 434–636 MB.</p></div>
    </div>
    <p class="note">2 triệu id, 2–3 version, 5 part, một node 25.8.1.5101. Một bộ dữ liệu không đủ để thành quy tắc.</p>
    <h2 style="margin-top:28px">Tự kiểm tra</h2>
    ${[['Hai dòng (id=7, v=2, 120) và (id=7, v=2, 130) đến lần lượt. FINAL trả gì? argMax(amount, version) trả gì?', '<b>FINAL trả 130</b> (version bằng nhau: giữ bản đến sau). <b>argMax không bảo đảm</b> cùng kết quả. Version bằng nhau mà payload khác là dấu hiệu nguồn có vấn đề.', 'Bước 3'],
       ['ORDER BY (tenant_id, region, id), khách đổi region từ A sang B. FINAL thấy gì?', '<b>Hai dòng</b>: (A, 7) và (B, 7) là hai sorting key khác nhau, nên là hai entity và không bao giờ được gộp. Chỉ đặt danh tính không đổi vào ORDER BY.', 'Bước 4'],
       ['Kafka giữ 30 ngày, tombstone dọn sau 7 ngày. Reset offset về ngày 20 và đọc lại hết. Entity đã xóa có sống lại vĩnh viễn không?', '<b>Thường không</b>: replay đầy đủ phát lại cả sự kiện xóa, nên chỉ sống lại tạm thời trong lúc replay. Sống lại vĩnh viễn khi một bản cũ đến <b>một mình</b>: retry lẻ, restore snapshot cũ, replay có lọc.', 'Bước 6']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c7) st = extra.c7;
    root.querySelectorAll('[data-ev]').forEach(b => b.addEventListener('click', () => {
      const k = KINDS[b.dataset.ev];
      const e = k.e || st.ev[st.ev.length - 1];
      if (e) { st.ev.push({...e}); upd(root); save(); }
    }));
    root.querySelector('#c7undo').addEventListener('click', () => { st.ev.pop(); upd(root); save(); });
    root.querySelector('#c7clear').addEventListener('click', () => { st.ev = []; upd(root); save(); });
    upd(root);
  },
  state: () => ({c7: st}),
});
}
