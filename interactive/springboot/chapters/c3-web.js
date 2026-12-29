/* Chapter 3: the web layer and Spring Security. Sources: springboot_web §1, §2, §4, §5; spring_security §2, §3, §5, §6, §7;
   labs B9, B10 (r5). */
{
const {T, box, arrow, chip, g, fmt} = L;

const steps = [
 {t: 'Một request đi qua chín chặng',
  p: 'Tomcat nhận kết nối, lấy một <b>worker thread</b>, chạy chuỗi <b>servlet filter</b> (Spring Security là một filter), rồi <code>DispatcherServlet</code> tìm controller, chạy interceptor, đọc và kiểm tra tham số, gọi controller, chuyển kết quả thành JSON. Mỗi chặng từ chối bằng một mã khác: 401/403 ở filter, 404/405 ở bước tìm controller, 400 ở bước đọc tham số.',
  trap: 'Lỗi ở filter (401, 403) xảy ra trước khi @RestControllerAdvice thấy request, nên advice không đổi được chúng.',
  src: 'Web §1',
  draw: c => {
    const s = [['Tomcat', 'thread'], ['Filter', '401/403'], ['Dispatcher', '404/405'], ['Interceptor', ''], ['Tham số', '400'], ['Controller', '500'], ['JSON', '406']];
    let out = T(14, 34, 'Đường đi của một request', {bold: true, size: 14});
    s.forEach(([n, code], i) => { out += g(c.anim, box(14 + i * 100, 90, 90, 60, i === 1 ? {stroke: 'var(--acc)', sw: 3} : {}) + T(59 + i * 100, 125, n, {anchor: 'middle', size: 12, bold: true}) + (code ? T(59 + i * 100, 176, code, {anchor: 'middle', size: 12, fill: 'var(--acc)'}) : '') + (i < 6 ? arrow(104 + i * 100, 120, 114 + i * 100, 120) : ''), i * 0.08); });
    return out;
  }},
 {t: 'Thread của Tomcat giới hạn số request chạy cùng lúc',
  p: 'Mặc định Tomcat có tối đa 200 worker thread (lab B9). Lab B9 gửi 16 request đồng thời, mỗi request mất 300 ms: mặc định xong trong 361 ms; <code>threads.max=4</code> mất 1208 ms (4 đợt); thêm <code>spring.threads.virtual.enabled=true</code> thì 304 ms, vì mỗi request chạy trên một virtual thread và <code>threads.max</code> bị bỏ qua.',
  trap: 'Với virtual thread, giới hạn còn lại là pool kết nối database (10 kết nối mặc định). Chỗ nghẽn chỉ dời đi, không biến mất.',
  src: 'Web §2',
  draw: c => {
    let out = T(14, 34, 'Lab B9: 16 request × 300 ms', {bold: true, size: 14});
    [['Mặc định (200 thread)', 361, 'var(--ok)'], ['threads.max=4', 1208, 'var(--acc)'], ['threads.max=4 + virtual thread', 304, 'var(--ok)']].forEach(([n, ms, col], i) => {
      out += T(14, 80 + i * 70, n, {size: 13, bold: true}) + g(c.anim, `<rect x="14" y="${92 + i * 70}" width="${ms * 0.45}" height="26" fill="${col}"/>` + T(24 + ms * 0.45, 111 + i * 70, fmt(ms) + ' ms', {size: 13, bold: true}), i * 0.15);
    });
    return out;
  }},
 {t: 'Tham số sai: 400 hay 500',
  p: 'Lab B9 kiểm cùng một ràng buộc <code>@RequestParam @Min(1) int n</code>. Controller bình thường: Spring MVC tự kiểm và trả <b>400</b>. Thêm <code>@Validated</code> lên class controller: việc kiểm chuyển sang proxy AOP, ném <code>ConstraintViolationException</code>, và client nhận <b>500</b>.',
  trap: '@Validated trên controller là thói quen từ Spring cũ. Từ Spring 6.1, Spring MVC tự kiểm tham số; thêm @Validated làm lỗi của client thành lỗi của server.',
  src: 'Web §5',
  draw: c => {
    let out = T(14, 34, 'Lab B9: GET /qty?n=0', {bold: true, size: 14});
    [['Controller không có @Validated', 'HandlerMethodValidationException', '400', 1], ['Controller có @Validated', 'ConstraintViolationException', '500', 0]].forEach(([a, e, code, ok], i) => { out += g(c.anim, T(14, 90 + i * 90, a, {size: 13, bold: true}) + T(14, 114 + i * 90, e, {size: 12, fill: 'var(--mute)'}) + chip(420, 90 + i * 90, 90, code, {fill: ok ? 'var(--panel)' : 'var(--accbg)', stroke: ok ? 'var(--ok)' : 'var(--acc)', size: 14}), i * 0.2); });
    return out;
  }},
 {t: 'ProblemDetail chỉ đổi lỗi của Spring MVC',
  p: 'Bật <code>spring.mvc.problemdetails.enabled=true</code>, lỗi do Spring MVC sinh ra (thiếu tham số, sai kiểu, JSON hỏng, 404) chuyển sang <code>application/problem+json</code>. Nhưng exception của chính ứng dụng (lab B9: <code>IllegalStateException</code>) <b>vẫn</b> là JSON mặc định của Boot với mã 500.',
  trap: 'Muốn mọi lỗi theo một định dạng, viết @RestControllerAdvice của riêng bạn cho exception của ứng dụng.',
  src: 'Web §4',
  draw: c => {
    const rows = [['Thiếu @RequestParam', 'problem+json'], ['Sai kiểu tham số', 'problem+json'], ['JSON hỏng', 'problem+json'], ['IllegalStateException của bạn', 'vẫn JSON Boot']];
    let out = T(14, 34, 'Lab B9: bật ProblemDetail', {bold: true, size: 14});
    rows.forEach(([a, b], i) => { out += g(c.anim, T(14, 80 + i * 50, a, {size: 13}) + chip(360, 62 + i * 50, 180, b, {fill: i === 3 ? 'var(--accbg)' : 'var(--panel)', stroke: i === 3 ? 'var(--acc)' : 'var(--ok)'}), i * 0.1); });
    return out;
  }},
 {t: 'Spring Security: 16 filter đứng trước Spring MVC',
  p: 'Spring Security là một chuỗi filter. Lab B10 đếm được <b>16</b> filter mặc định, trong đó: <code>CsrfFilter</code> chặn request thay đổi dữ liệu thiếu token, <code>BasicAuthenticationFilter</code> đọc header <code>Authorization</code>, <code>ExceptionTranslationFilter</code> quyết định 401 hay 403, <code>AuthorizationFilter</code> áp quy tắc URL. <b>401</b> nghĩa là chưa biết bạn là ai; <b>403</b> nghĩa là biết, nhưng bạn không có quyền.',
  trap: 'Thêm spring-boot-starter-security là mọi URL ra 401: Boot tạo một người dùng tên user với mật khẩu ngẫu nhiên 36 ký tự (lab B10).',
  src: 'Security §2 · Security §3',
  draw: c => {
    const s = ['…', 'CsrfFilter', '…', 'BasicAuthenticationFilter', '…', 'ExceptionTranslationFilter', 'AuthorizationFilter'];
    let out = T(14, 30, 'Lab B10: 16 filter (rút gọn)', {bold: true, size: 14});
    s.forEach((n, i) => { out += g(c.anim, box(14, 42 + i * 34, 330, 28, n !== '…' ? {stroke: 'var(--acc)', sw: 2} : {dash: true}) + T(28, 61 + i * 34, n, {size: 12}), i * 0.06); });
    return out + g(c.anim, T(380, 120, '401: chưa xác thực', {size: 13, bold: true}) + T(380, 148, '403: đã xác thực, thiếu quyền', {size: 13, bold: true}) + T(380, 176, 'Cả hai xảy ra trước controller', {size: 12, fill: 'var(--mute)'}), 0.5);
  }},
 {t: 'Thiếu CSRF token mà lại ra 401',
  p: 'Lab B10: <code>POST</code> với mật khẩu Basic đúng nhưng không có CSRF token trả <b>401</b>, không phải 403. Thêm <code>.requestMatchers("/error").permitAll()</code> thì thấy 403 (cũng đo ở lab B10). Lời giải thích, suy ra từ cơ chế chứ không đo từng bước: <code>CsrfFilter</code> từ chối và request được chuyển sang trang lỗi <code>/error</code>; Spring Security 6 trở lên phân quyền cả lượt chuyển tiếp đó, mà <code>/error</code> cần xác thực, nên client thấy 401.',
  trap: 'Một 401 trên request POST có mật khẩu đúng thường là CSRF, không phải sai mật khẩu.',
  src: 'Security §6',
  draw: c => {
    let out = T(14, 34, 'Lab B10: POST /hello, Basic đúng, thiếu CSRF token', {bold: true, size: 14});
    [['Mặc định của Boot', '401'], ['Chain tự viết, có httpBasic', '401'], ['+ /error permitAll', '403']].forEach(([a, code], i) => { out += g(c.anim, T(14, 86 + i * 56, a, {size: 13, bold: true}) + chip(360, 68 + i * 56, 80, code, {fill: code === '401' ? 'var(--accbg)' : 'var(--panel)', stroke: code === '401' ? 'var(--acc)' : 'var(--ok)', size: 14}), i * 0.12); });
    return out;
  }},
 {t: 'Quy tắc đầu tiên khớp sẽ thắng',
  p: 'Spring Security không so mẫu URL nào cụ thể hơn; nó dùng <b>quy tắc đầu tiên khớp</b>. Lab B10: viết <code>/admin/**</code> cần ADMIN trước <code>/admin/public</code> permitAll, thì <code>/admin/public</code> trả 401/403; đảo thứ tự thì 200. Và <code>hasRole("ADMIN")</code> tìm quyền <code>ROLE_ADMIN</code>: người dùng có quyền <code>ADMIN</code> trần bị 403.',
  trap: 'Quy tắc đặt sai chỗ không báo lỗi gì; nó chỉ không bao giờ chạy. Viết test cho từng URL nhạy cảm.',
  src: 'Security §5',
  draw: c => {
    let out = T(14, 34, 'Lab B10: GET /admin/public', {bold: true, size: 14});
    [['/admin/** ADMIN trước, /admin/public sau', 'không đăng nhập 401, người dùng 403'], ['/admin/public trước, /admin/** sau', '200']].forEach(([a, r], i) => { out += g(c.anim, box(14, 62 + i * 90, 400, 60, i ? {} : {stroke: 'var(--acc)', sw: 3}) + T(28, 98 + i * 90, a, {size: 13}) + T(430, 98 + i * 90, r, {size: 13, bold: true, fill: i ? 'var(--ok)' : 'var(--acc)'}), i * 0.2); });
    return out + g(c.anim, T(14, 268, 'bob có quyền "ADMIN" (không tiền tố ROLE_) → hasRole("ADMIN") trả 403', {size: 13}), 0.4);
  }},
 {t: '@PreAuthorize cần được bật, và bị bỏ qua khi gọi qua this',
  p: 'Lab B10: không có <code>@EnableMethodSecurity</code> thì method <code>@PreAuthorize("hasRole(\'ADMIN\')")</code> <b>chạy bình thường</b> cho bất kỳ ai. Có annotation thì người không đủ quyền nhận <code>AuthorizationDeniedException</code>, nhưng gọi qua <code>this</code> từ method khác cùng lớp thì vẫn chạy, vì đi vòng proxy (chương 1).',
  trap: 'Kiểm quyền ở method là lớp bảo vệ thứ hai; nó cũng là proxy, nên mang đủ bẫy của proxy.',
  src: 'Security §7 · Spring AOP §4',
  draw: c => {
    let out = T(14, 34, 'Lab B10: method @PreAuthorize, người dùng không đủ quyền', {bold: true, size: 14});
    [['Không có @EnableMethodSecurity', 'chạy bình thường', 0], ['Có @EnableMethodSecurity, gọi trực tiếp', 'AuthorizationDeniedException', 1], ['Có @EnableMethodSecurity, gọi qua this', 'chạy bình thường', 0]].forEach(([a, r, ok], i) => { out += g(c.anim, T(14, 86 + i * 56, a, {size: 13}) + chip(380, 68 + i * 56, 260, r, {fill: ok ? 'var(--panel)' : 'var(--accbg)', stroke: ok ? 'var(--ok)' : 'var(--acc)'}), i * 0.12); });
    return out;
  }},
];

/* URL rules (Security §5): two orders, lab B10 table; cells not in the table are derived from first-match-wins. */
const MEASURED = {
  'broad/public/anon': 401, 'broad/public/user': 403, 'broad/admin/anon': 401, 'broad/admin/alice': 200, 'broad/admin/bob': 403,
  'specific/public/anon': 200, 'specific/public/user': 200, 'specific/admin/anon': 401, 'specific/admin/alice': 200, 'specific/admin/bob': 403,
  'broad/admin/user': 403, 'specific/admin/user': 403};
let st = {order: 'broad', url: 'public', who: 'anon'};
function derive(s){
  const isAdmin = s.who === 'alice';
  const authed = s.who !== 'anon';
  const ruleFor = url => (s.order === 'specific' && url === 'public') ? 'permit' : 'admin';
  const rule = ruleFor(s.url);
  if (rule === 'permit') return 200;
  if (!authed) return 401;
  return isAdmin ? 200 : 403;
}
function upd(root){
  ['order', 'url', 'who'].forEach(k => root.querySelectorAll(`[data-${k}]`).forEach(b => b.setAttribute('aria-pressed', b.dataset[k] === st[k])));
  const key = `${st.order}/${st.url}/${st.who}`, m = MEASURED[key], code = m ?? derive(st);
  root.querySelector('#c3out').innerHTML = `<p class="status ${code === 200 ? 'yes' : 'no'}">${code}</p><p class="muted small">${m ? 'Đã đo (lab B10, r5).' : 'Chưa đo đúng ô này; suy ra từ quy tắc đầu tiên khớp và hasRole tìm ROLE_ADMIN.'}</p>`;
}

CH.push({
  id: 'web', short: 'Web và bảo mật', vb: '0 0 720 300', title: 'Web và bảo mật: từ Tomcat tới controller',
  hook: 'thread Tomcat, virtual thread, 400 hay 500, ProblemDetail, 16 filter, CSRF, quy tắc đầu tiên khớp, @PreAuthorize',
  lede: 'Một request đi qua thread của Tomcat, chuỗi filter của Spring Security và nhiều bước của Spring MVC trước khi tới code của bạn. Chương này đi qua những mặc định quyết định client nhận mã gì.',
  steps,
  need: [{src: 'Chương 1', t: 'proxy và self-invocation'}, {src: 'Chương 2', t: 'auto-configuration: vì sao thêm starter là có cấu hình mặc định'}],
  goals: ['Biết request bị chặn ở chặng nào qua mã lỗi', 'Tránh biến lỗi của client thành 500, và đọc đúng 401 do thiếu CSRF', 'Viết quy tắc phân quyền theo đúng thứ tự và bật kiểm quyền theo method'],
  next: 'Controller gọi service, service ghi database. Transaction, pool kết nối, open-in-view và cache là nơi ứng dụng Spring Boot hay chậm và hay sai dữ liệu nhất.',
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: quy tắc URL trả mã gì?</h2>
    <div class="row"><span>Thứ tự:</span><button data-order="broad">/admin/** (ADMIN) trước</button><button data-order="specific">/admin/public (permitAll) trước</button></div>
    <div class="row" style="margin-top:8px"><span>URL:</span><button data-url="public">GET /admin/public</button><button data-url="admin">GET /admin</button></div>
    <div class="row" style="margin-top:8px"><span>Người gọi:</span><button data-who="anon">không đăng nhập</button><button data-who="user">người dùng (ROLE_USER)</button><button data-who="alice">alice (roles ADMIN)</button><button data-who="bob">bob (authority ADMIN)</button></div>
    <div class="card" id="c3out" style="margin-top:12px"></div>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['API bật virtual thread và đặt server.tomcat.threads.max=50 để giới hạn tải. Có tác dụng không?', 'Không: với virtual thread, threads.max bị bỏ qua (lab B9: threads.max=4 vẫn chạy 16 request cùng lúc, 304 ms). Giới hạn còn lại là pool kết nối database; giới hạn tải phải đặt ở chỗ khác.', 'Bước 2'],
       ['Client mobile báo nhận 500 khi gửi số lượng âm, trong khi mong đợi 400. Nghi gì đầu tiên?', 'Controller có @Validated ở mức class: việc kiểm qua proxy ném ConstraintViolationException thành 500 (lab B9). Bỏ @Validated ở class; Spring MVC tự kiểm và trả 400.', 'Bước 3'],
       ['Form POST với người dùng đã đăng nhập bị 401. Mật khẩu đúng. Vì sao?', 'Thiếu CSRF token: CsrfFilter từ chối, lượt chuyển sang /error cũng bị phân quyền nên ra 401 (lab B10). Gửi token, hoặc mở /error để thấy 403 thật khi chẩn đoán.', 'Bước 6']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c3) st = extra.c3;
    ['order', 'url', 'who'].forEach(k => root.querySelectorAll(`[data-${k}]`).forEach(b => b.addEventListener('click', () => { st[k] = b.dataset[k]; upd(root); save(); })));
    upd(root);
  },
  state: () => ({c3: st}),
});
}
