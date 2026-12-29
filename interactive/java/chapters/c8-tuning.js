/* Chapter 8: from symptom to decision. Sources: performance_tuning §1, §2, §6, §8; java_reasoning_cases A–C;
   cross-references to the measured labs used in chapters 1–7. */
{
const {T, box, arrow, chip, g, fmt} = L;

function factsDraw(c, title, facts){
  let out = T(14, 34, title, {bold: true, size: 14});
  facts.forEach((f, i) => { out += g(c.anim, T(28, 72 + i * 32, '• ' + f, {size: 13}), i * 0.06); });
  return out + g(c.anim, box(14, 278, 692, 40, {stroke: 'var(--acc)', sw: 2}) + T(28, 303, 'Tự viết ít nhất ba giả thuyết và phép đo đầu tiên, rồi mới bấm bước tiếp.', {size: 13, bold: true}), 0.4);
}
function caseDraw(c, title, hyps, first){
  let out = T(14, 34, title, {bold: true, size: 14});
  hyps.forEach((h, i) => { out += g(c.anim, box(14, 54 + i * 50, 692, 40, i === 0 ? {stroke: 'var(--acc)', sw: 3} : {}) + T(28, 79 + i * 50, h, {size: 13}), i * 0.1); });
  return out + g(c.anim, T(14, 270, 'Đo đầu tiên: ' + first, {size: 13, bold: true}), 0.5);
}

const steps = [
 {t: 'Đặt mục tiêu bằng số, không phải "nhanh hơn"',
  p: 'Quy trình bắt đầu bằng một con số: "p99 dưới 300 ms ở 200 request/giây". Không có nó, bạn không biết khi nào dừng, và mọi thay đổi đều có vẻ đáng làm. Tiếp theo là đo hiện trạng dưới tải giống thật: CPU, bộ nhớ, GC log, độ trễ theo phân vị.',
  trap: 'Trung bình che mất đuôi. Một dịch vụ trung bình 50 ms có thể có p99 2 giây; người dùng nhớ lần 2 giây.',
  src: 'Performance tuning §1',
  draw: c => {
    const s = ['1. Mục tiêu bằng số', '2. Đo dưới tải giống thật', '3. Tìm nơi thời gian đi', '4. Sửa một thứ, đo lại', '5. Dừng khi đạt mục tiêu'];
    let out = T(14, 34, 'Quy trình trước, công cụ sau', {bold: true, size: 14});
    s.forEach((a, i) => { out += g(c.anim, box(14 + i * 140, 70, 128, 80, i === 0 ? {stroke: 'var(--acc)', sw: 3} : {}) + T(78 + i * 140, 106, a.split(' ').slice(0, 3).join(' '), {anchor: 'middle', size: 12, bold: true}) + T(78 + i * 140, 126, a.split(' ').slice(3).join(' '), {anchor: 'middle', size: 12}) + (i < 4 ? arrow(142 + i * 140, 110, 154 + i * 140, 110) : ''), i * 0.1); });
    return out + T(14, 200, 'Ghi kết quả mỗi bước, kể cả khi không cải thiện.', {size: 13, fill: 'var(--mute)'});
  }},
 {t: 'Thời gian đi đâu: chờ I/O, chờ khóa, CPU, hay GC',
  p: 'Mỗi loại có công cụ riêng. GC: GC log (chương 2). CPU và cấp phát: JFR (chương 6). Chờ khóa, pinning: JFR, thread dump. Chờ database: số câu SQL, thời gian chờ kết nối của pool, plan phía database (chương 7). Đừng tối ưu một vòng lặp Java trước khi biết thời gian có nằm ở đó không.',
  trap: 'CPU thấp không có nghĩa là dịch vụ rảnh: thread có thể đang đứng chờ pool, khóa, hay allocation stall.',
  src: 'Performance tuning §1, §2',
  draw: c => {
    const r = [['Chờ I/O, database', 'số câu SQL, chờ kết nối pool', 'Chương 7'], ['Chờ khóa, pinning', 'JFR, thread dump', 'Chương 3–4'], ['CPU, cấp phát', 'JFR settings=profile', 'Chương 6'], ['GC', 'GC log: pause, stall, trước → sau', 'Chương 2']];
    let out = T(14, 34, 'Bốn nơi thời gian thường đi, và cách nhìn thấy', {bold: true, size: 14});
    r.forEach(([a, b, d], i) => { out += g(c.anim, chip(14, 60 + i * 52, 200, a) + T(230, 78 + i * 52, b, {size: 13}) + T(600, 78 + i * 52, d, {size: 12, fill: 'var(--mute)'}), i * 0.1); });
    return out;
  }},
 {t: 'Trong dịch vụ thông thường, thời gian nằm ở database',
  p: 'Các lab trong khóa học cho thấy độ lớn: chèn 10.000 dòng bằng autocommit khoảng 7 giây, bằng batch khoảng 60 ms (J11); một trang 100 dòng có thể chạy 101 câu SQL thay vì 1 (J12); IDENTITY biến 2.000 entity thành 2.000 câu lệnh (J12). Tối ưu vòng lặp Java hiếm khi cho được chênh lệch cỡ đó.',
  trap: 'Điều này đúng với dịch vụ backend thông thường, không phải mọi chương trình. Job tính toán, nén, xử lý ảnh thì CPU mới là nơi thời gian đi: đo trước khi kết luận.',
  src: 'Performance tuning §1, §8',
  draw: c => {
    const r = [['Autocommit → batch (J11)', '6.653 → 68 ms', 98], ['LAZY → join fetch (J12)', '101 → 1 câu SQL', 101], ['IDENTITY → SEQUENCE (J12)', '2.000 → 42 câu lệnh', 48]];
    let out = T(14, 34, 'Chênh lệch đo được khi đổi cách gọi database', {bold: true, size: 14});
    r.forEach(([a, b, x], i) => { out += g(c.anim, T(14, 84 + i * 66, a, {size: 13, bold: true}) + T(330, 84 + i * 66, b, {size: 13}) + T(560, 84 + i * 66, 'khoảng ' + x + ' lần', {size: 13, bold: true, fill: 'var(--acc)'}), i * 0.12); });
    return out;
  }},
 {t: 'Cờ JVM: ít hơn bạn nghĩ',
  p: 'Trên JDK 21, phần lớn cờ "tuning" cũ không còn cần. Những cờ đáng đặt có chủ đích: <code>-XX:MaxRAMPercentage</code> (heap mặc định chỉ 25%), chọn GC rõ ràng khi container dưới 2 CPU hoặc dưới khoảng 1,8 GB, <code>-Xlog:gc*</code> để có GC log khi sự cố xảy ra, heap dump khi OOM, và tùy chọn JFR <code>settings=default</code>.',
  trap: 'Cờ chỉnh nhỏ của GC và JIT (ngưỡng biên dịch, kích thước vùng) chỉ đổi khi có số đo cho thấy cần, và đổi từng cờ một.',
  src: 'Performance tuning §6',
  draw: c => {
    const r = [['-XX:MaxRAMPercentage=<n>', 'heap mặc định 25% (J0)'], ['-XX:+UseG1GC khi dưới 2 CPU / 1,8 GB', 'nếu không JVM chọn Serial (J0)'], ['-Xlog:gc*:file=...', 'có GC log khi sự cố (J3)'], ['-XX:+HeapDumpOnOutOfMemoryError', 'có heap dump khi OOM'], ['-XX:StartFlightRecording=...,settings=default', 'overhead nhỏ (J13)']];
    let out = T(14, 34, 'Năm cờ đáng đặt có chủ đích', {bold: true, size: 14});
    r.forEach(([a, b], i) => { out += g(c.anim, T(14, 76 + i * 44, a, {size: 13, bold: true}) + T(400, 76 + i * 44, b, {size: 12, fill: 'var(--mute)'}), i * 0.08); });
    return out;
  }},
 {t: 'Tình huống A, bối cảnh: dời xuống pod nhỏ hơn',
  p: 'Dịch vụ Spring Boot, Java 21, chạy ổn trên pod 4 CPU / 8 GB với <code>-Xmx4g</code>, p99 80 ms. Để giảm chi phí, nhóm hạ xuống <code>limits.cpu: 1</code>, <code>limits.memory: 2Gi</code> và <b>bỏ</b> <code>-Xmx</code>. Sau một tuần: p99 lên 900 ms, có đợt 2–3 giây ngẫu nhiên trong ngày; CPU trung bình 60% nhưng metric <b>throttling</b> của container thường xuyên khác 0; một API mới gọi ba dịch vụ bằng <code>CompletableFuture.supplyAsync(...)</code> không truyền executor; số thread dao động mạnh, có lúc vài trăm. <b>Trước khi bấm bước tiếp:</b> tự viết ít nhất ba giả thuyết, mỗi cái kèm một phép đo cho kết quả khác nhau.',
  trap: 'Thấy CPU trung bình 60% rồi kết luận CPU còn dư. Throttling nghĩa là container đã chạm giới hạn CPU và bị hãm lại trong từng đợt; với 1 CPU, thread JIT, GC và ứng dụng cùng tranh một hạn mức.',
  src: 'Reasoning cases A',
  draw: c => factsDraw(c, 'Tình huống A: dữ kiện', ['Trước: 4 CPU / 8 GB, -Xmx4g, p99 80 ms', 'Sau: limits.cpu 1, limits.memory 2Gi, bỏ -Xmx', 'p99 900 ms, đợt 2–3 s ngẫu nhiên trong ngày', 'CPU trung bình 60%, throttling thường xuyên khác 0', 'API mới: supplyAsync(...) không truyền executor', 'Số thread dao động mạnh, có lúc vài trăm'])},
 {t: 'Tình huống A, đối chiếu: giả thuyết, phép đo, quyết định',
  p: 'Phép đo đầu tiên: <b>GC log cùng mốc thời gian với các đợt p99 xấu</b>. Pause dài trùng mốc nghiêng về H1/H2; không trùng thì xem throttling (H4) và số thread (H3). <b>Quyết định:</b> đặt cấu hình JVM có chủ đích (chọn GC rõ ràng, <code>MaxRAMPercentage</code> theo bộ nhớ ngoài heap đo bằng Native Memory Tracking) và truyền executor có giới hạn cho <code>supplyAsync</code>. Phương án thay thế: giữ 2 CPU (đạt server-class, G1 tự chọn) với ít pod hơn.',
  trap: 'Dừng điều tra khi mới giải thích được một nửa. Tiêu chí dừng: một nhóm giả thuyết giải thích được cả thời điểm bắt đầu (đổi cấu hình pod) lẫn tính ngẫu nhiên trong ngày. Rủi ro: tăng heap mà không đo phần ngoài heap dẫn tới OOMKilled. Nếu GC log sạch và throttling thấp, đổi hướng sang các phụ thuộc bên ngoài.',
  src: 'Reasoning cases A',
  draw: c => caseDraw(c, 'Tình huống A: bốn giả thuyết, mỗi cái một phép đo', ['H1. Serial GC vì 1 CPU (chương 2)  →  jcmd VM.flags thấy UseSerialGC', 'H2. Heap 512 MB = 25% của 2 GiB (chương 2)  →  GC log: tần suất, Pause Full', 'H3. supplyAsync tạo thread mỗi tác vụ (chương 4)  →  thread dump: nhiều Thread-N', 'H4. CPU throttling  →  nr_throttled của cgroup tăng cùng đợt p99 xấu'], 'GC log cùng mốc thời gian với các đợt p99 xấu.')},
 {t: 'Tình huống B, bối cảnh: bật virtual thread',
  p: 'Dịch vụ đặt hàng Spring Boot 3.2, Java 21, HikariCP <code>maximumPoolSize=20</code>, <code>connectionTimeout=30000</code>, bật <code>spring.threads.virtual.enabled=true</code> với kỳ vọng tăng throughput. Trong tải thử: throughput gần như không đổi; xuất hiện lỗi <code>Connection is not available, request timed out after 30000ms</code>, trước đây không có; p99 từ 300 ms lên 4 giây; một thư viện ký số cũ được gọi trong mỗi request dùng <code>synchronized</code> quanh một lời gọi HTTP. <b>Trước khi bấm bước tiếp:</b> tự viết giả thuyết và phép đo.',
  trap: 'Phản xạ tăng maximumPoolSize trước khi biết request đang chờ gì. Viết giả thuyết trước, rồi mới chọn cách sửa.',
  src: 'Reasoning cases B',
  draw: c => factsDraw(c, 'Tình huống B: dữ kiện', ['Spring Boot 3.2, Java 21, bật virtual thread', 'HikariCP maximumPoolSize 20, connectionTimeout 30.000 ms', 'Throughput gần như không đổi', 'Lỗi mới: Connection is not available ... 30000ms', 'p99 từ 300 ms lên 4 s', 'Thư viện ký số cũ: synchronized quanh lời gọi HTTP'])},
 {t: 'Tình huống B, đối chiếu: giả thuyết, phép đo, quyết định',
  p: 'Phép đo đầu tiên: <b>JFR một phút dưới tải</b> có cả <code>jdk.VirtualThreadPinned</code> (H2) và mẫu CPU (H4), cộng metric chờ kết nối của HikariCP (H1): ba nguồn tách được các giả thuyết trong một lần đo. <b>Quyết định:</b> nếu H2, đổi <code>synchronized</code> quanh I/O sang <code>ReentrantLock</code> hoặc nâng thư viện (lab J5: 10 s so với 100 ms). Nếu H1, không tăng pool lên hàng trăm: giữ pool theo khả năng database, đặt <code>connectionTimeout</code> theo SLA (lab J11: 500 ms từ chối 76 trên 100), giới hạn đồng thời ở tầng ứng dụng bằng <code>Semaphore</code>.',
  trap: 'Tăng pool chuyển hàng đợi sang database (H3) và làm mọi truy vấn chậm đi. Điều kiện đổi quyết định: không có pinning, chờ kết nối thấp mà CPU cao (H4), thì virtual thread không phải công cụ đúng cho dịch vụ này.',
  src: 'Reasoning cases B',
  draw: c => caseDraw(c, 'Tình huống B: ba nguồn số liệu tách được bốn giả thuyết', ['H1. Pool kết nối là giới hạn (chương 7)  →  metric chờ kết nối của HikariCP', 'H2. Pinning do synchronized quanh HTTP (chương 4)  →  JFR jdk.VirtualThreadPinned', 'H3. Database đã bão hòa  →  thời gian thực thi phía database so với trước', 'H4. Việc chính là tính toán  →  mẫu CPU của JFR'], 'JFR một phút dưới tải, cộng metric chờ kết nối của HikariCP.')},
 {t: 'Tình huống C, bối cảnh: job nạp dữ liệu qua JPA',
  p: 'Job đêm nạp 500.000 giao dịch vào SQL Server bằng Spring Data JPA: với mỗi dòng gọi <code>customerRepository.findByCode(code)</code>, tạo entity <code>Transaction</code>, rồi <code>saveAll</code> theo lô 1.000. Entity dùng <code>@GeneratedValue(strategy = IDENTITY)</code>; <code>hibernate.jdbc.batch_size=50</code> đã đặt. Job chạy 3 giờ, heap tăng dần rồi GC chạy liên tục ở cuối job. Cột <code>Customer.code</code> là <code>VARCHAR(20)</code> có index, collation <code>SQL_Latin1_General_CP1_CI_AS</code>. <b>Trước khi bấm bước tiếp:</b> tự viết giả thuyết và phép đo.',
  trap: 'Dừng ở giả thuyết đầu tiên tìm được. Ở đây nhiều giả thuyết thường cùng đúng, và mỗi chi tiết trong đề (IDENTITY, findByCode, kiểu cột, heap tăng dần) có thể dẫn tới một giả thuyết.',
  src: 'Reasoning cases C',
  draw: c => factsDraw(c, 'Tình huống C: dữ kiện', ['500.000 dòng, mỗi dòng findByCode(code), saveAll theo lô 1.000', 'Entity @GeneratedValue(strategy = IDENTITY)', 'hibernate.jdbc.batch_size = 50 đã đặt', 'Job chạy 3 giờ; heap tăng dần, cuối job GC liên tục', 'Customer.code VARCHAR(20) có index', 'Collation SQL_Latin1_General_CP1_CI_AS'])},
 {t: 'Tình huống C, đối chiếu: giả thuyết, phép đo, quyết định',
  p: 'Phép đo đầu tiên: <b>Hibernate statistics cho một lô</b> (số câu SELECT, INSERT, thời gian flush), rồi GC log. <b>Quyết định:</b> <code>flush()</code> rồi <code>clear()</code> sau mỗi lô hoặc dùng <code>StatelessSession</code> (H3, và H4 nếu nguồn object sống vừa là session); chuyển sang SEQUENCE với <code>allocationSize</code> hoặc dùng JDBC batch cho job này (H1; lab J12: 41 câu thay vì 2.000); nạp trước bảng ánh xạ <code>code → id</code> và sửa kiểu tham số (H2).',
  trap: 'Sửa cả bốn thứ trong một lần deploy. Rủi ro: đổi chiến lược id là thay đổi schema; tắt unicode mà sót một cột NVARCHAR thì mất ký tự tiếng Việt không báo lỗi. Đổi từng thứ, đo lại sau mỗi bước; nếu số câu lệnh đã thấp mà vẫn chậm, chuyển trọng tâm sang database.',
  src: 'Reasoning cases C · JPA/Hibernate §3',
  draw: c => caseDraw(c, 'Tình huống C: nhiều giả thuyết có thể cùng đúng', ['H1. IDENTITY tắt batching (chương 7)  →  Hibernate statistics: số câu = số dòng', 'H2. findByCode từng dòng, tham số nvarchar (chương 7)  →  plan cache: (@P0 nvarchar(4000))', 'H3. Persistence context phình (JPA §3)  →  thời gian mỗi lô tăng dần', 'H4. Object sống vừa đủ lâu (chương 2)  →  GC log: tỉ lệ trước → sau của young GC'], 'Hibernate statistics cho một lô, rồi GC log.')},
];

/* Symptom → suspects, each tied to a chapter and a measured lab result. */
const SYM = [
  ['p99 tăng sau khi giảm pod xuống 1 CPU', [['Serial GC do không đạt server-class', 'J0: cả hai cấu hình 1 CPU đều chọn Serial; quy tắc ở GC §3', 'Chương 2'], ['CompletableFuture tạo thread mỗi tác vụ', 'J14: 1–2 CPU, 20 tác vụ, 20 thread', 'Chương 4'], ['Warmup tranh CPU với ứng dụng', 'J0: 1 CPU vẫn có 2 thread biên dịch (CICompilerCount = 2)', 'Chương 1']]],
  ['Pod bị OOMKilled, log không có OutOfMemoryError', [['-Xmx đặt bằng giới hạn container', 'Bộ nhớ ngoài heap: Metaspace, code cache 240 MB, stack 1 MB mỗi thread (J0)', 'Chương 2']]],
  ['Pool max 50 nhưng chỉ thấy vài thread bận, hàng đợi dài dần', [['Hàng đợi không giới hạn: không bao giờ vượt core', 'J8: core 2, max 10 → luôn 2 thread', 'Chương 4']]],
  ['Bật virtual thread, timeout lấy kết nối và p99 tăng', [['Pool kết nối là giới hạn mới', 'J11: 10 kết nối, 100 thread → 10 đợt', 'Chương 7'], ['Pinning do synchronized quanh I/O', 'J5: 10 s so với 100 ms', 'Chương 4']]],
  ['Đổi sang ZGC: pause gần 0 nhưng p99 không giảm', [['Allocation stall', 'J3 kịch bản B: khoảng 4,8 s stall trong 10 s', 'Chương 2']]],
  ['Trang danh sách chậm dần khi dữ liệu tăng', [['N+1 qua quan hệ LAZY', 'J12: 101 câu SQL cho 100 dòng', 'Chương 7']]],
  ['Job lưu entity qua JPA chậm dù đã đặt batch_size', [['Id IDENTITY tắt batching', 'J12: 2.000 câu cho 2.000 entity', 'Chương 7'], ['Persistence context phình', 'Cơ chế dirty checking giữ mọi entity của session', 'JPA/Hibernate §3']]],
  ['Worker không dừng dù đã gán cờ stop = true', [['Cờ không volatile, thiếu happens-before', 'J2: 3 trên 3 lần không dừng khi có JIT', 'Chương 3']]],
  ['Log đầy NullPointerException không có dòng at nào', [['OmitStackTraceInFastThrow', 'J6: từ lần thứ 3.073', 'Chương 6']]],
];
let st = {sym: 0};
function upd(root){
  root.querySelectorAll('[data-sym]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.sym === st.sym));
  const [name, list] = SYM[st.sym];
  root.querySelector('#c8out').innerHTML = `<p class="status mid">${name}</p>` +
    list.map(([h, ev, ch], i) => `<p><b>Nghi phạm ${i + 1}: ${h}.</b> Căn cứ: ${ev}. <span class="muted">${CH.refs(ch)}</span></p>`).join('') +
    `<p class="muted small">Đây là danh sách nghi phạm để đo, không phải chẩn đoán. Mỗi nghi phạm có một phép đo phân biệt ở chương tương ứng; đo trước khi sửa.</p>`;
}

CH.push({
  id: 'tuning', short: 'Ra quyết định', vb: '0 0 720 330', title: 'Từ triệu chứng tới quyết định',
  hook: 'mục tiêu bằng số, nơi thời gian đi, cờ JVM, giả thuyết cạnh tranh, phép đo phân biệt',
  lede: 'Kiến thức của bảy chương trước chỉ có ích khi bạn dùng được nó lúc có sự cố: dựng nhiều giả thuyết, chọn phép đo tách được chúng, rồi quyết định có điều kiện. Chương này đi qua quy trình đó và ba tình huống điển hình (số liệu trong đề là giả định).',
  steps,
  need: [{src: 'Chương 2', t: 'GC tự chọn trong container'}, {src: 'Chương 4', t: 'pool, CompletableFuture, virtual thread'}, {src: 'Chương 7', t: 'batch, pool kết nối, N+1, IDENTITY'}],
  goals: ['Bắt đầu điều tra hiệu năng bằng mục tiêu và số đo, không bằng đoán', 'Dựng ít nhất ba giả thuyết cạnh tranh cho một triệu chứng', 'Chọn phép đo đầu tiên tách được nhiều giả thuyết nhất', 'Đưa ra quyết định có điều kiện: phương án, rủi ro, tiêu chí dừng và điều kiện đổi hướng'],
  next: 'Bạn đã đi hết tám chương. Bước tiếp theo là tự làm ba tình huống trong bộ tài liệu: viết giả thuyết, phép phân biệt và quyết định ra giấy trước khi mở phần đối chiếu, rồi tự chấm theo bảng tiêu chí ở cuối bài.',
  nextSrc: "Reasoning cases A · Reasoning cases B · Reasoning cases C",
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: từ triệu chứng tới nghi phạm</h2>
    <div class="row">${SYM.map(([n], i) => `<button data-sym="${i}">${n}</button>`).join('')}</div>
    <div class="card" id="c8out" style="margin-top:12px"></div>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Sếp yêu cầu "làm dịch vụ nhanh hơn". Việc đầu tiên bạn làm là gì?', 'Đổi yêu cầu thành con số đo được (ví dụ p99 dưới 300 ms ở 200 request/giây), rồi đo hiện trạng dưới tải giống thật. Không có mục tiêu thì không biết khi nào dừng.', 'Bước 1'],
       ['Trong tình huống A, vì sao GC log cùng mốc thời gian với các đợt p99 xấu là phép đo đầu tiên tốt?', 'Nó tách được hai nhóm giả thuyết trong một lần: pause dài trùng mốc nghiêng về Serial GC hoặc heap nhỏ; không trùng thì chuyển sang throttling và số thread.', 'Bước 5–6'],
       ['Trong tình huống C, đồng nghiệp đề xuất sửa cả bốn giả thuyết trong một lần deploy. Rủi ro là gì?', 'Không biết thay đổi nào có tác dụng, và nếu có thay đổi gây hại (ví dụ tắt unicode mà sót cột NVARCHAR) thì khó tìm. Đổi từng thứ một, đo lại sau mỗi bước.', 'Bước 9–10']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c8) st = extra.c8;
    root.querySelectorAll('[data-sym]').forEach(b => b.addEventListener('click', () => { st.sym = +b.dataset.sym; upd(root); save(); }));
    upd(root);
  },
  state: () => ({c8: st}),
});
}
