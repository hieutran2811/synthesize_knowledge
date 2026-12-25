/* Chapter 5: locks, blocking, RCSI and deadlock. Sources: transactions §1, §3, §4.3-4.4, §7, labs L4b, L10. */
{
const {T, box, chip, arrow, line, g, fmt} = L;

/* Two-session timeline. rows: [time, W text, R text, R state 'wait'|'ok'|''] */
function timeline(c, title, rows, heads = ['Session W (ghi)', 'Session R (đọc)']){
  let out = T(20, 30, title, {bold: true, size: 14});
  out += T(110, 64, heads[0], {bold: true, size: 13}) + T(420, 64, heads[1], {bold: true, size: 13});
  rows.forEach(([t, w, r, s], i) => {
    const y = 84 + i * 66;
    out += g(c.anim, T(20, y + 26, t, {bold: true, size: 13, fill: 'var(--mute)'}) +
      (w ? box(100, y, 290, 44) + T(112, y + 27, w, {size: 12}) : '') +
      (r ? box(410, y, 290, 44, s === 'wait' ? {fill: 'var(--accbg)', stroke: 'var(--acc)', sw: 3} : s === 'ok' ? {stroke: 'var(--ok)', sw: 3} : {}) +
        T(422, y + 27, r, {size: 12, bold: !!s, fill: s === 'wait' ? 'var(--acc)' : 'currentColor'}) : ''), i * 0.12);
  });
  return out;
}

const steps = [
 {t: 'Lost update: mỗi câu đều đúng, kết quả vẫn sai',
  p: 'Tồn kho sản phẩm 1 là 10. Session A đọc 10, session B đọc 10. A ghi <code>10 − 3 = 7</code>, B ghi <code>10 − 5 = 5</code>. Kết quả 5, đúng ra phải là 2. Mỗi câu UPDATE đều có lock và đều đúng; lỗi nằm ở <b>khoảng giữa đọc và ghi</b>.',
  trap: 'Lost update thỏa mọi constraint, nên với SQL Server đây là trạng thái hợp lệ. Bảo vệ bất biến nghiệp vụ là việc của bạn: <code>UPDATE … SET Stock = Stock − 3 WHERE Stock &gt;= 3</code>, ROWVERSION, hoặc lock khi đọc.',
  src: 'Transactions §1, §6.1',
  draw: c => timeline(c, 'Tồn kho = 10, hai người bán cùng lúc', [['t1', 'A: đọc Stock = 10', 'B: đọc Stock = 10', ''], ['t2', 'A: ghi Stock = 7', '', ''], ['t3', '', 'B: ghi Stock = 5', ''], ['kết quả', 'Stock = 5 (đúng ra là 2)', '', '']], ['Session A (bán 3)', 'Session B (bán 5)'])},
 {t: 'Lock: S, U, X và intent lock',
  p: 'Người đọc (dưới READ COMMITTED kiểu lock) xin <b>S</b>. Bước "tìm dòng để sửa" xin <b>U</b>, rồi nâng lên <b>X</b> khi sửa. X không tương thích với gì cả. <b>Intent lock</b> (IS, IX) đặt trên page và bảng để báo "bên dưới có lock", giúp engine phát hiện xung đột mức bảng mà không duyệt từng dòng.',
  trap: 'U lock tồn tại để chống một loại deadlock: hai session cùng giữ S rồi cùng muốn nâng lên X. Với U, chỉ một session được vào bước "sẽ sửa".',
  src: 'Transactions §3.1, §3.2',
  draw: c => {
    let out = T(20, 30, 'Phân cấp lock', {bold: true, size: 14});
    const lv = [['Bảng Orders', 'IX'], ['Page 1:4711', 'IX'], ['Khóa OrderID = 42', 'X']];
    lv.forEach(([n, m], i) => { out += g(c.anim, box(40 + i * 60, 60 + i * 80, 340, 54, i === 2 ? {stroke: 'var(--acc)', sw: 3} : {}) + T(56 + i * 60, 92 + i * 80, n, {size: 13}) + chip(300 + i * 60, 74 + i * 80, 64, m, {size: 13}), i * 0.1); });
    out += T(20, 330, 'Người khác muốn X trên cả bảng thấy IX ngay ở tầng trên, không phải duyệt từng dòng.', {size: 13, fill: 'var(--mute)'});
    return out;
  }},
 {t: 'READ COMMITTED kiểu lock: người đọc chờ người ghi',
  p: 'Dòng 42 có <code>Amount = 100</code>. W mở transaction và sửa thành 120 (giữ X). R đọc dòng 42 dưới READ COMMITTED kiểu lock: xin S, <b>phải chờ</b> X của W. W commit thì R mới nhận <b>120</b>.',
  trap: 'Một transaction ghi kéo dài (gọi API ngoài giữa chừng, chờ người dùng) làm mọi người đọc dòng đó đứng chờ. Đó là blocking.',
  src: 'Transactions §4.3',
  draw: c => timeline(c, 'READ COMMITTED, không bật RCSI', [['t1', 'BEGIN TRAN; UPDATE → 120 (giữ X)', '', ''], ['t2', '', 'SELECT Amount → chờ X của W', 'wait'], ['t3', 'COMMIT', 'nhận 120', 'ok']])},
 {t: 'RCSI: người đọc lấy bản đã commit, không chờ',
  p: 'Bật <b>RCSI</b> (read committed snapshot), cùng câu <code>SELECT</code> dưới READ COMMITTED đọc <b>bản đã commit gần nhất tại lúc câu lệnh bắt đầu</b>, lấy từ version store. R nhận <b>100</b> ngay ở t2. Sau khi W commit, lần đọc sau nhận 120.',
  trap: 'Cái giá: mỗi lần sửa phải chép bản cũ vào version store (tempdb, hoặc PVS nếu bật ADR), và tới 14 byte mỗi dòng bị sửa. Tên isolation ở client vẫn là READ COMMITTED; kiểm tra <code>is_read_committed_snapshot_on</code>.',
  src: 'Transactions §4.3',
  draw: c => timeline(c, 'READ COMMITTED, bật RCSI', [['t1', 'BEGIN TRAN; UPDATE → 120 (giữ X)', '', ''], ['t2', '', 'SELECT Amount → 100 ngay', 'ok'], ['t3', 'COMMIT', '', ''], ['t4', '', 'SELECT Amount → 120', 'ok']])},
 {t: 'RCSI chỉ đổi phần đọc',
  p: 'Với RCSI, người <b>ghi</b> vẫn lấy U/X và vẫn chặn nhau. Deadlock giữa hai người ghi vẫn xảy ra. Và RCSI <b>không</b> sửa lost update ở bước 1: hai session vẫn đọc 10 và ghi đè nhau.',
  trap: '"Bật RCSI là hết lỗi concurrency" là sai. RCSI giải bài toán đọc chờ ghi, không giải bài toán hai người ghi.',
  src: 'Transactions §4.3',
  draw: c => timeline(c, 'Bật RCSI, hai người cùng ghi dòng 42', [['t1', 'W1: UPDATE dòng 42 (giữ X)', '', ''], ['t2', '', 'W2: UPDATE dòng 42 → chờ X', 'wait'], ['t3', 'W1: COMMIT', 'W2 chạy tiếp', 'ok']], ['Session W1 (ghi)', 'Session W2 (ghi)'])},
 {t: 'Lock escalation: từ hàng nghìn lock thành một lock bảng',
  p: 'Khi một câu lệnh giữ <b>ít nhất 5.000 lock</b> trên một bảng, engine thử đổi chúng thành <b>một lock cả bảng</b>; engine chỉ kiểm tra ở mỗi 1.250 lock mới. Lab L4b: UPDATE 6.000 và 6.200 dòng chưa escalate (lần kiểm ở mốc 5.000 lock chưa đủ điều kiện), từ <b>6.249</b> dòng thì còn một lock X mức bảng: thực tế escalate quanh 6.250 lock, đúng mốc 5.000 + 1.250. Hint <code>ROWLOCK</code> không ngăn được.',
  trap: 'Escalation biến blocking cục bộ thành blocking cả bảng. Cách phòng tốt hơn cấu hình là <b>chia lô</b>: <code>DELETE TOP (4000)</code> lặp lại, mỗi lần một transaction ngắn.',
  src: 'Transactions §3.3',
  draw: c => {
    let out = T(20, 30, 'Lab L4b: một câu UPDATE, đếm lock', {bold: true, size: 14});
    const rows = [[4000, 'không'], [6000, 'không'], [6200, 'không'], [6249, 'có: 1 lock X cả bảng']];
    rows.forEach(([n, r], i) => {
      const w = 520 * n / 6249;
      out += T(20, 78 + i * 64, fmt(n) + ' dòng', {size: 13}) + g(c.anim, box(120, 62 + i * 64, w, 26, {fill: i === 3 ? 'var(--acc)' : 'var(--soft)', stroke: 'none', r: 4}), i * 0.1) +
        T(130, 108 + i * 64, 'escalate: ' + r, {size: 12, bold: i === 3, fill: i === 3 ? 'var(--acc)' : 'var(--mute)'});
    });
    return out;
  }},
 {t: 'Deadlock: vòng chờ, engine chọn nạn nhân',
  p: 'A giữ X trên Orders(1) và xin Items(1); B giữ Items(1) và xin Orders(1). Không ai tự thoát được. Lock monitor dò vòng chờ <b>mỗi 5 giây</b> theo mặc định (lab L10: khoảng 4 giây chờ trước khi dò ra). Nạn nhân: <code>DEADLOCK_PRIORITY</code> thấp hơn, rồi transaction rẻ nhất để rollback; bị rollback và nhận lỗi <b>1205</b>.',
  trap: 'Retry sau 1205 phải làm lại <b>cả transaction từ đầu</b>, không chỉ câu lệnh cuối. Lỗi 1222 (lock timeout) thì khác: transaction có thể vẫn mở nếu không bật XACT_ABORT; phải rollback trước.',
  src: 'Transactions §7.1, §7.4',
  draw: c => {
    let out = T(20, 30, 'Hai session cập nhật hai bảng theo thứ tự ngược nhau', {bold: true, size: 14});
    out += box(40, 80, 200, 70) + T(140, 112, 'Session A', {anchor: 'middle', bold: true}) + T(140, 134, 'giữ X: Orders(1)', {anchor: 'middle', size: 12});
    out += box(480, 80, 200, 70) + T(580, 112, 'Session B', {anchor: 'middle', bold: true}) + T(580, 134, 'giữ X: Items(1)', {anchor: 'middle', size: 12});
    out += g(c.anim, L.curve(240, 100, 480, 100) + T(360, 84, 'A xin Items(1)', {anchor: 'middle', size: 12}) + L.curve(480, 140, 240, 140) + T(360, 172, 'B xin Orders(1)', {anchor: 'middle', size: 12}));
    out += g(c.anim, chip(180, 230, 360, 'Lock monitor: B rẻ hơn → rollback B, lỗi 1205', {size: 13}), 0.3);
    return out;
  }},
];

/* Isolation simulator: Transactions §4.3 timeline, §4.4 for SNAPSHOT (snapshot starts at the first data read). */
const ISO = {
  rc: {n: 'READ COMMITTED (lock)', t2: ['Chờ X của W', 'wait'], t4: ['120', 'ok'], note: 'Người đọc xin S và phải chờ người ghi commit.'},
  rcsi: {n: 'RCSI', t2: ['100 ngay', 'ok'], t4: ['120', 'ok'], note: 'Mỗi câu lệnh đọc bản đã commit tại lúc câu lệnh bắt đầu.'},
  snap: {n: 'SNAPSHOT (R trong một transaction)', t2: ['100 ngay', 'ok'], t4: ['100', 'ok'], note: 'Cả transaction của R thấy cùng một ảnh chụp, bắt đầu từ lần đọc dữ liệu đầu tiên (t2). Nếu R định ghi đè dòng W vừa sửa, R nhận lỗi 3960.'},
};
let st = {iso: 'rc'};
function upd(root){
  const x = ISO[st.iso];
  root.querySelectorAll('[data-iso]').forEach(b => b.setAttribute('aria-pressed', b.dataset.iso === st.iso));
  const cell = ([v, s]) => `<td class="${s === 'wait' ? 'no' : 'yes'}">${v}</td>`;
  root.querySelector('#c5tbl').innerHTML = `<table><thead><tr><th>Thời điểm</th><th>Session W</th><th>Session R đọc Amount</th></tr></thead><tbody>
    <tr><td>t1</td><td>BEGIN TRAN; UPDATE → 120</td><td></td></tr>
    <tr><td>t2</td><td></td>${cell(x.t2)}</tr>
    <tr><td>t3</td><td>COMMIT</td><td>${st.iso === 'rc' ? 'nhận 120' : ''}</td></tr>
    <tr><td>t4</td><td></td>${cell(x.t4)}</tr></tbody></table>`;
  root.querySelector('#c5note').textContent = x.note;
}

CH.push({
  id: 'locks', short: 'Lock và RCSI', vb: '0 0 720 340', title: 'Lock, blocking và RCSI',
  hook: 'Lost update, S/U/X, RCSI và SNAPSHOT, lock escalation, deadlock',
  lede: 'Khi nhiều session cùng đọc và ghi một dòng, ai phải chờ ai? Chương này đi từ lost update tới RCSI, escalation và deadlock, với số đo từ lab.',
  steps,
  need: [{src: 'Chương 1', t: 'UPDATE lấy lock X và giữ tới khi transaction kết thúc'}],
  goals: ['Giải thích lost update và chọn cách bảo vệ bất biến', 'So sánh READ COMMITTED kiểu lock, RCSI và SNAPSHOT trên cùng một timeline', 'Tránh lock escalation bằng chia lô, và viết retry đúng cho deadlock'],
  next: 'Mọi thay đổi đã commit đều nằm trong log. Hệ thống khác (Kafka, kho dữ liệu) lấy được những thay đổi đó bằng cách nào, và chuyện gì xảy ra khi chúng đọc chậm?',
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: R đọc được gì ở mỗi thời điểm?</h2>
    <div class="row">${Object.entries(ISO).map(([k, v]) => `<button data-iso="${k}">${v.n}</button>`).join('')}</div>
    <div class="card tbl" id="c5tbl" style="margin-top:12px"></div>
    <p class="status" id="c5note" style="font-size:17px"></p>
    <p class="note">Dòng 42 ban đầu có Amount = 100. RCSI bật bằng <code>READ_COMMITTED_SNAPSHOT ON</code> ở mức database; SNAPSHOT cần <code>ALLOW_SNAPSHOT_ISOLATION ON</code> và session đặt <code>SET TRANSACTION ISOLATION LEVEL SNAPSHOT</code>. Theo Transactions §4.3 và §4.4.</p>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Bật RCSI rồi mà tồn kho vẫn bị trừ sai khi hai người bán cùng lúc. Vì sao?', 'RCSI chỉ đổi phần đọc; lost update nằm ở khoảng giữa đọc và ghi. Viết <code>UPDATE … SET Stock = Stock − @n WHERE Stock &gt;= @n</code> trong một câu, hoặc dùng ROWVERSION.', 'Bước 1 · Bước 5'],
       ['Job xóa 2 triệu dòng cũ làm cả bảng Orders bị chặn mỗi đêm. Sửa thế nào?', 'Một câu DELETE lớn bị escalate thành lock cả bảng. Chia lô <code>DELETE TOP (4000)</code>, mỗi lô một transaction ngắn.', 'Bước 6'],
       ['Ứng dụng bắt lỗi 1205 rồi chạy lại đúng câu UPDATE bị lỗi. Có đúng không?', '<b>Không.</b> Nạn nhân deadlock đã bị rollback cả transaction; phải làm lại từ đầu cả đơn vị công việc.', 'Bước 7']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c5) st = extra.c5;
    root.querySelectorAll('[data-iso]').forEach(b => b.addEventListener('click', () => { st.iso = b.dataset.iso; upd(root); save(); }));
    upd(root);
  },
  state: () => ({c5: st}),
});
}
