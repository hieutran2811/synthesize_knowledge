/* Chapter 4: transactions, connection pool, open-in-view, cache. Sources: springboot_data §2, §3, §4, §5, §7, §9, §11;
   labs B11, B12, B13 (r5). */
{
const {T, box, arrow, chip, g, fmt} = L;

const steps = [
 {t: '@Transactional gắn một kết nối vào thread',
  p: 'Proxy của <code>@Transactional</code> mượn một kết nối từ pool HikariCP (mặc định 10 kết nối, chờ tối đa 30 giây), gắn nó vào <b>thread hiện tại</b>, chạy method, rồi commit hoặc rollback và trả kết nối. Mọi repository gọi trên cùng thread dùng chung kết nối đó, nên cùng một transaction.',
  trap: 'Transaction không đi theo sang thread khác: @Async hay executor chạy ngoài transaction của người gọi.',
  src: 'Data §2 · Data §3',
  draw: c => {
    let out = T(14, 34, 'Một method @Transactional', {bold: true, size: 14});
    const s = [['mượn kết nối', 'pool 10, chờ ≤ 30 s'], ['gắn vào thread', 'repository dùng chung'], ['chạy method', ''], ['commit / rollback', 'trả kết nối']];
    s.forEach(([a, b], i) => { out += g(c.anim, box(14 + i * 175, 80, 160, 70, i === 1 ? {stroke: 'var(--acc)', sw: 3} : {}) + T(94 + i * 175, 110, a, {anchor: 'middle', size: 13, bold: true}) + T(94 + i * 175, 132, b, {anchor: 'middle', size: 11, fill: 'var(--mute)'}) + (i < 3 ? arrow(176 + i * 175, 115, 187 + i * 175, 115) : ''), i * 0.12); });
    return out;
  }},
 {t: 'Exception nào làm rollback',
  p: 'Mặc định Spring chỉ rollback với <b>unchecked exception</b> (<code>RuntimeException</code>) và <code>Error</code>. Exception checked được coi là kết quả nghiệp vụ dự kiến, nên transaction <b>commit</b>. Lab B11: ném <code>IllegalStateException</code> còn 0 dòng; ném một exception checked tự định nghĩa còn <b>1 dòng</b>; thêm <code>rollbackFor = Exception.class</code> thì 0 dòng.',
  trap: 'Method khai báo throws IOException, ghi dữ liệu rồi gặp lỗi I/O: dữ liệu đã ghi vẫn được commit.',
  src: 'Data §4',
  draw: c => {
    let out = T(14, 34, 'Lab B11: một dòng được ghi, rồi method ném exception', {bold: true, size: 14});
    [['IllegalStateException (unchecked)', '0 dòng: rollback', 1], ['Exception checked tự định nghĩa', '1 dòng: COMMIT', 0], ['checked + rollbackFor = Exception.class', '0 dòng: rollback', 1]].forEach(([a, b, ok], i) => { out += g(c.anim, T(14, 86 + i * 56, a, {size: 13}) + chip(390, 68 + i * 56, 200, b, {fill: ok ? 'var(--panel)' : 'var(--accbg)', stroke: ok ? 'var(--ok)' : 'var(--acc)'}), i * 0.12); });
    return out;
  }},
 {t: 'Bắt exception của method con không cứu được transaction',
  p: 'Method ngoài ghi một dòng, gọi method trong (cũng <code>@Transactional</code>, mặc định REQUIRED nên <b>chung</b> transaction), method trong ném exception, method ngoài bắt rồi chạy tiếp. Exception đi qua proxy của method trong đã đánh dấu transaction chung "chỉ được rollback". Lab B11: lúc commit, người gọi nhận <code>UnexpectedRollbackException</code>, <b>cả hai dòng mất</b>. Với REQUIRES_NEW cho method trong: method ngoài giữ 1 dòng, method trong 0.',
  trap: 'try/catch quanh một lời gọi @Transactional cùng transaction không làm dữ liệu của method ngoài an toàn.',
  src: 'Data §4',
  draw: c => {
    let out = T(14, 34, 'Lab B11: method ngoài bắt lỗi của method trong', {bold: true, size: 14});
    [['Method trong REQUIRED', 'UnexpectedRollbackException', 'ngoài 0, trong 0', 0], ['Method trong REQUIRES_NEW', 'thành công', 'ngoài 1, trong 0', 1]].forEach(([a, b, r, ok], i) => { out += g(c.anim, T(14, 90 + i * 90, a, {size: 13, bold: true}) + chip(250, 72 + i * 90, 240, b, {fill: ok ? 'var(--panel)' : 'var(--accbg)', stroke: ok ? 'var(--ok)' : 'var(--acc)'}) + T(510, 90 + i * 90, r, {size: 13}), i * 0.2); });
    return out;
  }},
 {t: 'REQUIRES_NEW cần thêm một kết nối, và có thể treo cả pool',
  p: 'REQUIRES_NEW tạm treo transaction cũ (vẫn giữ kết nối) và mở transaction mới bằng <b>kết nối thứ hai</b>. Lab B11: hai luồng cùng làm việc đó với pool 2 kết nối: mỗi luồng giữ một kết nối và chờ kết nối thứ hai, <b>cả hai lỗi sau 1007 ms</b> (lab đặt timeout 1 giây; mặc định là 30 giây). Pool 3 kết nối: xong trong 34 ms. Công thức của HikariCP: pool tối thiểu = Tn × (Cm − 1) + 1.',
  trap: 'Pool cạn vì REQUIRES_NEW lồng nhau trông giống "database chậm": mọi request chờ đúng connection-timeout rồi lỗi.',
  src: 'Data §5',
  draw: c => {
    let out = T(14, 34, 'Lab B11: 2 luồng, mỗi luồng cần 2 kết nối cùng lúc', {bold: true, size: 14});
    [['Pool 2', 'cả hai lỗi sau 1007 ms', 0], ['Pool 3', 'cả hai xong trong 34 ms', 1]].forEach(([a, b, ok], i) => {
      out += T(14, 90 + i * 100, a, {size: 14, bold: true});
      for (let k = 0; k < (i ? 3 : 2); k++) out += g(c.anim, box(100 + k * 60, 70 + i * 100, 50, 32, {fill: ok ? 'var(--panel)' : 'var(--accbg)'}) + T(125 + k * 60, 91 + i * 100, 'k' + (k + 1), {anchor: 'middle', size: 12}), k * 0.05);
      out += g(c.anim, T(300, 90 + i * 100, b, {size: 13, bold: true, fill: ok ? 'var(--ok)' : 'var(--acc)'}), 0.3);
    });
    return out + T(14, 280, 'Tn × (Cm − 1) + 1 = 2 × (2 − 1) + 1 = 3', {size: 13, fill: 'var(--mute)'});
  }},
 {t: 'Sự kiện sau commit, và dữ liệu ghi trong đó bị mất',
  p: '<code>@TransactionalEventListener</code> mặc định chạy <b>sau khi transaction commit</b>. Lab B11: transaction rollback thì listener không được gọi; commit thì được gọi 1 lần. Nhưng listener gọi <code>repository.save(audit)</code> mà không có annotation transaction: nó thấy "có transaction đang hoạt động", và dòng audit <b>không được lưu</b>. Thêm <code>@Transactional(propagation = REQUIRES_NEW)</code> thì lưu được.',
  trap: 'Lúc AFTER_COMMIT, transaction đã commit nhưng còn gắn trên thread; ghi dữ liệu là tham gia một transaction không còn commit nào nữa.',
  src: 'Data §7',
  draw: c => {
    let out = T(14, 34, 'Lab B11: listener AFTER_COMMIT ghi audit', {bold: true, size: 14});
    [['Transaction rollback', 'listener không chạy', 1], ['Không có annotation transaction', '0 dòng audit', 0], ['@Transactional(REQUIRES_NEW)', '1 dòng audit', 1]].forEach(([a, b, ok], i) => { out += g(c.anim, T(14, 86 + i * 56, a, {size: 13}) + chip(360, 68 + i * 56, 200, b, {fill: ok ? 'var(--panel)' : 'var(--accbg)', stroke: ok ? 'var(--ok)' : 'var(--acc)'}), i * 0.12); });
    return out;
  }},
 {t: 'Open-in-view giữ kết nối suốt request',
  p: 'Spring Boot bật open-in-view mặc định (và in một dòng WARN lúc khởi động): persistence context, và kết nối, mở từ truy vấn đầu tiên tới khi response ghi xong, để controller đọc được quan hệ lazy. Lab B13: 8 request đồng thời, mỗi request một truy vấn nhanh rồi 400 ms việc khác: <b>8 kết nối bị mượn cùng lúc</b>. Tắt (<code>spring.jpa.open-in-view=false</code>): 0 kết nối trong lúc chờ, và controller đọc lazy thì nhận 500.',
  trap: 'Với pool 10, mười request chậm vì gọi API ngoài là đủ làm cạn pool, dù chúng gần như không dùng database.',
  src: 'Data §9',
  draw: c => {
    let out = T(14, 34, 'Lab B13: 8 request × (truy vấn nhanh + 400 ms việc khác)', {bold: true, size: 14});
    [['open-in-view bật (mặc định)', 8, 'var(--acc)'], ['open-in-view=false', 0, 'var(--ok)']].forEach(([n, k, col], i) => {
      out += T(14, 90 + i * 90, n, {size: 13, bold: true});
      for (let j = 0; j < 10; j++) out += g(c.anim, `<rect x="${300 + j * 36}" y="${72 + i * 90}" width="28" height="28" rx="5" fill="${j < k ? col : 'var(--panel)'}" stroke="currentColor"/>`, j * 0.03);
      out += T(300, 124 + i * 90, k + ' / 10 kết nối bị mượn', {size: 12});
    });
    return out;
  }},
 {t: 'Cache mặc định: không giới hạn và trả về chính object',
  p: 'Có <code>@EnableCaching</code> mà không có thư viện cache nào, Spring Boot dùng <code>ConcurrentMapCacheManager</code>. Lab B12: 100.000 id khác nhau thành <b>100.000 mục</b>, không giới hạn, không hết hạn; người gọi sửa <code>List</code> nhận từ cache thì lần gọi sau nhận chính object đã bị sửa; <code>null</code> cũng được cache; gọi qua <code>this</code> thì method chạy lại mỗi lần.',
  trap: 'Cache trong bộ nhớ không chia sẻ giữa các instance. Production cần Caffeine (có giới hạn, hết hạn) hoặc Redis.',
  src: 'Data §11',
  draw: c => {
    const rows = [['100.000 id khác nhau', '100.000 mục'], ['Sửa List nhận từ cache', 'lần sau thấy bản đã sửa'], ['Method trả null', 'null được cache'], ['Gọi qua this', 'method chạy 2 lần']];
    let out = T(14, 34, 'Lab B12: ConcurrentMapCacheManager', {bold: true, size: 14});
    rows.forEach(([a, b], i) => { out += g(c.anim, T(14, 80 + i * 50, a, {size: 13}) + chip(320, 62 + i * 50, 240, b), i * 0.1); });
    return out;
  }},
];

/* Minimum pool for nested REQUIRES_NEW (Data §5, HikariCP pool sizing): Tn x (Cm - 1) + 1. B11 measured Tn = 2, Cm = 2. */
let st = {tn: 2, cm: 2, pool: 2};
function upd(root){
  ['tn', 'cm', 'pool'].forEach(k => { root.querySelector('#c4' + k).value = st[k]; root.querySelector('#c4' + k + 'v').textContent = st[k]; });
  const need = st.tn * (st.cm - 1) + 1, ok = st.pool >= need;
  const lab = st.tn === 2 && st.cm === 2 && (st.pool === 2 || st.pool === 3);
  root.querySelector('#c4out').innerHTML = `<p class="status ${ok ? 'yes' : 'no'}">Pool tối thiểu: ${need} kết nối. Pool ${st.pool}: ${ok ? 'không thể kẹt' : 'có thể kẹt'}</p>` +
    `<p>${ok ? 'Luôn có ít nhất một luồng lấy đủ kết nối để chạy xong và trả kết nối.' : 'Nếu ' + st.tn + ' luồng cùng giữ ' + (st.cm - 1) + ' kết nối và chờ thêm, không ai đi tiếp được cho tới connection-timeout (mặc định 30 giây).'}</p>` +
    `<p class="muted small">${lab ? 'Đúng cấu hình lab B11: pool 2 lỗi sau 1007 ms (timeout 1 s trong lab), pool 3 xong trong 34 ms.' : 'Tính theo công thức của HikariCP; lab B11 kiểm công thức ở Tn = 2, Cm = 2.'}</p>`;
}

CH.push({
  id: 'data', short: 'Transaction và dữ liệu', vb: '0 0 720 300', title: 'Transaction, pool kết nối, open-in-view và cache',
  hook: 'rollback rule, UnexpectedRollbackException, REQUIRES_NEW, công thức pool, sau commit, open-in-view, cache mặc định',
  lede: 'Transaction trông như một annotation, nhưng thực chất là một kết nối gắn vào thread, với quy tắc rollback và cách tham gia riêng. Chương này đi qua những chỗ dữ liệu bị commit hay bị mất ngoài ý muốn, và những chỗ pool kết nối cạn.',
  steps,
  need: [{src: 'Chương 1', t: '@Transactional là proxy, và bẫy self-invocation'},
    {t: 'JPA cơ bản: entity là lớp Java ánh xạ một bảng; persistence context là vùng Hibernate giữ các entity đã nạp trong một transaction; quan hệ lazy (ví dụ danh sách sách của một tác giả) chỉ được truy vấn khi code đọc tới nó, và chỉ đọc được khi persistence context còn mở. Bài JPA/Hibernate trong Java của bộ tài liệu chung giải thích kỹ phần này.'}],
  goals: ['Đoán đúng transaction commit hay rollback, kể cả khi exception bị bắt ở tầng trên', 'Tính pool tối thiểu khi có REQUIRES_NEW, và nhận ra pool cạn do open-in-view', 'Biết vì sao cache mặc định không dùng được ở production'],
  next: 'Dữ liệu đã ghi xong, giờ cần báo cho service khác. Gửi message lên Kafka ngay trong transaction là cách dễ viết nhất, và cũng là cách gửi đi những sự kiện không có thật.',
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: pool của bạn có thể kẹt không?</h2>
    <div class="grid3">
      <div><label for="c4tn">Số luồng cùng dùng database (Tn): <b id="c4tnv"></b></label><input type="range" id="c4tn" min="1" max="200"></div>
      <div><label for="c4cm">Kết nối tối đa một luồng giữ cùng lúc (Cm): <b id="c4cmv"></b></label><input type="range" id="c4cm" min="1" max="4"></div>
      <div><label for="c4pool">Kích thước pool: <b id="c4poolv"></b></label><input type="range" id="c4pool" min="1" max="400"></div>
    </div>
    <div class="card" id="c4out" style="margin-top:12px"></div>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Method importFile() khai báo throws IOException, ghi 500 dòng rồi gặp IOException. Sau đó database có bao nhiêu dòng?', '500: IOException là exception checked nên transaction commit (lab B11: exception checked giữ 1 dòng). Thêm rollbackFor = Exception.class nếu muốn rollback.', 'Bước 2'],
       ['Service bắt exception của một method @Transactional khác (cùng transaction) để ghi log rồi trả kết quả bình thường. Client nhận UnexpectedRollbackException. Vì sao?', 'Exception đi qua proxy của method trong đã đánh dấu transaction chung chỉ được rollback; bắt nó không xóa dấu đó, nên lúc commit Spring rollback và ném UnexpectedRollbackException (lab B11).', 'Bước 3'],
       ['Pool 10 kết nối, metric hikaricp_connections_active luôn bằng số request đang chạy, kể cả request đang chờ API ngoài. Nghi gì?', 'Open-in-view (bật mặc định) giữ kết nối từ truy vấn đầu tới hết request (lab B13: 8 request chậm giữ 8 kết nối). Tắt open-in-view và lấy dữ liệu đủ trong service.', 'Bước 6']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c4) st = extra.c4;
    ['tn', 'cm', 'pool'].forEach(k => root.querySelector('#c4' + k).addEventListener('input', e => { st[k] = +e.target.value; upd(root); save(); }));
    upd(root);
  },
  state: () => ({c4: st}),
});
}
