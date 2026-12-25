/* Chapter 6: change data capture to Kafka. Sources: data movement §4-5, knowledge §3, lab L12. */
{
const {T, box, chip, arrow, g, fmt} = L;

/* The CDC pipeline. o.hi: parts to highlight; o.broken: part drawn as stopped. */
function pipe(c, o = {}){
  const parts = [['tx', 'Transaction', 'ghi bảng'], ['log', 'Log file', 'log record'], ['cap', 'Capture job', 'quét log'], ['ct', 'Change table', 'cdc.*_CT'], ['dbz', 'Debezium', 'đọc change table'], ['kafka', 'Kafka', 'topic']];
  let out = '';
  parts.forEach(([k, a, b], i) => {
    const x = 14 + i * 118, hot = (o.hi || []).includes(k), broken = o.broken === k;
    out += box(x, 70, 104, 70, broken ? {fill: 'var(--accbg)', stroke: 'var(--acc)', sw: 3, dash: true} : hot ? {stroke: 'var(--acc)', sw: 3} : {});
    out += T(x + 52, 100, a, {anchor: 'middle', bold: true, size: 13}) + T(x + 52, 122, broken ? 'đang dừng' : b, {anchor: 'middle', size: 11, fill: broken ? 'var(--acc)' : 'var(--mute)'});
    if (i < parts.length - 1) out += arrow(x + 106, 105, x + 116, 105, {w: 2});
  });
  return out;
}

const steps = [
 {t: 'Năm chặng của CDC',
  p: 'Transaction ghi bảng, log record vào log file (chương 1). <b>Capture job</b> đọc log theo chu kỳ và ghi các thay đổi vào <b>change table</b> <code>cdc.&lt;capture_instance&gt;_CT</code>. Consumer (Debezium, ETL) đọc change table qua các hàm <code>cdc.fn_*</code>. <b>Cleanup job</b> mỗi ngày xóa dòng cũ hơn retention.',
  trap: 'Debezium SQL Server connector đọc change table, <b>không</b> đọc log trực tiếp. Hai chặng đầu và chặng sau là hai thế giới khác nhau.',
  src: 'Data movement §4.2, §5',
  draw: c => T(14, 34, 'Từ commit tới Kafka', {bold: true, size: 15}) + pipe(c, {}) +
    g(c.anim, chip(326, 180, 240, 'Cleanup job: xóa dòng cũ hơn retention', {size: 12}) + arrow(446, 178, 400, 144))},
 {t: 'Default của job: poll 5 giây, giữ 3 ngày',
  p: 'Lab L12 đọc từ <code>sp_cdc_help_jobs</code>: capture <code>maxtrans = 500</code>, <code>maxscans = 10</code>, <code>pollinginterval = 5</code> giây, chạy liên tục. Cleanup: <code>retention = 4320</code> phút, tức <b>3 ngày</b>, <code>threshold = 5000</code>.',
  trap: 'Retention tính theo thời gian, không theo việc consumer đã đọc hay chưa. Bước 5 cho thấy hậu quả.',
  src: 'Data movement §4.2',
  draw: c => {
    const rows = [['pollinginterval', '5 giây', 'nghỉ giữa hai chu kỳ quét log'], ['maxtrans, maxscans', '500, 10', '500 transaction mỗi lượt quét, 10 lượt mỗi chu kỳ'], ['retention', '4.320 phút = 3 ngày', 'cleanup xóa dòng cũ hơn'], ['threshold', '5.000', 'số dòng tối đa mỗi câu xóa của cleanup']];
    let out = T(14, 34, 'Lab L12: default của job CDC', {bold: true, size: 15});
    rows.forEach(([a, b, d], i) => { out += g(c.anim, T(14, 84 + i * 58, a, {bold: true, size: 13}) + T(230, 84 + i * 58, b, {size: 13, fill: 'var(--acc)', bold: true}) + T(420, 84 + i * 58, d, {size: 13}), i * 0.08); });
    return out;
  }},
 {t: 'Độ trễ: 0 tới khoảng 5 giây chỉ riêng chặng capture',
  p: 'Capture quét log, hết việc thì nghỉ <code>pollinginterval</code>. Một thay đổi phải chờ <b>từ 0 tới khoảng 5 giây</b> tùy nó rơi vào đâu trong chu kỳ. Lab L12 đo 5 lần: <b>1,08 / 5,42 / 5,00 / 4,96 / 5,08</b> giây; bốn lần gần 5 giây là vì lab chèn dòng mới ngay sau dòng trước, rơi vào đầu chu kỳ nghỉ: đó là trường hợp xấu, không phải điển hình.',
  trap: 'Mục tiêu "commit tới hệ đích ≤ 10 giây" thì riêng chặng này đã tốn tới 5 giây. Giảm <code>pollinginterval</code> (ví dụ 1 giây) cắt được phần lớn, đổi lại capture quét log dày hơn.',
  src: 'Data movement §4.2',
  draw: c => {
    const v = [1.08, 5.42, 5.00, 4.96, 5.08];
    let out = T(14, 34, 'Lab L12: commit → dòng có trong change table (giây)', {bold: true, size: 15});
    v.forEach((x, i) => { const w = 100 * x; out += T(14, 82 + i * 52, 'Lần ' + (i + 1), {size: 13}) + g(c.anim, box(80, 66 + i * 52, w, 24, {fill: 'var(--acc)', stroke: 'none', r: 4}), i * 0.08) + T(90 + w, 84 + i * 52, x.toFixed(2).replace('.', ','), {size: 13, bold: true}); });
    return out;
  }},
 {t: 'Capture job dừng: log không được tái dùng, kể cả SIMPLE',
  p: 'Log chỉ được tái dùng khi capture đã đọc qua. Capture job dừng thì log phình, <b>kể cả database SIMPLE</b>. Lab L12: <code>log_reuse_wait_desc = REPLICATION</code>, log đầy <b>93,9%</b> (392 MB). Bật lại job: <code>NOTHING</code>, <b>5,1%</b>.',
  trap: 'Cảnh báo cả hai: khi capture job dừng, và khi <code>log_reuse_wait_desc = REPLICATION</code> kéo dài. Chương 2 có mô phỏng.',
  src: 'Data movement §4.2 · Chương 2',
  draw: c => T(14, 34, 'Capture job dừng', {bold: true, size: 15}) + pipe(c, {broken: 'cap', hi: ['log']}) +
    g(c.anim, chip(130, 180, 300, 'Log: REPLICATION, đầy 93,9% (L12)', {size: 13}) + arrow(190, 178, 190, 144))},
 {t: 'Consumer chậm hơn retention: lỗi 313 nghĩa là mất dữ liệu',
  p: 'Cleanup xóa change table theo thời gian, <b>không chờ</b> consumer. Consumer dừng lâu hơn retention rồi đọc tiếp từ LSN cũ: phần cần đọc đã bị xóa. Lab L12: đọc từ LSN cũ hơn mức tối thiểu sau cleanup trả <b>lỗi 313</b> "An insufficient number of arguments were supplied…".',
  trap: 'Lỗi 313 trông như sai tham số, nhưng thực chất là <b>đã mất thay đổi</b>. Đừng sửa câu gọi hàm. So LSN của consumer với <code>sys.fn_cdc_get_min_lsn</code> trước khi đọc; vượt thì phải snapshot lại.',
  src: 'Data movement §4.2',
  draw: c => {
    let out = T(14, 34, 'Change table theo thời gian', {bold: true, size: 15});
    for (let d = 0; d < 6; d++){
      const gone = d < 2;
      out += box(14 + d * 112, 70, 104, 60, gone ? {fill: 'var(--soft)', dash: true} : {}) + T(66 + d * 112, 98, `ngày ${d + 1}`, {anchor: 'middle', size: 13}) + T(66 + d * 112, 118, gone ? 'đã cleanup' : 'còn', {anchor: 'middle', size: 11, fill: gone ? 'var(--acc)' : 'var(--mute)'});
    }
    out += g(c.anim, chip(14, 170, 290, 'Consumer dừng ở ngày 1, quay lại ngày 6', {size: 12}) + arrow(66, 168, 66, 134, {c: 'var(--acc)'}) +
      T(14, 240, 'Đọc từ LSN ngày 1 → lỗi 313: phần đó đã bị xóa', {bold: true, size: 14, fill: 'var(--acc)'}));
    return out;
  }},
 {t: 'Debezium: heartbeat không quyết định việc truncate log',
  p: 'Kinh nghiệm mang từ PostgreSQL là "consumer chậm giữ log lại". Với SQL Server thì không: log chỉ phụ thuộc <b>capture job</b>. Heartbeat của Debezium giữ <b>offset</b> của connector tiến lên khi bảng ít thay đổi, để lần khởi động lại không bắt đầu từ một LSN đã bị cleanup.',
  trap: 'Mang kinh nghiệm PostgreSQL sang dễ đoán sai hướng rủi ro. Với SQL Server, rủi ro của consumer chậm là <b>mất dữ liệu</b> sau 3 ngày, không phải log đầy.',
  src: 'Data movement §5',
  draw: c => T(14, 34, 'Ai giữ cái gì', {bold: true, size: 15}) + pipe(c, {hi: ['cap', 'dbz']}) +
    g(c.anim, T(140, 190, 'capture job quyết định log được tái dùng', {size: 13, bold: true}) + T(400, 240, 'heartbeat giữ offset của Debezium tiến lên', {size: 13, bold: true}) +
      arrow(250, 176, 280, 144) + arrow(560, 226, 610, 144))},
 {t: 'Đổi schema: capture instance thứ hai',
  p: 'Capture instance <b>không tự thêm cột mới</b>. Thêm cột vào bảng nguồn rồi muốn CDC có cột đó: tạo <b>capture instance thứ hai</b> (tối đa 2 mỗi bảng), chuyển consumer sang, rồi xóa instance cũ.',
  trap: 'Quên bước này thì cột mới không bao giờ xuất hiện ở hệ đích, và không có lỗi nào báo.',
  src: 'Data movement §4.2',
  draw: c => {
    let out = T(14, 34, 'Đổi schema không mất sự kiện', {bold: true, size: 15});
    const s = [['1. Thêm cột vào Sales.Orders', ''], ['2. Tạo Sales_Orders_v2 (có cột mới)', ''], ['3. Consumer chuyển sang v2', ''], ['4. Xóa Sales_Orders (cũ)', '']];
    s.forEach(([a], i) => { out += g(c.anim, box(14, 60 + i * 62, 420, 46, i === 1 ? {stroke: 'var(--acc)', sw: 3} : {}) + T(28, 89 + i * 62, a, {size: 13}), i * 0.1); });
    return out;
  }},
];

/* Outage vs retention. The cleanup job runs once a day (Data movement §4.2), so the real cut-off can lag retention by up to a day. */
let st = {hours: 60, ret: 72, cap: false};
function upd(root){
  root.querySelector('#c6h').value = st.hours;
  root.querySelector('#c6hv').textContent = st.hours >= 24 ? `${st.hours} giờ (${(st.hours / 24).toFixed(1).replace('.', ',')} ngày)` : `${st.hours} giờ`;
  root.querySelectorAll('[data-ret]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.ret === st.ret));
  root.querySelector('#c6cap').checked = st.cap;
  let cls, head, txt;
  if (st.hours <= st.ret){ cls = 'yes'; head = 'Đọc tiếp được'; txt = 'Consumer dừng ngắn hơn retention: các thay đổi vẫn còn trong change table.'; }
  else if (st.hours <= st.ret + 24){ cls = 'mid'; head = 'Tùy giờ cleanup chạy'; txt = 'Dòng cũ hơn retention bị xóa ở lần cleanup kế tiếp (mỗi ngày một lần), nên trong khoảng này có thể đã mất hoặc chưa. Kiểm tra LSN của consumer so với sys.fn_cdc_get_min_lsn trước khi đọc.'; }
  else { cls = 'no'; head = 'Đã mất thay đổi: lỗi 313'; txt = 'Ít nhất một lần cleanup đã chạy sau mốc retention: phần đầu cần đọc không còn. Phải snapshot lại bảng.'; }
  root.querySelector('#c6out').innerHTML = `<p class="status ${cls}">${head}</p><p>${txt}</p>` +
    (st.cap ? '<p class="no"><b>Capture job cũng dừng:</b> log không được tái dùng (REPLICATION), kể cả ở SIMPLE; change table không có dòng mới trong lúc đó.</p>' : '');
}

CH.push({
  id: 'cdc', short: 'CDC', vb: '0 0 720 320', title: 'CDC: từ log ra Kafka',
  hook: 'Capture job, change table, độ trễ 5 giây, retention 3 ngày, lỗi 313, Debezium',
  lede: 'CDC biến log thành dòng sự kiện cho Kafka và kho dữ liệu. Chương này cho thấy mỗi chặng tốn bao lâu, và hai cách CDC hỏng: log đầy và mất dữ liệu lặng lẽ.',
  steps,
  need: [{src: 'Chương 1', t: 'commit ghi log record vào log file'}, {src: 'Chương 2', t: 'log_reuse_wait_desc cho biết ai giữ log'}],
  goals: ['Kể năm chặng của CDC và chặng nào đặt độ trễ', 'Phân biệt hai sự cố: capture dừng (log đầy) và consumer chậm (mất dữ liệu)', 'Đọc đúng lỗi 313 và biết khi nào phải snapshot lại'],
  next: 'CDC giữ bản sao ở nơi khác, nhưng không phải là backup. Khi một bảng bị xóa nhầm, làm sao lấy lại đúng trạng thái trước lúc đó?',
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: consumer dừng bao lâu thì mất dữ liệu?</h2>
    <label for="c6h">Consumer (Debezium) dừng: <span class="val" id="c6hv"></span></label>
    <input type="range" id="c6h" min="1" max="168" step="1">
    <div class="row"><span>Retention:</span>${[[24, '1 ngày'], [72, '3 ngày (mặc định)'], [168, '7 ngày']].map(([h, n]) => `<button data-ret="${h}">${n}</button>`).join('')}</div>
    <p class="check" style="margin-top:8px"><input type="checkbox" id="c6cap"><label for="c6cap" style="margin:0">Capture job cũng dừng</label></p>
    <div class="card" id="c6out" style="margin-top:12px"></div>
    <p class="note">Theo Data movement §4.2: cleanup chạy mỗi ngày một lần và xóa theo thời gian, không chờ consumer.</p>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Debezium báo lỗi 313 "insufficient number of arguments" sau kỳ nghỉ Tết. Sửa câu gọi hàm được không?', '<b>Không.</b> Lỗi 313 nghĩa là LSN cần đọc đã bị cleanup xóa: đã mất thay đổi. Phải snapshot lại bảng rồi chạy tiếp.', 'Bước 5'],
       ['"Bật heartbeat của Debezium để log SQL Server không phình." Đúng hay sai?', '<b>Sai.</b> Với SQL Server, log chỉ phụ thuộc capture job. Heartbeat giữ offset của connector tiến lên để không khởi động lại từ LSN đã bị cleanup.', 'Bước 6'],
       ['Mục tiêu commit tới hệ đích ≤ 10 giây, đo được 12 giây. Chặng nào nhìn trước?', 'Chặng capture đã tốn tới khoảng 5 giây với pollinginterval mặc định. Giảm pollinginterval, rồi đo tiếp các chặng Debezium, Kafka và ghi đích.', 'Bước 3']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c6) st = extra.c6;
    root.querySelector('#c6h').addEventListener('input', e => { st.hours = +e.target.value; upd(root); save(); });
    root.querySelectorAll('[data-ret]').forEach(b => b.addEventListener('click', () => { st.ret = +b.dataset.ret; upd(root); save(); }));
    root.querySelector('#c6cap').addEventListener('change', e => { st.cap = e.target.checked; upd(root); save(); });
    upd(root);
  },
  state: () => ({c6: st}),
});
}
