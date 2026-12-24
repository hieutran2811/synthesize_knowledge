/* Chapter 1: why columnar storage reads less. Source: docs/clickhouse/clickhouse_fundamentals.md */
{
const {T, box, chip, arrow, g, esc, fmt} = L;
const COLS = [
  {n: 'tenant_id', b: 4, ex: ['7', '7', '9', '7', '12', '9']},
  {n: 'event_time', b: 4, ex: ['09:00', '09:01', '09:02', '09:05', '09:07', '09:09']},
  {n: 'event_type', b: 1, ex: ['view', 'view', 'buy', 'view', 'buy', 'view']},
  {n: 'amount', b: 8, ex: ['10', '20', '30', '0', '15', '0']},
  {n: 'payload', b: 1000, ex: ['{…1 KB…}', '{…}', '{…}', '{…}', '{…}', '{…}']},
];
const NEED = ['tenant_id', 'event_time', 'amount'];

function table(x, y, hl){
  let out = '';
  const w = [80, 92, 92, 74, 112];
  let cx = x;
  COLS.forEach((c, i) => {
    const on = hl && hl.includes(c.n);
    out += box(cx, y, w[i], 34, {fill: on ? 'var(--accbg)' : 'var(--panel)', stroke: on ? 'var(--acc)' : 'currentColor', r: 0, sw: on ? 2.5 : 1.5});
    out += T(cx + 8, y + 22, c.n, {bold: true, size: 12});
    c.ex.forEach((v, r) => {
      out += box(cx, y + 34 + r * 26, w[i], 26, {r: 0, sw: 1, fill: on ? 'var(--accbg)' : 'var(--panel)', op: 1});
      out += T(cx + 8, y + 52 + r * 26, v, {size: 12});
    });
    cx += w[i];
  });
  return out;
}

const steps = [
 {t: 'Một bảng sự kiện, một câu hỏi tổng hợp',
  p: 'Bảng <code>events</code> có <b>1 tỷ dòng</b>, mỗi dòng là một sự kiện của một khách hàng (tenant). Dashboard hỏi: <i>tổng <code>amount</code> của từng tenant hôm nay?</i> Câu hỏi chỉ cần 3 cột trong 5, nhưng phải duyệt rất nhiều dòng.',
  trap: 'Số dòng trả về ít (vài nghìn tenant) không có nghĩa là công việc ít. Công việc tính theo số dòng và số byte phải đọc.',
  src: 'Fundamentals §1',
  draw: c => g(c.anim, T(20, 30, 'events: 1 tỷ dòng (6 dòng minh họa)', {bold: true, size: 15}) + table(20, 50, null) +
    chip(20, 270, 470, 'SELECT tenant_id, sum(amount) … WHERE event_time hôm nay GROUP BY tenant_id', {size: 12}) +
    T(20, 330, 'Cần: tenant_id, event_time, amount', {fill: 'var(--acc)', bold: true}) +
    T(20, 352, 'Không cần: event_type, payload (payload chiếm gần hết dung lượng)', {fill: 'var(--mute)'}))},
 {t: 'Lưu theo hàng: đọc cả những thứ không cần',
  p: 'Database hướng hàng đặt mọi cột của một dòng cạnh nhau trên đĩa. Muốn lấy <code>amount</code> của 1 tỷ dòng, nó phải lướt qua cả <code>payload</code> nằm xen giữa. Với payload khoảng 1 KB mỗi dòng, đó là khoảng <b>1 TB</b>.',
  trap: 'Không phải mọi database hướng hàng đều luôn đọc mọi cột: index, cache và access path khác có thể đổi công việc thực tế. Đây là mô hình để so sánh.',
  src: 'Fundamentals §1, §3',
  draw: c => {
    let out = T(20, 30, 'Trên đĩa, lưu theo hàng: mỗi dòng là một khối liền', {bold: true, size: 15});
    for (let r = 0; r < 6; r++){
      const y = 50 + r * 46;
      out += g(c.anim, box(20, y, 680, 36, {fill: 'var(--accbg)', stroke: 'var(--acc)'}) +
        T(32, y + 23, `dòng ${r + 1}:  7 | 09:0${r} | view | 10 | {……………… payload khoảng 1 KB ………………}`, {size: 12}), r * 0.06);
    }
    out += T(20, 345, 'Phải đọc cả khối để lấy 3 giá trị nhỏ', {fill: 'var(--acc)', bold: true});
    out += T(20, 370, '1 tỷ dòng × khoảng 1 KB ≈ 1 TB', {size: 22, bold: true});
    return out;
  }},
 {t: 'Lưu theo cột: chỉ mở 3 file',
  p: 'ClickHouse đặt giá trị của **mỗi cột** cạnh nhau. Query chỉ mở các cột nó cần: <code>tenant_id</code> 4 byte, <code>event_time</code> 4 byte, <code>amount</code> 8 byte. Tổng 16 byte mỗi dòng, tức khoảng <b>16 GB</b> cho 1 tỷ dòng: ít hơn khoảng <b>60 lần</b>, trước cả khi nén.'.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>'),
  trap: 'Đây là hình dung logic. Part nhỏ (Compact) gom mọi cột vào chung một file; part lớn (Wide) mới tách mỗi cột một file. Chương 2 giải thích.',
  src: 'Fundamentals §3, §4.3',
  draw: c => {
    let out = T(20, 30, 'Trên đĩa, lưu theo cột: mỗi cột một vùng riêng', {bold: true, size: 15});
    const w = 128;
    COLS.forEach((col, i) => {
      const x = 20 + i * (w + 12), on = NEED.includes(col.n);
      out += g(c.anim, box(x, 50, w, 250, {fill: on ? 'var(--accbg)' : 'var(--panel)', stroke: on ? 'var(--acc)' : 'currentColor', op: on ? 1 : 0.4, sw: on ? 3 : 1.5}) +
        T(x + 10, 74, col.n, {bold: true, size: 12, op: on ? 1 : 0.5}) +
        col.ex.map((v, r) => T(x + 10, 102 + r * 28, v, {size: 12, op: on ? 1 : 0.4})).join('') +
        T(x + 10, 290, `${col.b} byte/dòng`, {size: 12, fill: on ? 'var(--acc)' : 'var(--mute)'}), i * 0.06);
    });
    out += T(20, 345, 'Đọc 3 cột: 4 + 4 + 8 = 16 byte mỗi dòng', {fill: 'var(--acc)', bold: true});
    out += T(20, 372, '1 tỷ dòng × 16 byte ≈ 16 GB (so với khoảng 1 TB)', {size: 22, bold: true});
    return out;
  }},
 {t: 'Cùng kiểu, nằm cạnh nhau: nén tốt',
  p: 'Giá trị cùng cột cùng kiểu và thường lặp lại, nên nén tốt hơn nhiều so với khi xen lẫn kiểu khác. Cột chuỗi lặp nhiều như <code>event_type</code> còn có thể khai báo <code>LowCardinality</code>: lưu một <b>từ điển</b> nhỏ cộng các <b>mã số</b>, và so sánh, GROUP BY chạy trên mã số.',
  trap: 'LowCardinality là cách biểu diễn, không phải codec nén, cũng không phải mã hóa bảo mật. Hiệu quả thường cao khi cột có dưới khoảng 10.000 giá trị khác nhau.',
  src: 'SQL/types §1.1 · Storage internals §3.5',
  draw: c => {
    const vals = ['view', 'view', 'buy', 'view', 'buy', 'view', 'view', 'buy'];
    let out = T(20, 30, 'event_type: String thường', {bold: true, size: 15});
    vals.forEach((v, i) => out += chip(20 + i * 84, 44, 76, v, {fill: 'var(--panel)', stroke: 'currentColor'}));
    out += arrow(360, 84, 360, 130);
    out += g(c.anim, T(20, 160, 'LowCardinality(String): từ điển + mã', {bold: true, size: 15}) +
      box(20, 176, 220, 90, {fill: 'var(--accbg)', stroke: 'var(--acc)'}) +
      T(34, 202, 'Từ điển', {bold: true}) + T(34, 226, '0 → view') + T(34, 248, '1 → buy') +
      vals.map((v, i) => chip(270 + i * 54, 200, 46, v === 'view' ? '0' : '1')).join(''));
    out += T(20, 320, 'Mỗi giá trị chỉ còn là một số nhỏ; chuỗi được lưu một lần trong từ điển.', {fill: 'var(--mute)'});
    out += T(20, 345, 'Sau đó codec (LZ4, ZSTD…) nén tiếp các block số này.', {fill: 'var(--mute)'});
    return out;
  }},
 {t: 'Sắp xếp và index thưa: bỏ qua cả vùng',
  p: 'Dữ liệu được sắp theo <code>ORDER BY (tenant_id, event_time)</code> và chia thành nhóm 8.192 dòng gọi là <b>granule</b>. Index chỉ ghi giá trị đầu mỗi granule, nên ClickHouse biết vùng nào chắc chắn không chứa "hôm nay" và bỏ qua mà không cần đọc. Vì sắp theo tenant trước, dữ liệu hôm nay nằm ở <b>cuối đoạn của từng tenant</b>: mỗi tenant chỉ phải đọc vài granule, rải khắp bảng chứ không liền một chỗ.',
  trap: 'Chỉ có lợi khi điều kiện lọc khớp với thứ tự sắp xếp. Chương 3 cho thấy lọc theo cột đứng sau đọc nhiều hơn bao nhiêu.',
  src: 'Fundamentals §5 · Chương 3',
  draw: c => {
    let out = T(20, 30, 'Cột amount, chia thành granule (mỗi ô = 8.192 dòng)', {bold: true, size: 15});
    for (let i = 0; i < 40; i++){
      const row = Math.floor(i / 20), x = 20 + (i % 20) * 34, y = 62 + row * 56, on = i % 10 === 9;   // last granule of each tenant = today
      if (i % 10 === 0) out += T(x, y - 6, `tenant ${i / 10 + 1}: cũ → mới`, {size: 11, fill: 'var(--mute)'});
      out += g(on ? c.anim : '', box(x, y, 28, 34, {r: 4, fill: on ? 'var(--acc)' : 'var(--panel)', stroke: on ? 'var(--acc)' : 'currentColor', op: on ? 1 : 0.35, sw: 1.5}), on ? 0.2 : 0);
    }
    out += T(20, 180, 'Mỗi tenant chỉ granule cuối có thể chứa "hôm nay" → đọc 4/40 ô, rải theo từng tenant', {fill: 'var(--acc)', bold: true});
    out += T(20, 210, 'Primary index chỉ lưu khóa đầu mỗi granule: 1 tỷ dòng → khoảng 122.000 mục, khoảng 1 MB, nằm gọn trong RAM', {size: 13});
    return out;
  }},
 {t: 'Xử lý theo khối, nhiều luồng cùng lúc',
  p: 'Thay vì gọi phép cộng 1 tỷ lần cho 1 tỷ dòng, ClickHouse gọi nó <b>một lần cho mỗi khối</b> khoảng 65.000 giá trị (<code>max_block_size</code> = 65.409). Vòng lặp trên mảng liên tục cho phép CPU dùng lệnh SIMD xử lý nhiều giá trị một lúc, và các luồng xử lý các khối khác nhau song song.',
  trap: 'GROUP BY và JOIN lớn cần nhiều RAM: mỗi luồng giữ trạng thái tạm cho các nhóm nó gặp. Chương 6 có số đo.',
  src: 'Query execution §1.3 · Chương 6',
  draw: c => {
    let out = T(20, 30, 'Mỗi dòng một lần gọi hàm', {bold: true, size: 15});
    for (let i = 0; i < 12; i++) out += box(20 + i * 56, 44, 48, 26, {r: 4, sw: 1.5}) + T(44 + i * 56, 62, 'f(x)', {anchor: 'middle', size: 11});
    out += T(20, 92, '… 1 tỷ lần', {fill: 'var(--mute)'});
    out += g(c.anim, T(20, 140, 'Mỗi khối một lần gọi hàm (vectorized)', {bold: true, size: 15}) +
      [0, 1, 2, 3].map(i => box(20 + i * 170, 156, 160, 60, {fill: 'var(--accbg)', stroke: 'var(--acc)'}) +
        T(100 + i * 170, 182, `luồng ${i + 1}`, {anchor: 'middle', bold: true}) +
        T(100 + i * 170, 204, 'f([65.409 giá trị])', {anchor: 'middle', size: 12})).join(''));
    out += T(20, 250, '1 tỷ dòng ÷ 65.409 ≈ 15.300 lần gọi, chia cho các luồng', {fill: 'var(--acc)', bold: true});
    return out;
  }},
 {t: 'Khi nào ClickHouse không hợp',
  p: 'Bốn ý tưởng trên đều có giá. Tra <b>một</b> đơn hàng theo id hàng nghìn lần mỗi giây vẫn phải đọc cả granule 8.192 dòng. Trừ tồn kho và ghi đơn trong cùng một transaction cần kiểm tra ràng buộc tức thời, mà UPDATE trong ClickHouse lại là công việc nền.',
  trap: 'Hệ thống thật thường dùng cả hai: OLTP (PostgreSQL, MySQL, SQL Server) giữ nguồn sự thật, ClickHouse nhận dữ liệu qua CDC để phân tích.',
  src: 'Fundamentals §3 · Reasoning cases D',
  draw: c => {
    const rows = [['Dashboard tổng hợp sự kiện', 'Rất hợp', 'yes'], ['Log, metric theo thời gian', 'Rất hợp', 'yes'],
      ['Trạng thái đổi liên tục (CDC)', 'Có điều kiện', 'mid'], ['Tra 1 dòng theo id, latency thấp', 'Thường không', 'no'],
      ['Transaction nhiều bảng', 'Không hợp', 'no']];
    const col = {yes: 'var(--ok)', mid: 'var(--warn)', no: 'var(--acc)'};
    let out = T(20, 30, 'Workload và mức phù hợp', {bold: true, size: 15});
    rows.forEach(([a, b, k], i) => {
      const y = 50 + i * 52;
      out += g(c.anim, box(20, y, 680, 42, {sw: 1.5}) + T(34, y + 27, a, {size: 14}) +
        T(560, y + 27, b, {bold: true, fill: col[k], size: 14}), i * 0.07);
    });
    return out;
  }},
];

let st = {cols: NEED.slice(), rows: 9};
function calc(root){
  const rows = 10 ** st.rows;
  const rowBytes = COLS.reduce((s, c) => s + c.b, 0) * rows;
  const colBytes = COLS.filter(c => st.cols.includes(c.n)).reduce((s, c) => s + c.b, 0) * rows;
  const h = b => b >= 1e12 ? (b / 1e12).toFixed(1) + ' TB' : b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b >= 1e6 ? (b / 1e6).toFixed(1) + ' MB' : fmt(b) + ' byte';
  root.querySelector('#c1rows').textContent = fmt(rows);
  const max = rowBytes || 1;
  root.querySelector('#c1bars').innerHTML = [['Lưu theo hàng', rowBytes], ['Lưu theo cột', colBytes]].map(([n, b]) =>
    `<div class="bar"><b>${n}</b><span class="track"><span class="fill" style="width:${Math.max(0.6, b / max * 100)}%"></span></span><span class="num">${h(b)}</span></div>`).join('');
  root.querySelector('#c1ratio').textContent = colBytes ? `Đọc theo cột ít hơn khoảng ${fmt(Math.round(rowBytes / colBytes))} lần` : 'Chọn ít nhất một cột';
}

CH.push({
  id: 'columns', short: 'Theo cột', title: 'Từ một bảng tới tỷ dòng',
  hook: 'Vì sao đọc theo cột nhanh, và cái giá của nó',
  lede: 'Bốn ý tưởng làm ClickHouse tổng hợp hàng tỷ dòng nhanh: lưu theo cột, nén, bỏ qua vùng nhờ sắp xếp, và xử lý theo khối. Mỗi ý tưởng tiết kiệm một loại công việc và chuyển chi phí sang chỗ khác.',
  steps,
  need: [{"t": "Biết bảng, cột và câu SELECT … WHERE … GROUP BY"}, {"t": "Phân biệt đọc từ RAM và đọc từ đĩa"}],
  goals: ["Giải thích bằng phép tính vì sao đọc theo cột đọc ít byte hơn", "Nêu cái giá của từng ý tưởng làm ClickHouse nhanh", "Nhận ra một workload không hợp với ClickHouse"],
  next: "Dữ liệu được ghi thành từng khối đã sắp xếp. Vậy mỗi lần INSERT tạo ra gì trên đĩa, và chuyện gì xảy ra khi có hàng nghìn lần INSERT mỗi giây?",
  extra: () => `
  <section class="band dark"><div class="wrap two">
    <div>
      <h2>Thử: đọc bao nhiêu byte?</h2>
      <p class="lede">Chọn những cột query cần và số dòng. Phép tính trước khi nén, bỏ qua index và cache: chỉ để thấy độ lớn.</p>
      ${COLS.map(c => `<label class="check"><input type="checkbox" id="c1_${c.n}" data-col="${c.n}"> ${c.n} <span class="note">(${fmt(c.b)} byte)</span></label>`).join('')}
      <label for="c1r">Số dòng: <span class="val" id="c1rows"></span></label>
      <input type="range" id="c1r" min="6" max="10" step="1">
    </div>
    <div><div class="bars" id="c1bars"></div><p class="status" id="c1ratio"></p>
      <p class="note">Bỏ chọn payload và xem lợi thế của lưu theo cột tăng thế nào. Chọn cả 5 cột (như <code>SELECT *</code>) thì hai cách đọc gần như bằng nhau.</p></div>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Thêm một cột payload 10 KB vào bảng. Query sum(amount) theo tenant đọc nhiều hơn không?', '<b>Gần như không.</b> Query chỉ mở các cột nó dùng, nên chi phí đi theo cột được đọc chứ không theo kích thước bảng. Nhưng <code>SELECT *</code> thì đọc nhiều hơn hẳn.'],
       ['"Columnar làm mọi query nhanh hơn, kể cả lấy một đơn hàng theo id." Đúng hay sai?', '<b>Sai.</b> Lấy một dòng vẫn phải xét một granule 8.192 dòng, giải nén và ghép giá trị từ nhiều cột. Database hướng hàng có index trỏ đúng dòng làm việc này rẻ hơn.'],
       ['Cùng số dòng, số tenant tăng từ 1.000 lên 100 triệu. GROUP BY thay đổi gì?', 'Số dòng kết quả và số <b>trạng thái tạm</b> phải giữ trong RAM tăng mạnh. Ít dòng đọc không đổi, nhưng RAM thì khác. Xem chương 6.']]
      .map(([q, a], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c1) st = extra.c1;
    COLS.forEach(c => { const el = root.querySelector('#c1_' + c.n); el.checked = st.cols.includes(c.n);
      el.addEventListener('change', () => { st.cols = COLS.filter(x => root.querySelector('#c1_' + x.n).checked).map(x => x.n); calc(root); save(); }); });
    const r = root.querySelector('#c1r'); r.value = st.rows;
    r.addEventListener('input', () => { st.rows = +r.value; calc(root); save(); });
    calc(root);
  },
  state: () => ({c1: st}),
});
}
