/* Chapter 2: heap and GC. Sources: runtime_data_areas §3.1, §3.2; gc §2.1, §3, §4, §6, §7; labs J0 (r7), J3 (r7). */
{
const {T, box, arrow, chip, g, fmt} = L;

/* Lab J3 run r7, first run of each configuration (GC §4). Times in seconds out of 10 s. */
const J3 = {
  A: [['Serial', 8.3, 4.1, 35.7, 0], ['Parallel', 7.6, 3.6, 21.4, 0], ['G1', 10.9, 2.0, 17.0, 0], ['ZGC thế hệ', 8.0, 0.014, 0.42, 0]],
  B: [['Serial', 3.8, 7.0, 106, 0], ['Parallel', 3.6, 7.0, 66, 0], ['G1', 3.4, 6.9, 61, 0], ['ZGC thế hệ', 3.1, 0.007, 0.12, 4.8]],
};
function scenario(c, key, title){
  let out = T(14, 34, title, {bold: true, size: 14}) + T(14, 58, 'Thời gian thread ứng dụng bị chặn trong 10 giây (pause + allocation stall), lần chạy 1', {size: 12, fill: 'var(--mute)'});
  J3[key].forEach(([n, thr, pause, mx, stall], i) => {
    const y = 84 + i * 52, wp = Math.max(2, pause * 52), ws = stall * 52;
    out += T(14, y + 20, n, {size: 13, bold: true});
    out += g(c.anim, `<rect x="120" y="${y + 2}" width="${wp}" height="26" fill="var(--acc)"/>` + (ws ? `<rect x="${120 + wp}" y="${y + 2}" width="${ws}" height="26" fill="var(--warn)"/>` : '') +
      T(130 + wp + ws, y + 20, (pause < 0.1 ? pause.toLocaleString('vi-VN') : pause.toLocaleString('vi-VN', {minimumFractionDigits: 1})) + ' s' + (stall ? ' + ' + stall.toLocaleString('vi-VN') + ' s stall' : '') + ' · ' + thr.toLocaleString('vi-VN') + ' triệu op/s', {size: 12}), i * 0.1);
  });
  return out;
}

const steps = [
 {t: 'Không đặt -Xmx: heap bằng 25% giới hạn container',
  p: 'JDK 21 đọc giới hạn bộ nhớ của container và lấy <b>25%</b> làm heap tối đa (<code>MaxRAMPercentage = 25</code>), 1,5625% làm heap ban đầu. Lab J0: container 2 GB có heap tối đa <b>512 MB</b>, 8 GB có 2.048 MB. Java 11 cho đúng cùng các con số.',
  trap: '-XX:MaxRAMPercentage chỉ có tác dụng khi không đặt -Xmx. Đặt cả hai thì -Xmx thắng.',
  src: 'Runtime Data Areas §3.1',
  draw: c => {
    const rows = [['1 GB', 256], ['2 GB', 512], ['8 GB', 2048]];
    let out = T(14, 34, 'Lab J0: heap tối đa theo giới hạn bộ nhớ của container', {bold: true, size: 14});
    rows.forEach(([lim, h], i) => {
      const y = 70 + i * 66, full = lim === '8 GB' ? 480 : lim === '2 GB' ? 120 : 60;
      out += T(14, y + 20, lim, {size: 13, bold: true}) + g(c.anim, `<rect x="80" y="${y}" width="${full}" height="30" fill="var(--soft)" stroke="currentColor"/>` +
        `<rect x="80" y="${y}" width="${full / 4}" height="30" fill="var(--acc)"/>` + T(90 + full, y + 20, 'heap ' + fmt(h) + ' MB', {size: 12, bold: true}), i * 0.15);
    });
    return out + T(14, 280, 'Phần tô đậm là heap: một phần tư giới hạn.', {size: 12, fill: 'var(--mute)'});
  }},
 {t: 'Heap không phải toàn bộ bộ nhớ của tiến trình',
  p: 'Container bị kernel giết (OOMKilled) theo <b>tổng</b> bộ nhớ, không theo heap. Ngoài heap còn có Metaspace (mặc định không giới hạn), code cache (dành sẵn 240 MB), stack 1 MB mỗi thread, buffer native. Vì vậy đặt <code>-Xmx</code> bằng đúng giới hạn container là sai: tiến trình bị giết mà không có <code>OutOfMemoryError</code> nào để đọc.',
  trap: 'Giá trị MaxRAMPercentage 50–75 hay gặp là kinh nghiệm, không phải đặc tả. Đo phần ngoài heap bằng Native Memory Tracking trên chính ứng dụng trước khi chọn.',
  src: 'Runtime Data Areas §3.2',
  draw: c => {
    const parts = [['Heap', 330, 'var(--accbg)'], ['Metaspace', 90, 'var(--soft)'], ['Code cache', 90, 'var(--soft)'], ['Stack thread', 80, 'var(--soft)'], ['Native', 60, 'var(--soft)']];
    let out = T(14, 34, 'Một tiến trình JVM trong container', {bold: true, size: 14});
    let x = 14;
    parts.forEach(([n, w, f], i) => { out += g(c.anim, `<rect x="${x}" y="70" width="${w}" height="70" fill="${f}" stroke="currentColor" stroke-width="2"/>` + T(x + w / 2, 110, n, {anchor: 'middle', size: 12}), i * 0.08); x += w; });
    out += g(c.anim, `<line x1="${14 + 560}" y1="56" x2="${14 + 560}" y2="160" stroke="var(--acc)" stroke-width="3" stroke-dasharray="6 5"/>` + T(14 + 560, 178, 'giới hạn container', {anchor: 'middle', size: 12, fill: 'var(--acc)', bold: true}), 0.4) +
      g(c.anim, T(14, 226, '-Xmx = giới hạn: heap đầy thì phần bên phải tràn qua vạch, kernel giết tiến trình.', {size: 13}) + T(14, 250, 'Không có OutOfMemoryError, không có heap dump: chỉ có trạng thái OOMKilled.', {size: 13, fill: 'var(--acc)'}), 0.55);
    return out;
  }},
 {t: 'Phần lớn object chết rất trẻ, nên heap chia làm hai',
  p: 'Một request tạo hàng nghìn object tạm, xong request là chúng thành rác. HotSpot chia heap thành <b>young</b> (Eden và hai Survivor) và <b>old</b>. Dọn young chỉ tốn thời gian theo số object <b>còn sống</b>: chép số ít còn sống sang Survivor, bỏ cả Eden. Object sống qua đủ lần dọn (tối đa 15, lab J0) thì lên old.',
  trap: '"Object sống lâu thì tốn GC" là ngược. Thứ tốn là object sống vừa đủ lâu để bị chép qua Survivor, lên old, rồi mới chết ở đó.',
  src: 'GC §2.1',
  draw: c => {
    let out = T(14, 34, 'Đường đi của một object', {bold: true, size: 14});
    const z = [['Eden', 14, 200, 'object mới'], ['Survivor', 240, 160, 'sống qua 1 lần dọn'], ['Old', 426, 280, 'đủ tuổi (tối đa 15)']];
    z.forEach(([n, x, w, d], i) => { out += g(c.anim, box(x, 64, w, 90, i === 2 ? {dash: true} : {}) + T(x + w / 2, 98, n, {anchor: 'middle', bold: true}) + T(x + w / 2, 124, d, {anchor: 'middle', size: 12, fill: 'var(--mute)'}) + (i < 2 ? arrow(x + w + 2, 110, z[i + 1][1] - 4, 110) : ''), i * 0.15); });
    out += g(c.anim, T(14, 200, 'Dọn young: Eden đầy rác dọn rất nhanh, vì chỉ chép phần còn sống.', {size: 13}) +
      T(14, 226, 'Cái giá nằm ở object còn sống lúc dọn, không ở số object đã chết.', {size: 13, fill: 'var(--acc)', bold: true}), 0.45);
    return out;
  }},
 {t: 'JVM tự chọn collector theo CPU và bộ nhớ',
  p: 'Nếu máy là <b>server-class</b> (ít nhất 2 CPU và ít nhất 2 GB trừ 256 MB) thì JVM chọn G1; nếu không, chọn <b>Serial</b>, collector dừng toàn bộ và dọn bằng một thread. Trong container, CPU và bộ nhớ là giới hạn của container. Lab J0: 1 CPU / 2 GB chạy Serial (thiếu CPU); 2 CPU / 1 GB cũng Serial (thiếu bộ nhớ).',
  trap: 'Pod Kubernetes đặt limits.cpu: 1 chạy Serial GC nếu không chỉ định GC, dù heap vài GB. Java 11 chọn y hệt.',
  src: 'GC §3',
  draw: c => {
    const rows = [['1 CPU, 1 GB', 'Serial'], ['1 CPU, 2 GB', 'Serial (thiếu CPU)'], ['2 CPU, 1 GB', 'Serial (thiếu bộ nhớ)'], ['2 CPU, 2 GB', 'G1'], ['4 CPU, 8 GB', 'G1']];
    let out = T(14, 34, 'Lab J0, không chỉ định GC (JDK 21 và 11 như nhau)', {bold: true, size: 14});
    rows.forEach(([a, b], i) => { out += g(c.anim, T(14, 76 + i * 42, a, {size: 13}) + chip(170, 58 + i * 42, 200, b, {fill: b === 'G1' ? 'var(--panel)' : 'var(--accbg)', stroke: b === 'G1' ? 'var(--ok)' : 'var(--acc)'}), i * 0.08); });
    return out + T(400, 120, 'Server-class =', {size: 13, bold: true}) + T(400, 144, 'ít nhất 2 CPU', {size: 13}) + T(400, 168, 'và ít nhất 1.792 MB', {size: 13});
  }},
 {t: 'Kịch bản A: object chết trẻ, trường hợp GC thích',
  p: 'Ngoài Serial và G1 còn hai collector: <b>Parallel</b> (dừng toàn bộ nhưng nhiều thread cùng dọn, ưu tiên thông lượng) và <b>ZGC</b> (gần như mọi việc chạy song song với ứng dụng, pause dưới mili giây). Lab J3: heap cố định 768 MB, 2 CPU, 10 giây. Ở kịch bản A, mỗi object sống khoảng 5 ms, chết trước lần dọn young kế tiếp. <b>G1</b> có thông lượng cao nhất (10,9 triệu thao tác/giây) với pause lâu nhất 17 ms. <b>ZGC</b> chỉ dừng tổng cộng 0,014 giây, pause dưới 0,5 ms, đổi lại thông lượng thấp hơn vì dọn song song và tranh CPU.',
  trap: 'Đây là một tải tổng hợp, mỗi cấu hình chạy hai lần, không phải benchmark. Phần đáng tin là tính chất, không phải thứ hạng.',
  src: 'GC §4',
  draw: c => scenario(c, 'A', 'Lab J3, kịch bản A: cửa sổ 50.000 object, sống khoảng 5 ms')},
 {t: 'Kịch bản B: object sống vừa đủ lâu, mọi collector khổ',
  p: 'Chỉ đổi một thứ: object sống khoảng 60 ms, gần bằng khoảng cách giữa hai lần dọn young. Mỗi lần dọn phải chép phần lớn cửa sổ, nhiều object lên old rồi mới chết, kéo theo Full GC. Serial, Parallel, G1 dừng khoảng <b>7 trên 10 giây</b>. ZGC không có pause dài nhưng thread ứng dụng bị <b>allocation stall</b> khoảng <b>4,8 giây</b>, lần dài nhất 66 ms.',
  trap: 'Allocation stall không phải pause: các thread khác vẫn chạy. Nhưng với thread bị chặn, request vẫn đứng. Theo dõi ZGC mà chỉ đếm pause là bỏ sót đúng thứ làm p99 xấu.',
  src: 'GC §4',
  draw: c => scenario(c, 'B', 'Lab J3, kịch bản B: cửa sổ 200.000 object, sống khoảng 60 ms')},
 {t: 'Một dòng GC log cho biết object chết trẻ hay không',
  p: 'Hai dòng G1 thật từ lab J3: ở A, một lần dọn young đưa heap từ 496 MB về <b>86 MB</b> trong 9 ms, vì gần như mọi thứ là rác. Ở B, chỉ từ 508 MB về <b>434 MB</b> trong 19 ms, vì phần lớn object còn sống và phải chép. Tỉ lệ "trước → sau" của young GC là cách nhanh nhất để biết tuổi thọ object.',
  trap: 'Heap sau GC tăng dần theo thời gian là dấu hiệu rò bộ nhớ hoặc dữ liệu sống tăng. Xuất hiện Pause Full ở G1 là dấu hiệu heap quá chật hoặc object sống vừa bị đẩy lên old quá nhanh.',
  src: 'GC §6',
  draw: c => {
    const rows = [['A', 496, 86, '9,208 ms', 'var(--ok)'], ['B', 508, 434, '19,208 ms', 'var(--acc)']];
    let out = T(14, 34, 'Lab J3 r7, G1: Pause Young (Normal), heap 768 MB', {bold: true, size: 14});
    rows.forEach(([k, a, b, t, col], i) => {
      const y = 72 + i * 100;
      out += T(14, y, 'Kịch bản ' + k + ': ' + a + 'M->' + b + 'M(768M) ' + t, {size: 13, bold: true});
      out += g(c.anim, `<rect x="14" y="${y + 14}" width="${a * 0.9}" height="26" fill="var(--soft)" stroke="currentColor"/>` + `<rect x="14" y="${y + 14}" width="${b * 0.9}" height="26" fill="${col}"/>` +
        T(24 + a * 0.9, y + 32, 'bỏ được ' + (a - b) + ' MB', {size: 12}), i * 0.2);
    });
    return out;
  }},
 {t: 'Cách chữa kịch bản B không phải đổi collector',
  p: 'Quy trình chỉnh GC: đặt mục tiêu bằng số, đo dữ liệu sống và tuổi thọ object, để mặc định trước, đổi một thứ mỗi lần. Với kịch bản B, chọn collector khác chỉ đổi dạng độ trễ (pause thành stall). Cách chữa là <b>giảm số object sống vừa đủ lâu hoặc giảm tốc độ cấp phát</b>: cache có giới hạn, tái dùng buffer, xử lý theo luồng thay vì gom.',
  trap: 'Cho thêm heap để collector có khoảng đệm hợp lý theo cơ chế, nhưng lab chưa đo trường hợp đó. Coi nó là giả thuyết cần đo, không phải kết luận.',
  src: 'GC §7, §4',
  draw: c => {
    const s = ['1. Mục tiêu bằng số: p99, thông lượng, ngân sách RAM', '2. Đo dữ liệu sống và tỉ lệ trước → sau của young GC', '3. Để mặc định (G1 trên server-class), chỉ đổi khi log cho thấy cần', '4. Đổi một thứ mỗi lần, đo lại', '5. Kịch bản B: giảm object sống vừa, giảm cấp phát'];
    let out = T(14, 34, 'Quy trình chỉnh GC', {bold: true, size: 14});
    s.forEach((a, i) => { out += g(c.anim, box(14, 54 + i * 50, 620, 40, i === 4 ? {stroke: 'var(--acc)', sw: 3} : {}) + T(28, 79 + i * 50, a, {size: 13}), i * 0.08); });
    return out;
  }},
];

/* Container sizing (GC §3, Runtime Data Areas §3.1). Cases run in lab J0 are marked as measured. */
const MEASURED = ['1-1024', '1-2048', '2-1024', '2-2048', '4-8192'];
let st = {cpu: 1, mem: 2048, pct: 25};
function upd(root){
  root.querySelectorAll('[data-cpu]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.cpu === st.cpu));
  root.querySelectorAll('[data-mem]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.mem === st.mem));
  root.querySelectorAll('[data-pct]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.pct === st.pct));
  const server = st.cpu >= 2 && st.mem >= 2048 - 256;
  const heap = Math.round(st.mem * st.pct / 100);
  const measured = st.pct === 25 && MEASURED.includes(st.cpu + '-' + st.mem);
  const why = server ? 'Đạt server-class (ít nhất 2 CPU và ít nhất 1.792 MB).' :
    'Không đạt server-class: ' + [st.cpu < 2 ? 'dưới 2 CPU' : '', st.mem < 1792 ? 'dưới 1.792 MB bộ nhớ' : ''].filter(Boolean).join(' và ') + '.';
  root.querySelector('#c2out').innerHTML = `<p class="status ${server ? 'yes' : 'no'}">GC được chọn: ${server ? 'G1' : 'Serial'}</p><p>${why}</p>` +
    `<p><b>Heap tối đa:</b> ${fmt(heap)} MB (${st.pct}% của ${fmt(st.mem)} MB). Phần còn lại, ${fmt(st.mem - heap)} MB, dành cho Metaspace, code cache, stack và bộ nhớ native.</p>` +
    `<p class="muted small">${measured ? 'Cấu hình này đã chạy trong lab J0 (run r7), kết quả khớp.' : 'Tính theo quy tắc ở GC §3 và Runtime Data Areas §3.1; cấu hình này chưa chạy trong lab.'}` +
    `${!server ? ' Muốn G1 mà không thêm CPU: chỉ định -XX:+UseG1GC.' : ''}${st.pct > 50 ? ' Trên 50%: đo phần ngoài heap bằng Native Memory Tracking trước, kẻo OOMKilled.' : ''}</p>`;
}

CH.push({
  id: 'gc', short: 'Heap và GC', vb: '0 0 720 310', title: 'Heap, GC và cấu hình mà JVM tự chọn',
  hook: 'heap 25%, OOMKilled, young và old, Serial hay G1, ZGC, allocation stall, GC log',
  lede: 'JVM tự quyết định heap lớn bao nhiêu và dùng collector nào, dựa trên giới hạn của container. Chương này cho thấy các quyết định đó bằng số đo, rồi đặt bốn collector vào hai kịch bản chỉ khác nhau ở tuổi thọ object.',
  steps,
  need: [{src: 'Chương 1', t: 'object nằm trên heap, và JIT có thể bỏ việc cấp phát'}],
  goals: ['Đoán được JVM chọn GC nào và heap bao nhiêu cho một cấu hình pod', 'Giải thích vì sao đặt -Xmx bằng giới hạn container dẫn tới OOMKilled', 'Đọc tỉ lệ trước → sau của young GC để biết object chết trẻ hay không'],
  next: 'GC dọn object không còn ai dùng. Nhưng khi hai thread cùng dùng một object, thread này ghi thì thread kia có thấy không? Câu trả lời ngắn gọn: không chắc, trừ khi có happens-before.',
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: pod của bạn chạy GC nào, heap bao nhiêu?</h2>
    <div class="row"><span>CPU (limits.cpu):</span>${[1, 2, 4].map(n => `<button data-cpu="${n}">${n}</button>`).join('')}</div>
    <div class="row" style="margin-top:8px"><span>Bộ nhớ (limits.memory):</span>${[[1024, '1 GB'], [1536, '1,5 GB'], [2048, '2 GB'], [4096, '4 GB'], [8192, '8 GB']].map(([m, n]) => `<button data-mem="${m}">${n}</button>`).join('')}</div>
    <div class="row" style="margin-top:8px"><span>-XX:MaxRAMPercentage:</span>${[25, 50, 75].map(n => `<button data-pct="${n}">${n}${n === 25 ? ' (mặc định)' : ''}</button>`).join('')}</div>
    <div class="card" id="c2out" style="margin-top:12px"></div>
    <p class="note">Không đặt -Xmx và không chỉ định GC. Quy tắc: GC §3; heap: Runtime Data Areas §3.1.</p>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Pod 1 CPU / 4 GB, không có cờ JVM nào. Dịch vụ có pause hàng trăm mili giây theo nhịp. Nghi gì đầu tiên?', 'Serial GC: 1 CPU không đạt server-class nên JVM chọn Serial, dừng toàn bộ và dọn bằng một thread. Kiểm bằng jcmd &lt;pid&gt; VM.flags. Sửa bằng 2 CPU hoặc chỉ định GC rõ ràng.', 'Bước 4'],
       ['Đổi từ G1 sang ZGC, dashboard báo pause gần 0 nhưng p99 không giảm. Có thể vì sao?', 'Allocation stall: khi object sống vừa đủ lâu và tốc độ cấp phát cao, ZGC dọn không kịp và chặn thread đang cấp phát (lab J3 kịch bản B: khoảng 4,8 s trong 10 s). Đếm dòng Allocation Stall trong GC log.', 'Bước 6'],
       ['Young GC: 1200M->1100M, liên tục. Bạn kết luận gì về object của ứng dụng?', 'Phần lớn object còn sống lúc dọn young: chúng sống vừa đủ lâu (như kịch bản B). Tìm nguồn giữ object qua nhiều request (cache không giới hạn, buffer gom) trước khi nghĩ tới đổi collector.', 'Bước 7–8']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c2) st = extra.c2;
    root.querySelectorAll('[data-cpu]').forEach(b => b.addEventListener('click', () => { st.cpu = +b.dataset.cpu; upd(root); save(); }));
    root.querySelectorAll('[data-mem]').forEach(b => b.addEventListener('click', () => { st.mem = +b.dataset.mem; upd(root); save(); }));
    root.querySelectorAll('[data-pct]').forEach(b => b.addEventListener('click', () => { st.pct = +b.dataset.pct; upd(root); save(); }));
    upd(root);
  },
  state: () => ({c2: st}),
});
}
