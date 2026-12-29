/* Chapter 6: scheduling, @Async, ShedLock, Spring Batch. Sources: springboot_scheduling §2.2, §2.3, §3.2, §3.3, §4, §5, §7.3, §7.4;
   labs B15 (r7; virtual-thread cases r9), B16 (r6). */
{
const {T, box, arrow, chip, g, fmt} = L;

function bars(c, title, rows, scale, unit){
  let out = T(14, 34, title, {bold: true, size: 14});
  rows.forEach(([n, v, col], i) => {
    out += T(14, 80 + i * 60, n, {size: 13, bold: true}) + g(c.anim, `<rect x="14" y="${90 + i * 60}" width="${Math.max(4, v * scale)}" height="24" fill="${col}"/>` + T(24 + Math.max(4, v * scale), 108 + i * 60, fmt(v) + unit, {size: 13, bold: true}), i * 0.12);
  });
  return out;
}

const steps = [
 {t: 'Một scheduler, một thread, cho mọi job',
  p: 'Mọi method <code>@Scheduled</code> chạy trên <b>một</b> scheduler. Mặc định Spring Boot cho nó <b>1 thread</b>. Lab B15: job báo cáo 1 giây và job heartbeat, cùng nhịp 100 ms, chạy 3 giây. Với 1 thread, heartbeat chỉ chạy <b>2–3 lần</b> (phải xếp hàng sau báo cáo); với <code>spring.task.scheduling.pool.size=2</code>, 31 lần.',
  trap: 'Nếu heartbeat là việc gia hạn khóa hay báo còn sống, hệ thống khác sẽ tưởng ứng dụng đã chết dù nó vẫn phục vụ request bình thường.',
  src: 'Scheduling §2.2',
  draw: c => bars(c, 'Lab B15: heartbeat chạy bao nhiêu lần trong 3 giây', [['pool.size = 1 (mặc định)', 3, 'var(--acc)'], ['pool.size = 2', 31, 'var(--ok)']], 14, ' lần')},
 {t: 'fixedRate không chạy chồng, trừ khi có @Async',
  p: 'Lab B15: <code>fixedRate = 200</code>, job chạy 500 ms, scheduler 4 thread. Trong 2,5 giây job chạy <b>5</b> lần, không bao giờ hai lần cùng lúc, dù còn thread rảnh: với scheduler mặc định, một method không chạy chồng với chính nó. Thêm <code>@Async</code> thì scheduler chỉ nộp việc rồi đi tiếp: <b>13</b> lần, tối đa <b>3</b> lần cùng lúc.',
  trap: '@Async trên job chậm giúp scheduler không bị chặn, nhưng các lần chạy có thể chồng nhau; job phải chịu được điều đó.',
  src: 'Scheduling §2.3',
  draw: c => bars(c, 'Lab B15: fixedRate 200 ms, job 500 ms, 2,5 giây', [['Không @Async: số lần chạy', 5, 'var(--ok)'], ['Có @Async: số lần chạy', 13, 'var(--acc)'], ['Có @Async: chạy chồng tối đa', 3, 'var(--acc)']], 30, '')},
 {t: 'Bật virtual thread: fixedRate chạy chồng chính nó',
  p: 'Với <code>spring.threads.virtual.enabled=true</code>, Spring Boot dùng <code>SimpleAsyncTaskScheduler</code>. Lab B15 (r9): với <code>fixedRate</code>, mỗi nhịp được giao cho một virtual thread mới <b>mà không chờ lần trước xong</b>: heartbeat chạy 31 lần, nhưng job báo cáo 1 giây chạy chồng tới <b>11</b> lần cùng lúc. Với <code>fixedDelay</code>, mọi job chung <b>một</b> thread: heartbeat vẫn chỉ 2 lần.',
  trap: 'Bật virtual thread không chữa được job chậm chặn job khác; nó đổi bẫy này sang bẫy khác. Giới hạn bằng setConcurrencyLimit nếu cần.',
  src: 'Scheduling §2.2',
  draw: c => bars(c, 'Lab B15 (r9): virtual thread, 3 giây', [['fixedRate: heartbeat', 31, 'var(--ok)'], ['fixedRate: báo cáo chạy chồng tối đa', 11, 'var(--acc)'], ['fixedDelay: heartbeat', 2, 'var(--acc)']], 14, '')},
 {t: 'Executor của @Async không bao giờ lớn thêm',
  p: 'Spring Boot tạo cho <code>@Async</code> một pool 8 thread với hàng đợi gần như vô hạn. <code>ThreadPoolExecutor</code> chỉ tạo thêm thread khi hàng đợi <b>đầy</b>, nên pool không bao giờ vượt 8. Lab B15, 40 việc × 200 ms: mặc định 1001 ms, 8 thread; <code>max-size=16</code> <b>vẫn 1001 ms, 8 thread</b>; thêm <code>queue-capacity=10</code>: 16 thread, 402 ms, <b>14 việc bị từ chối</b> ngay tại chỗ gọi; virtual thread: 40 cùng lúc, 202 ms.',
  trap: 'Tăng max-size mà không giới hạn hàng đợi không đổi gì. Hàng đợi vô hạn chỉ biến quá tải thành độ trễ tăng dần.',
  src: 'Scheduling §3.2',
  draw: c => bars(c, 'Lab B15: 40 việc × 200 ms', [['Mặc định (8 thread)', 1001, 'var(--acc)'], ['max-size = 16', 1001, 'var(--acc)'], ['max-size 16 + queue-capacity 10', 402, 'var(--ok)']], 0.45, ' ms')},
 {t: 'Lỗi của việc nền đi đâu',
  p: 'Lab B15: method <code>@Async</code> trả <code>void</code> ném exception: người gọi chạy tiếp bình thường, lỗi chỉ thành một dòng <code>ERROR</code> trong log. Trả <code>CompletableFuture</code>: lỗi nằm trong future. Gọi <code>this.inner()</code> có <code>@Async</code>: chạy ngay trên thread của người gọi, không bất đồng bộ gì cả.',
  trap: 'Transaction, SecurityContext, MDC và trace context không theo sang thread của @Async. Cần TaskDecorator để chép sang.',
  src: 'Scheduling §3.3',
  draw: c => {
    let out = T(14, 34, 'Lab B15: method @Async ném exception', {bold: true, size: 14});
    [['Trả void', 'người gọi không biết; chỉ có log ERROR', 0], ['Trả CompletableFuture', 'lỗi trong future', 1], ['Gọi qua this', 'chạy trên thread main', 0]].forEach(([a, b, ok], i) => { out += g(c.anim, T(14, 86 + i * 56, a, {size: 13, bold: true}) + chip(250, 68 + i * 56, 360, b, {fill: ok ? 'var(--panel)' : 'var(--accbg)', stroke: ok ? 'var(--ok)' : 'var(--acc)'}), i * 0.12); });
    return out;
  }},
 {t: 'Tắt ứng dụng khi job đang chạy',
  p: 'Lab B15 đóng context khi một job 3 giây mới chạy 500 ms. Mặc định, <code>close()</code> <b>chờ job chạy xong</b> (2500 ms): từ Spring 6.1, scheduler ngừng nhận việc mới rồi chờ task đang chạy trong pha stop, tối đa <code>spring.lifecycle.timeout-per-shutdown-phase</code> (30 giây). Đặt giới hạn đó 1 giây thì job bị ngắt ở mốc 1501 ms.',
  trap: 'Job dài hơn 30 giây sẽ bị ngắt khi deploy. Job phải chịu được bị ngắt giữa chừng và chạy lại được.',
  src: 'Scheduling §4',
  draw: c => {
    let out = T(14, 34, 'Lab B15: job 3 giây, close() gọi ở mốc 500 ms', {bold: true, size: 14});
    [['Mặc định', 2500, 'chạy xong', 'var(--ok)'], ['timeout-per-shutdown-phase = 1s', 1001, 'bị ngắt ở 1501 ms', 'var(--acc)']].forEach(([n, ms, r, col], i) => {
      out += T(14, 86 + i * 80, n, {size: 13, bold: true}) + g(c.anim, `<rect x="14" y="${96 + i * 80}" width="${ms * 0.18}" height="24" fill="${col}"/>` + T(24 + ms * 0.18, 114 + i * 80, 'close() ' + fmt(ms) + ' ms, job ' + r, {size: 13, bold: true}), i * 0.2);
    });
    return out;
  }},
 {t: 'Nhiều instance: mỗi instance đều chạy job',
  p: '<code>@Scheduled</code> không biết có instance khác. Lab B15: hai instance trên cùng database, job mỗi giây: không khóa thì <b>10 lần trong 5 nhịp</b> (mỗi nhịp hai lần). ShedLock (khóa trong bảng database): 4 lần trong 4 nhịp, mỗi nhịp một lần. Nhưng job 1,5 giây với <code>lockAtMostFor = 500ms</code>: khóa hết hạn khi job còn chạy, hai instance <b>chạy chồng</b>.',
  trap: 'ShedLock bỏ qua lần chạy khi không lấy được khóa, không xếp hàng; instance giữ khóa chết thì lần đó không ai chạy bù.',
  src: 'Scheduling §5',
  draw: c => bars(c, 'Lab B15: hai instance, job mỗi giây', [['Không khóa: số lần chạy / 5 nhịp', 10, 'var(--acc)'], ['ShedLock: số lần chạy / 4 nhịp', 4, 'var(--ok)'], ['lockAtMostFor < thời gian job: chạy chồng tối đa', 2, 'var(--acc)']], 30, '')},
 {t: 'Spring Batch chỉ làm tiếp được khi metadata còn',
  p: 'Lab B16: CSV 100 dòng, chunk 10, dòng 57 lỗi. Lần 1 ghi 50 dòng (5 chunk đã commit). "Khởi động lại tiến trình" rồi chạy cùng tham số: với kho metadata JDBC, job <b>làm tiếp 50 dòng còn lại</b>, tổng 100; với kho trong bộ nhớ (chỉ có <code>spring-boot-starter-batch</code>), job <b>làm lại cả 100 dòng</b>, tổng 150, trùng 50. Và Spring Boot chạy job <b>ngay khi khởi động</b> nếu không đặt <code>spring.batch.job.enabled=false</code>.',
  trap: 'Ứng dụng web có kèm job Batch sẽ chạy job mỗi lần pod khởi động lại.',
  src: 'Scheduling §7.3 · Scheduling §7.4',
  draw: c => bars(c, 'Lab B16: số dòng sau lần chạy thứ hai', [['Kho JDBC (starter-batch-jdbc)', 100, 'var(--ok)'], ['Kho trong bộ nhớ (starter-batch)', 150, 'var(--acc)']], 3, ' dòng')},
];

/* @Async executor (Scheduling §3.2): ThreadPoolExecutor rules; tasks submitted at once, 200 ms each. Lab B15 cases marked. */
let st = {max: 8, queue: 'unbounded', cap: 10, tasks: 40, virtual: false};
function simulate(s){
  if (s.virtual) return {threads: s.tasks, queued: 0, rejected: 0, time: 200};
  let threads = 0, queued = 0, rejected = 0;
  const cap = s.queue === 'unbounded' ? Infinity : s.cap;
  for (let i = 0; i < s.tasks; i++){
    if (threads < 8) threads++;
    else if (queued < cap) queued++;
    else if (threads < s.max) threads++;
    else rejected++;
  }
  return {threads, queued, rejected, time: Math.ceil((s.tasks - rejected) / threads) * 200};
}
function upd(root){
  ['max', 'cap', 'tasks'].forEach(k => { root.querySelector('#c6' + k).value = st[k]; root.querySelector('#c6' + k + 'v').textContent = st[k]; });
  root.querySelectorAll('[data-q]').forEach(b => b.setAttribute('aria-pressed', st.virtual ? b.dataset.q === 'virtual' : b.dataset.q === st.queue));
  root.querySelector('#c6capwrap').hidden = st.virtual || st.queue !== 'bounded';
  const r = simulate(st);
  let lab = null;
  if (st.tasks === 40){
    if (st.virtual) lab = '40 cùng lúc, 202 ms';
    else if (st.queue === 'unbounded' && (st.max === 8 || st.max === 16)) lab = '8 thread, 1001 ms';
    else if (st.queue === 'bounded' && st.cap === 10 && st.max === 16) lab = '16 thread, 14 bị từ chối, 402 ms';
  }
  root.querySelector('#c6out').innerHTML = `<p class="status ${r.rejected ? 'mid' : 'yes'}">${r.threads} thread · ${r.queued} xếp hàng · ${r.rejected} bị từ chối</p>` +
    `<p>Thời gian cho các việc được nhận: khoảng ${fmt(r.time)} ms.${!st.virtual && st.queue === 'unbounded' && st.max > 8 ? ' max-size = ' + st.max + ' không bao giờ được dùng.' : ''}</p>` +
    `<p class="muted small">${lab ? 'Đúng cấu hình lab B15: ' + lab + '.' : 'Chưa chạy đúng cấu hình này; mô hình theo ba bước của ThreadPoolExecutor (core 8 cố định), cho ra đúng các số đo của lab B15.'}</p>`;
}

CH.push({
  id: 'scheduling', short: 'Scheduling và Batch', vb: '0 0 720 300', title: 'Scheduling, @Async, ShedLock và Spring Batch',
  hook: 'scheduler 1 thread, chạy chồng, virtual thread, executor 8 thread, từ chối, shutdown, ShedLock, restart Batch',
  lede: 'Việc chạy nền ít khi lỗi trên máy dev, vì máy dev chỉ có một instance và không bao giờ deploy giữa chừng. Chương này đo những gì xảy ra khi có nhiều job, nhiều instance, và khi ứng dụng bị tắt.',
  steps,
  need: [{src: 'Chương 1', t: '@Async là proxy, và self-invocation'}, {src: 'Chương 5', t: 'poller của outbox là một job định kỳ'}],
  goals: ['Đoán job nào bị trễ, chạy chồng hay chạy trùng từ cấu hình thread và số instance', 'Cấu hình executor của @Async để nó thật sự lớn thêm khi tải tăng', 'Biết khi nào Spring Batch làm tiếp được sau lỗi'],
  next: 'Mọi hành vi trong năm chương trên đều kiểm được bằng test. Nhưng test Spring Boot có những cách che lỗi riêng: context cache, transaction của test, và database thay thế.',
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: executor của @Async làm gì với 40 việc?</h2>
    <p>Core 8 thread như mặc định của Spring Boot, mỗi việc 200 ms, gửi cùng lúc.</p>
    <div class="grid3">
      <div><label for="c6max">max-size: <b id="c6maxv"></b></label><input type="range" id="c6max" min="8" max="64"></div>
      <div><label for="c6tasks">Số việc: <b id="c6tasksv"></b></label><input type="range" id="c6tasks" min="1" max="200"></div>
      <div id="c6capwrap"><label for="c6cap">queue-capacity: <b id="c6capv"></b></label><input type="range" id="c6cap" min="1" max="100"></div>
    </div>
    <div class="row" style="margin-top:8px"><span>Hàng đợi:</span><button data-q="unbounded">không giới hạn (mặc định)</button><button data-q="bounded">queue-capacity</button><button data-q="virtual">virtual thread</button></div>
    <div class="card" id="c6out" style="margin-top:12px"></div>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Email báo cáo gửi đúng 3 lần mỗi sáng, hệ thống chạy 3 pod. Vì sao, và sửa thế nào?', 'Mỗi pod tự chạy job @Scheduled (lab B15: hai instance không khóa chạy mỗi nhịp hai lần). Thêm ShedLock với lockAtMostFor lớn hơn lần chạy dài nhất.', 'Bước 7'],
       ['Đặt spring.task.execution.pool.max-size=50, dashboard vẫn chỉ thấy 8 thread task-N. Vì sao?', 'Hàng đợi mặc định gần như vô hạn nên không bao giờ đầy, và pool chỉ lớn thêm khi hàng đợi đầy (lab B15: max-size 16 vẫn 8 thread). Đặt thêm queue-capacity.', 'Bước 4'],
       ['Pod bị khởi động lại giữa job Batch nhập dữ liệu; chạy lại thì có dòng trùng. Kiểm gì đầu tiên?', 'Dự án có spring-boot-starter-batch-jdbc không: với kho trong bộ nhớ, chạy lại làm từ đầu và ghi trùng (lab B16: 150 dòng). Thêm kho JDBC và writer idempotent.', 'Bước 8']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c6) st = extra.c6;
    ['max', 'cap', 'tasks'].forEach(k => root.querySelector('#c6' + k).addEventListener('input', e => { st[k] = +e.target.value; upd(root); save(); }));
    root.querySelectorAll('[data-q]').forEach(b => b.addEventListener('click', () => { if (b.dataset.q === 'virtual') st.virtual = true; else { st.virtual = false; st.queue = b.dataset.q; } upd(root); save(); }));
    upd(root);
  },
  state: () => ({c6: st}),
});
}
