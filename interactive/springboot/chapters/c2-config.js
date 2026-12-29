/* Chapter 2: auto-configuration and external configuration. Sources: springboot_core §2, §2.3, §2.4, §4.1, §4.2, §6.1, §6.3, §7;
   labs B6, B7 (r4). */
{
const {T, box, arrow, chip, g, fmt} = L;

const steps = [
 {t: 'Auto-configuration: classpath quyết định bean',
  p: 'Thêm <code>spring-boot-starter-data-jpa</code> và driver database, bạn có <code>DataSource</code>, <code>EntityManagerFactory</code>, transaction manager mà không viết dòng nào. Spring Boot có danh sách lớp <b>auto-configuration</b>; mỗi lớp mang điều kiện như "có lớp này trên classpath", "chưa có bean kiểu này", "property này bật". Điều kiện đúng thì lớp đó tạo bean. Lab B6: với 4 dependency, Spring Boot 4.2.1 xét 26 ứng viên.',
  trap: 'Thêm một dependency có thể bật cả một nhóm bean (và cấu hình bảo mật mặc định). Đó là lý do thêm spring-boot-starter-security làm mọi endpoint ra 401.',
  src: 'Boot Core §2',
  draw: c => {
    let out = T(14, 34, 'Từ classpath tới bean', {bold: true, size: 14});
    [['classpath: HikariCP, H2', 70], ['chưa có bean DataSource', 130], ['spring.datasource.* đọc được', 190]].forEach(([n, y], i) => { out += g(c.anim, chip(14, y, 260, n, {fill: 'var(--panel)', stroke: 'var(--ok)'}), i * 0.1); });
    out += g(c.anim, arrow(280, 150, 350, 150), 0.3) + g(c.anim, box(354, 110, 200, 80, {stroke: 'var(--acc)', sw: 3}) + T(454, 145, 'DataSource', {anchor: 'middle', bold: true}) + T(454, 168, 'AutoConfiguration', {anchor: 'middle', size: 12}), 0.35);
    return out + g(c.anim, arrow(558, 150, 610, 150) + T(616, 146, 'HikariDataSource', {size: 12, bold: true}), 0.5);
  }},
 {t: 'Bạn khai báo thì Spring Boot lùi lại',
  p: 'Điều kiện <code>@ConditionalOnMissingBean</code> làm auto-configuration nhường chỗ khi bạn tự khai báo bean cùng kiểu. Lab B6: để Spring Boot tự làm thì có <code>HikariDataSource</code> và 97 bean definition; tự khai báo <code>@Bean DataSource</code> thì cấu hình pool của Boot "not matched" và bean của bạn được dùng; loại hẳn <code>DataSourceAutoConfiguration</code> thì còn 64 bean definition.',
  trap: 'Tự khai báo DataSource là mất luôn cấu hình pool mà spring.datasource.hikari.* lẽ ra áp vào.',
  src: 'Boot Core §2.3',
  draw: c => {
    const rows = [['Để Boot tự làm', 'HikariDataSource', 97], ['Tự khai báo @Bean DataSource', 'bean của bạn', null], ['exclude DataSourceAutoConfiguration', 'không có', 64]];
    let out = T(14, 34, 'Lab B6: ba cách có DataSource', {bold: true, size: 14});
    rows.forEach(([a, b, n], i) => { out += g(c.anim, T(14, 84 + i * 56, a, {size: 13, bold: true}) + chip(340, 66 + i * 56, 170, b, {fill: 'var(--panel)', stroke: 'var(--ok)'}) + (n ? T(530, 84 + i * 56, n + ' bean definition', {size: 12, fill: 'var(--mute)'}) : ''), i * 0.12); });
    return out;
  }},
 {t: 'Hỏi Spring Boot vì sao',
  p: 'Chạy với <code>--debug</code> để in <b>condition evaluation report</b>: điều kiện nào đúng (positive matches), điều kiện nào sai (negative matches), mỗi dòng có lý do. Lab B6 ghi được đúng lý do "found beans of type javax.sql.DataSource" khi bạn tự khai báo. Đây là cách nhanh nhất để trả lời "sao tính năng này không chạy".',
  trap: 'Đừng đoán: một điều kiện sai (thiếu lớp, property khác giá trị, đã có bean) luôn hiện tên trong báo cáo.',
  src: 'Boot Core §2.4',
  draw: c => {
    let out = T(14, 34, 'Condition evaluation report (rút gọn)', {bold: true, size: 14});
    out += g(c.anim, box(14, 56, 690, 220, {fill: 'var(--soft)'}), 0.05);
    [['Positive matches:', 1], ['  DataSourceTransactionManagerAutoConfiguration matched', 0], ['Negative matches:', 1], ['  PooledDataSourceConfiguration: Did not match:', 0], ['    @ConditionalOnMissingBean found beans of type', 0], ['    javax.sql.DataSource: dataSource', 0]].forEach(([s, b], i) => { out += g(c.anim, T(28, 88 + i * 30, s, {size: 13, bold: !!b, fill: i >= 3 ? 'var(--acc)' : 'currentColor'}), 0.1 + i * 0.06); });
    return out;
  }},
 {t: 'Một property đặt ở nhiều nơi: ai thắng',
  p: 'Lab B7 đặt cùng một property ở từng lớp và xem giá trị nào được đọc. Từ thấp tới cao: default properties trong code, <code>application.properties</code> trong jar, file profile trong jar, file <code>application.properties</code> <b>cạnh nơi chạy</b>, biến môi trường, <code>-D</code>, rồi tham số <code>--</code>. Đáng nhớ nhất: file cạnh jar <b>thắng</b> file profile đóng gói trong jar.',
  trap: 'Một file application.properties quên trên server đè cấu hình prod trong jar mà không báo gì.',
  src: 'Boot Core §6.1',
  draw: c => {
    const s = ['--lab.source=cli', '-Dlab.source=sysprop', 'LAB_SOURCE=env', 'file:./application.properties', 'application-prod.properties (jar)', 'application.properties (jar)', 'setDefaultProperties(...)'];
    let out = T(14, 30, 'Lab B7: từ cao xuống thấp', {bold: true, size: 14});
    s.forEach((n, i) => { out += g(c.anim, box(14 + i * 14, 42 + i * 36, 470, 30, i === 3 ? {stroke: 'var(--acc)', sw: 3} : {}) + T(28 + i * 14, 62 + i * 36, n, {size: 12}), i * 0.06); });
    return out + g(c.anim, T(520, 170, 'file cạnh jar', {size: 13, bold: true, fill: 'var(--acc)'}) + T(520, 190, 'thắng profile trong jar', {size: 12}), 0.5);
  }},
 {t: 'Biến môi trường và đơn vị thời gian',
  p: 'Biến môi trường gán được cho property nhờ <b>relaxed binding</b>: lab B7 đặt <code>LAB_RETRY_MAXATTEMPTS=7</code> (đúng quy tắc trong tài liệu) và <code>LAB_RETRY_MAX_ATTEMPTS=9</code> (gạch ngang thành gạch dưới), Spring Boot 4.2.1 nhận cả hai. Kiểu <code>Duration</code> không ghi đơn vị thì hiểu là <b>mili giây</b>: <code>timeout=10</code> đọc ra <code>PT0.01S</code>.',
  trap: 'Viết timeout=30 với ý "30 giây" là 30 mili giây. Luôn ghi đơn vị (30s) hoặc dùng @DurationUnit.',
  src: 'Boot Core §6.3 · Boot Core §4.1',
  draw: c => {
    let out = T(14, 34, 'Lab B7', {bold: true, size: 14});
    [['LAB_RETRY_MAXATTEMPTS=7', '7'], ['LAB_RETRY_MAX_ATTEMPTS=9', '9'], ['timeout=10 (Duration)', 'PT0.01S = 10 ms'], ['timeout-seconds=10 + @DurationUnit(SECONDS)', 'PT10S']].forEach(([a, b], i) => { out += g(c.anim, T(14, 80 + i * 50, a, {size: 13}) + chip(420, 62 + i * 50, 180, b, {fill: i === 2 ? 'var(--accbg)' : 'var(--panel)', stroke: i === 2 ? 'var(--acc)' : 'var(--ok)'}), i * 0.1); });
    return out;
  }},
 {t: '@Value hay @ConfigurationProperties',
  p: '<code>@Value("${x.y}")</code> thiếu property thì ứng dụng không khởi động (lab B7: <code>PlaceholderResolutionException</code>). <code>@ConfigurationProperties</code> gom cả nhóm thành một kiểu: thiếu thì giữ mặc định, sai thì báo lỗi lúc khởi động nếu có <code>@Validated</code> (lab B7: <code>max-attempts=0</code> với <code>@Min(1)</code> cho <code>BindValidationException</code>). Nhóm property dùng ở nhiều nơi nên đi theo cách thứ hai.',
  trap: 'Lỗi cấu hình nên làm ứng dụng không khởi động, thay vì chạy với giá trị sai tới khi một request gặp nó.',
  src: 'Boot Core §4.2',
  draw: c => {
    let out = T(14, 34, 'Thiếu hoặc sai cấu hình: lỗi lúc nào?', {bold: true, size: 14});
    [['@Value thiếu property', 'không khởi động', 1], ['@ConfigurationProperties thiếu', 'giữ mặc định, im lặng', 0], ['@ConfigurationProperties + @Validated, sai', 'không khởi động', 1]].forEach(([a, b, good], i) => { out += g(c.anim, T(14, 84 + i * 56, a, {size: 13, bold: true}) + chip(400, 66 + i * 56, 220, b, {fill: good ? 'var(--panel)' : 'var(--accbg)', stroke: good ? 'var(--ok)' : 'var(--acc)'}), i * 0.12); });
    return out;
  }},
 {t: 'Lazy-init: khởi động nhanh hơn, lỗi đến muộn hơn',
  p: '<code>spring.main.lazy-initialization=true</code> chỉ tạo bean khi được dùng lần đầu. Lab B6: 300 bean <code>Widget</code>, eager tạo cả 300 lúc khởi động, lazy tạo 0 và chỉ 1 sau một lần <code>getBean</code>. Nhưng bean lỗi trong constructor: eager thì <b>không khởi động</b>, lazy thì <b>khởi động thành công</b> và lỗi chuyển sang lần dùng đầu tiên, tức request đầu của người dùng.',
  trap: 'Lazy-init toàn cục giấu lỗi cấu hình tới production. Dùng @Lazy có chọn lọc cho vài bean nặng ít dùng.',
  src: 'Boot Core §7',
  draw: c => {
    let out = T(14, 34, 'Lab B6: 300 bean', {bold: true, size: 14});
    [['Eager (mặc định)', 300, 'bean lỗi: không khởi động'], ['Lazy', 0, 'bean lỗi: lỗi ở lần dùng đầu']].forEach(([n, k, e], i) => {
      out += T(14, 84 + i * 90, n, {size: 13, bold: true}) + g(c.anim, `<rect x="180" y="${66 + i * 90}" width="${Math.max(4, k * 0.9)}" height="28" fill="${i ? 'var(--ok)' : 'var(--acc)'}"/>` + T(190 + Math.max(4, k * 0.9), 86 + i * 90, k + ' bean tạo lúc khởi động', {size: 12}), i * 0.2) + T(180, 120 + i * 90, e, {size: 12, fill: 'var(--mute)'});
    });
    return out;
  }},
];

/* Which value wins (Boot Core §6.1): order measured by lab B7, highest first. */
const LAYERS = [['cli', '--lab.source=cli'], ['sysprop', '-Dlab.source=sysprop'], ['env', 'biến môi trường LAB_SOURCE'], ['file', 'file:./application.properties cạnh nơi chạy'],
  ['profile', 'application-prod.properties trong jar (profile prod bật)'], ['jar', 'application.properties trong jar'], ['def', 'setDefaultProperties(...) trong code']];
let st = {cli: false, sysprop: false, env: false, file: true, profile: true, jar: true, def: true};
function upd(root){
  root.querySelectorAll('[data-layer]').forEach(b => b.setAttribute('aria-pressed', !!st[b.dataset.layer]));
  const win = LAYERS.find(([k]) => st[k]);
  root.querySelector('#c2out').innerHTML = win ? `<p class="status yes">Giá trị đọc được: ${win[1]}</p><p class="muted small">Theo thứ tự lab B7 đo được (r4). B7 đo từng lớp chồng thêm, và riêng ca "file cạnh nơi chạy cùng profile prod trong jar".</p>`
    : '<p class="status no">Không lớp nào có property: @Value lỗi lúc khởi động, @ConfigurationProperties giữ mặc định</p>';
}

CH.push({
  id: 'config', short: 'Auto-config và cấu hình', vb: '0 0 720 300', title: 'Auto-configuration và cấu hình nằm ngoài mã',
  hook: 'điều kiện, lùi lại, condition report, thứ tự lớp cấu hình, relaxed binding, Duration, lazy-init',
  lede: 'Spring Boot đoán bean bạn cần từ classpath và đọc cấu hình từ bảy nơi theo một thứ tự cố định. Phần lớn bất ngờ khi deploy (cấu hình không ăn, bean không như mong đợi, timeout ngắn bất thường) giải thích được bằng hai cơ chế này.',
  steps,
  need: [{src: 'Chương 1', t: 'container tạo bean và cách chọn bean khi có nhiều ứng viên'}],
  goals: ['Giải thích vì sao một bean của Spring Boot có hoặc không có, bằng condition report', 'Biết property ở lớp nào thắng, và tránh file cấu hình quên trên server', 'Viết cấu hình thời gian và nhóm property không gây bất ngờ'],
  next: 'Ứng dụng đã khởi động. Giờ một request HTTP tới: nó đi qua thread của Tomcat, chuỗi filter của Spring Security, validation, rồi tới controller. Mỗi chặng có một mặc định đáng biết.',
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: property đặt ở những đâu?</h2>
    <p>Bấm để bật hoặc tắt từng nơi có <code>lab.source</code>.</p>
    <div class="row" style="flex-wrap:wrap">${LAYERS.map(([k, n]) => `<button data-layer="${k}">${n}</button>`).join('')}</div>
    <div class="card" id="c2out" style="margin-top:12px"></div>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Bạn tự khai báo @Bean DataSource, và spring.datasource.hikari.maximum-pool-size=30 không còn tác dụng. Vì sao?', 'Cấu hình pool của Boot có @ConditionalOnMissingBean: thấy bean DataSource của bạn thì lùi lại, nên các property hikari không được áp (lab B6: "not matched"). Bỏ bean tự khai báo, hoặc tự áp cấu hình.', 'Bước 2'],
       ['Trên server, ứng dụng dùng URL database của môi trường test dù đã bật profile prod. Gợi ý?', 'Một file application.properties nằm cạnh nơi chạy thắng file profile trong jar (lab B7). Xóa file đó, hoặc đưa cấu hình prod ra biến môi trường.', 'Bước 4'],
       ['Lớp @ConfigurationProperties có field Duration timeout; cấu hình app.payment.timeout=30. Lời gọi thanh toán thất bại gần như ngay lập tức. Vì sao?', 'Duration không ghi đơn vị được hiểu là mili giây: 30 ms (lab B7: timeout=10 đọc ra PT0.01S). Viết 30s, hoặc đặt @DurationUnit(ChronoUnit.SECONDS) lên field.', 'Bước 5']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c2) st = extra.c2;
    root.querySelectorAll('[data-layer]').forEach(b => b.addEventListener('click', () => { st[b.dataset.layer] = !st[b.dataset.layer]; upd(root); save(); }));
    upd(root);
  },
  state: () => ({c2: st}),
});
}
