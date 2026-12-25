/* Chapter 6: the cost of exceptions and allocation, and how to measure it. Sources: exceptions §8, §12; runtime_data_areas §5.2;
   jit_compiler §5; performance_tuning §2, §4, §5; labs J0 (r7), J4 (r1), J6 (r1), J13 (r6). */
{
const {T, box, arrow, chip, g, fmt} = L;

function bars(c, title, rows, scale, unit){
  let out = T(14, 34, title, {bold: true, size: 14});
  rows.forEach(([n, v, col], i) => {
    out += T(14, 78 + i * 70, n, {size: 13, bold: true}) + g(c.anim, `<rect x="14" y="${90 + i * 70}" width="${Math.max(4, v * scale)}" height="28" fill="${col}"/>` +
      T(28 + Math.max(4, v * scale), 110 + i * 70, (typeof v === 'number' ? v.toLocaleString('vi-VN') : v) + unit, {size: 13, bold: true}), i * 0.15);
  });
  return out;
}

const steps = [
 {t: 'Phần đắt nhất của exception là chụp stack trace',
  p: 'Khi tạo một exception, JVM chụp lại toàn bộ stack (<code>fillInStackTrace</code>). Lab J6: ném rồi bắt từ độ sâu 50 frame, 200.000 lần mỗi kiểu. Exception thường: <b>2.263–2.331 ns</b> mỗi lần. Exception tạo với <code>writableStackTrace = false</code>: <b>839–895 ns</b>. Chụp stack trace làm mỗi lần đắt khoảng 2,6 lần ở độ sâu này.',
  trap: 'Số frame càng nhiều càng đắt: stack của một request Spring thường sâu hơn 50 frame nhiều. Tắt stack trace chỉ đáng làm cho exception ở đường nóng mà bạn chắc không cần stack.',
  src: 'Exceptions §8',
  draw: c => bars(c, 'Lab J6: ns mỗi lần ném + bắt, độ sâu 50 frame (lần đo 1)', [['RuntimeException thường', 2331, 'var(--acc)'], ['writableStackTrace = false', 839, 'var(--ok)']], 0.24, ' ns')},
 {t: 'Vài micro giây không đáng kể, trừ khi exception là luồng điều khiển',
  p: 'Với lỗi thật, vài micro giây mỗi lần không ai thấy. Nhưng exception thành luồng điều khiển thì nhân lên: parse số bằng cách bắt <code>NumberFormatException</code> cho mỗi dòng của file triệu dòng, hay kiểm tra tồn tại bằng cách bắt exception. Ở khoảng 2,3 µs mỗi lần (số đo J6 ở độ sâu 50), một triệu lần ném là khoảng 2,3 giây chỉ để ném.',
  trap: 'Phép nhân dùng số đo ở độ sâu 50 frame; độ sâu khác thì chi phí khác. Dùng nó để ước lượng độ lớn, không phải để dự đoán chính xác.',
  src: 'Exceptions §8 · Performance tuning §5',
  draw: c => {
    let out = T(14, 34, 'File 1.000.000 dòng, mọi dòng đều sai định dạng (trường hợp xấu nhất)', {bold: true, size: 14});
    out += g(c.anim, box(14, 64, 330, 120) + T(30, 92, 'try { parseInt(s) }', {size: 13}) + T(30, 116, 'catch (NumberFormatException e)', {size: 13}) + T(30, 160, '1.000.000 × 2,3 µs ≈ 2,3 s', {size: 13, bold: true, fill: 'var(--acc)'}), 0.1);
    out += g(c.anim, box(376, 64, 330, 120, {stroke: 'var(--ok)'}) + T(392, 92, 'if (isDigits(s)) parseInt(s)', {size: 13}) + T(392, 116, 'kiểm tra trước, không ném', {size: 13}) + T(392, 160, 'không có chi phí ném', {size: 13, bold: true, fill: 'var(--ok)'}), 0.3);
    return out + T(14, 230, 'Ước lượng bằng số đo J6 ở độ sâu 50 frame; độ sâu thật của bạn có thể khác.', {size: 12, fill: 'var(--mute)'});
  }},
 {t: 'JVM tự bỏ stack trace của exception ném quá nhiều lần',
  p: 'Khi cùng một chỗ ném <code>NullPointerException</code> hay <code>ArithmeticException</code> đủ nhiều lần, HotSpot ném một exception dựng sẵn <b>không có stack trace</b> (<code>OmitStackTraceInFastThrow</code>, bật mặc định, lab J0). Lab J6: lần đầu không có stack trace là lần thứ <b>3.073</b>; tổng cộng <b>142.658</b> trên 200.000 lần NPE không có stack trace.',
  trap: 'Vì vậy log production có thể đầy dòng java.lang.NullPointerException không có dòng at nào. Tìm lần xuất hiện đầu tiên của lỗi đó trong log: nó còn stack trace đầy đủ.',
  src: 'Exceptions §8, §12',
  draw: c => {
    let out = T(14, 34, 'Lab J6: 200.000 lần NPE từ cùng một chỗ', {bold: true, size: 14});
    out += g(c.anim, `<rect x="14" y="70" width="${3072 / 200000 * 680}" height="40" fill="var(--ok)"/>` + `<rect x="${14 + 3072 / 200000 * 680}" y="70" width="${680 - 3072 / 200000 * 680}" height="40" fill="var(--soft)" stroke="currentColor"/>`, 0.1);
    out += g(c.anim, arrow(30, 140, 18, 114, {c: 'currentColor'}) + T(36, 152, 'lần 1–3.072: có stack trace', {size: 12}) + T(14, 196, 'Từ lần 3.073: phần lớn (142.658 / 200.000) không có stack trace', {size: 13, bold: true, fill: 'var(--acc)'}), 0.3);
    return out;
  }},
 {t: 'JDK 21 nói biến nào null; JDK 11 thì không',
  p: 'Lab J0 chạy cùng một đoạn code gây NPE. JDK 21 in <code>Cannot invoke "String.length()" because "&lt;local1&gt;" is null</code> (<i>helpful NullPointerExceptions</i>, JEP 358). JDK 11 chỉ in <code>java.lang.NullPointerException</code>, phải suy từ số dòng.',
  trap: 'Tên biến hiện thành <local1> khi class được biên dịch không kèm bảng tên biến cục bộ (javac không có -g); build có thông tin debug thì thấy tên thật.',
  src: 'Exceptions §12',
  draw: c => T(14, 34, 'Lab J0: cùng một dòng code, hai JDK', {bold: true, size: 14}) +
    g(c.anim, box(14, 64, 692, 70) + T(30, 90, 'JDK 21', {bold: true, size: 13}) + T(30, 116, 'NullPointerException: Cannot invoke "String.length()" because "<local1>" is null', {size: 12, fill: 'var(--ok)'}), 0.1) +
    g(c.anim, box(14, 156, 692, 70) + T(30, 182, 'JDK 11', {bold: true, size: 13}) + T(30, 208, 'java.lang.NullPointerException', {size: 12, fill: 'var(--acc)'}), 0.3)},
 {t: 'Đóng gói số thành object: 4 byte dữ liệu, 16 byte bộ nhớ',
  p: 'Mỗi object có header 12 byte trên HotSpot 64-bit với compressed oops (chương 1: lab J4 đo 24 byte cho một record hai <code>int</code>). Một <code>Integer</code> tốn khoảng 16 byte để giữ 4 byte dữ liệu, cộng thêm tham chiếu trong mảng của list. <code>List&lt;Integer&gt;</code> một triệu phần tử nặng gấp nhiều lần <code>int[]</code>, và tạo thêm việc cho GC.',
  trap: 'Ba nguồn cấp phát hay gặp: boxing (List<Integer>, Map<Long, ...>), chuỗi tạo rồi bỏ trong vòng lặp, và buffer tạm cấp phát lại cho mỗi lần gọi.',
  src: 'Runtime Data Areas §5.2 · Performance tuning §5',
  draw: c => {
    let out = T(14, 34, 'Một triệu số nguyên', {bold: true, size: 14});
    out += g(c.anim, T(14, 76, 'int[]', {size: 13, bold: true}) + `<rect x="200" y="58" width="80" height="28" fill="var(--ok)"/>` + T(290, 78, '4 byte mỗi phần tử', {size: 12}), 0.1);
    out += g(c.anim, T(14, 136, 'List<Integer>', {size: 13, bold: true}) + `<rect x="200" y="118" width="80" height="28" fill="var(--soft)" stroke="currentColor"/>` + `<rect x="280" y="118" width="320" height="28" fill="var(--acc)"/>` +
      T(210, 137, 'tham chiếu', {size: 11}) + T(440, 137, 'object Integer khoảng 16 byte', {anchor: 'middle', size: 12, fill: '#fff'}), 0.3);
    return out + T(14, 200, 'Mỗi phần tử của list là một tham chiếu tới một object riêng trên heap.', {size: 13, fill: 'var(--mute)'});
  }},
 {t: 'Đo bằng nanoTime gần như luôn sai, vì JIT',
  p: 'Ba cái bẫy khi tự đo một đoạn code nhỏ: <b>không warmup</b> (đo lúc method còn thông dịch, chương 1); <b>code chết</b> (kết quả không dùng tới, C2 bỏ luôn phép tính, thời gian gần 0); <b>đo lẫn biên dịch và GC</b>. JMH lo warmup, chạy fork JVM riêng, chống loại bỏ code chết bằng <code>Blackhole</code>.',
  trap: 'Các lab của bộ tài liệu này không dùng JMH. Con số thời gian chỉ đọc như tỉ lệ; con số đếm (byte cấp phát, số câu SQL, số lần mất cập nhật) mới là phần đáng tin.',
  src: 'JIT §5 · Performance tuning §4',
  draw: c => {
    const r = [['Không warmup', 'đo interpreter và C1', 'bỏ vài vòng đầu (lab J4 bỏ vòng 1)'], ['Code chết', 'C2 bỏ phép tính, thời gian ≈ 0', 'dùng kết quả; JMH có Blackhole'], ['Lẫn JIT, GC', 'một vòng chậm bất thường', 'nhiều vòng, nhìn trung vị']];
    let out = T(14, 34, 'Ba cái bẫy khi tự đo', {bold: true, size: 14});
    r.forEach(([a, b, d], i) => { out += g(c.anim, chip(14, 64 + i * 70, 150, a) + T(180, 82 + i * 70, b, {size: 13}) + T(180, 104 + i * 70, 'Tránh: ' + d, {size: 12, fill: 'var(--mute)'}), i * 0.12); });
    return out;
  }},
 {t: 'JFR: hộp đen có sẵn, overhead vài phần trăm',
  p: 'Java Flight Recorder ghi sự kiện từ bên trong JVM: mẫu CPU theo method, mẫu cấp phát theo class, GC, khóa, I/O. Lab J13 trên một tải cấp phát dày đặc: không JFR 12,39–12,47 triệu thao tác/giây; <code>settings=default</code> 11,36–12,37; <code>settings=profile</code> 11,53–11,75. Bản ghi <code>profile</code> chỉ đúng <code>byte[]</code> là thứ được cấp phát nhiều nhất (2.325 mẫu).',
  trap: 'Overhead đo được khoảng 1–9% với default và 5–8% với profile, trên một tải cấp phát dày đặc; tải thông thường thường nhẹ hơn. default đủ rẻ để bật liên tục với file ghi vòng; profile dùng khi đang điều tra.',
  src: 'Performance tuning §2',
  draw: c => bars(c, 'Lab J13: triệu thao tác/giây, lần đo 1', [['Không JFR', 12.47, 'var(--soft)'], ['settings=default', 12.37, 'var(--ok)'], ['settings=profile', 11.53, 'var(--accbg)']], 40, ' triệu/s')},
];

/* Exception cost estimate from lab J6 (Exceptions §8). */
let st = {rows: 1000000, bad: 10, how: 'throw'};
const NS = {throw: 2300, nostack: 870, check: 0};
function upd(root){
  root.querySelector('#c6rows').value = Math.round(Math.log10(st.rows) * 10); root.querySelector('#c6rowsv').textContent = fmt(st.rows);
  root.querySelector('#c6bad').value = st.bad; root.querySelector('#c6badv').textContent = st.bad + '%';
  root.querySelectorAll('[data-how]').forEach(b => b.setAttribute('aria-pressed', b.dataset.how === st.how));
  const thrown = Math.round(st.rows * st.bad / 100);
  const ms = thrown * NS[st.how] / 1e6;
  const txt = st.how === 'check' ? 'Không có lần ném nào: chi phí là phép kiểm tra, rất nhỏ so với ném exception.' :
    `${fmt(thrown)} lần ném × khoảng ${NS[st.how] === 2300 ? '2,3 µs' : '0,87 µs'} ≈ <b>${ms < 10 ? ms.toLocaleString('vi-VN', {maximumFractionDigits: 2}) : fmt(Math.round(ms))} ms</b>.`;
  root.querySelector('#c6out').innerHTML = `<p class="status ${st.how === 'check' ? 'yes' : ms > 1000 ? 'no' : 'mid'}">${st.how === 'check' ? 'Gần như 0' : 'Khoảng ' + (ms >= 1000 ? (ms / 1000).toLocaleString('vi-VN', {maximumFractionDigits: 1}) + ' giây' : fmt(Math.round(ms)) + ' ms')} chỉ để ném</p><p>${txt}</p>` +
    `<p class="muted small">Ước lượng từ số đo lab J6 (độ sâu 50 frame, không JMH). Sau khoảng 3.000 lần NPE từ cùng một chỗ, JVM còn tự bỏ stack trace; ước lượng này dùng cho exception luôn có stack trace như NumberFormatException của Integer.parseInt. Phương án không stack trace chỉ áp dụng cho exception của chính bạn tạo với writableStackTrace = false.</p>`;
}

CH.push({
  id: 'cost', short: 'Chi phí ẩn', vb: '0 0 720 300', title: 'Cái giá của exception, cấp phát, và cách đo cho đúng',
  hook: 'fillInStackTrace, exception làm luồng điều khiển, NPE mất stack trace, boxing, JMH, JFR',
  lede: 'Phần lớn đoạn code chậm không chậm vì thuật toán mà vì những chi phí không thấy trong code: chụp stack trace, tạo object cho từng con số. Chương này đo chúng, rồi chỉ ra cách đo cho đúng mà không bị JIT đánh lừa.',
  steps,
  need: [{src: 'Chương 1', t: 'JIT, warmup và chi phí bộ nhớ của một object'}, {src: 'Chương 2', t: 'cấp phát nhiều làm GC bận'}],
  goals: ['Ước lượng được chi phí của exception dùng làm luồng điều khiển', 'Đọc được log có NPE không kèm stack trace', 'Biết khi nào một con số đo là đáng tin, và dùng JFR thay vì đoán'],
  next: 'Trong dịch vụ thông thường, phần lớn thời gian không nằm ở mã Java mà ở cách gọi database. Chương tiếp theo đo chênh lệch đó: tới 100 lần cho cùng một câu SQL.',
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: parse một file bằng exception thì tốn bao nhiêu?</h2>
    <div class="grid3">
      <div><label for="c6rows">Số dòng: <b id="c6rowsv"></b></label><input type="range" id="c6rows" min="30" max="80"></div>
      <div><label for="c6bad">Tỉ lệ dòng sai định dạng: <b id="c6badv"></b></label><input type="range" id="c6bad" min="0" max="100"></div>
    </div>
    <div class="row" style="margin-top:8px"><span>Cách xử lý dòng sai:</span><button data-how="throw">bắt NumberFormatException</button><button data-how="nostack">parser tự viết, ném exception không stack trace</button><button data-how="check">kiểm tra trước khi parse</button></div>
    <div class="card" id="c6out" style="margin-top:12px"></div>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Log production có hàng nghìn dòng java.lang.NullPointerException không kèm dòng at nào. Làm sao tìm chỗ lỗi?', 'Đó là OmitStackTraceInFastThrow: sau vài nghìn lần ném từ cùng chỗ, JVM ném exception dựng sẵn không stack trace (lab J6: từ lần 3.073). Tìm lần xuất hiện đầu tiên của lỗi trong log, lúc stack trace còn đầy đủ.', 'Bước 3'],
       ['Đồng nghiệp đo hai cách nối chuỗi bằng System.nanoTime() quanh 1.000 lần lặp, cách B "nhanh hơn 50 lần". Bạn hỏi gì trước khi tin?', 'Có warmup chưa, kết quả có được dùng không (C2 có thể đã bỏ phép tính), có lặp nhiều vòng và nhìn trung vị không. Đo lại bằng JMH trước khi kết luận.', 'Bước 6'],
       ['Bật JFR trên production có làm dịch vụ chậm đáng kể không?', 'Lab J13 đo khoảng 1–9% với settings=default trên tải cấp phát dày đặc, thường thấp hơn với tải bình thường. Đổi lại có dữ liệu để xem lại sau sự cố, nên thường đáng bật.', 'Bước 7']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c6) st = extra.c6;
    root.querySelector('#c6rows').addEventListener('input', e => { st.rows = Math.round(Math.pow(10, +e.target.value / 10)); upd(root); save(); });
    root.querySelector('#c6bad').addEventListener('input', e => { st.bad = +e.target.value; upd(root); save(); });
    root.querySelectorAll('[data-how]').forEach(b => b.addEventListener('click', () => { st.how = b.dataset.how; upd(root); save(); }));
    upd(root);
  },
  state: () => ({c6: st}),
});
}
