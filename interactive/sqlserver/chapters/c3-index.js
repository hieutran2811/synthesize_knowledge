/* Chapter 3: seek, scan and key lookup. Sources: indexing §1, §3.1, §4.1-4.2, §7.4, labs L1, L6, L9. */
{
const {T, box, chip, arrow, line, g, fmt} = L;

/* A three-level B-tree. o.path: highlight root -> middle -> leaf k; o.scan: highlight all leaves. */
function tree(c, o = {}){
  const x0 = o.x || 20, label = o.label || 'Clustered index theo OrderID';
  let out = T(x0, 30, label, {bold: true, size: 14});
  const rootX = x0 + 300, midY = 120, leafY = 210;
  const mids = [x0 + 100, x0 + 300, x0 + 500];
  const on = (k, i) => o.path && o.path[k] === i;
  out += box(rootX - 50, 46, 100, 36, on(0, 0) ? {stroke: 'var(--acc)', sw: 3} : {}) + T(rootX, 69, 'gốc', {anchor: 'middle', size: 12});
  mids.forEach((mx, i) => {
    out += line(rootX, 82, mx, midY, {w: 1.5, op: 0.5});
    out += box(mx - 50, midY, 100, 36, on(1, i) ? {stroke: 'var(--acc)', sw: 3} : {}) + T(mx, midY + 23, 'tầng giữa', {anchor: 'middle', size: 12});
  });
  for (let i = 0; i < 12; i++){
    const lx = x0 + 10 + i * 50, parent = mids[Math.floor(i / 4)];
    out += line(parent, midY + 36, lx + 20, leafY, {w: 1, op: 0.35});
    const hot = (o.path && o.path[2] === i) || o.scan;
    out += box(lx, leafY, 42, 54, hot ? {fill: 'var(--accbg)', stroke: 'var(--acc)', sw: o.scan ? 2 : 3, r: 4} : {r: 4});
  }
  out += T(x0, leafY + 78, o.leafLabel || 'Tầng lá: chính là các dòng của bảng, sắp theo OrderID', {size: 12, fill: 'var(--mute)'});
  return out;
}

const steps = [
 {t: 'Clustered index chính là cái bảng',
  p: 'Với clustered index, bảng <b>được lưu</b> dưới dạng một cây B-tree sắp theo khóa (ở đây là <code>OrderID</code>). Tầng lá chứa đầy đủ các dòng. Lab L1, bảng 2 triệu dòng: cây có 3 tầng, gồm <b>9.434</b> page lá, 20 page tầng giữa và 1 page gốc.',
  trap: 'Clustered index không phải "một bản sao sắp xếp" bên cạnh bảng. Nó là bảng. Mỗi bảng có tối đa một clustered index.',
  src: 'Indexing §1, §3.1',
  draw: c => tree(c, {})},
 {t: 'Seek: đi thẳng từ gốc xuống một lá',
  p: 'Tìm <code>OrderID = 42</code>: đọc page gốc, chọn nhánh, đọc page tầng giữa, chọn nhánh, đọc đúng một page lá. Lab L1: <b>3 logical reads</b> trên bảng 2 triệu dòng. Logical read là một lần đọc page trong buffer pool; page chưa có trong RAM thì được đọc từ đĩa lên trước.',
  trap: 'Cây rất rộng: ở lab L1, 20 page tầng giữa trỏ tới 9.434 page lá, tức mỗi page trỏ tới khoảng 470 page con. Ba tầng chứa được tới khoảng 470 × 470 ≈ 220.000 page lá, gấp khoảng 24 lần hiện nay (khoảng 47 triệu dòng), trước khi phải thêm một tầng, tức seek thêm một lần đọc.',
  src: 'Indexing §1 · Architecture §4.1',
  draw: c => tree(c, {path: [0, 0, 1]}) + g(c.anim, chip(400, 300, 300, 'OrderID = 42 → 3 logical reads', {size: 13}))},
 {t: 'Scan: không có index phù hợp thì đọc hết lá',
  p: 'Tính tổng theo <code>TenantID</code> khi không có index trên cột đó: engine phải đọc <b>mọi page lá</b>. Lab L1: <b>9.534 logical reads</b>, gấp khoảng 3.000 lần một lần seek.',
  trap: 'Scan không phải lúc nào cũng xấu. Đọc phần lớn bảng thì scan tuần tự là cách rẻ nhất; bước 5 cho thấy vì sao.',
  src: 'Indexing §1',
  draw: c => tree(c, {scan: true}) + g(c.anim, chip(400, 300, 300, 'WHERE TenantID = 7 → 9.534 reads', {size: 13}))},
 {t: 'Nonclustered index: một cây nhỏ hơn, trỏ về bảng',
  p: 'Index trên <code>(TenantID, Status, OrderDate)</code> là một cây riêng. Mỗi mục ở tầng lá gồm các cột khóa, các cột <code>INCLUDE</code> (nếu có), và <b>khóa clustered</b> (<code>OrderID</code>) làm con trỏ về dòng thật.',
  trap: 'Mọi nonclustered index đều chứa khóa clustered. Khóa clustered rộng làm mọi index khác phình theo.',
  src: 'Indexing §4.1',
  draw: c => {
    let out = T(20, 30, 'Tầng lá của nonclustered index', {bold: true, size: 14});
    out += box(20, 60, 300, 44, {fill: 'var(--accbg)', stroke: 'var(--acc)'}) + T(32, 87, 'TenantID | Status | OrderDate', {size: 13, bold: true});
    out += box(320, 60, 150, 44) + T(332, 87, 'TotalAmount', {size: 13});
    out += box(470, 60, 140, 44, {fill: 'var(--soft)'}) + T(482, 87, 'OrderID', {size: 13, bold: true});
    out += T(170, 128, 'khóa, đã sắp', {anchor: 'middle', size: 12}) + T(395, 128, 'INCLUDE', {anchor: 'middle', size: 12}) + T(540, 128, 'con trỏ về dòng', {anchor: 'middle', size: 12});
    out += g(c.anim, arrow(540, 140, 540, 200) + box(380, 204, 320, 60, {stroke: 'var(--acc)'}) + T(540, 230, 'Clustered index: dòng đầy đủ', {anchor: 'middle', size: 13}) + T(540, 250, '(CustomerID, Address, … mọi cột)', {anchor: 'middle', size: 12, fill: 'var(--mute)'}));
    return out;
  }},
 {t: 'Key lookup: mỗi dòng khớp là một lần đi lại từ gốc',
  p: 'Query cần cột không có trong index thì sau khi seek trên nonclustered, engine phải <b>key lookup</b> vào clustered index <b>cho từng dòng</b>, mỗi lần khoảng 3–4 page. 10 dòng khớp: khoảng 40 page, không sao. 50.000 dòng khớp: khoảng 200.000 page, trong khi quét cả bảng chỉ khoảng 9.500 page.',
  trap: 'Khi số dòng khớp lớn, optimizer bỏ index "đẹp" để quét cả bảng, và nó <b>đúng</b>. Phần thử ở dưới cho bạn tự kéo số dòng.',
  src: 'Indexing §4.1',
  draw: c => {
    let out = T(20, 30, 'Seek trên index, rồi lookup từng dòng', {bold: true, size: 14});
    for (let i = 0; i < 5; i++){
      out += g(c.anim, box(20, 60 + i * 56, 170, 40, {fill: 'var(--accbg)', stroke: 'var(--acc)'}) + T(32, 85 + i * 56, `dòng khớp ${i + 1}`, {size: 12}) +
        arrow(194, 80 + i * 56, 380, 80 + i * 56) + box(384, 60 + i * 56, 210, 40) + T(396, 85 + i * 56, 'gốc → giữa → lá: 3–4 page', {size: 12}), i * 0.1);
    }
    out += T(20, 352, '× 50.000 dòng ≈ 200.000 page, so với quét cả bảng ≈ 9.500 page', {bold: true, size: 14, fill: 'var(--acc)'});
    return out;
  }},
 {t: 'INCLUDE: đưa cột thiếu vào index để khỏi lookup',
  p: 'Đưa các cột query cần vào <code>INCLUDE</code>: chúng chỉ nằm ở tầng lá của index, không dùng để seek hay sắp xếp, nhưng đủ để trả kết quả mà không phải quay về bảng. Index như vậy gọi là <b>covering</b> cho query đó.',
  trap: 'Mỗi index thêm vào làm chậm mọi INSERT, UPDATE, DELETE trên các cột của nó, và tốn chỗ, tốn log. INCLUDE cho query quan trọng, không cho mọi query.',
  src: 'Indexing §4.1, §4.3',
  draw: c => {
    let out = T(20, 30, 'CREATE INDEX … (TenantID, Status, OrderDate) INCLUDE (CustomerID, TotalAmount)', {bold: true, size: 13});
    out += box(20, 70, 300, 44, {fill: 'var(--accbg)', stroke: 'var(--acc)'}) + T(32, 97, 'khóa: seek, khoảng, sắp xếp', {size: 13});
    out += g(c.anim, box(320, 70, 250, 44, {fill: 'var(--soft)'}) + T(332, 97, 'INCLUDE: chỉ ở tầng lá', {size: 13}));
    out += T(20, 160, 'Query chỉ cần các cột này → chỉ đọc index, không key lookup', {bold: true, fill: 'var(--ok)', size: 14});
    return out;
  }},
 {t: 'Filtered index và tham số: lab L9',
  p: 'Index lọc <code>WHERE Status = \'PENDING\'</code> nhỏ và rẻ. Lab L9, bảng 500.000 dòng, 0,5% là PENDING: điều kiện viết literal đọc <b>10</b> page. Cùng điều kiện qua tham số <code>@s</code>: <b>8.238</b> page, quét cả bảng. Thêm <code>OPTION (RECOMPILE)</code>: lại 10.',
  trap: 'Plan có tham số phải đúng cho <b>mọi</b> giá trị của <code>@s</code>, kể cả giá trị nằm ngoài bộ lọc, nên optimizer không được dùng index lọc. Ứng dụng Java với PreparedStatement luôn gửi tham số.',
  src: 'Indexing §4.2',
  draw: c => {
    const rows = [['WHERE Status = \'PENDING\' (literal)', 10], ['WHERE Status = @s (tham số)', 8238], ['@s + OPTION (RECOMPILE)', 10]];
    let out = T(20, 30, 'Lab L9: logical reads', {bold: true, size: 14});
    rows.forEach(([k, v], i) => {
      const w = Math.max(4, 420 * Math.log10(v) / Math.log10(8238));
      out += T(20, 76 + i * 70, k, {size: 13}) + g(c.anim, box(20, 86 + i * 70, w, 26, {fill: v > 100 ? 'var(--acc)' : 'var(--ok)', stroke: 'none', r: 4}), i * 0.1) + T(30 + w, 105 + i * 70, fmt(v), {size: 13, bold: true});
    });
    return out + T(20, 320, 'Thanh vẽ theo thang log', {size: 12, fill: 'var(--mute)'});
  }},
 {t: 'Chuyển kiểu ngầm có thể làm mất seek: lab L6',
  p: 'Cột <code>Code VARCHAR(20)</code> có index. Tham số gửi dạng <code>NVARCHAR</code> có độ ưu tiên kiểu cao hơn, nên engine chuyển <b>cột</b> sang NVARCHAR để so sánh. Lab L6 (500.000 dòng): với SQL collation, <b>1.387</b> page thay vì 3. Với Windows collation, vẫn seek: 3 page.',
  trap: 'Driver JDBC mặc định gửi chuỗi dạng NVARCHAR. Kiểm tra collation thật trước khi kết luận. Chương 8 đi tiếp phía Java.',
  src: 'Indexing §7.4',
  draw: c => {
    let out = T(20, 30, 'Lab L6: tìm một mã khách hàng', {bold: true, size: 14});
    const head = ['Collation', 'Tham số VARCHAR', 'Tham số NVARCHAR'];
    const rows = [['SQL_Latin1_General_CP1_CI_AS', '3 (seek)', '1.387 (quét)'], ['Latin1_General_CI_AS', '3 (seek)', '3 (seek)']];
    head.forEach((h, i) => { out += T(20 + i * 240, 70, h, {bold: true, size: 13}); });
    rows.forEach((r, j) => r.forEach((v, i) => { out += g(c.anim, T(20 + i * 240, 110 + j * 44, v, {size: 13, bold: i === 2 && j === 0, fill: i === 2 && j === 0 ? 'var(--acc)' : 'currentColor'}), j * 0.15); }));
    return out;
  }},
];

/* Hand model from Indexing §4.1: each key lookup ~4 pages; full scan of the 2-million-row table ~9,534 pages (L1). */
const SCAN = 9534, PER = 4;
let st = {rows: 1000};
function upd(root){
  const k = st.rows, look = 3 + k * PER;
  root.querySelector('#c3rows').value = Math.round(Math.log10(k) * 100);
  root.querySelector('#c3val').textContent = fmt(k);
  const max = Math.max(look, SCAN);
  const bar = (name, v, best) => `<div class="bar"><span>${name}</span><span class="track"><span class="fill" style="width:${Math.max(1, 100 * v / max)}%;${best ? 'background:var(--ok)' : ''}"></span></span><span class="num">≈ ${fmt(v)} page</span></div>`;
  root.querySelector('#c3bars').innerHTML = bar('Seek + key lookup', look, look < SCAN) + bar('Quét cả bảng', SCAN, look >= SCAN);
  root.querySelector('#c3verdict').textContent = look < SCAN
    ? `Seek + lookup rẻ hơn (≈ ${fmt(look)} so với ${fmt(SCAN)} page).`
    : `Quét cả bảng rẻ hơn: ${fmt(k)} lần lookup đã vượt ${fmt(SCAN)} page.`;
}

CH.push({
  id: 'index', short: 'Index', vb: '0 0 720 370', title: 'Index: seek, scan và key lookup',
  hook: 'B-tree, clustered và nonclustered, INCLUDE, filtered index, chuyển kiểu ngầm',
  lede: 'Vì sao cùng một bảng, query này đọc 3 page còn query kia đọc 9.534 page? Chương này dựng trực giác về B-tree và cái giá của key lookup, bằng số đo từ lab.',
  steps,
  need: [{src: 'Chương 1', t: 'dữ liệu nằm trong page 8 KB; đọc page là đơn vị chi phí'}],
  goals: ['Phân biệt seek, scan và key lookup trong một plan', 'Ước lượng bằng tay khi nào scan rẻ hơn seek + lookup', 'Nhận ra hai bẫy: filtered index với tham số, và chuyển kiểu ngầm'],
  next: 'Optimizer quyết định seek hay scan dựa vào số dòng nó <b>đoán</b> sẽ khớp. Nó đoán từ đâu, và khi nào đoán sai tới mức chọn plan tệ?',
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: bao nhiêu dòng khớp thì quét cả bảng rẻ hơn?</h2>
    <label for="c3rows">Số dòng khớp điều kiện: <span class="val" id="c3val"></span></label>
    <input type="range" id="c3rows" min="0" max="500" step="1">
    <div class="card bars" id="c3bars" style="margin-top:12px"></div>
    <p class="status" id="c3verdict"></p>
    <p class="note">Mô hình tính tay theo Indexing §4.1: mỗi key lookup khoảng 4 page, quét cả bảng 2 triệu dòng 9.534 page (lab L1). Optimizer dùng mô hình chi phí riêng (đọc tuần tự rẻ hơn đọc ngẫu nhiên), nên điểm chuyển thực tế khác con số ở đây.</p>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Có index trên TenantID nhưng plan vẫn quét cả bảng cho tenant lớn. Index bị hỏng?', '<b>Thường không.</b> Tenant lớn khớp hàng chục nghìn dòng; seek + key lookup tốn nhiều page hơn quét cả bảng. Nếu query này quan trọng, cân nhắc INCLUDE các cột nó cần.', 'Bước 5 · Bước 6'],
       ['Filtered index <code>WHERE Status = \'PENDING\'</code> không được dùng cho query từ ứng dụng Java. Vì sao?', 'PreparedStatement gửi <code>Status = @p</code>. Plan có tham số phải đúng với mọi giá trị nên không được dùng index lọc. Viết cứng điều kiện lọc trong câu SQL, hoặc dùng <code>OPTION (RECOMPILE)</code>.', 'Bước 7'],
       ['Query tìm theo mã khách hàng đọc 1.387 page dù có index trên Code. Kiểm tra gì đầu tiên?', 'Kiểu tham số (NVARCHAR so với cột VARCHAR) và collation của database. Với SQL collation, tham số NVARCHAR làm mất seek.', 'Bước 8 · Chương 8']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c3) st = extra.c3;
    root.querySelector('#c3rows').addEventListener('input', e => { st.rows = Math.max(1, Math.round(10 ** (+e.target.value / 100))); upd(root); save(); });
    upd(root);
  },
  state: () => ({c3: st}),
});
}
