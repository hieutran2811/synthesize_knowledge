/* Chapter 7: testing Spring Boot. Sources: springboot_testing §1, §3, §4, §5, §6, §7, §8; lab B17 (r6), lab B14 (r6). */
{
const {T, box, arrow, chip, g, fmt} = L;

const steps = [
 {t: 'Bốn tầng test, bốn mức giá',
  p: 'Unit test gọi <code>new</code>, không có Spring. Slice (<code>@WebMvcTest</code>, <code>@DataJpaTest</code>) dựng một tầng. <code>@SpringBootTest</code> dựng cả ứng dụng: lab B17, 234 bean, 1,99 giây cho context đầu tiên. Testcontainers thêm database thật trong Docker: lớp test SQL Server mất 5,3 giây, phần lớn là khởi động container.',
  trap: 'Dồn mọi thứ vào @SpringBootTest thì bộ test chậm; chỉ có unit test thì không ai kiểm cấu hình và SQL.',
  src: 'Testing §1',
  draw: c => {
    const rows = [['Unit test', 'không có Spring', 'không đáng kể'], ['Slice', 'một tầng, 127 bean (@WebMvcTest)', 'vài trăm ms'], ['@SpringBootTest', 'cả ứng dụng, 234 bean', '1,99 s'], ['Testcontainers', 'SQL Server thật trong Docker', '5,3 s']];
    let out = T(14, 34, 'Lab B17: giá của mỗi tầng', {bold: true, size: 14});
    rows.forEach(([a, b, d], i) => { out += g(c.anim, box(14 + i * 20, 52 + i * 56, 640 - i * 40, 44, i === 2 ? {stroke: 'var(--acc)', sw: 3} : {}) + T(28 + i * 20, 80 + i * 56, a, {size: 13, bold: true}) + T(200 + i * 10, 80 + i * 56, b, {size: 12}) + T(560, 80 + i * 56, d, {size: 12, bold: true}), i * 0.1); });
    return out;
  }},
 {t: 'Context cache: cùng cấu hình thì dùng lại',
  p: 'Spring giữ context đã dựng trong một cache suốt lần chạy Maven, khóa theo cấu hình: lớp cấu hình, property, profile, bean bị mock. Lab B17, 6 lớp chạy theo thứ tự: A2 giống A1 nên <b>dùng lại</b> (0,008 s); A3 có một <code>@MockitoBean</code>, A4 thêm một property: mỗi lớp một context mới; A5 dùng lại context của A1 rồi <code>@DirtiesContext</code> đóng nó; A6 phải dựng lại. Cả bộ 15 lớp dựng 6 context.',
  trap: 'Mỗi tổ hợp @MockitoBean khác nhau là một lần dựng context. Gom mock vào vài lớp cơ sở dùng chung.',
  src: 'Testing §3',
  draw: c => {
    const rows = [['A1', 'mới #1', 1], ['A2', 'dùng lại #1', 0], ['A3 +@MockitoBean', 'mới #2', 1], ['A4 +property', 'mới #3', 1], ['A5 @DirtiesContext', 'dùng #1, rồi đóng', 0], ['A6', 'mới #4', 1]];
    let out = T(14, 30, 'Lab B17: context mỗi lớp nhận', {bold: true, size: 14});
    rows.forEach(([a, b, nw], i) => { out += g(c.anim, T(14, 70 + i * 38, a, {size: 13, bold: true}) + chip(260, 52 + i * 38, 220, b, {fill: nw ? 'var(--accbg)' : 'var(--panel)', stroke: nw ? 'var(--acc)' : 'var(--ok)'}), i * 0.08); });
    return out;
  }},
 {t: 'Slice chỉ dựng một tầng, phần còn lại phải mock',
  p: '<code>@WebMvcTest(CustomerController.class)</code> dựng controller, converter, filter, cấu hình MVC; không có service, repository hay <code>DataSource</code>. Lab B17: không mock phụ thuộc của controller thì context <b>không dựng được</b> (<code>NoSuchBeanDefinitionException: CustomerService</code>); có <code>@MockitoBean</code> thì context chỉ <b>127</b> bean so với 234 của context đầy đủ.',
  trap: 'Lớp lồng bên trong lớp @SpringBootApplication được xử lý như cấu hình con và lọt vào mọi slice. Giữ lớp chính trống.',
  src: 'Testing §4',
  draw: c => {
    let out = T(14, 34, 'Lab B17: @WebMvcTest', {bold: true, size: 14});
    [['Không mock CustomerService', 'NoSuchBeanDefinitionException', 0], ['@MockitoBean CustomerService', '{"count":42}, 127 bean, không DataSource', 1]].forEach(([a, b, ok], i) => { out += g(c.anim, T(14, 90 + i * 90, a, {size: 13, bold: true}) + chip(290, 72 + i * 90, 380, b, {fill: ok ? 'var(--panel)' : 'var(--accbg)', stroke: ok ? 'var(--ok)' : 'var(--acc)'}), i * 0.2); });
    return out;
  }},
 {t: '@DataJpaTest: database bị thay, transaction che lỗi lazy',
  p: 'Hai mặc định của <code>@DataJpaTest</code> làm test khác production. Database cấu hình sẵn bị thay bằng database nhúng (lab B17: URL không còn là <code>appdb</code>). Và mỗi test chạy trong transaction nên quan hệ lazy đọc được: lab B17 đọc 2 cuốn sách trong <code>@DataJpaTest</code>, còn cùng việc đó qua service không có transaction thì <code>LazyInitializationException</code>.',
  trap: 'Test repository bằng @DataJpaTest là đúng; muốn test service đúng như production, gọi nó từ test không có @Transactional.',
  src: 'Testing §5',
  draw: c => {
    let out = T(14, 34, 'Lab B17: đọc author.getBooks() (lazy)', {bold: true, size: 14});
    [['Trong @DataJpaTest (có transaction của test)', '2 cuốn', 1], ['Qua service không @Transactional', 'LazyInitializationException', 0]].forEach(([a, b, ok], i) => { out += g(c.anim, T(14, 90 + i * 90, a, {size: 13, bold: true}) + chip(390, 72 + i * 90, 260, b, {fill: ok ? 'var(--panel)' : 'var(--accbg)', stroke: ok ? 'var(--ok)' : 'var(--acc)'}), i * 0.2); });
    return out;
  }},
 {t: '@Transactional trong test: MockMvc rollback, cổng thật thì không',
  p: 'Lab B17: hai lớp test cùng có <code>@Transactional</code>, cùng gửi <code>POST /customers</code>. Qua <code>MockMvc</code>: test kế tiếp thấy <b>0</b> dòng, vì controller chạy trên chính thread của test, trong transaction của test. Qua <code>RANDOM_PORT</code> (Tomcat thật): test kế tiếp thấy <b>1</b> dòng, vì Tomcat xử lý trên thread riêng, với transaction riêng đã commit.',
  trap: 'Dữ liệu ở lại làm test sau thấy dữ liệu của test trước: kết quả phụ thuộc thứ tự chạy. Test dùng cổng thật phải tự dọn dữ liệu.',
  src: 'Testing §6',
  draw: c => {
    let out = T(14, 34, 'Lab B17: số dòng ở test kế tiếp', {bold: true, size: 14});
    [['@Transactional + MockMvc', '0: rollback', 1], ['@Transactional + RANDOM_PORT', '1: dữ liệu ở lại', 0]].forEach(([a, b, ok], i) => { out += g(c.anim, T(14, 90 + i * 90, a, {size: 13, bold: true}) + chip(360, 72 + i * 90, 200, b, {fill: ok ? 'var(--panel)' : 'var(--accbg)', stroke: ok ? 'var(--ok)' : 'var(--acc)'}), i * 0.2); });
    return out;
  }},
 {t: 'H2 không phải SQL Server',
  p: 'Lab B17 lưu khách hàng <code>alice</code> rồi gọi <b>cùng</b> method <code>findByName</code> trên hai database. SQL Server 2022 (qua Testcontainers; collation mặc định khi cài với locale tiếng Anh không phân biệt hoa thường, theo tài liệu Microsoft, lab không in collation ra) tìm thấy cả <code>"ALICE"</code> lẫn <code>"alice "</code> (thừa khoảng trắng cuối); H2 không thấy cái nào. Kiểm tra trùng tên chạy đúng trên H2 có thể sai trên SQL Server.',
  trap: 'Test repository và migration nên chạy trên đúng loại database của production. Testcontainers cần Docker; chạy trong container trên Docker Desktop phải đặt TESTCONTAINERS_HOST_OVERRIDE.',
  src: 'Testing §7',
  draw: c => {
    let out = T(14, 34, 'Lab B17: findByName sau khi lưu "alice"', {bold: true, size: 14});
    ['', 'findByName("ALICE")', 'findByName("alice ")'].forEach((h, i) => { out += T(14 + i * 230, 76, h, {size: 13, bold: true}); });
    [['H2', '0', '0'], ['SQL Server 2022', '1', '1']].forEach((r, j) => r.forEach((v, i) => { out += g(c.anim, i === 0 ? T(14, 126 + j * 56, v, {size: 13, bold: true}) : chip(14 + i * 230, 108 + j * 56, 100, v + ' kết quả', {fill: j ? 'var(--accbg)' : 'var(--panel)', stroke: j ? 'var(--acc)' : 'var(--ok)'}), j * 0.2); }));
    return out;
  }},
 {t: 'Broker trong test: Kafka nhúng tự nối với Spring Boot',
  p: '<code>@EmbeddedKafka</code> chạy một broker Kafka trong JVM của test. Lab B14 dùng đúng broker này (<code>EmbeddedKafkaKraftBroker</code>) và đo được rằng nó tự ghi địa chỉ vào thuộc tính hệ thống <code>spring.kafka.bootstrap-servers</code>, nên Spring Boot tự kết nối tới nó. Kết quả bất đồng bộ (listener, job) thì chờ bằng Awaitility có thời hạn, không bằng <code>Thread.sleep</code> cố định.',
  trap: 'Thuộc tính hệ thống đó đè lên spring.kafka.bootstrap-servers đặt trong application.properties; lab B14 phải truyền tham số dòng lệnh mới đổi được.',
  src: 'Testing §8',
  draw: c => {
    let out = T(14, 34, 'Lab B14: broker nhúng', {bold: true, size: 14});
    out += g(c.anim, box(14, 80, 220, 70) + T(124, 112, 'EmbeddedKafkaKraftBroker', {anchor: 'middle', size: 12, bold: true}) + T(124, 132, 'trong JVM của test', {anchor: 'middle', size: 11, fill: 'var(--mute)'}), 0);
    out += g(c.anim, arrow(238, 115, 330, 115) + chip(336, 100, 300, 'System property spring.kafka.bootstrap-servers'), 0.2);
    return out + g(c.anim, T(336, 170, 'Spring Boot đọc được, tự kết nối', {size: 13, bold: true, fill: 'var(--ok)'}), 0.4);
  }},
];

/* Context cache (Testing §3): six test classes in order; each is "base", "mock" (+@MockitoBean), "prop" (+property) or "dirty"
   (base config, @DirtiesContext closes it after the class). The default sequence is lab B17's A1-A6. */
const KINDS = [['base', '@SpringBootTest'], ['mock', '+ cùng một @MockitoBean'], ['prop', '+ cùng một property'], ['dirty', '@DirtiesContext']];
let st = {seq: ['base', 'base', 'mock', 'prop', 'dirty', 'base']};
function count(seq){
  const cache = new Set(); let starts = 0; const log = [];
  seq.forEach(k => {
    const key = k === 'dirty' ? 'base' : k;
    if (cache.has(key)) log.push('dùng lại'); else { cache.add(key); starts++; log.push('dựng mới'); }
    if (k === 'dirty') cache.delete('base');
  });
  return {starts, log};
}
function upd(root){
  root.querySelectorAll('[data-slot]').forEach(b => { const k = st.seq[+b.dataset.slot]; b.textContent = 'Lớp ' + (+b.dataset.slot + 1) + ': ' + KINDS.find(x => x[0] === k)[1]; });
  const r = count(st.seq), lab = st.seq.join() === 'base,base,mock,prop,dirty,base';
  root.querySelector('#c7out').innerHTML = `<p class="status ${r.starts <= 2 ? 'yes' : 'mid'}">${r.starts} lần dựng context</p><p>${r.log.map((x, i) => 'Lớp ' + (i + 1) + ': ' + x).join(' · ')}</p>` +
    `<p class="muted small">${lab ? 'Đúng chuỗi A1–A6 của lab B17: 4 context.' : 'Mô hình cache theo khóa cấu hình; lab B17 đo chuỗi A1–A6.'} Mô hình coi mọi lớp "+ @MockitoBean" là cùng một bộ mock (và mọi lớp "+ property" cùng một property); hai bộ mock khác nhau là hai context khác nhau.</p>`;
}

CH.push({
  id: 'testing', short: 'Testing', vb: '0 0 720 300', title: 'Test Spring Boot: nhanh, và không che lỗi',
  hook: 'context cache, @MockitoBean, slice, @DataJpaTest, transaction của test, RANDOM_PORT, H2 và SQL Server, Kafka nhúng',
  lede: 'Bộ test chậm thường vì dựng quá nhiều context; bộ test xanh mà production lỗi thường vì test chạy khác production ở thread, transaction hoặc database. Chương này đo cả hai bằng 15 lớp test chạy thật với Maven.',
  steps,
  need: [{src: 'Chương 4', t: 'transaction gắn vào thread, và lazy loading'},
    {t: 'JUnit và Mockito cơ bản: viết một test, tạo mock. Docker: chạy một chương trình trong container cô lập; Testcontainers dùng Docker để khởi động database thật cho test.'}],
  goals: ['Đoán một bộ test dựng bao nhiêu context, và giảm số đó', 'Chỉ ra ba cách test Spring Boot xanh mà vẫn che lỗi production', 'Chọn đúng tầng test cho từng loại rủi ro'],
  next: 'Test xanh, ứng dụng lên production. Ở đó, Kubernetes hỏi ứng dụng còn sống không, Prometheus hỏi nó đang làm gì, và mỗi lần deploy là một lần tắt ứng dụng giữa chừng.',
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: bộ test của bạn dựng bao nhiêu context?</h2>
    <p>Bấm vào từng lớp để đổi cấu hình của nó. Các lớp chạy theo thứ tự từ trái sang phải.</p>
    <div class="row" style="flex-wrap:wrap">${[0, 1, 2, 3, 4, 5].map(i => `<button data-slot="${i}"></button>`).join('')}</div>
    <div class="card" id="c7out" style="margin-top:12px"></div>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Bộ test chậm dần mỗi khi thêm lớp test mới, dù mỗi test chỉ chạy vài mili giây. Nghi gì?', 'Mỗi lớp có một tổ hợp @MockitoBean hay property riêng, nên cache phải dựng context mới (lab B17: một @MockitoBean là một context mới). Gom cấu hình vào vài lớp cơ sở.', 'Bước 2'],
       ['Test service với @DataJpaTest xanh, nhưng production báo LazyInitializationException. Vì sao?', 'Test chạy trong transaction nên persistence context còn mở khi đọc quan hệ lazy; service ở production không có transaction (lab B17). Gọi service từ test không có @Transactional.', 'Bước 4'],
       ['Test chạy riêng thì xanh, chạy cả bộ thì đỏ, lỗi là thấy dữ liệu lạ. Các test đều có @Transactional và gọi qua RANDOM_PORT. Vì sao?', 'Request qua cổng thật chạy trên thread của Tomcat với transaction riêng đã commit, nên rollback của test không xóa được (lab B17: 1 dòng ở test kế tiếp). Tự dọn dữ liệu, hoặc dùng MockMvc.', 'Bước 5']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c7) st = extra.c7;
    root.querySelectorAll('[data-slot]').forEach(b => b.addEventListener('click', () => {
      const i = +b.dataset.slot, cur = KINDS.findIndex(x => x[0] === st.seq[i]);
      st.seq[i] = KINDS[(cur + 1) % KINDS.length][0]; upd(root); save();
    }));
    upd(root);
  },
  state: () => ({c7: st}),
});
}
