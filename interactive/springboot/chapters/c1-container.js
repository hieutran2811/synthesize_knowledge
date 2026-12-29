/* Chapter 1: container, proxies, choosing a bean. Sources: spring_core §1, §3, §5, §6; spring_aop §2, §3, §4;
   labs B1, B2, B3, B5 (r4), B8 (r4, r9, r10). */
{
const {T, box, arrow, chip, g} = L;

const steps = [
 {t: 'Container: bạn khai báo, Spring tạo và nối',
  p: 'Bạn không gọi <code>new OrderService(new PaymentClient(...))</code>. Bạn khai báo các lớp (<code>@Component</code>, <code>@Bean</code>), và <b>container</b> đọc khai báo, tạo object theo đúng thứ tự phụ thuộc, tiêm chúng vào nhau, rồi quản lý vòng đời tới khi ứng dụng tắt. Object do container quản lý gọi là <b>bean</b>.',
  trap: 'Bean không phải singleton của JVM: mỗi container một bản. Test dựng nhiều context thì có nhiều bản.',
  src: 'Spring Core §1',
  draw: c => {
    let out = T(14, 34, 'Bạn khai báo, container làm phần còn lại', {bold: true, size: 14});
    [['@Component OrderService', 70], ['@Component PaymentClient', 130], ['@Bean DataSource', 190]].forEach(([n, y], i) => { out += g(c.anim, box(14, y, 230, 42) + T(28, y + 26, n, {size: 13}), i * 0.1); });
    out += g(c.anim, arrow(250, 150, 330, 150), 0.3) + g(c.anim, box(334, 90, 160, 120, {stroke: 'var(--acc)', sw: 3}) + T(414, 140, 'Container', {anchor: 'middle', bold: true}) + T(414, 164, 'tạo · tiêm · quản lý', {anchor: 'middle', size: 12}), 0.35);
    return out + g(c.anim, arrow(500, 150, 560, 150) + T(566, 145, 'bean sẵn sàng', {size: 13, bold: true}) + T(566, 168, 'dùng chung', {size: 12, fill: 'var(--mute)'}), 0.5);
  }},
 {t: 'Một bean đi qua 11 bước theo đúng thứ tự',
  p: 'Lab B1 cài mọi callback vào một bean và ghi lại thứ tự: constructor, tiêm qua setter, các interface <code>Aware</code>, rồi <code>BeanPostProcessor</code> (BPP) "trước", <code>@PostConstruct</code>, <code>afterPropertiesSet</code>, <code>initMethod</code>, cuối cùng BPP "sau". Proxy của AOP được tạo ở bước "sau": BPP chạy trước bộ tạo proxy thấy bean thật, BPP chạy sau thấy proxy.',
  trap: 'BPP tự viết, kể cả không khai báo thứ tự, chạy trước @PostConstruct (lab B1: vị trí 6 so với 7), vì các post-processor nội bộ bị đăng ký lại ở cuối chuỗi.',
  src: 'Spring Core §3',
  draw: c => {
    const s = ['constructor', '@Autowired setter', 'setBeanName…', 'setApplicationContext', 'priorityBpp.before', 'plainBpp.before', '@PostConstruct', 'afterPropertiesSet', 'initMethod', 'priorityBpp.after: bean thật', 'plainBpp.after: proxy'];
    let out = T(14, 30, 'Lab B1: thứ tự đo được', {bold: true, size: 14});
    s.forEach((n, i) => { const col = i < 6 ? 0 : 1, row = i < 6 ? i : i - 6; out += g(c.anim, box(14 + col * 350, 44 + row * 42, 330, 34, i === 5 || i === 6 ? {stroke: 'var(--acc)', sw: 3} : {}) + T(26 + col * 350, 66 + row * 42, (i + 1) + '. ' + n, {size: 12}), i * 0.05); });
    return out;
  }},
 {t: 'Proxy: một object đứng trước bean thật',
  p: '<code>@Transactional</code>, <code>@Async</code>, <code>@Cacheable</code>, <code>@PreAuthorize</code> đều hoạt động nhờ <b>proxy</b>: bean khác nhận được proxy, proxy chạy phần thêm (mở transaction...) rồi gọi bean thật. Spring Boot mặc định dùng proxy <b>CGLIB</b>, một lớp con sinh lúc chạy (lab B2: <code>PaymentService$$SpringCGLIB$$0</code>). Đặt <code>spring.aop.proxy-target-class=false</code> thì bean có interface dùng proxy JDK, và <code>getBean(PaymentService.class)</code> ném <code>NoSuchBeanDefinitionException</code>.',
  trap: 'Proxy là lý do mọi annotation kể trên chỉ có tác dụng khi lời gọi đi qua proxy.',
  src: 'Spring AOP §2',
  draw: c => {
    let out = T(14, 34, 'Bean khác gọi vào proxy, proxy gọi bean thật', {bold: true, size: 14});
    out += box(14, 100, 160, 70) + T(94, 140, 'OrderController', {anchor: 'middle', size: 13});
    out += g(c.anim, arrow(178, 135, 248, 135) + box(252, 90, 190, 90, {stroke: 'var(--acc)', sw: 3}) + T(347, 124, 'Proxy (CGLIB)', {anchor: 'middle', bold: true}) + T(347, 148, 'mở transaction', {anchor: 'middle', size: 12}), 0.15);
    return out + g(c.anim, arrow(446, 135, 516, 135) + box(520, 100, 180, 70) + T(610, 132, 'OrderService', {anchor: 'middle', size: 13}) + T(610, 152, '(object thật)', {anchor: 'middle', size: 11, fill: 'var(--mute)'}), 0.3);
  }},
 {t: 'Cái gì thực sự được bọc',
  p: 'Lab B2 gọi các method <code>@Transactional</code> khác nhau từ một bean khác. <code>public</code>, <code>protected</code> và package-private đều có transaction (Spring 6 trở lên, với CGLIB). Method <code>public final</code> thì <b>không</b>, và field của bean đọc ra <code>null</code> vì method chạy trên chính proxy. Lớp <code>final</code> làm ứng dụng không khởi động được.',
  trap: 'Một method final "chạy được nhưng field null" là dấu hiệu của proxy, không phải lỗi tiêm phụ thuộc.',
  src: 'Spring AOP §3',
  draw: c => {
    const rows = [['public', 'có transaction', 1], ['protected / package-private', 'có transaction', 1], ['public final', 'không, field null', 0], ['class final', 'không khởi động', 0]];
    let out = T(14, 34, 'Lab B2: method @Transactional gọi từ bean khác', {bold: true, size: 14});
    rows.forEach(([m, r, ok], i) => { out += g(c.anim, T(14, 80 + i * 48, m, {size: 13}) + chip(330, 62 + i * 48, 200, r, {fill: ok ? 'var(--panel)' : 'var(--accbg)', stroke: ok ? 'var(--ok)' : 'var(--acc)'}), i * 0.1); });
    return out;
  }},
 {t: 'Self-invocation: gọi qua this là bỏ qua proxy',
  p: 'Bên trong bean, <code>this</code> là object thật, không phải proxy. Lab B3: method <code>@Transactional</code> gọi <code>this.inner()</code> có <code>REQUIRES_NEW</code>, nhưng <code>inner</code> <b>vẫn chạy trong transaction cũ</b>. Method không có annotation gọi <code>this.txOnly()</code> có <code>@Transactional</code> thì <b>không có transaction nào</b>. Chuyển <code>inner</code> sang bean khác, hoặc gọi qua chính proxy, thì đúng.',
  trap: 'Đây là lỗi hay gặp nhất với @Transactional, @Async, @Cacheable và @PreAuthorize. Code trông đúng, annotation đặt đúng, chỉ có đường gọi là sai.',
  src: 'Spring AOP §4',
  draw: c => {
    let out = T(14, 34, 'Lab B3: hai đường gọi tới inner() (REQUIRES_NEW)', {bold: true, size: 14});
    out += box(14, 70, 180, 60, {stroke: 'var(--acc)', sw: 3}) + T(104, 105, 'Proxy', {anchor: 'middle', bold: true});
    out += box(260, 70, 200, 170) + T(360, 96, 'OrderService (thật)', {anchor: 'middle', size: 13, bold: true}) + T(280, 130, 'outer()', {size: 13}) + T(280, 200, 'inner()', {size: 13});
    out += g(c.anim, arrow(198, 100, 276, 125), 0.1) + g(c.anim, arrow(300, 140, 300, 186, {c: 'var(--mute)'}) + T(312, 168, 'this.inner(): transaction cũ', {size: 12, fill: 'var(--acc)', bold: true}), 0.3);
    return out + g(c.anim, box(520, 160, 180, 60) + T(610, 186, 'Bean khác', {anchor: 'middle', size: 13}) + T(610, 206, 'inner(): transaction mới', {anchor: 'middle', size: 11, fill: 'var(--ok)'}), 0.5);
  }},
 {t: 'Hai bean cùng kiểu: Spring chọn cái nào',
  p: 'Có hai bean <code>Notifier</code>, Spring 7.1 xét lần lượt: bean <code>@Primary</code>; nếu không có thì ứng viên <b>duy nhất</b> không gắn <code>@Fallback</code>; rồi bean có <b>tên trùng tên tham số</b>; rồi <code>@Priority</code> nhỏ hơn. Không chọn được thì <code>NoUniqueBeanDefinitionException</code>. Lab B8: tham số <code>smsNotifier</code> nhận bean <code>smsNotifier</code> dù bean kia có <code>@Priority</code> cao hơn.',
  trap: 'Tên tham số chỉ có trong bytecode khi biên dịch với -parameters (Maven qua spring-boot-starter-parent bật sẵn). Biên dịch thiếu cờ thì lab B8 ra NoUniqueBeanDefinitionException, hoặc bean @Priority. Trước Spring 6.2, @Priority đứng trước tên.',
  src: 'Spring Core §5',
  draw: c => {
    const s = ['@Primary?', 'Duy nhất một bean không @Fallback?', 'Tên bean = tên tham số?', '@Priority nhỏ nhất?', 'NoUniqueBeanDefinitionException'];
    let out = T(14, 30, 'Thứ tự của Spring 7.1.1 (DefaultListableBeanFactory)', {bold: true, size: 14});
    s.forEach((n, i) => { out += g(c.anim, box(14, 44 + i * 48, 420, 38, i === 4 ? {stroke: 'var(--acc)', sw: 2, dash: true} : i === 2 ? {stroke: 'var(--acc)', sw: 3} : {}) + T(28, 68 + i * 48, (i < 4 ? (i + 1) + '. ' : '') + n, {size: 13}) + (i < 4 ? T(450, 68 + i * 48, 'có → chọn', {size: 12, fill: 'var(--ok)'}) : ''), i * 0.1); });
    return out;
  }},
 {t: 'Prototype tiêm vào singleton chỉ tạo một lần',
  p: 'Bean <code>prototype</code> tạo mới mỗi lần được xin. Nhưng tiêm vào một singleton thì chỉ được xin <b>một lần</b>, lúc tạo singleton (lab B5). Muốn bản mới mỗi lần, gọi <code>ObjectProvider.getObject()</code>. Scoped proxy cho prototype còn tệ hơn: mỗi lời gọi method tạo một object mới, nên <code>add()</code> rồi <code>size()</code> ra 0 (lab B5).',
  trap: 'Spring không hủy bean prototype khi đóng context; tài nguyên trong đó phải tự dọn.',
  src: 'Spring Core §6',
  draw: c => {
    let out = T(14, 34, 'Lab B5: Cart (prototype) trong Shop (singleton)', {bold: true, size: 14});
    [['Tiêm thẳng', '1 Cart cho mọi lần dùng', 0], ['ObjectProvider.getObject()', 'Cart mới mỗi lần', 1], ['Scoped proxy', 'add() rồi size() = 0', 0]].forEach(([a, b, ok], i) => { out += g(c.anim, T(14, 84 + i * 56, a, {size: 13, bold: true}) + chip(300, 66 + i * 56, 240, b, {fill: ok ? 'var(--panel)' : 'var(--accbg)', stroke: ok ? 'var(--ok)' : 'var(--acc)'}), i * 0.12); });
    return out;
  }},
];

/* Candidate choice for two beans emailNotifier and smsNotifier (Spring Core §5, Spring 7.1.1). Lab B8 cases are marked. */
let st = {primary: 'none', fallback: 'none', name: 'none', params: 'true', priority: 'none'};
function choose(s){
  if (s.primary !== 'none') return s.primary;
  const nonFallback = ['email', 'sms'].filter(b => b !== s.fallback);
  if (nonFallback.length === 1) return nonFallback[0];
  if (s.name === 'sms' && s.params === 'true') return 'sms';
  if (s.priority === 'email1') return 'email';
  return null;
}
function measured(s){
  const key = [s.primary, s.fallback, s.name, s.params, s.priority].join('/');
  const B8 = {'none/none/none/true/none': 'by_type_only', 'none/none/none/false/none': 'by_type_only (javac)', 'none/none/sms/true/none': 'by_parameter_name',
    'none/none/sms/false/none': 'by_parameter_name (javac)', 'none/none/sms/true/email1': 'priority_vs_parameter_name (r9)', 'none/none/sms/false/email1': 'priority_vs_parameter_name, javac (r9)',
    'none/none/none/true/email1': 'priority_only (r9)', 'none/email/none/true/none': 'fallback (r9)', 'none/sms/sms/true/none': 'fallback_vs_parameter_name (r10)', 'none/sms/sms/false/none': 'fallback_vs_parameter_name, javac (r10)'};
  return B8[key];
}
function upd(root){
  ['primary', 'fallback', 'name', 'params', 'priority'].forEach(k => root.querySelectorAll(`[data-${k}]`).forEach(b => b.setAttribute('aria-pressed', b.dataset[k] === st[k])));
  const r = choose(st), m = measured(st);
  root.querySelector('#c1out').innerHTML = (r ? `<p class="status yes">Tiêm ${r}Notifier</p>` : '<p class="status no">NoUniqueBean<wbr>Definition<wbr>Exception</p>') +
    `<p class="muted small">${m ? 'Đúng một ca của lab B8: ' + m + '.' : 'Chưa chạy đúng ca này trong lab; kết quả theo thứ tự xét của DefaultListableBeanFactory ở tag 7.1.1.'}</p>`;
}

CH.push({
  id: 'container', short: 'Container và proxy', vb: '0 0 720 300', title: 'Container, proxy và cách Spring chọn bean',
  hook: 'vòng đời bean, BeanPostProcessor, CGLIB, self-invocation, @Primary, @Fallback, @Priority, prototype',
  lede: 'Hầu hết "Spring làm điều kỳ lạ" đến từ ba cơ chế: thứ tự vòng đời của bean, proxy đứng trước bean thật, và cách chọn một trong nhiều bean cùng kiểu. Chương này đi qua cả ba với số đo từ lab.',
  steps,
  need: [{t: 'Java: interface, lớp con, annotation; không cần biết Spring trước'}],
  goals: ['Kể đúng thứ tự callback của một bean và chỗ proxy được tạo', 'Chỉ ra method @Transactional nào không có transaction dù annotation đặt đúng', 'Đoán Spring tiêm bean nào khi có nhiều ứng viên'],
  next: 'Container biết tạo bean nào nhờ khai báo của bạn, và nhờ auto-configuration của Spring Boot: hàng trăm bean được tạo theo những gì có trên classpath và trong cấu hình. Chương sau mở chiếc hộp đó.',
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: Spring tiêm bean nào?</h2>
    <p>Hai bean <code>emailNotifier</code> và <code>smsNotifier</code>, một điểm tiêm kiểu <code>Notifier</code>.</p>
    <div class="row"><span>@Primary:</span><button data-primary="none">không có</button><button data-primary="email">trên emailNotifier</button></div>
    <div class="row" style="margin-top:8px"><span>@Fallback:</span><button data-fallback="none">không có</button><button data-fallback="email">trên emailNotifier</button><button data-fallback="sms">trên smsNotifier</button></div>
    <div class="row" style="margin-top:8px"><span>Tên tham số:</span><button data-name="none">notifier</button><button data-name="sms">smsNotifier</button></div>
    <div class="row" style="margin-top:8px"><span>Biên dịch:</span><button data-params="true">có -parameters (Maven)</button><button data-params="false">javac không có -parameters</button></div>
    <div class="row" style="margin-top:8px"><span>@Priority:</span><button data-priority="none">không có</button><button data-priority="email1">email 1, sms 5</button></div>
    <div class="card" id="c1out" style="margin-top:12px"></div>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Method @Transactional public final của một bean chạy được nhưng mọi field đọc ra null. Vì sao?', 'CGLIB không override được method final, nên lời gọi chạy thẳng trên object proxy, vốn không được tiêm field nào (lab B2). Bỏ final, hoặc tách sang bean khác.', 'Bước 4'],
       ['Method A (không có annotation) gọi this.save() có @Transactional. Dữ liệu ghi được nhưng một lỗi giữa chừng không rollback. Vì sao?', 'Gọi qua this bỏ qua proxy, nên không có transaction nào (lab B3). Đặt @Transactional ở method được gọi từ bên ngoài, hoặc chuyển save() sang bean khác.', 'Bước 5'],
       ['Sau khi nâng từ Boot 3.3 lên 3.4, một service nhận bean khác dù bean kia có @Priority cao hơn. Có thể vì đâu?', 'Từ Spring 6.2 (Boot 3.4), tên tham số được xét trước @Priority. Tham số trùng tên một bean thì bean đó thắng (lab B8 trên 7.1.1).', 'Bước 6']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c1) st = extra.c1;
    ['primary', 'fallback', 'name', 'params', 'priority'].forEach(k => root.querySelectorAll(`[data-${k}]`).forEach(b => b.addEventListener('click', () => { st[k] = b.dataset[k]; upd(root); save(); })));
    upd(root);
  },
  state: () => ({c1: st}),
});
}
