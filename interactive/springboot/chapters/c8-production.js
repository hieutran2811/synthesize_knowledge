/* Chapter 8: production and Spring Cloud. Sources: springboot_production §2, §3, §4.2, §4.3, §6, §7, §8; spring_cloud §3, §4;
   labs B18, B20, B21 (r8), B19 (r8; graceful with a 1-second phase r9). */
{
const {T, box, arrow, chip, g, fmt} = L;

const steps = [
 {t: 'Actuator mở sẵn rất ít, và che mọi giá trị',
  p: 'Thêm <code>spring-boot-starter-actuator</code>, lab B18 thấy chỉ <code>health</code> được mở qua HTTP; <code>/actuator/env</code>, <code>metrics</code>, <code>prometheus</code> trả 404 cho tới khi bạn mở. Mở <code>env</code> rồi thì <b>mọi</b> giá trị đều thành <code>******</code>: cả <code>app.db-password</code> lẫn <code>app.region=hanoi</code>.',
  trap: 'Đừng mở *: env, heapdump, loggers cho kẻ tấn công biết nhiều thứ. Cổng management riêng chỉ an toàn khi không đưa vào Service/Ingress công khai.',
  src: 'Production §2',
  draw: c => {
    let out = T(14, 34, 'Lab B18: mặc định của Actuator', {bold: true, size: 14});
    [['/actuator/health', '200'], ['/actuator/env', '404'], ['/actuator/metrics', '404'], ['/actuator/prometheus', '404']].forEach(([a, b], i) => { out += g(c.anim, T(14, 80 + i * 44, a, {size: 13}) + chip(260, 62 + i * 44, 70, b, {fill: b === '200' ? 'var(--panel)' : 'var(--soft)', stroke: b === '200' ? 'var(--ok)' : 'currentColor'}), i * 0.08); });
    return out + g(c.anim, T(400, 120, 'Mở env:', {size: 13, bold: true}) + T(400, 146, 'app.db-password → ******', {size: 13}) + T(400, 170, 'app.region=hanoi → ******', {size: 13}), 0.4);
  }},
 {t: 'Liveness khác readiness',
  p: 'Liveness: "có cần khởi động lại không"; trả không thì Kubernetes <b>giết</b> container. Readiness: "có nên gửi request tới không"; trả không thì Kubernetes gỡ pod khỏi load balancer. Lab B18: kiểm tra dịch vụ thanh toán báo DOWN làm <code>/actuator/health</code> thành <b>503</b>, nhưng <code>/health/liveness</code> và <code>/health/readiness</code> vẫn <b>200</b>: hai nhóm này mặc định không chứa kiểm tra bên ngoài.',
  trap: 'Trỏ liveness probe vào /actuator/health tổng: dịch vụ ngoài sập là mọi pod bị khởi động lại cùng lúc.',
  src: 'Production §3',
  draw: c => {
    let out = T(14, 34, 'Lab B18: kiểm tra thanh toán báo DOWN', {bold: true, size: 14});
    [['/actuator/health', '503 DOWN', 0], ['/actuator/health/liveness', '200 UP', 1], ['/actuator/health/readiness', '200 UP', 1]].forEach(([a, b, ok], i) => { out += g(c.anim, T(14, 90 + i * 60, a, {size: 13, bold: true}) + chip(320, 72 + i * 60, 120, b, {fill: ok ? 'var(--panel)' : 'var(--accbg)', stroke: ok ? 'var(--ok)' : 'var(--acc)'}), i * 0.12); });
    return out;
  }},
 {t: 'Metric: tag quyết định số chuỗi',
  p: 'Spring Boot đo sẵn request HTTP với tag <code>uri</code> theo <b>mẫu URL</b>: lab B18 gọi 50 mã đơn, Prometheus có 1 chuỗi <code>uri="/orders/{id}"</code>. Tự tag theo mã đơn thì 1.000 mã đơn là <b>1.000 chuỗi</b>. Và mặc định không có bucket histogram (0 dòng), nên không tính được p95 cho cả hệ thống; bật <code>percentiles-histogram</code> thì 69 dòng bucket cho một mẫu URL.',
  trap: 'Giá trị tag phải thuộc một tập nhỏ biết trước. ID cụ thể thuộc về log và trace; trung bình p95 của các instance không phải p95.',
  src: 'Production §4.2 · Production §4.3',
  draw: c => {
    let out = T(14, 34, 'Lab B18: số chuỗi trong /actuator/prometheus', {bold: true, size: 14});
    [['50 mã đơn, tag uri mặc định', 1, 'var(--ok)'], ['1.000 mã đơn, tag theo mã', 1000, 'var(--acc)'], ['Bucket cho một URI, khi bật histogram', 69, 'var(--mute)']].forEach(([n, v, col], i) => {
      out += T(14, 80 + i * 60, n, {size: 13, bold: true}) + g(c.anim, `<rect x="14" y="${90 + i * 60}" width="${Math.max(4, v * 0.6)}" height="22" fill="${col}"/>` + T(24 + Math.max(4, v * 0.6), 106 + i * 60, fmt(v), {size: 13, bold: true}), i * 0.12);
    });
    return out;
  }},
 {t: 'Graceful shutdown: request đang chạy được làm xong',
  p: 'Lab B19: request 2 giây đang chạy thì context đóng. Mặc định (graceful, từ Boot 3.4): request <b>xong với 200</b>, <code>close()</code> 1814 ms. <code>server.shutdown=immediate</code>: request bị cắt, <code>close()</code> 24 ms. Giới hạn pha shutdown 1 giây: request bị cắt ở mốc <b>1002 ms</b>. Cả ba ca, request mới trong lúc tắt bị từ chối ngay, và readiness chuyển sang <code>REFUSING_TRAFFIC</code> lúc bắt đầu đóng.',
  trap: 'Kubernetes gỡ pod khỏi load balancer song song với SIGTERM; thêm preStop chờ vài giây để request mới không tới pod đã đóng cổng.',
  src: 'Production §6',
  draw: c => {
    let out = T(14, 34, 'Lab B19: request 2 giây, close() ở mốc 300 ms', {bold: true, size: 14});
    [['Graceful (mặc định)', 1814, 'request xong, 200', 'var(--ok)'], ['immediate', 24, 'request bị cắt', 'var(--acc)'], ['Graceful, pha 1 giây', 1007, 'cắt ở 1002 ms', 'var(--acc)']].forEach(([n, ms, r, col], i) => {
      out += T(14, 80 + i * 66, n, {size: 13, bold: true}) + g(c.anim, `<rect x="14" y="${90 + i * 66}" width="${Math.max(4, ms * 0.2)}" height="22" fill="${col}"/>` + T(24 + Math.max(4, ms * 0.2), 106 + i * 66, 'close() ' + fmt(ms) + ' ms · ' + r, {size: 12, bold: true}), i * 0.12);
    });
    return out;
  }},
 {t: 'Jar có layer, và khởi động nhanh hơn với CDS',
  p: 'Jar của lab B20 nặng 57,7 MB, chia bốn layer; layer <code>application</code> chỉ <b>136 KB</b>, nên ảnh container tách layer chỉ phải đẩy lại phần nhỏ đó khi sửa code. Khởi động (trung vị 5 lần): jar giải nén 1722 ms, thêm archive CDS <b>1022 ms</b> (12.234 trên 12.770 class nạp từ archive). Cùng archive với fat jar thì JVM báo không dùng được và chạy 1972 ms.',
  trap: 'CDS chỉ có tác dụng với jar đã giải nén, và archive phải tạo lại mỗi khi đổi code hay đổi bản JDK. Java 25 trở lên dùng AOT cache.',
  src: 'Production §7 · Production §8',
  draw: c => {
    let out = T(14, 34, 'Lab B20: thời gian khởi động (trung vị)', {bold: true, size: 14});
    [['Fat jar', 1859, 'var(--soft)'], ['Jar giải nén', 1722, 'var(--soft)'], ['Jar giải nén + CDS', 1022, 'var(--ok)'], ['Fat jar + archive', 1972, 'var(--accbg)']].forEach(([n, ms, col], i) => {
      out += T(14, 76 + i * 54, n, {size: 13, bold: true}) + g(c.anim, `<rect x="200" y="${60 + i * 54}" width="${ms * 0.2}" height="24" fill="${col}" stroke="currentColor"/>` + T(210 + ms * 0.2, 78 + i * 54, fmt(ms) + ' ms', {size: 13, bold: true}), i * 0.1);
    });
    return out;
  }},
 {t: 'Spring Cloud: refresh không tới mọi bean',
  p: 'Gọi <code>POST /actuator/refresh</code> sau khi đổi cấu hình, lab B21 (Spring Cloud 2026.0.1): <code>Environment</code>, bean <code>@RefreshScope</code> và <code>@ConfigurationProperties</code> kiểu JavaBean thấy giá trị mới; <code>@Value</code> trong singleton và <code>@ConfigurationProperties</code> kiểu <b>record</b> <b>giữ giá trị cũ</b>. Refresh gán lại thuộc tính trên chính instance cũ; record không có setter nào để gán.',
  trap: 'Release train phải khớp Spring Boot: Boot 4.2.x đi với Spring Cloud 2026.0.x; lệch thì ứng dụng không khởi động.',
  src: 'Spring Cloud §3',
  draw: c => {
    let out = T(14, 34, 'Lab B21: đổi hello → bonjour, rồi refresh', {bold: true, size: 14});
    [['Environment', 'bonjour', 1], ['@RefreshScope', 'bonjour', 1], ['@ConfigurationProperties JavaBean', 'bonjour', 1], ['@Value trong singleton', 'hello (cũ)', 0], ['@ConfigurationProperties record', 'hello (cũ)', 0]].forEach(([a, b, ok], i) => { out += g(c.anim, T(14, 76 + i * 44, a, {size: 13}) + chip(360, 58 + i * 44, 140, b, {fill: ok ? 'var(--panel)' : 'var(--accbg)', stroke: ok ? 'var(--ok)' : 'var(--acc)'}), i * 0.08); });
    return out;
  }},
 {t: 'Load balancer phía client vẫn gửi tới instance đã chết',
  p: 'Lab B21: <code>@LoadBalanced RestClient</code> chia đều 3–3 cho hai instance (vòng tròn). Dừng một instance: <b>3 trên 6</b> lời gọi vẫn tới nó và lỗi. Load balancer chỉ biết danh sách instance mà discovery đưa cho; danh sách tĩnh không bao giờ cập nhật, Eureka và cache 35 giây của LoadBalancer cập nhật chậm.',
  trap: 'Trên Kubernetes, gọi thẳng tên Service: Kubernetes gỡ pod không ready khỏi Service, nên không cần Eureka.',
  src: 'Spring Cloud §4',
  draw: c => {
    let out = T(14, 34, 'Lab B21: 6 lời gọi qua @LoadBalanced RestClient', {bold: true, size: 14});
    [['Cả hai instance chạy', 'A: 3, B: 3'], ['Instance B đã dừng', 'A: 3, lỗi: 3']].forEach(([a, b], i) => { out += g(c.anim, T(14, 90 + i * 90, a, {size: 13, bold: true}) + chip(300, 72 + i * 90, 200, b, {fill: i ? 'var(--accbg)' : 'var(--panel)', stroke: i ? 'var(--acc)' : 'var(--ok)'}), i * 0.2); });
    return out;
  }},
];

/* Probe design (Production §3). Spring Boot answers measured by lab B18; what Kubernetes then does follows its probe docs. */
let st = {live: 'liveness', ready: 'readiness', outage: 'payment'};
function answer(path, outage){
  if (outage === 'none') return 200;
  if (path === 'health') return 503;                       // the aggregate health contains db and the custom check
  if (path === 'readiness+payment') return outage === 'payment' ? 503 : 200;
  return 200;                                              // liveness and readiness groups hold only the app's own state
}
function upd(root){
  ['live', 'ready', 'outage'].forEach(k => root.querySelectorAll(`[data-${k}]`).forEach(b => b.setAttribute('aria-pressed', b.dataset[k] === st[k])));
  const l = answer(st.live, st.outage), r = answer(st.ready, st.outage);
  const effect = l !== 200 ? 'Kubernetes giết và khởi động lại mọi pod, liên tục tới khi sự cố hết.' : r !== 200 ? 'Mọi pod bị gỡ khỏi load balancer: người dùng nhận lỗi kết nối thay vì một trang lỗi có nghĩa.' : 'Pod vẫn nhận request và trả lỗi rõ ràng cho phần phụ thuộc đang hỏng.';
  root.querySelector('#c8out').innerHTML = `<p class="status ${l !== 200 ? 'no' : r !== 200 ? 'mid' : 'yes'}">Liveness ${l} · Readiness ${r}</p><p>${effect}</p>` +
    `<p class="muted small">Mã trạng thái theo lab B18 (đo với kiểm tra thanh toán báo DOWN; kiểm tra database được suy ra từ cùng cơ chế nhóm health). Phản ứng của Kubernetes theo tài liệu probe, lab không chạy Kubernetes.</p>`;
}

CH.push({
  id: 'production', short: 'Production và Cloud', vb: '0 0 720 300', title: 'Production và Spring Cloud',
  hook: 'actuator, liveness, readiness, tag metric, histogram, graceful shutdown, layer, CDS, refresh, load balancer',
  lede: 'Trên production, ứng dụng phải tự trả lời ba câu: còn sống không, đang làm gì, và tắt có mất request không. Chương cuối đo những mặc định quyết định ba câu trả lời đó, cùng hai cơ chế của Spring Cloud.',
  steps,
  need: [{src: 'Chương 3', t: 'thread của Tomcat và request đi qua đâu'}, {src: 'Chương 6', t: 'đóng context chờ task đang chạy'},
    {t: 'Kubernetes cơ bản: ứng dụng chạy trong pod (một hoặc vài container); Kubernetes gọi probe định kỳ để quyết định khởi động lại pod hay gửi request tới nó, và gửi SIGTERM khi tắt pod lúc deploy. Prometheus định kỳ đọc metric dạng văn bản từ ứng dụng (/actuator/prometheus) và lưu mỗi tổ hợp tên metric cùng giá trị tag thành một chuỗi thời gian.'}],
  goals: ['Cấu hình probe để một dịch vụ ngoài sập không khởi động lại mọi pod', 'Thiết kế metric có tag đúng và tính được percentile gộp', 'Deploy không mất request, và biết khi nào refresh cấu hình có tác dụng'],
  next: 'Bạn đã đi hết tám chương. Thử vận dụng vào bốn tình huống: database failover làm mọi pod khởi động lại, email gửi cho đơn không tồn tại, bộ test từ 6 lên 40 phút, và job Batch ghi trùng sau khi pod khởi động lại.',
  nextSrc: "Reasoning cases A · Reasoning cases B · Reasoning cases C · Reasoning cases D",
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: probe của bạn làm gì khi có sự cố?</h2>
    <div class="row"><span>Liveness probe:</span><button data-live="health">/actuator/health</button><button data-live="liveness">/actuator/health/liveness</button></div>
    <div class="row" style="margin-top:8px"><span>Readiness probe:</span><button data-ready="health">/actuator/health</button><button data-ready="readiness">/actuator/health/readiness</button><button data-ready="readiness+payment">readiness + kiểm tra thanh toán</button></div>
    <div class="row" style="margin-top:8px"><span>Sự cố:</span><button data-outage="none">không có</button><button data-outage="payment">dịch vụ thanh toán sập</button><button data-outage="db">database chập chờn</button></div>
    <div class="card" id="c8out" style="margin-top:12px"></div>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Mỗi lần database failover, cả 6 pod bị khởi động lại. Probe đang trỏ vào đâu?', 'Rất có thể liveness trỏ vào /actuator/health tổng, vốn chứa kiểm tra db (lab B18: kiểm tra phụ thuộc DOWN làm health tổng 503, nhóm liveness vẫn 200). Trỏ liveness vào /actuator/health/liveness.', 'Bước 2'],
       ['Prometheus chậm dần và tốn bộ nhớ sau khi thêm một counter mới. Nghi gì?', 'Counter có tag theo giá trị không giới hạn (mã đơn, user id): mỗi giá trị một chuỗi (lab B18: 1.000 mã đơn, 1.000 chuỗi). Bỏ tag theo ID.', 'Bước 3'],
       ['Đã gọi /actuator/refresh, Environment thấy giá trị mới nhưng một service vẫn dùng giá trị cũ. Service đọc cấu hình thế nào?', 'Qua @Value trong singleton, hoặc qua @ConfigurationProperties kiểu record: cả hai không được gán lại (lab B21). Dùng @ConfigurationProperties JavaBean hoặc @RefreshScope.', 'Bước 6']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c8) st = extra.c8;
    ['live', 'ready', 'outage'].forEach(k => root.querySelectorAll(`[data-${k}]`).forEach(b => b.addEventListener('click', () => { st[k] = b.dataset[k]; upd(root); save(); })));
    upd(root);
  },
  state: () => ({c8: st}),
});
}
