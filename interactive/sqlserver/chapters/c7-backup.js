/* Chapter 7: backup, restore and point-in-time recovery. Sources: backup §1-3, §5.1-5.2, §7, lab L14. */
{
const {T, box, chip, arrow, line, g} = L;

/* A week on a time axis: F = full, D = diff, small ticks = log backups. o.fail: x of the incident. */
function week(c, o = {}){
  const x0 = 30, x1 = 690, y = 150;
  let out = line(x0, y, x1, y, {w: 2});
  const days = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  const dx = (x1 - x0) / 7;
  days.forEach((d, i) => { out += T(x0 + i * dx + 4, y + 26, d, {size: 12, fill: 'var(--mute)'}); });
  out += box(x0 - 2, y - 40, 34, 30, {fill: 'var(--ink)', stroke: 'var(--ink)', r: 4}) + T(x0 + 15, y - 19, 'F', {anchor: 'middle', bold: true, fill: 'var(--bg)'});
  if (o.diff !== false) for (let i = 1; i < 7; i++) out += box(x0 + i * dx - 2, y - 40, 30, 30, {fill: 'var(--soft)', r: 4}) + T(x0 + i * dx + 13, y - 19, 'D', {anchor: 'middle', bold: true, size: 13});
  if (o.logs) for (let x = x0 + 8; x < x1; x += 9) out += line(x, y - 6, x, y + 6, {w: 1.2, c: 'var(--acc)', op: 0.8});
  if (o.fail){ out += g(c.anim, line(o.fail, y - 70, o.fail, y + 40, {w: 3, c: 'var(--acc)'}) + T(o.fail, y - 78, o.failLabel || 'sự cố', {anchor: 'middle', bold: true, size: 13, fill: 'var(--acc)'})); }
  return out;
}

const steps = [
 {t: 'Restore mới là mục tiêu: RPO và RTO',
  p: '<b>RPO</b>: được phép mất tối đa bao nhiêu dữ liệu, tính theo thời gian. <b>RTO</b>: được phép ngừng tối đa bao lâu. Ví dụ RPO 15 phút, RTO 1 giờ: log backup mỗi 15 phút, và cả chuỗi restore phải xong trong 60 phút, <b>đo được</b>, không đoán.',
  trap: 'Câu hỏi đúng không phải "có backup không?" mà là "lần cuối restore thành công là khi nào, và mất bao lâu?". Job backup xanh nhiều năm vẫn có thể không restore được.',
  src: 'Backup §1',
  draw: c => {
    let out = line(40, 160, 680, 160, {w: 2}) + T(40, 40, 'RPO nhìn về quá khứ, RTO nhìn về tương lai', {bold: true, size: 14});
    out += line(360, 90, 360, 220, {w: 3, c: 'var(--acc)'}) + T(360, 80, 'sự cố', {anchor: 'middle', bold: true, fill: 'var(--acc)'});
    out += g(c.anim, box(200, 140, 160, 40, {fill: 'var(--accbg)', stroke: 'var(--acc)'}) + T(280, 166, 'RPO: dữ liệu mất', {anchor: 'middle', size: 13}) + T(200, 206, 'backup cuối', {size: 12}));
    out += g(c.anim, box(360, 140, 200, 40, {fill: 'var(--soft)'}) + T(460, 166, 'RTO: thời gian ngừng', {anchor: 'middle', size: 13}) + T(500, 206, 'chạy lại', {size: 12}), 0.15);
    return out;
  }},
 {t: 'Full, differential và log backup',
  p: '<b>Full</b>: toàn bộ database. <b>Differential</b>: mọi thứ thay đổi từ full gần nhất. <b>Log backup</b>: phần log từ log backup trước. Log backup làm hai việc cùng lúc: cho phép khôi phục tới thời điểm <b>và</b> cho phép tái dùng phần log đã sao lưu (chương 2). Tần suất log backup bằng RPO.',
  trap: 'Chỉ có ở recovery model FULL (hoặc BULK_LOGGED). Database SIMPLE chỉ khôi phục được tới full hoặc diff gần nhất.',
  src: 'Backup §3.1, §3.2, §3.3 · Backup §2',
  draw: c => T(20, 40, 'Lịch tham chiếu: full Chủ nhật, diff hằng đêm, log mỗi 15 phút', {bold: true, size: 14}) + week(c, {logs: true}) +
    g(c.anim, T(30, 230, 'F = full   D = differential   vạch đỏ = log backup', {size: 12, fill: 'var(--mute)'}))},
 {t: 'Chuỗi restore: full, diff mới nhất, rồi các log',
  p: 'Sự cố chiều thứ Năm: restore <b>full</b> Chủ nhật, <b>diff</b> đêm thứ Tư (diff mới nhất trước sự cố), rồi <b>lần lượt mọi log backup</b> từ sau diff đó tới sự cố, theo đúng thứ tự. Mỗi bước trừ bước cuối dùng <code>WITH NORECOVERY</code>.',
  trap: 'Thiếu một file log ở giữa là chuỗi đứt: không áp được các log phía sau. Đó là lý do phải diễn tập restore thật.',
  src: 'Backup §5.1',
  draw: c => {
    const fx = 30 + 4.65 * 94.3;
    let out = T(20, 40, 'Sự cố chiều thứ Năm', {bold: true, size: 14}) + week(c, {logs: true, fail: fx});
    out += g(c.anim, chip(30, 240, 120, '1. Full CN', {size: 12}) + chip(160, 240, 140, '2. Diff đêm T4', {size: 12}) + chip(310, 240, 230, '3. Các log từ sau diff → sự cố', {size: 12}));
    return out;
  }},
 {t: 'Tail-log backup: phần log chưa kịp sao lưu',
  p: 'Giữa log backup gần nhất và lúc sự cố vẫn còn giao dịch nằm trong log file. Nếu log file còn đọc được, chụp phần đó bằng <b>tail-log backup</b> trước khi restore: <code>BACKUP LOG … WITH NORECOVERY</code>, hoặc <code>NO_TRUNCATE</code> khi data file đã hỏng.',
  trap: 'Bỏ tail-log là mất toàn bộ giao dịch từ log backup gần nhất tới lúc sự cố, một cách không cần thiết.',
  src: 'Backup §3.4',
  draw: c => {
    let out = T(20, 40, 'Phóng to 15 phút cuối trước sự cố', {bold: true, size: 14}) + line(40, 160, 680, 160, {w: 2});
    out += line(120, 140, 120, 180, {w: 3}) + T(120, 130, 'log backup 14:30', {anchor: 'middle', size: 12});
    out += line(560, 110, 560, 200, {w: 3, c: 'var(--acc)'}) + T(560, 100, 'sự cố 14:41', {anchor: 'middle', size: 12, bold: true, fill: 'var(--acc)'});
    out += g(c.anim, box(122, 146, 436, 28, {fill: 'var(--accbg)', stroke: 'var(--acc)'}) + T(340, 166, '11 phút giao dịch chỉ nằm trong log file', {anchor: 'middle', size: 13}));
    out += g(c.anim, T(40, 240, 'Tail-log backup chụp phần này → khôi phục tới đúng lúc sự cố', {bold: true, size: 14, fill: 'var(--ok)'}), 0.2);
    return out;
  }},
 {t: 'Khôi phục tới thời điểm: lab L14',
  p: 'Lab L14: bảng 80.002 dòng; ghi lại thời điểm T; 2 giây sau <code>DROP TABLE</code>; log backup. Restore sang <b>database mới</b>: full, log 1, rồi log 2 với <code>STOPAT = T</code>. Kết quả: bảng có lại đủ <b>80.002 dòng</b>, cả chuỗi mất <b>2,96 giây</b> trên dữ liệu nhỏ của lab.',
  trap: 'Restore ra database mới rồi chép bảng sang, không đè lên database đang chạy: cách đó giữ nguyên các giao dịch hợp lệ xảy ra sau sự cố.',
  src: 'Backup §5.2',
  draw: c => {
    let out = T(20, 40, 'Lab L14: DROP TABLE nhầm, lấy lại bằng STOPAT', {bold: true, size: 14}) + line(40, 150, 680, 150, {w: 2});
    out += line(300, 120, 300, 180, {w: 3, c: 'var(--ok)'}) + T(300, 110, 'T: còn 80.002 dòng', {anchor: 'middle', size: 12, bold: true, fill: 'var(--ok)'});
    out += line(380, 120, 380, 180, {w: 3, c: 'var(--acc)'}) + T(380, 200, 'T + 2 s: DROP TABLE', {anchor: 'middle', size: 12, bold: true, fill: 'var(--acc)'});
    out += g(c.anim, chip(40, 240, 640, 'RESTORE full → log 1 → log 2 WITH STOPAT = T  ⇒  80.002 dòng, 2,96 giây', {size: 13}));
    return out;
  }},
 {t: 'STOPAT dùng giờ của server',
  p: '<code>STOPAT</code> hiểu thời điểm theo <b>giờ của server</b>, không theo máy bạn. Container SQL Server mặc định chạy UTC; đưa giờ Việt Nam vào là restore dừng lệch đúng 7 giờ.',
  trap: 'Khi cần chính xác tới một transaction, dùng mark và <code>STOPBEFOREMARK</code> thay vì giờ.',
  src: 'Backup §5.2',
  draw: c => {
    let out = T(20, 40, 'Cùng một con số, hai nghĩa', {bold: true, size: 14});
    out += box(40, 80, 300, 70) + T(190, 110, 'Bạn nghĩ: 14:00 giờ Việt Nam', {anchor: 'middle', size: 13}) + T(190, 132, '= 07:00 UTC', {anchor: 'middle', size: 12, fill: 'var(--mute)'});
    out += g(c.anim, box(380, 80, 300, 70, {stroke: 'var(--acc)', sw: 3}) + T(530, 110, 'Server UTC hiểu: 14:00 UTC', {anchor: 'middle', size: 13, fill: 'var(--acc)', bold: true}) + T(530, 132, 'lệch 7 giờ', {anchor: 'middle', size: 12}));
    return out;
  }},
 {t: 'Lịch backup và những chỗ âm thầm vỡ RPO',
  p: 'Tham chiếu cho RPO 15 phút, RTO 1 giờ: full Chủ nhật, diff hằng đêm, log mỗi 15 phút, full <code>COPY_ONLY</code> trước mỗi deploy. Log backup phải được <b>giữ đủ lâu</b>: chỉ giữ log 3 ngày thì chỉ khôi phục được trong 3 ngày, bất kể full giữ bao lâu.',
  trap: 'Cảnh báo khi log backup trễ quá 2 lần chu kỳ: vừa vỡ RPO vừa sắp đầy log. Và phải có ít nhất một bản ở nơi khác, không ghi đè được, để chống ransomware.',
  src: 'Backup §7 · Backup §1',
  draw: c => {
    const rows = [['Chủ nhật 23:00', 'FULL (nén, checksum)'], ['Thứ 2–7, 23:00', 'DIFF'], ['Mỗi 15 phút', 'LOG'], ['Trước mỗi deploy', 'FULL COPY_ONLY']];
    let out = T(20, 40, 'Lịch tham chiếu (Backup §7)', {bold: true, size: 14});
    rows.forEach(([a, b], i) => { out += g(c.anim, T(20, 90 + i * 50, a, {size: 13, bold: true}) + T(240, 90 + i * 50, b, {size: 13}), i * 0.08); });
    out += T(20, 310, 'Log giữ 3 ngày → chỉ khôi phục được trong 3 ngày', {size: 13, bold: true, fill: 'var(--acc)'});
    return out;
  }},
];

/* Data loss at an incident, from the rules in Backup §2-3. */
let st = {model: 'FULL', every: 15, tail: true};
function upd(root){
  root.querySelectorAll('[data-m7]').forEach(b => b.setAttribute('aria-pressed', b.dataset.m7 === st.model));
  root.querySelectorAll('[data-ev]').forEach(b => { b.setAttribute('aria-pressed', +b.dataset.ev === st.every); b.disabled = st.model === 'SIMPLE'; });
  root.querySelector('#c7tail').checked = st.tail; root.querySelector('#c7tail').disabled = st.model === 'SIMPLE';
  let cls, loss, chain;
  if (st.model === 'SIMPLE'){ cls = 'no'; loss = 'Tới một ngày: chỉ về được diff hoặc full gần nhất (đêm qua).'; chain = ['Full Chủ nhật', 'Diff đêm qua']; }
  else if (st.tail){ cls = 'yes'; loss = 'Không mất giao dịch đã commit: khôi phục tới đúng lúc sự cố nhờ tail-log backup.'; chain = ['Tail-log backup (trước tiên)', 'Full Chủ nhật', 'Diff đêm qua', 'Mọi log từ sau diff', 'Tail-log, WITH RECOVERY']; }
  else { cls = 'mid'; loss = `Tới ${st.every} phút: giao dịch sau log backup gần nhất nằm trong log file đã mất.`; chain = ['Full Chủ nhật', 'Diff đêm qua', 'Mọi log từ sau diff, log cuối WITH RECOVERY']; }
  root.querySelector('#c7out').innerHTML = `<p class="status ${cls}">${loss}</p><p class="stepno">Chuỗi restore</p><ol>${chain.map(x => `<li>${x}</li>`).join('')}</ol>`;
}

CH.push({
  id: 'backup', short: 'Backup', vb: '0 0 720 340', title: 'Backup và khôi phục tới thời điểm',
  hook: 'RPO, RTO, full/diff/log, chuỗi restore, tail-log, STOPAT',
  lede: 'Một bảng bị xóa nhầm lúc 14:41. Lấy lại đúng trạng thái lúc 14:40 được không, mất bao lâu, và mất bao nhiêu dữ liệu? Chương này trả lời bằng chuỗi restore và lab L14.',
  steps,
  need: [{src: 'Chương 2', t: 'recovery model FULL và log backup'}],
  goals: ['Đặt lịch backup từ RPO và RTO', 'Dựng đúng chuỗi restore, kể cả tail-log', 'Khôi phục một bảng xóa nhầm mà không mất giao dịch hợp lệ sau đó'],
  next: 'Database đã an toàn phía server. Phía ứng dụng Java thì sao: chỉ một cách gửi tham số chuỗi đã có thể làm mất seek, hoặc làm mất dấu tiếng Việt mà không báo lỗi.',
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: hỏng đĩa data file chiều nay, mất bao nhiêu dữ liệu?</h2>
    <div class="row"><span>Recovery model:</span>${['SIMPLE', 'FULL'].map(m => `<button data-m7="${m}">${m}</button>`).join('')}</div>
    <div class="row" style="margin-top:8px"><span>Log backup mỗi:</span>${[5, 15, 60].map(m => `<button data-ev="${m}">${m} phút</button>`).join('')}</div>
    <p class="check" style="margin-top:8px"><input type="checkbox" id="c7tail"><label for="c7tail" style="margin:0">Log file còn đọc được (làm được tail-log backup)</label></p>
    <div class="card" id="c7out" style="margin-top:12px"></div>
    <p class="note">Giả định lịch ở Backup §7: full Chủ nhật, diff hằng đêm. Sự cố là hỏng data file; với lỗi người dùng như DROP TABLE nhầm thì dùng STOPAT tới ngay trước lỗi (bước 5). Theo quy tắc ở Backup §2 và §3.</p>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['RPO 15 phút. Lịch hiện tại: full hằng đêm, không có log backup, database ở FULL. Có hai vấn đề gì?', 'Log không được tái dùng nên sẽ phình (chương 2). Và khả năng khôi phục phụ thuộc may rủi: log file còn thì chụp được tail-log để về tới lúc sự cố; mất cả log file thì chỉ về được full đêm qua, vỡ RPO. Thêm job log backup mỗi 15 phút.', 'Bước 2 · Bước 4 · Chương 2'],
       ['Ai đó xóa nhầm bảng Invoices lúc 14:41; các bảng khác vẫn đang nhận đơn hàng. Restore đè lên database production tới 14:40 được không?', 'Được nhưng mất mọi đơn hàng hợp lệ sau 14:40. Chụp một log backup mới (để có log phủ qua 14:40), restore sang database mới với STOPAT, rồi chép riêng bảng Invoices về.', 'Bước 5'],
       ['Restore với STOPAT 14:40 nhưng bảng vẫn không có. Nghi ngờ gì?', 'Giờ của server khác giờ bạn nghĩ: container mặc định chạy UTC, lệch 7 giờ so với giờ Việt Nam.', 'Bước 6']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c7) st = extra.c7;
    root.querySelectorAll('[data-m7]').forEach(b => b.addEventListener('click', () => { st.model = b.dataset.m7; upd(root); save(); }));
    root.querySelectorAll('[data-ev]').forEach(b => b.addEventListener('click', () => { st.every = +b.dataset.ev; upd(root); save(); }));
    root.querySelector('#c7tail').addEventListener('change', e => { st.tail = e.target.checked; upd(root); save(); });
    upd(root);
  },
  state: () => ({c7: st}),
});
}
