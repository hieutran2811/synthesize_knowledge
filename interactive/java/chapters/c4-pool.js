/* Chapter 4: thread pools, CompletableFuture, virtual threads. Sources: concurrency §1, §3, §4; concurrency_advanced §4.1;
   virtual_threads §1, §2, §4.1; jdbc §6.2; labs J5 (r1), J8 (r5), J14 (r7), J11 (dblab r3). */
{
const {T, box, arrow, chip, g, fmt} = L;

function poolDraw(c, threads, queued, rejected, title, note){
  let out = T(14, 34, title, {bold: true, size: 14});
  out += T(14, 64, 'Thread đang chạy', {size: 12, bold: true});
  for (let i = 0; i < 10; i++) out += g(c.anim, `<rect x="${14 + i * 40}" y="74" width="32" height="32" rx="6" fill="${i < threads ? 'var(--acc)' : 'var(--panel)'}" stroke="currentColor" stroke-width="${i < 2 ? 3 : 1.5}"${i < threads ? '' : ' stroke-dasharray="4 4"'}/>`, i * 0.03);
  out += T(430, 96, threads + ' / 10 (core 2, max 10)', {size: 12});
  out += T(14, 140, 'Hàng đợi', {size: 12, bold: true}) + g(c.anim, `<rect x="14" y="150" width="${Math.min(560, queued * 11.6 + 4)}" height="26" fill="var(--soft)" stroke="currentColor"/>` + T(24 + Math.min(560, queued * 11.6 + 4), 168, queued + ' tác vụ chờ', {size: 12}), 0.2);
  out += T(14, 210, 'Bị từ chối', {size: 12, bold: true}) + g(c.anim, (rejected ? `<rect x="14" y="220" width="${rejected * 11.6}" height="26" fill="var(--accbg)" stroke="var(--acc)"/>` : '') + T(24 + rejected * 11.6, 238, rejected + ' tác vụ', {size: 12}), 0.3);
  return out + g(c.anim, T(14, 284, note, {size: 13, bold: true}), 0.45);
}

const steps = [
 {t: 'Hai lý do dùng nhiều thread: tính song song, và chờ song song',
  p: 'Việc <b>tính toán</b> cần CPU: nhiều thread hơn số CPU không nhanh hơn. Việc <b>chờ</b> (database, API khác) gần như không cần CPU: một request gọi database 20 ms, gọi API 50 ms, CPU làm việc thật có lẽ 1–2 ms. Phần lớn dịch vụ backend thuộc loại thứ hai, nên câu hỏi thật là: làm sao để nhiều việc cùng chờ.',
  trap: 'Kích thước pool cho việc chờ không tính theo số CPU, mà theo tài nguyên phía sau: số kết nối database, giới hạn của API.',
  src: 'Concurrency §1 · Virtual threads §1',
  draw: c => {
    const seg = [['CPU', 1, 'var(--acc)'], ['chờ database', 20, 'var(--soft)'], ['chờ API', 50, 'var(--soft)'], ['CPU', 1, 'var(--acc)']];
    let out = T(14, 34, 'Một request điển hình (ms)', {bold: true, size: 14});
    let x = 14;
    seg.forEach(([n, ms, f], i) => { const w = ms * 9; out += g(c.anim, `<rect x="${x}" y="70" width="${Math.max(w, 10)}" height="50" fill="${f}" stroke="currentColor"/>` + (w > 60 ? T(x + w / 2, 100, n + ' ' + ms, {anchor: 'middle', size: 12}) : ''), i * 0.1); x += Math.max(w, 10); });
    return out + g(c.anim, T(14, 170, 'Thread đứng chờ 70 trên 72 ms, khoảng 97% thời gian của request.', {size: 13, bold: true}) + T(14, 196, 'Thêm thread để chờ cùng lúc thì có ích; thêm thread để tính thì không, khi đã hết CPU.', {size: 13, fill: 'var(--mute)'}), 0.4);
  }},
 {t: 'ThreadPoolExecutor nhận tác vụ theo đúng ba bước',
  p: 'Khi có tác vụ mới: (1) ít hơn <code>core</code> thread đang chạy thì tạo thread mới; (2) nếu không, <b>đưa vào hàng đợi</b>; (3) chỉ khi hàng đợi <b>từ chối</b> (đầy) mới tạo thêm thread tới <code>max</code>; quá <code>max</code> thì từ chối tác vụ.',
  trap: 'Thứ tự là core → hàng đợi → max, không phải core → max → hàng đợi. Phần lớn cấu hình pool sai bắt nguồn từ hiểu nhầm này.',
  src: 'Concurrency §3',
  draw: c => {
    const s = [['1', 'Ít hơn core thread?', 'tạo thread mới'], ['2', 'Hàng đợi nhận?', 'xếp hàng chờ'], ['3', 'Ít hơn max thread?', 'tạo thêm thread'], ['4', 'Không còn chỗ', 'từ chối (RejectedExecution)']];
    let out = T(14, 34, 'ThreadPoolExecutor.execute()', {bold: true, size: 14});
    s.forEach(([n, q, a], i) => { out += g(c.anim, box(14, 54 + i * 58, 300, 44, i === 1 ? {stroke: 'var(--acc)', sw: 3} : {}) + T(28, 81 + i * 58, n + '. ' + q, {size: 13}) + arrow(320, 76 + i * 58, 380, 76 + i * 58) + T(390, 81 + i * 58, a, {size: 13, bold: true}), i * 0.12); });
    return out;
  }},
 {t: 'Hàng đợi không giới hạn: pool không bao giờ vượt core',
  p: 'Lab J8: core 2, max 10, 50 tác vụ mỗi tác vụ 200 ms, hàng đợi <code>LinkedBlockingQueue</code> không giới hạn. Bước 3 không bao giờ xảy ra vì hàng đợi không bao giờ đầy: số thread lớn nhất là <b>2</b>, 50 tác vụ chạy 2 cái một lúc, mất <b>5.005 ms</b>. <code>max = 10</code> vô nghĩa.',
  trap: 'Executors.newFixedThreadPool(n) dùng đúng loại hàng đợi này. Khi tác vụ đến nhanh hơn xử lý, hàng đợi lớn mãi cho tới hết heap.',
  src: 'Concurrency §3',
  draw: c => poolDraw(c, 2, 48, 0, 'Lab J8: LinkedBlockingQueue không giới hạn', '2 thread, 25 lượt × 200 ms: đo 5.005 ms')},
 {t: 'Hàng đợi có giới hạn: pool lớn lên, và có tác vụ bị từ chối',
  p: 'Cùng 50 tác vụ với <code>ArrayBlockingQueue(10)</code>: 2 thread đầu, 10 tác vụ vào hàng đợi, 8 thread thêm (đủ 10), <b>30 bị từ chối</b>, xong trong 402 ms. Với <code>SynchronousQueue</code> (không chứa gì): 10 thread, 40 bị từ chối, 201 ms. Cấu hình production nên có hàng đợi có giới hạn và chọn rõ chính sách khi đầy.',
  trap: 'CallerRunsPolicy cho thread gọi tự chạy tác vụ: tự giảm tốc phía gửi. DiscardPolicy bỏ tác vụ im lặng: hiếm khi đúng.',
  src: 'Concurrency §3',
  draw: c => poolDraw(c, 10, 10, 30, 'Lab J8: ArrayBlockingQueue(10)', '10 thread, 30 bị từ chối: đo 402 ms')},
 {t: 'CompletableFuture không truyền executor: hỏng theo số CPU',
  p: 'Không truyền executor, <code>supplyAsync</code>/<code>runAsync</code> chạy trên common pool <b>nếu nó có hơn 1 thread</b>; nếu không thì <b>tạo một thread mới cho mỗi tác vụ</b>. Common pool có số CPU trừ 1 thread. Lab J14, 20 tác vụ: JDK 21 trên 1 và 2 CPU tạo <b>20 thread mới</b>, JDK 11 trên 2 CPU cũng vậy; 4 CPU chạy trên 3 worker của common pool, mất 1.405 ms.',
  trap: 'Trên 1–2 CPU, một đợt tải lớn có thể tạo hàng nghìn thread. Trên 3 CPU trở lên, mọi tác vụ chen vào common pool dùng chung với parallelStream của cả ứng dụng. Cách chữa chung: luôn truyền executor có giới hạn.',
  src: 'Concurrency §4',
  draw: c => {
    const rows = [['1 CPU, JDK 21', '1 thread', '20 thread mới', 206], ['2 CPU, JDK 21', '1 thread', '20 thread mới', 205], ['2 CPU, JDK 11', '1 thread', '20 thread mới', 210], ['4 CPU, JDK 21', '3 thread', '3 worker common pool', 1405]];
    let out = T(14, 34, 'Lab J14: 20 tác vụ runAsync không truyền executor', {bold: true, size: 14});
    ['Container', 'Common pool', 'Tác vụ chạy trên', 'Thời gian'].forEach((h, i) => { out += T([14, 180, 320, 560][i], 70, h, {size: 12, bold: true}); });
    rows.forEach((r, j) => r.forEach((v, i) => { out += g(c.anim, T([14, 180, 320, 560][i], 104 + j * 38, i === 3 ? fmt(v) + ' ms' : v, {size: 13, bold: i === 2 && j < 3, fill: i === 2 && j < 3 ? 'var(--acc)' : 'currentColor'}), j * 0.1); }));
    return out;
  }},
 {t: 'Virtual thread: chặn thì nhả carrier',
  p: 'Virtual thread chạy trên vài <b>carrier thread</b> (mặc định bằng số CPU). Khi nó chặn ở I/O, JVM chép stack của nó ra heap và trả carrier cho virtual thread khác; dữ liệu về thì một carrier bất kỳ chạy tiếp. Lab J5: 10.000 tác vụ chờ 100 ms. Pool 200 platform thread: <b>5.034 ms</b> (50 lượt). Virtual thread: <b>141 ms</b>.',
  trap: 'Virtual thread không chạy nhanh hơn. 10.000 virtual thread tính toán trên 2 CPU vẫn chỉ chạy 2 việc cùng lúc. Lợi ích chỉ đến khi tác vụ chờ.',
  src: 'Virtual threads §1, §2',
  draw: c => {
    let out = T(14, 34, 'Lab J5: 10.000 tác vụ × Thread.sleep(100)', {bold: true, size: 14});
    [['Pool 200 platform thread', 5034, 'var(--acc)'], ['Virtual thread mỗi tác vụ', 141, 'var(--ok)']].forEach(([n, ms, col], i) => {
      out += T(14, 80 + i * 80, n, {size: 13, bold: true}) + g(c.anim, `<rect x="14" y="${92 + i * 80}" width="${Math.max(6, ms * 0.11)}" height="30" fill="${col}"/>` + T(28 + Math.max(6, ms * 0.11), 113 + i * 80, fmt(ms) + ' ms', {size: 13, bold: true}), i * 0.2);
    });
    return out + T(14, 270, 'Pool: 10.000 / 200 = 50 lượt × 100 ms. Virtual thread: cả 10.000 cùng chờ.', {size: 12, fill: 'var(--mute)'});
  }},
 {t: 'Pinning trên JDK 21: chặn trong synchronized giữ luôn carrier',
  p: 'Trên JDK 21, virtual thread chặn bên trong khối <code>synchronized</code> <b>không unmount được</b>: carrier đứng chờ theo, và bộ lập lịch không tạo carrier bù. Lab J5: 2 carrier, 200 virtual thread, mỗi thread chặn 100 ms trong một khóa riêng. <code>synchronized</code>: <b>10.009 ms</b> (200 / 2 × 100 ms). <code>ReentrantLock</code>: <b>100 ms</b>.',
  trap: 'synchronized quanh một phép tính ngắn không chặn thì vô hại. Thứ cần đổi là synchronized bao quanh I/O, kể cả trong thư viện. Tìm bằng -Djdk.tracePinnedThreads=short hoặc sự kiện JFR jdk.VirtualThreadPinned. JDK 24 bỏ phần lớn trường hợp này (JEP 491).',
  src: 'Virtual threads §4.1',
  draw: c => {
    let out = T(14, 34, 'Lab J5: 2 carrier, 200 virtual thread chặn 100 ms trong khóa', {bold: true, size: 14});
    [['synchronized (bị ghim)', 10009, 'var(--acc)'], ['ReentrantLock', 100, 'var(--ok)']].forEach(([n, ms, col], i) => {
      out += T(14, 80 + i * 80, n, {size: 13, bold: true}) + g(c.anim, `<rect x="14" y="${92 + i * 80}" width="${Math.max(6, ms * 0.055)}" height="30" fill="${col}"/>` + T(28 + Math.max(6, ms * 0.055), 113 + i * 80, fmt(ms) + ' ms', {size: 13, bold: true}), i * 0.2);
    });
    return out;
  }},
 {t: 'Hết giới hạn thread, giới hạn chuyển sang pool kết nối',
  p: 'Với pool platform thread, số thread tự giới hạn số truy vấn đồng thời. Với virtual thread, giới hạn đó biến mất, và <b>pool kết nối database</b> là chỗ duy nhất còn lại. Lab J11: HikariCP 10 kết nối, 100 virtual thread, mỗi truy vấn 200 ms: chạy thành 10 đợt, người cuối chờ 2.032 ms. Chương 7 đi sâu vào phần này.',
  trap: 'Tăng maximumPoolSize lên hàng trăm để "chữa" chỉ chuyển hàng đợi sang database.',
  src: 'JDBC §6.2',
  draw: c => {
    let out = T(14, 34, 'Lab J11: 100 virtual thread, 10 kết nối, truy vấn 200 ms', {bold: true, size: 14});
    for (let w = 0; w < 10; w++) out += g(c.anim, `<rect x="${14 + w * 62}" y="70" width="56" height="${20 + w * 16}" fill="${w ? 'var(--soft)' : 'var(--acc)'}" stroke="currentColor"/>` + T(42 + w * 62, 70 + 36 + w * 16 - 4, 'đợt ' + (w + 1), {anchor: 'middle', size: 11}), w * 0.05);
    return out + g(c.anim, T(14, 270, 'Chiều cao cột: thời gian chờ lấy kết nối. Đợt 10 chờ khoảng 1,8 s; đo: 2.032 ms.', {size: 13}), 0.5);
  }},
];

/* ThreadPoolExecutor model (Concurrency §3): all tasks submitted at once, execute() steps in order.
   Matches the three measured cases of lab J8 (core 2, max 10, 50 tasks of 200 ms). */
let st = {core: 2, max: 10, queue: 'unbounded', cap: 10, tasks: 50, ms: 200};
function simulate(s){
  let threads = 0, queued = 0, rejected = 0;
  const cap = s.queue === 'unbounded' ? Infinity : s.queue === 'sync' ? 0 : s.cap;
  for (let i = 0; i < s.tasks; i++){
    if (threads < s.core) threads++;
    else if (queued < cap) queued++;
    else if (threads < s.max) threads++;
    else rejected++;
  }
  const accepted = s.tasks - rejected;
  return {threads, queued, rejected, time: Math.ceil(accepted / Math.max(threads, 1)) * s.ms};
}
const J8 = {unbounded: '2 thread, 0 bị từ chối, 5.005 ms', bounded: '10 thread, 30 bị từ chối, 402 ms', sync: '10 thread, 40 bị từ chối, 201 ms'};
function upd(root){
  ['core', 'max', 'cap', 'tasks'].forEach(k => { root.querySelector('#c4' + k).value = st[k]; root.querySelector('#c4' + k + 'v').textContent = st[k]; });
  root.querySelectorAll('[data-q]').forEach(b => b.setAttribute('aria-pressed', b.dataset.q === st.queue));
  root.querySelector('#c4capwrap').hidden = st.queue !== 'bounded';
  const r = simulate(st);
  const lab = st.core === 2 && st.max === 10 && st.tasks === 50 && (st.queue !== 'bounded' || st.cap === 10);
  const warn = st.queue === 'unbounded' && st.max > st.core ? ' max = ' + st.max + ' không bao giờ được dùng.' : '';
  root.querySelector('#c4out').innerHTML = `<p class="status ${r.rejected ? 'mid' : r.threads < st.max && st.queue === 'unbounded' ? 'no' : 'yes'}">${r.threads} thread · ${r.queued} xếp hàng · ${r.rejected} bị từ chối</p>` +
    `<p>Thời gian xong các tác vụ được nhận: khoảng ${fmt(r.time)} ms (mô hình: tác vụ ${st.ms} ms, gửi cùng lúc).${warn}</p>` +
    `<p class="muted small">${lab ? 'Đúng cấu hình lab J8, số đo: ' + J8[st.queue] + '.' : 'Chưa chạy trong lab; mô hình dùng ba bước của ThreadPoolExecutor.execute() và cho ra đúng ba số đo của lab J8.'}</p>`;
}

CH.push({
  id: 'pool', short: 'Pool và virtual thread', vb: '0 0 720 300', title: 'Thread pool, CompletableFuture và virtual thread',
  hook: 'core, max, hàng đợi, từ chối, common pool, thread mỗi tác vụ, carrier, pinning',
  lede: 'Pool không chạy như tên tham số gợi ý, CompletableFuture mặc định hỏng khác nhau tùy số CPU, và virtual thread chỉ giúp khi đúng loại việc. Mỗi điều ở đây là một cấu hình hay gặp trong code thật, kèm số đo.',
  steps,
  need: [{src: 'Chương 3', t: 'happens-before và vì sao dữ liệu dùng chung cần đồng bộ'}],
  goals: ['Đoán đúng một ThreadPoolExecutor sẽ dùng bao nhiêu thread và từ chối bao nhiêu tác vụ', 'Tránh hai kiểu hỏng của CompletableFuture không truyền executor', 'Biết khi nào virtual thread có ích và khi nào bị ghim'],
  next: 'Thread chia sẻ dữ liệu qua các collection. Collection hay dùng nhất, HashMap, có những hành vi ẩn: resize, chuyển bucket thành cây, và một lần xóa trong vòng lặp không báo lỗi mà bỏ sót phần tử.',
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: pool của bạn sẽ làm gì?</h2>
    <p>Mọi tác vụ được gửi cùng lúc, mỗi tác vụ chạy ${st.ms} ms.</p>
    <div class="grid3">
      <div><label for="c4core">core: <b id="c4corev"></b></label><input type="range" id="c4core" min="1" max="20"></div>
      <div><label for="c4max">max: <b id="c4maxv"></b></label><input type="range" id="c4max" min="1" max="50"></div>
      <div><label for="c4tasks">Số tác vụ: <b id="c4tasksv"></b></label><input type="range" id="c4tasks" min="1" max="500"></div>
    </div>
    <div class="row" style="margin-top:8px"><span>Hàng đợi:</span><button data-q="unbounded">LinkedBlockingQueue (không giới hạn)</button><button data-q="bounded">ArrayBlockingQueue(n)</button><button data-q="sync">SynchronousQueue</button></div>
    <div id="c4capwrap"><label for="c4cap">Sức chứa hàng đợi: <b id="c4capv"></b></label><input type="range" id="c4cap" min="1" max="200"></div>
    <div class="card" id="c4out" style="margin-top:12px"></div>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Pool core 8, max 64, hàng đợi LinkedBlockingQueue mặc định. Dưới tải, dashboard chỉ thấy 8 thread bận và độ trễ tăng dần. Vì sao không lên 64?', 'Hàng đợi không giới hạn không bao giờ đầy, nên bước tạo thêm thread tới max không bao giờ xảy ra (lab J8: dừng ở core). Dùng hàng đợi có giới hạn, hoặc đặt core bằng số thread thật sự muốn.', 'Bước 2–3'],
       ['Dịch vụ chạy trên pod 2 CPU. Thread dump thấy hàng trăm thread tên Thread-N khi tải cao. Nghi gì?', 'CompletableFuture.supplyAsync không truyền executor: common pool chỉ có 1 thread nên mỗi tác vụ được chạy trên một thread mới (lab J14: 20 tác vụ, 20 thread). Truyền executor có giới hạn.', 'Bước 5'],
       ['Bật virtual thread cho dịch vụ gọi một thư viện cũ có synchronized quanh lời gọi HTTP. Throughput giảm. Vì sao?', 'Pinning trên JDK 21: virtual thread chặn trong synchronized giữ luôn carrier, nên chỉ chạy được số việc bằng số carrier (lab J5: 10 s thay vì 100 ms). Đổi sang ReentrantLock hoặc nâng thư viện.', 'Bước 7']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c4) st = extra.c4;
    ['core', 'max', 'cap', 'tasks'].forEach(k => root.querySelector('#c4' + k).addEventListener('input', e => {
      st[k] = +e.target.value;
      if (k === 'core' && st.max < st.core) st.max = st.core;
      if (k === 'max' && st.core > st.max) st.core = st.max;
      upd(root); save();
    }));
    root.querySelectorAll('[data-q]').forEach(b => b.addEventListener('click', () => { st.queue = b.dataset.q; upd(root); save(); }));
    upd(root);
  },
  state: () => ({c4: st}),
});
}
