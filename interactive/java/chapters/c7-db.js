/* Chapter 7: JDBC and JPA. Sources: jdbc §4, §5, §6.2, §7; jpa_hibernate §3, §4, §4.1, §6, §7; labs J11, J12 (dblab r3:
   Hibernate 6.6.59, HikariCP 6.3.3, mssql-jdbc 12.10.2, SQL Server 2022 CU28). */
{
const {T, box, arrow, chip, g, fmt} = L;

function batchBars(c, upto){
  const rows = [['Autocommit, từng dòng', 6653, '10.000 lượt đi về + 10.000 commit'], ['Một transaction, từng dòng', 1201, '10.000 lượt đi về, 1 commit'], ['Transaction + batch 1.000', 68, 'gửi theo lô']];
  let out = T(14, 34, 'Lab J11: chèn 10.000 dòng vào SQL Server (lần đo 1)', {bold: true, size: 14});
  rows.forEach(([n, ms, why], i) => {
    const on = i <= upto;
    out += T(14, 76 + i * 72, n, {size: 13, bold: true, op: on ? 1 : 0.35});
    if (on) out += g(c.anim, `<rect x="14" y="${86 + i * 72}" width="${Math.max(4, ms * 0.06)}" height="26" fill="${i === 2 ? 'var(--ok)' : 'var(--acc)'}"/>` + T(24 + Math.max(4, ms * 0.06), 104 + i * 72, fmt(ms) + ' ms · ' + why, {size: 12}), i === upto ? 0.1 : 0);
  });
  return out;
}

const steps = [
 {t: 'Autocommit từng dòng: 10.000 lượt đi về và 10.000 lần commit',
  p: 'Mặc định, kết nối JDBC ở chế độ autocommit: mỗi <code>executeUpdate</code> là một transaction, và mỗi commit phải chờ log được ghi bền xuống đĩa. Lab J11, chèn 10.000 dòng vào bảng ba cột: <b>6.653 ms</b> và 7.425 ms ở hai lần đo.',
  trap: 'Không có lỗi nào, chỉ chậm. Một job nhập dữ liệu "chạy được nhưng mất cả đêm" thường bắt đầu từ đây.',
  src: 'JDBC §4, §5',
  draw: c => batchBars(c, 0)},
 {t: 'Gom vào một transaction: nhanh khoảng 5,5–7 lần',
  p: 'Gọi <code>setAutoCommit(false)</code>, chèn hết rồi <code>commit()</code> một lần: <b>1.201 ms</b> và 1.076 ms. Vẫn 10.000 lượt đi về mạng, nhưng chỉ chờ ghi log bền một lần.',
  trap: 'Transaction quá dài giữ khóa và log lâu. Với hàng triệu dòng, commit theo từng khối (ví dụ mỗi vài nghìn dòng), không phải một transaction cho tất cả.',
  src: 'JDBC §5',
  draw: c => batchBars(c, 1)},
 {t: 'Thêm batch: tổng cộng nhanh khoảng 100 lần',
  p: 'Trong transaction đó, dùng <code>addBatch</code> và gọi <code>executeBatch</code> mỗi 1.000 dòng: <b>68 ms</b> và 58 ms. Từ autocommit tới batch nhanh khoảng 100 lần, với cùng câu SQL. Bật thêm <code>useBulkCopyForBatchInsert</code> của mssql-jdbc cho 137 rồi 57 ms: không nhanh hơn một cách ổn định.',
  trap: 'Mảng kết quả của executeBatch có thể chứa SUCCESS_NO_INFO thay vì số dòng. Đừng dựa vào nó để đếm dòng đã chèn.',
  src: 'JDBC §5',
  draw: c => batchBars(c, 2)},
 {t: 'Pool kết nối: với virtual thread, nó là giới hạn thật',
  p: 'Lab J11: HikariCP 10 kết nối, 100 virtual thread, mỗi thread chạy một truy vấn 200 ms. Với <code>connectionTimeout</code> 30.000 ms: cả 100 thành công, chạy thành 10 đợt, người cuối chờ <b>2.032 ms</b>, tổng 2.238 ms. Với timeout 500 ms: <b>24</b> thành công, <b>76</b> bị timeout lấy kết nối, tổng 699 ms.',
  trap: 'Cả hai đều đúng, tùy ý đồ: chờ lâu hay từ chối nhanh. Tăng maximumPoolSize để "chữa" chỉ chuyển hàng đợi sang database. Chọn pool theo khả năng database, timeout theo SLA, và trả lỗi rõ ràng (HTTP 503) khi quá tải.',
  src: 'JDBC §6.2',
  draw: c => {
    let out = T(14, 34, 'Lab J11: 100 virtual thread, 10 kết nối, truy vấn 200 ms', {bold: true, size: 14});
    [['timeout 30.000 ms', 100, 0, '2.238 ms'], ['timeout 500 ms', 24, 76, '699 ms']].forEach(([n, ok, to, t], i) => {
      const y = 70 + i * 96;
      out += T(14, y, n, {size: 13, bold: true}) + g(c.anim, `<rect x="14" y="${y + 12}" width="${ok * 6}" height="30" fill="var(--ok)"/>` + (to ? `<rect x="${14 + ok * 6}" y="${y + 12}" width="${to * 6}" height="30" fill="var(--acc)"/>` : '') +
        T(14, y + 64, ok + ' thành công' + (to ? ', ' + to + ' timeout' : '') + ' · tổng ' + t, {size: 12}), i * 0.2);
    });
    return out;
  }},
 {t: 'N+1: một trang danh sách, 101 câu SQL',
  p: 'Nạp 100 đơn hàng bằng Hibernate, rồi đọc <code>o.getCustomer().getName()</code> cho từng đơn. Quan hệ LAZY nên mỗi khách hàng chưa nạp là một câu SELECT. Lab J12 (Hibernate 6.6.59 thật), 100 đơn của 100 khách khác nhau: <b>101</b> câu SQL. <code>join fetch o.customer</code>: <b>1</b> câu. <code>default_batch_fetch_size = 25</code>: <b>5</b> câu.',
  trap: 'Mỗi câu nhanh, nhưng 100 lượt đi về cộng lại thành độ trễ lớn, và tăng theo dữ liệu: 1.000 đơn là 1.001 câu. Phát hiện bằng hibernate.generate_statistics trong môi trường thử.',
  src: 'JPA/Hibernate §4',
  draw: c => {
    let out = T(14, 34, 'Lab J12: số câu SQL để hiện 100 đơn kèm tên khách', {bold: true, size: 14});
    [['LAZY mặc định', 101, 'var(--acc)'], ['batch fetch 25', 5, 'var(--warn)'], ['join fetch', 1, 'var(--ok)']].forEach(([n, q, col], i) => {
      out += T(14, 80 + i * 66, n, {size: 13, bold: true}) + g(c.anim, `<rect x="180" y="${62 + i * 66}" width="${q * 4 + 4}" height="28" fill="${col}"/>` + T(194 + q * 4, 82 + i * 66, q + ' câu', {size: 13, bold: true}), i * 0.15);
    });
    return out;
  }},
 {t: 'Proxy chặn lời gọi method, không chặn truy cập field',
  p: 'Quan hệ LAZY được thay bằng một <b>proxy</b>, class con do Hibernate sinh. Gọi method của proxy khi session còn mở thì Hibernate nạp dữ liệu. Lab J12: trên một đơn vừa nạp, <code>o.getCustomer().getName()</code> trả về "Khách 1", còn <code>o.customer.name</code> (đọc thẳng field) trả về <b>null</b>.',
  trap: 'Đọc field trực tiếp chỉ xảy ra khi code nằm cùng class hoặc cùng package với entity: equals, hashCode, toString tự viết. Dùng getter ở mọi chỗ đó.',
  src: 'JPA/Hibernate §4.1',
  draw: c => T(14, 34, 'Lab J12: cùng một đơn hàng, hai cách đọc', {bold: true, size: 14}) +
    g(c.anim, box(14, 64, 330, 90) + T(30, 92, 'o.getCustomer().getName()', {size: 13}) + T(30, 128, '"Khách 1"', {size: 14, bold: true, fill: 'var(--ok)'}), 0.1) +
    g(c.anim, box(376, 64, 330, 90, {stroke: 'var(--acc)', sw: 3}) + T(392, 92, 'o.customer.name', {size: 13}) + T(392, 128, 'null', {size: 14, bold: true, fill: 'var(--acc)'}), 0.3) +
    g(c.anim, T(14, 200, 'Proxy là class con: Hibernate chen code nạp dữ liệu vào method, không vào field.', {size: 13}), 0.45)},
 {t: 'Id IDENTITY tắt chèn theo lô',
  p: 'Với cột IDENTITY, database mới biết id sau khi INSERT, nên Hibernate phải gửi từng câu để lấy id về: tài liệu Hibernate ghi nó <b>tắt batching</b> khi dùng IDENTITY. Lab J12, <code>persist</code> 2.000 entity, <code>batch_size = 50</code>: IDENTITY <b>2.000</b> câu lệnh, 410–463 ms. SEQUENCE với <code>allocationSize = 50</code>: <b>41–42</b> câu, 37–51 ms.',
  trap: 'Đặt hibernate.jdbc.batch_size không có tác dụng gì với entity dùng IDENTITY, và không có cảnh báo nào. Chọn chiến lược id là quyết định thiết kế bảng.',
  src: 'JPA/Hibernate §6',
  draw: c => {
    let out = T(14, 34, 'Lab J12: persist 2.000 entity, batch_size = 50', {bold: true, size: 14});
    [['IDENTITY', 2000, '410–463 ms', 'var(--acc)'], ['SEQUENCE, allocationSize 50', 42, '37–51 ms', 'var(--ok)']].forEach(([n, q, t, col], i) => {
      out += T(14, 84 + i * 80, n, {size: 13, bold: true}) + g(c.anim, `<rect x="14" y="${96 + i * 80}" width="${Math.max(6, q * 0.2)}" height="28" fill="${col}"/>` + T(28 + Math.max(6, q * 0.2), 116 + i * 80, fmt(q) + ' câu lệnh · ' + t, {size: 13, bold: true}), i * 0.2);
    });
    return out;
  }},
 {t: 'Tham số chuỗi: annotation không đổi được kiểu Hibernate gửi',
  p: 'Driver SQL Server mặc định gửi chuỗi dạng <code>nvarchar</code>; trên cột VARCHAR có index với SQL collation, điều đó làm mất seek (cơ chế và số đo ở topic SQL Server, bài JDBC §3). Lab J12 đọc plan cache: field <code>String</code> thường và cả field <code>@JdbcTypeCode(SqlTypes.VARCHAR)</code> đều đến server dạng <code>nvarchar(4000)</code>. Chỉ <code>sendStringParametersAsUnicode=false</code> mới cho <code>varchar(8000)</code>.',
  trap: 'Bật unicode=false mà quên đánh dấu một cột NVARCHAR bằng @Nationalized thì mất dấu tiếng Việt không báo lỗi: lab J12 ghi "Nguyễn Thị Hằng", field không đánh dấu mất 3 ký tự thành ?.',
  src: 'JPA/Hibernate §7',
  draw: c => {
    const rows = [['Driver mặc định', 'String code', 'nvarchar(4000)', 'var(--acc)'], ['Driver mặc định', '@JdbcTypeCode(VARCHAR) String code', 'nvarchar(4000)', 'var(--acc)'], ['unicode = false', 'String code', 'varchar(8000)', 'var(--ok)']];
    let out = T(14, 34, 'Lab J12: Hibernate thật gửi gì (đọc từ plan cache)', {bold: true, size: 14});
    ['Cấu hình', 'Ánh xạ field', 'Server nhận'].forEach((h, i) => { out += T([14, 170, 520][i], 70, h, {size: 12, bold: true}); });
    rows.forEach((r, j) => r.slice(0, 3).forEach((v, i) => { out += g(c.anim, T([14, 170, 520][i], 106 + j * 44, v, {size: 13, bold: i === 2, fill: i === 2 ? r[3] : 'currentColor'}), j * 0.12); }));
    return out;
  }},
];

/* Pool model (JDBC §6.2): callers arrive together, take connections in waves of pool size.
   N+1 model (JPA/Hibernate §4): one SELECT per distinct customer not yet in the persistence context. */
let st = {pool: 10, callers: 100, q: 200, timeout: 30000, orders: 100, customers: 100, fetch: 'lazy', batch: 25};
function poolModel(s){
  let ok = 0, maxWait = 0, total = 0;
  for (let i = 0; i < s.callers; i++){
    const wait = Math.floor(i / s.pool) * s.q;
    if (wait < s.timeout){ ok++; maxWait = Math.max(maxWait, wait); total = Math.max(total, wait + s.q); }
    else total = Math.max(total, s.timeout);
  }
  return {ok, failed: s.callers - ok, maxWait, total};
}
const TOUTS = [500, 1000, 2000, 5000, 30000];
function upd(root){
  ['pool', 'callers', 'q', 'orders', 'customers'].forEach(k => { root.querySelector('#c7' + k).value = st[k]; root.querySelector('#c7' + k + 'v').textContent = fmt(st[k]); });
  root.querySelectorAll('[data-to]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.to === st.timeout));
  root.querySelectorAll('[data-fetch]').forEach(b => b.setAttribute('aria-pressed', b.dataset.fetch === st.fetch));
  const r = poolModel(st);
  const lab = st.pool === 10 && st.callers === 100 && st.q === 200 && (st.timeout === 30000 || st.timeout === 500);
  const measured = st.timeout === 30000 ? 'Số đo lab J11: 100 thành công, chờ lâu nhất 2.032 ms, tổng 2.238 ms. Mô hình thấp hơn số đo khoảng 0,2 s; nó chỉ tính thời gian truy vấn.' : 'Số đo lab J11: 24 thành công, 76 timeout, tổng 699 ms. Mô hình cho 30 thành công; số đo thấp hơn, và mô hình không giải thích phần chênh lệch này vì nó bỏ qua mọi chi phí của pool và database.';
  root.querySelector('#c7pout').innerHTML = `<p class="status ${r.failed ? 'no' : r.maxWait > 1000 ? 'mid' : 'yes'}">${fmt(r.ok)} thành công · ${fmt(r.failed)} timeout lấy kết nối</p>` +
    `<p>${Math.ceil(st.callers / st.pool)} đợt × ${fmt(st.q)} ms. Người được phục vụ cuối cùng chờ khoảng ${fmt(r.maxWait)} ms; xong sau khoảng ${fmt(r.total)} ms (mô hình).</p>` +
    `<p class="muted small">${lab ? measured : 'Chưa chạy trong lab. Mô hình bỏ qua chi phí của pool và giả sử database chạy đủ ' + st.pool + ' truy vấn cùng lúc mà không chậm đi.'}</p>`;
  const cust = Math.min(st.customers, st.orders);
  const n = st.fetch === 'join' ? 1 : st.fetch === 'batch' ? 1 + Math.ceil(cust / st.batch) : 1 + cust;
  const nlab = st.orders === 100 && st.customers === 100;
  root.querySelector('#c7nout').innerHTML = `<p class="status ${n > 20 ? 'no' : n > 1 ? 'mid' : 'yes'}">${fmt(n)} câu SQL</p>` +
    `<p>${st.fetch === 'lazy' ? '1 câu lấy đơn + 1 câu cho mỗi khách chưa nạp (' + fmt(cust) + ' khách khác nhau; khách đã nạp nằm sẵn trong persistence context).' : st.fetch === 'batch' ? '1 câu lấy đơn + ' + Math.ceil(cust / st.batch) + ' câu, mỗi câu nạp tối đa ' + st.batch + ' khách.' : 'Một câu JOIN lấy cả đơn và khách.'}</p>` +
    `<p class="muted small">${nlab ? 'Đúng cấu hình lab J12: 101 / 5 / 1 câu.' : 'Tính theo cơ chế ở JPA/Hibernate §3–§4; tổ hợp này chưa chạy trong lab.'}</p>`;
}

CH.push({
  id: 'db', short: 'JDBC và JPA', vb: '0 0 720 300', title: 'JDBC và JPA: nơi thời gian thật sự nằm',
  hook: 'autocommit, batch, HikariCP, connectionTimeout, N+1, proxy, IDENTITY, nvarchar',
  lede: 'Cùng một câu SQL có thể chạy nhanh hơn 100 lần chỉ nhờ cách gửi. Chương này đo từng bước trên SQL Server thật với Java 21, HikariCP và Hibernate 6.6, rồi chỉ ra ba cái bẫy của ORM không báo lỗi nào.',
  steps,
  need: [{src: 'Chương 4', t: 'virtual thread bỏ giới hạn số thread, nên pool kết nối thành giới hạn'}],
  goals: ['Ghi hàng loạt bằng transaction và batch thay vì từng dòng', 'Chọn kích thước pool và connectionTimeout theo ý đồ, không theo cảm tính', 'Phát hiện và sửa N+1, bẫy proxy, IDENTITY tắt batching'],
  next: 'Bạn đã có đủ công cụ: cấu hình JVM, GC, thread, collection, chi phí ẩn và database. Còn lại là cách dùng chúng khi có sự cố thật: từ một triệu chứng tới một quyết định có căn cứ.',
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: pool kết nối dưới tải</h2>
    <div class="grid3">
      <div><label for="c7pool">maximumPoolSize: <b id="c7poolv"></b></label><input type="range" id="c7pool" min="1" max="100"></div>
      <div><label for="c7callers">Request đồng thời: <b id="c7callersv"></b></label><input type="range" id="c7callers" min="1" max="1000"></div>
      <div><label for="c7q">Thời gian truy vấn (ms): <b id="c7qv"></b></label><input type="range" id="c7q" min="10" max="2000" step="10"></div>
    </div>
    <div class="row" style="margin-top:8px"><span>connectionTimeout:</span>${TOUTS.map(t => `<button data-to="${t}">${fmt(t)} ms</button>`).join('')}</div>
    <div class="card" id="c7pout" style="margin-top:12px"></div>
    <h2 style="margin-top:32px">Thử: trang danh sách chạy bao nhiêu câu SQL?</h2>
    <div class="grid3">
      <div><label for="c7orders">Số đơn hàng: <b id="c7ordersv"></b></label><input type="range" id="c7orders" min="1" max="2000"></div>
      <div><label for="c7customers">Số khách khác nhau: <b id="c7customersv"></b></label><input type="range" id="c7customers" min="1" max="2000"></div>
    </div>
    <div class="row" style="margin-top:8px"><span>Cách nạp khách:</span><button data-fetch="lazy">LAZY mặc định</button><button data-fetch="batch">batch fetch 25</button><button data-fetch="join">join fetch</button></div>
    <div class="card" id="c7nout" style="margin-top:12px"></div>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Job nhập 1 triệu dòng bằng JDBC mất 12 tiếng. Code gọi executeUpdate trong vòng lặp, không đổi gì về transaction. Sửa gì trước?', 'Gom vào transaction (commit theo khối) và dùng addBatch/executeBatch. Lab J11: từ autocommit tới batch nhanh khoảng 100 lần với cùng câu SQL.', 'Bước 1–3'],
       ['Bật virtual thread xong, log có Connection is not available, request timed out after 30000ms. Có nên tăng pool lên 500?', 'Không: pool kết nối giờ là giới hạn duy nhất, tăng nó chỉ chuyển hàng đợi sang database. Giữ pool theo khả năng database, đặt timeout theo SLA để từ chối nhanh (lab J11: 500 ms từ chối 76 trên 100), giới hạn đồng thời ở tầng ứng dụng.', 'Bước 4'],
       ['Đã đặt hibernate.jdbc.batch_size=50 nhưng job lưu 500.000 entity vẫn chạy 500.000 câu INSERT. Vì sao?', 'Entity dùng GenerationType.IDENTITY: Hibernate tắt batching để lấy id sau mỗi INSERT (lab J12: 2.000 câu cho 2.000 entity). Chuyển sang SEQUENCE với allocationSize, hoặc dùng JDBC batch cho job này.', 'Bước 7']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c7) st = extra.c7;
    ['pool', 'callers', 'q', 'orders', 'customers'].forEach(k => root.querySelector('#c7' + k).addEventListener('input', e => { st[k] = +e.target.value; upd(root); save(); }));
    root.querySelectorAll('[data-to]').forEach(b => b.addEventListener('click', () => { st.timeout = +b.dataset.to; upd(root); save(); }));
    root.querySelectorAll('[data-fetch]').forEach(b => b.addEventListener('click', () => { st.fetch = b.dataset.fetch; upd(root); save(); }));
    upd(root);
  },
  state: () => ({c7: st}),
});
}
