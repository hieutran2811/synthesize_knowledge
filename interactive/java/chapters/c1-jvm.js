/* Chapter 1: from .java to machine code. Sources: runtime_data_areas §1, §2.1, §5; classloader §2, §4; jit_compiler §2, §3.2;
   labs J0 (r7), J4 (r1), J7 (r4). */
{
const {T, box, arrow, chip, g, fmt} = L;

function lane(x, y, w, h, title, lines, o = {}){
  let out = box(x, y, w, h, o) + T(x + 12, y + 24, title, {bold: true, size: 14});
  lines.forEach((s, i) => { out += T(x + 12, y + 50 + i * 21, s, {size: 12, fill: o.mute ? 'var(--mute)' : 'currentColor'}); });
  return out;
}

const steps = [
 {t: 'javac biên dịch ra bytecode, không ra mã máy',
  p: '<code>javac</code> biến file <code>.java</code> thành file <code>.class</code> chứa <b>bytecode</b>: lệnh cho một máy ảo dùng stack, không phụ thuộc CPU. <code>a + b</code> thành bốn lệnh: đẩy <code>a</code>, đẩy <code>b</code>, cộng hai giá trị trên đỉnh stack, trả về.',
  trap: 'Bytecode chạy được trên mọi CPU, nhưng tốc độ không đến từ bytecode. Nó đến từ JIT, phần biên dịch lúc chạy (bước 4–5).',
  src: 'Runtime Data Areas §5',
  draw: c => lane(14, 60, 200, 120, 'Calc.java', ['static int add(int a,', '               int b) {', '  return a + b; }']) +
    g(c.anim, arrow(220, 120, 290, 120) + T(255, 108, 'javac', {anchor: 'middle', size: 12, bold: true})) +
    g(c.anim, lane(296, 60, 200, 140, 'Calc.class', ['iload_0   (đẩy a)', 'iload_1   (đẩy b)', 'iadd      (cộng)', 'ireturn   (trả về)'], {stroke: 'var(--acc)', sw: 3}), 0.2) +
    g(c.anim, arrow(502, 120, 560, 120) + lane(566, 60, 140, 120, 'JVM', ['Linux x86', 'Linux ARM', 'Windows'], {mute: true}), 0.4) +
    T(14, 250, 'Cùng một file .class chạy trên mọi JVM. Xem bytecode bằng javap -c Calc.class', {size: 13, fill: 'var(--mute)'})},
 {t: 'ClassLoader nạp class khi cần, theo ba bước',
  p: 'JVM không nạp mọi class lúc khởi động. Lần đầu code cần một class, ClassLoader tìm byte của nó (<b>load</b>), kiểm tra và cấp chỗ cho field static (<b>link</b>), rồi chạy static initializer đúng một lần (<b>initialize</b>). Lab J7: <code>loadClass</code> chỉ nạp, static initializer <b>chưa</b> chạy; <code>Class.forName</code> mới chạy nó.',
  trap: 'Static initializer ném exception thì lần đầu thấy ExceptionInInitializerError, mọi lần sau là NoClassDefFoundError. Nguyên nhân thật nằm ở lỗi đầu tiên trong log.',
  src: 'ClassLoader §2',
  draw: c => {
    const s = [['Load', 'tìm byte, dựng Class'], ['Link', 'verify, prepare, resolve'], ['Initialize', 'chạy static { }, một lần']];
    let out = T(14, 34, 'Lab J7: thứ tự in ra', {bold: true, size: 14});
    s.forEach(([a, b], i) => { out += g(c.anim, box(14 + i * 236, 60, 210, 80, i === 2 ? {stroke: 'var(--acc)', sw: 3} : {}) + T(119 + i * 236, 92, a, {anchor: 'middle', bold: true}) + T(119 + i * 236, 116, b, {anchor: 'middle', size: 12}) + (i < 2 ? arrow(226 + i * 236, 100, 248 + i * 236, 100) : ''), i * 0.15); });
    out += g(c.anim, T(14, 186, 'step|loadClass Lazy done', {size: 13}) + T(300, 186, '← đã load, chưa initialize', {size: 12, fill: 'var(--mute)'}) +
      T(14, 214, 'init|Lazy static initializer ran', {size: 13, fill: 'var(--acc)', bold: true}) + T(300, 214, '← chỉ khi gọi Class.forName', {size: 12, fill: 'var(--mute)'}) +
      T(14, 242, 'step|forName Lazy done', {size: 13}), 0.45);
    return out;
  }},
 {t: 'Mỗi thread một stack, mọi thread chung một heap',
  p: 'Gọi method là đẩy một <b>frame</b> lên stack của thread đang chạy: tham số và biến cục bộ nằm trong frame, thread khác không thấy. Object tạo bằng <code>new</code> nằm trên <b>heap</b>, dùng chung. Thông tin class và bytecode nằm trong <b>method area</b> (HotSpot gọi là Metaspace). Mỗi thread có stack 1 MB (lab J0, cả JDK 21 lẫn 11).',
  trap: '"Kiểu nguyên thủy nằm trên stack" chỉ đúng với biến cục bộ. Field long id của một object nằm trên heap, bên trong object đó.',
  src: 'Runtime Data Areas §1, §2.1',
  draw: c => {
    let out = T(14, 34, 'handle(42L) tạo new Order()', {bold: true, size: 14});
    [0, 1].forEach(k => {
      const x = 14 + k * 170;
      out += box(x, 60, 150, 200, {dash: k === 1}) + T(x + 75, 82, k ? 'Stack thread 2' : 'Stack thread 1', {anchor: 'middle', size: 12, bold: true});
      if (!k) out += g(c.anim, box(x + 12, 150, 126, 96, {stroke: 'var(--acc)'}) + T(x + 22, 172, 'frame handle()', {size: 12, bold: true}) + T(x + 22, 196, 'id = 42', {size: 12}) + T(x + 22, 220, 'o = (tham chiếu)', {size: 12}));
      else out += T(x + 75, 110, 'không thấy id, o', {anchor: 'middle', size: 12, fill: 'var(--mute)'});
    });
    out += g(c.anim, box(380, 60, 326, 120) + T(394, 84, 'Heap (dùng chung)', {bold: true, size: 13}) + box(404, 100, 170, 60, {stroke: 'var(--acc)', sw: 3}) + T(416, 124, 'Order', {size: 12, bold: true}) + T(416, 146, 'id = 42, amount = 0', {size: 12}), 0.2) +
      g(c.anim, arrow(150, 218, 400, 132), 0.35) +
      g(c.anim, box(380, 200, 326, 60, {dash: true}) + T(394, 224, 'Method area / Metaspace', {bold: true, size: 13}) + T(394, 246, 'class Order có id, amount; bytecode của handle()', {size: 12}), 0.45);
    return out;
  }},
 {t: 'Bắt đầu bằng thông dịch, đếm số lần gọi',
  p: 'JVM chạy bytecode bằng <b>interpreter</b> (cấp 0) và đếm số lần mỗi method được gọi. Method quá <code>Tier3InvocationThreshold = 200</code> lần thì C1 biên dịch nó ở cấp 3, kèm thu profile (kiểu thật, nhánh nào hay chạy). Quá thêm <code>Tier4InvocationThreshold = 5000</code> lần ở cấp 3 thì C2 biên dịch lại thành mã tối ưu mạnh (cấp 4). Việc biên dịch trong lúc chương trình đang chạy này gọi là <b>JIT</b> (just-in-time).',
  trap: 'Ngưỡng thực tế còn co giãn theo độ bận của hàng đợi biên dịch, và vòng lặp dài được tính riêng (on-stack replacement). Đừng đoán method đã lên C2 chưa: xem bằng -XX:+PrintCompilation.',
  src: 'JIT §2',
  draw: c => {
    const lv = [['Cấp 0', 'Interpreter', 'đếm lời gọi'], ['Cấp 3', 'C1 + profile', 'sau 200 lần gọi'], ['Cấp 4', 'C2 tối ưu', 'sau 5000 lần ở cấp 3']];
    let out = T(14, 34, 'Đường thường gặp: 0 → 3 → 4 (ngưỡng đo trong lab J0)', {bold: true, size: 14});
    lv.forEach(([a, b, d], i) => { out += g(c.anim, box(14 + i * 236, 70, 210, 96, i === 2 ? {stroke: 'var(--acc)', sw: 3} : {}) + T(119 + i * 236, 98, a, {anchor: 'middle', bold: true}) + T(119 + i * 236, 122, b, {anchor: 'middle', size: 13}) + T(119 + i * 236, 146, d, {anchor: 'middle', size: 12, fill: 'var(--mute)'}) + (i < 2 ? arrow(226 + i * 236, 118, 248 + i * 236, 118) : ''), i * 0.15); });
    out += g(c.anim, T(14, 214, 'Lab J4, -XX:+PrintCompilation:', {size: 13, bold: true}) +
      T(14, 240, '81   3   JitLab::hot (17 bytes)', {size: 12}) + T(330, 240, '← C1, cấp 3', {size: 12, fill: 'var(--mute)'}) +
      T(14, 264, '84   4   JitLab::hot (17 bytes)', {size: 12, fill: 'var(--acc)', bold: true}) + T(330, 264, '← C2, cấp 4', {size: 12, fill: 'var(--mute)'}) +
      T(14, 288, '81   3   JitLab::hot   made not entrant', {size: 12}) + T(330, 288, '← bỏ bản cấp 3, từ giờ dùng bản C2', {size: 12, fill: 'var(--mute)'}), 0.45);
    return out;
  }},
 {t: 'Escape analysis: object không thoát thì không cần cấp phát',
  p: 'Nếu C2 chứng minh một object không rời khỏi method (không trả về, không gán vào field), nó giữ các field trong thanh ghi và <b>bỏ hẳn việc cấp phát</b>. Lab J4: <code>hot(i)</code> tạo <code>new Point(i, i + 1)</code> rồi chỉ đọc hai field. Mỗi vòng 10 triệu lời gọi: <b>0 byte</b> cấp phát với mặc định, <b>240.000.000 byte</b> khi tắt bằng <code>-XX:-DoEscapeAnalysis</code>.',
  trap: 'Tối ưu này mong manh: chỉ cần đưa object vào một collection hay một field, nó thoát, và cấp phát quay lại.',
  src: 'JIT §3.2',
  draw: c => {
    let out = T(14, 34, 'Lab J4: byte cấp phát mỗi vòng 10 triệu lời gọi, sau warmup', {bold: true, size: 14});
    const rows = [['Mặc định (DoEscapeAnalysis = true)', 0, '3–4 ms', 'var(--ok)'], ['-XX:-DoEscapeAnalysis', 240000000, '21–29 ms', 'var(--acc)']];
    rows.forEach(([n, b, t, col], i) => {
      const y = 76 + i * 92;
      out += T(14, y, n, {size: 13, bold: true});
      out += g(c.anim, `<rect x="14" y="${y + 12}" width="${b ? 560 : 4}" height="30" rx="4" fill="${col}"/>` + T(b ? 584 : 28, y + 33, b ? fmt(b) + ' byte' : '0 byte', {size: 13, bold: true}) + T(14, y + 62, 'thời gian mỗi vòng sau warmup: ' + t, {size: 12, fill: 'var(--mute)'}), i * 0.2);
    });
    return out;
  }},
 {t: 'Một object nhỏ tốn 24 byte',
  p: 'Con số 240.000.000 / 10 triệu = <b>24 byte</b> cho một record hai <code>int</code>: header 12 byte (mark word 8 + con trỏ class nén 4), hai field 8 byte, đệm 4 byte cho tròn bội 8. Đây là cách tính phổ biến của HotSpot 64-bit với compressed oops (lab J0: <code>UseCompressedOops = true</code>).',
  trap: 'Một Integer đóng gói tốn khoảng 16 byte để giữ 4 byte dữ liệu, nên List&lt;Integer&gt; một triệu phần tử nặng gấp nhiều lần int[]. Muốn biết layout chính xác của một class, dùng thư viện JOL.',
  src: 'Runtime Data Areas §5.2',
  draw: c => {
    const parts = [['mark word', 8, 'var(--soft)'], ['class (nén)', 4, 'var(--soft)'], ['int x', 4, 'var(--accbg)'], ['int y', 4, 'var(--accbg)'], ['đệm', 4, 'var(--panel)']];
    let out = T(14, 34, 'new Point(x, y): 24 byte trên heap', {bold: true, size: 14});
    let x = 14;
    parts.forEach(([n, b, f], i) => {
      const w = b * 28;
      out += g(c.anim, `<rect x="${x}" y="70" width="${w}" height="70" fill="${f}" stroke="currentColor" stroke-width="2"/>` + T(x + w / 2, 100, n, {anchor: 'middle', size: 12}) + T(x + w / 2, 124, b + ' byte', {anchor: 'middle', size: 12, bold: true}), i * 0.1);
      x += w;
    });
    out += T(14, 172, 'header 12 byte', {size: 12, fill: 'var(--mute)'}) + T(14 + 12 * 28, 172, 'dữ liệu 8 byte', {size: 12, fill: 'var(--mute)'}) +
      g(c.anim, T(14, 222, 'Số đo, không phải lý thuyết: 240.000.000 byte / 10.000.000 object = 24 byte (lab J4)', {size: 13, bold: true}), 0.5);
    return out;
  }},
 {t: 'Warmup: vài chục giây đầu chậm hơn hẳn',
  p: 'Trước khi method lên C2, nó chạy chậm và chưa có escape analysis. Lab J4: vòng đo đầu tiên còn cấp phát <b>450.792 byte</b>, từ vòng thứ hai trở đi là 0. Biên dịch chạy ở thread nền: container 2 CPU có <code>CICompilerCount = 2</code>, 4 CPU có 3 (lab J0). Trên máy ít CPU, giai đoạn warmup tranh CPU với chính ứng dụng.',
  trap: 'Đo hiệu năng ngay sau khi khởi động là đo interpreter và C1, không phải code sẽ chạy trong production. Đây là lý do micro-benchmark cần JMH (chương 6).',
  src: 'JIT §2, §5',
  draw: c => {
    let out = T(14, 34, 'Lab J4: byte cấp phát theo từng vòng đo', {bold: true, size: 14});
    const v = [450792, 0, 0, 0, 0];
    v.forEach((b, i) => {
      const h = b ? 150 : 3;
      out += g(c.anim, `<rect x="${40 + i * 120}" y="${230 - h}" width="70" height="${h}" fill="${b ? 'var(--acc)' : 'var(--ok)'}"/>` + T(75 + i * 120, 252, 'vòng ' + (i + 1), {anchor: 'middle', size: 12}) + T(75 + i * 120, 222 - h, b ? fmt(b) : '0', {anchor: 'middle', size: 12, bold: true}), i * 0.1);
    });
    out += T(14, 290, 'Vòng 1: method chưa lên C2. Từ vòng 2: C2 đã bỏ việc cấp phát.', {size: 13, fill: 'var(--mute)'});
    return out;
  }},
 {t: 'Danh tính của class là tên cộng loader',
  p: 'JVM nhận diện class bằng cặp <b>(tên đầy đủ, loader đã nạp nó)</b>. Lab J7: hai loader A và B cùng nạp <code>ClassLoaderLab$Plugin</code> từ cùng một thư mục. Cùng tên, cùng byte, nhưng là <b>hai class khác nhau</b>; ép kiểu giữa chúng ném <code>Cannot cast ClassLoaderLab$Plugin to ClassLoaderLab$Plugin</code>.',
  trap: 'Thông báo trông vô lý này thường do hai bản của một thư viện trên hai loader (WEB-INF/lib của webapp và lib/ chung của Tomcat), hoặc do hot reload giữ object của class cũ.',
  src: 'ClassLoader §4',
  draw: c => {
    let out = T(14, 34, 'Lab J7: same_name = true, same_class = false', {bold: true, size: 14});
    ['A', 'B'].forEach((n, i) => {
      const x = 14 + i * 360;
      out += g(c.anim, box(x, 64, 330, 70) + T(x + 16, 92, 'URLClassLoader ' + n, {bold: true, size: 13}) + T(x + 16, 116, 'cùng đọc một thư mục class', {size: 12, fill: 'var(--mute)'}) +
        arrow(x + 165, 136, x + 165, 166) + box(x + 40, 170, 250, 56, {stroke: 'var(--acc)'}) + T(x + 165, 196, 'ClassLoaderLab$Plugin', {anchor: 'middle', size: 13}) + T(x + 165, 216, 'loader ' + n, {anchor: 'middle', size: 12, fill: 'var(--mute)'}), i * 0.2);
    });
    out += g(c.anim, T(14, 270, 'ClassCastException: Cannot cast ClassLoaderLab$Plugin to ClassLoaderLab$Plugin', {size: 13, bold: true, fill: 'var(--acc)'}), 0.5);
    return out;
  }},
];

/* JIT tiers (JIT §2, thresholds measured in J0 r7) and escape analysis (JIT §3.2, J4). */
let st = {calls: 120, ea: true};
function tier(n){
  if (n <= 200) return [0, 'Interpreter (cấp 0)', 'Đang thông dịch và đếm lời gọi. Chưa có tối ưu nào.'];
  if (n <= 5200) return [3, 'C1, cấp 3', 'Đã có mã máy, đang thu profile để C2 dùng. Còn ' + fmt(5200 - n) + ' lời gọi nữa tới ngưỡng C2 (theo mô hình).'];
  return [4, 'C2, cấp 4', 'Mã tối ưu mạnh: inlining, escape analysis, loại code chết.'];
}
function upd(root){
  const [lv, name, why] = tier(st.calls);
  root.querySelector('#c1n').textContent = fmt(st.calls);
  root.querySelector('[data-ea="on"]').setAttribute('aria-pressed', st.ea);
  root.querySelector('[data-ea="off"]').setAttribute('aria-pressed', !st.ea);
  const alloc = lv === 4 && st.ea ? '0 byte mỗi lời gọi: object Point không được tạo' : '24 byte mỗi lời gọi: mỗi new Point là một object trên heap';
  const measured = lv === 4 ? 'Số đo lab J4 sau warmup: ' + (st.ea ? '0 byte mỗi vòng 10 triệu lời gọi.' : '240.000.000 byte mỗi vòng 10 triệu lời gọi.') :
    'Trước C2 thì không có escape analysis, dù cờ đang bật hay tắt (lab J4: vòng đầu còn cấp phát 450.792 byte).';
  root.querySelector('#c1out').innerHTML = `<p class="status ${lv === 4 ? 'yes' : lv === 3 ? 'mid' : 'no'}">${name}</p><p>${why}</p>` +
    `<p><b>Cấp phát:</b> ${alloc}.</p><p class="muted small">${measured}</p>`;
}

CH.push({
  id: 'jvm', short: 'Từ .java tới máy', vb: '0 0 720 310', title: 'Từ file .java tới mã máy',
  hook: 'bytecode, classloader, stack và heap, interpreter, C1, C2, escape analysis, warmup',
  lede: 'Trước khi chỉnh bất cứ thứ gì, cần biết JVM thực sự làm gì với code của bạn: nạp class khi nào, giữ dữ liệu ở đâu, và vì sao cùng một method lại chạy nhanh dần lên. Mọi con số ở đây đo trên Temurin 21 trong container.',
  steps,
  need: [{t: 'viết và chạy được một chương trình Java đơn giản; không cần biết gì về JVM'}],
  goals: ['Kể được đường đi từ file .java tới mã máy', 'Phân biệt dữ liệu nằm trên stack, trên heap và trong Metaspace', 'Giải thích vì sao ứng dụng Java chậm lúc mới khởi động và vì sao object có thể không được cấp phát'],
  next: 'Object nằm trên heap thì ai dọn, khi nào, và chương trình phải dừng bao lâu? Câu trả lời phụ thuộc vào cấu hình mà JVM tự chọn trong container, thường khác điều bạn nghĩ.',
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: method của bạn đang ở cấp nào?</h2>
    <p>Kéo số lần gọi method <code>hot(i)</code> của lab J4. Mô hình dùng hai ngưỡng đo được trong lab J0 và bỏ qua vòng lặp, độ bận của hàng đợi biên dịch và thời gian chờ biên dịch nền: trong lab J4, vòng đo đầu tiên còn cấp phát 450.792 byte, khoảng 18.800 object 24 byte nếu mọi byte là object Point, tức method chưa lên C2 sau nhiều hơn hẳn mốc 5.200 lời gọi của mô hình.</p>
    <label for="c1calls">Số lần đã gọi: <b id="c1n"></b></label>
    <input type="range" id="c1calls" min="0" max="10000" step="10">
    <div class="row" style="margin-top:8px"><span>Escape analysis:</span><button data-ea="on">Bật (mặc định)</button><button data-ea="off">Tắt: -XX:-DoEscapeAnalysis</button></div>
    <div class="card" id="c1out" style="margin-top:12px"></div>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Đồng nghiệp đo một method mới viết bằng cách gọi nó 100 lần rồi lấy thời gian trung bình. Kết quả nói lên điều gì?', 'Gần như chỉ nói về interpreter: 100 lần chưa tới ngưỡng 200 của cấp 3, càng xa ngưỡng C2. Code chạy trong production sau warmup khác hẳn. Đo đúng cần warmup và công cụ như JMH.', 'Bước 4, 7'],
       ['Log có ClassCastException: Cannot cast com.acme.Money to com.acme.Money. Hai class cùng tên, vì sao lại ép kiểu thất bại?', 'Hai class do hai loader khác nhau nạp: danh tính là tên cộng loader. Tìm xem thư viện chứa com.acme.Money có nằm ở hai nơi trên classpath (webapp và server) không, hoặc có hot reload không.', 'Bước 8'],
       ['Code gọi new Point(...) hàng triệu lần mỗi giây, nhưng GC log gần như không có young GC. Có mâu thuẫn không?', 'Không nhất thiết: nếu Point không thoát khỏi method, C2 bỏ hẳn việc cấp phát. Lab J4: 0 byte mỗi vòng 10 triệu lời gọi sau warmup; tắt escape analysis thì 240.000.000 byte, và GC có việc để làm.', 'Bước 5']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c1) st = extra.c1;
    const r = root.querySelector('#c1calls');
    r.value = st.calls;
    r.addEventListener('input', () => { st.calls = +r.value; upd(root); save(); });
    root.querySelector('[data-ea="on"]').addEventListener('click', () => { st.ea = true; upd(root); save(); });
    root.querySelector('[data-ea="off"]').addEventListener('click', () => { st.ea = false; upd(root); save(); });
    upd(root);
  },
  state: () => ({c1: st}),
});
}
