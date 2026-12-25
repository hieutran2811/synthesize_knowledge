/* Chapter 3: Java Memory Model. Sources: java_memory_model §1, §1.1, §2, §3, §8; jit_compiler §3.3; concurrency_advanced §3;
   labs J2 (r1), J9 (r5). */
{
const {T, box, arrow, chip, g, fmt} = L;

function threads(c, a, b, o = {}){
  let out = box(14, 60, 300, 170) + T(30, 86, 'Thread A', {bold: true}) + box(406, 60, 300, 170) + T(422, 86, 'Thread B', {bold: true});
  a.forEach((s, i) => { out += T(30, 118 + i * 26, s, {size: 13}); });
  b.forEach((s, i) => { out += T(422, 118 + i * 26, s, {size: 13}); });
  if (o.link) out += g(c.anim, arrow(o.link[0], o.link[1], o.link[2], o.link[3], o.bad ? {c: 'var(--mute)', dash: true} : {}), 0.3);
  if (o.note) out += g(c.anim, T(14, 270, o.note, {size: 13, bold: true, fill: o.bad ? 'var(--acc)' : 'var(--ok)'}), 0.45);
  return out;
}

const steps = [
 {t: 'Thread B gán stop = true, thread A không bao giờ dừng',
  p: 'Thread A lặp <code>while (!stop) count++;</code>. 500 ms sau, thread B gán <code>stop = true</code> (biến thường, không <code>volatile</code>). Lab J2, JDK 21, 2 CPU: B chờ 3 giây, A <b>vẫn chạy</b>. Lặp ba lần, cả ba lần đều vậy.',
  trap: 'Chạy cùng đoạn code với -Xint (chỉ thông dịch) thì A dừng ngay. Code "chạy đúng khi debug, treo khi chạy thật" thường là dấu hiệu của chuyện này.',
  src: 'Java Memory Model §1',
  draw: c => threads(c, ['static boolean stop;  // thường', 'while (!stop) {', '    count++;', '}'], ['// 500 ms sau', 'stop = true;', '// chờ 3 giây...'], {link: [410, 144, 300, 144], bad: true, note: 'Lab J2: A vẫn chạy sau 3 giây, 3 trên 3 lần (JIT bật).'})},
 {t: 'Vì sao đặc tả cho phép: đọc một lần rồi lặp mãi',
  p: 'Trong một thread, kết quả luôn như thể chạy đúng thứ tự. Để chạy nhanh, trình biên dịch và CPU được phép giữ giá trị trong thanh ghi, ghi vào store buffer, đảo thứ tự các lệnh không phụ thuộc nhau. C2 thấy vòng lặp không tự ghi <code>stop</code>, nên được phép <b>đọc <code>stop</code> một lần rồi lặp mãi</b>.',
  trap: 'Đó không phải lỗi của JIT. Không có quy tắc nào buộc lần đọc của A phải thấy lần ghi của B, nên JIT tối ưu đúng theo đặc tả.',
  src: 'Java Memory Model §1.1 · JIT §3.3',
  draw: c => T(14, 34, 'Code bạn viết và code C2 được phép chạy', {bold: true, size: 14}) +
    box(14, 60, 330, 150) + T(30, 86, 'Bạn viết', {bold: true}) + T(30, 118, 'while (!stop) {', {size: 13}) + T(30, 144, '    count++;', {size: 13}) + T(30, 170, '}', {size: 13}) +
    g(c.anim, arrow(350, 135, 380, 135), 0.15) +
    g(c.anim, box(386, 60, 320, 150, {stroke: 'var(--acc)', sw: 3}) + T(402, 86, 'C2 được phép biến thành', {bold: true}) + T(402, 118, 'if (!stop) {', {size: 13}) + T(402, 144, '    while (true) count++;', {size: 13}) + T(402, 170, '}', {size: 13}), 0.3) +
    g(c.anim, T(14, 250, 'Đưa phép đọc không đổi ra ngoài vòng lặp: tối ưu hợp lệ khi không có happens-before.', {size: 13}), 0.45)},
 {t: 'Happens-before: chỉ khi có nó, lần ghi mới chắc được thấy',
  p: '<b>A happens-before B</b> nghĩa là mọi thứ A đã ghi đều được B nhìn thấy. Các quy tắc chính: thứ tự chương trình trong một thread; unlock một monitor trước lần lock <b>cùng monitor</b> đó; ghi biến volatile trước lần đọc <b>cùng biến</b>; <code>t.start()</code> trước mọi việc trong <code>t</code>; mọi việc trong <code>t</code> trước <code>t.join()</code> trả về; và bắc cầu.',
  trap: 'Data race là hai thread truy cập cùng biến, ít nhất một bên ghi, và không có happens-before giữa chúng. Kết quả có thể là giá trị cũ, thứ tự lạ, hoặc như lab J2, không bao giờ thấy.',
  src: 'Java Memory Model §2',
  draw: c => {
    const r = [['Thứ tự chương trình', 'trong một thread, lệnh trước → lệnh sau'], ['Khóa', 'unlock(o) → lần lock(o) sau đó'], ['volatile', 'ghi v → lần đọc v sau đó'], ['start / join', 't.start() → việc trong t → t.join()'], ['Bắc cầu', 'A → B và B → C thì A → C']];
    let out = T(14, 34, 'Năm quy tắc dùng hằng ngày (JLS §17.4.5)', {bold: true, size: 14});
    r.forEach(([a, b], i) => { out += g(c.anim, chip(14, 56 + i * 46, 190, a) + T(220, 74 + i * 46, b, {size: 13}), i * 0.08); });
    return out;
  }},
 {t: 'Bắc cầu: một biến volatile bảo vệ cả dữ liệu thường',
  p: 'A ghi <code>data = 42</code> (biến thường) rồi <code>ready = true</code> (volatile). B đọc <code>ready</code> thấy true rồi đọc <code>data</code>. (1) trước (2) theo thứ tự chương trình, (2) trước (3) theo quy tắc volatile, (3) trước (4) theo thứ tự chương trình. Bắc cầu: (1) trước (4), nên B <b>chắc chắn</b> thấy 42.',
  trap: 'Đảo thứ tự ghi ở A (ghi ready trước rồi mới ghi data) là mất bảo đảm: B có thể thấy ready = true mà data vẫn là 0.',
  src: 'Java Memory Model §2',
  draw: c => threads(c, ['data = 42;        (1)', 'ready = true;     (2) volatile'], ['if (ready) {     (3)', '    use(data);   (4) thấy 42', '}'], {link: [300, 144, 410, 118], note: '(1) → (2) → (3) → (4): data không cần volatile.'})},
 {t: 'volatile đủ cho cờ, không đủ cho đếm',
  p: '<code>counter++</code> là ba bước: đọc, cộng, ghi. Hai thread cùng đọc 100, cùng ghi 101: mất một lần tăng. Lab J2: 4 thread, mỗi thread tăng 1.000.000 lần, kỳ vọng 4.000.000. Với <code>int</code> thường nhận <b>3.988.993</b>, 3.986.922, 3.993.112: mất khoảng 7.000 tới 13.000 lần mỗi lượt.',
  trap: 'Thêm volatile vào counter không cứu được: mỗi lần đọc thấy giá trị mới nhất, nhưng khoảng hở giữa đọc và ghi vẫn còn.',
  src: 'Java Memory Model §3',
  draw: c => {
    let out = T(14, 34, 'Hai thread, một lần tăng bị mất', {bold: true, size: 14});
    const ev = [['A', 'đọc 100', 0], ['B', 'đọc 100', 1], ['A', 'ghi 101', 2], ['B', 'ghi 101', 3]];
    ev.forEach(([t, s, i]) => { out += g(c.anim, chip(t === 'A' ? 14 : 380, 60 + i * 44, 180, t + ': ' + s, {fill: i === 3 ? 'var(--accbg)' : 'var(--panel)'}), i * 0.12); });
    out += g(c.anim, T(14, 262, 'Hai lần ++ nhưng counter chỉ tăng 1. Lab J2: 3.988.993 thay vì 4.000.000.', {size: 13, bold: true, fill: 'var(--acc)'}), 0.55);
    return out;
  }},
 {t: 'synchronized và Atomic cho đúng 4.000.000',
  p: 'Cùng phép đếm đó trong method <code>synchronized</code> hoặc bằng <code>AtomicInteger.incrementAndGet()</code> cho đúng <b>4.000.000</b> ở cả ba lần (lab J2). <code>synchronized</code> cho cả loại trừ lẫn nhau và happens-before (unlock trước lần lock sau). Atomic dùng lệnh nguyên tử của CPU.',
  trap: 'Hai thread phải khóa trên cùng một object. synchronized trên hai object khác nhau không loại trừ nhau và không tạo happens-before giữa chúng.',
  src: 'Java Memory Model §3, §4',
  draw: c => {
    const rows = [['counter++ trên int thường', '3.988.993 / 3.986.922 / 3.993.112', 'var(--acc)'], ['method synchronized', '4.000.000 / 4.000.000 / 4.000.000', 'var(--ok)'], ['AtomicInteger.incrementAndGet', '4.000.000 / 4.000.000 / 4.000.000', 'var(--ok)']];
    let out = T(14, 34, 'Lab J2: 4 thread × 1.000.000 lần tăng, ba lần đo', {bold: true, size: 14});
    rows.forEach(([a, b, col], i) => { out += g(c.anim, T(14, 84 + i * 56, a, {size: 13, bold: true}) + T(14, 108 + i * 56, b, {size: 13, fill: col}), i * 0.12); });
    return out;
  }},
 {t: 'Nhiều thread cùng cộng: LongAdder nhanh hơn khoảng 3 lần',
  p: 'Atomic đúng, nhưng khi nhiều thread cùng cộng vào một biến, chúng tranh nhau một dòng cache. <code>LongAdder</code> chia thành nhiều ô, mỗi thread cộng vào ô của mình, <code>sum()</code> cộng các ô lại. Lab J9: 8 thread × 5 triệu lần, 4 CPU: <code>AtomicLong</code> 519–697 ms, <code>LongAdder</code> <b>184–221 ms</b>.',
  trap: 'LongAdder.sum() không phải ảnh chụp nguyên tử khi các thread vẫn đang cộng. Đủ cho metric, không đủ để cấp số thứ tự duy nhất.',
  src: 'Concurrency nâng cao §3',
  draw: c => {
    const rows = [['AtomicLong', [697, 539, 519]], ['LongAdder', [221, 184, 185]]];
    let out = T(14, 34, 'Lab J9: 8 thread × 5 triệu lần tăng, 4 CPU (ms)', {bold: true, size: 14});
    rows.forEach(([n, v], i) => v.forEach((ms, k) => {
      const y = 64 + (i * 3 + k) * 34;
      out += (k === 0 ? T(14, y + 18, n, {size: 13, bold: true}) : '') + g(c.anim, `<rect x="140" y="${y}" width="${ms * 0.7}" height="24" fill="${i ? 'var(--ok)' : 'var(--acc)'}"/>` + T(150 + ms * 0.7, y + 17, fmt(ms) + ' ms', {size: 12}), (i * 3 + k) * 0.06);
    }));
    return out;
  }},
 {t: 'Chọn công cụ theo bảo đảm cần có',
  p: 'Một cờ do một thread ghi, nhiều thread đọc: <code>volatile boolean</code>. Đếm, cộng dồn từ nhiều thread: <code>AtomicLong</code>, hoặc <code>LongAdder</code> khi rất nhiều thread cùng tăng. Đọc rồi ghi phụ thuộc giá trị cũ, nhiều biến phải nhất quán với nhau: khóa (<code>synchronized</code>, <code>ReentrantLock</code>).',
  trap: 'Test đa luồng chạy qua không chứng minh code đúng: lab J2 cho thấy kết quả phụ thuộc JIT và cách lập lịch. Lập luận bằng happens-before trước, test sau.',
  src: 'Java Memory Model §2, §3, §8',
  draw: c => {
    const r = [['Cờ dừng, cờ sẵn sàng', 'volatile boolean'], ['Bộ đếm, metric', 'AtomicLong / LongAdder'], ['Nhiều biến cùng đổi', 'synchronized / ReentrantLock'], ['Đưa object sang thread khác', 'BlockingQueue (put → take)']];
    let out = T(14, 34, 'Cần gì thì dùng gì', {bold: true, size: 14});
    r.forEach(([a, b], i) => { out += g(c.anim, T(14, 84 + i * 50, a, {size: 13}) + chip(330, 66 + i * 50, 300, b), i * 0.08); });
    return out;
  }},
];

/* Lab J2 outcomes (Java Memory Model §1, §3). Combinations the lab did not run are labelled as reasoning from the rules. */
let st = {flag: 'plain', mode: 'jit', counter: 'plain'};
const FLAG = {
  'plain-jit': ['no', 'A không bao giờ dừng', 'Đo: 3 trên 3 lần, thread A vẫn chạy sau 3 giây (lab J2).'],
  'plain-xint': ['yes', 'A dừng ngay', 'Đo: với -Xint, A dừng ngay (lab J2). Không có nghĩa là code đúng: chỉ là interpreter không giữ giá trị trong thanh ghi.'],
  'volatile-jit': ['yes', 'A dừng ngay', 'Đo: thêm volatile, A dừng ngay (lab J2). Bảo đảm đến từ quy tắc volatile của happens-before.'],
  'volatile-xint': ['yes', 'A dừng ngay', 'Đo: với -Xint và volatile, A dừng (lab J2, cùng lần chạy -Xint). Quy tắc volatile bảo đảm điều này dù thông dịch hay JIT.'],
};
const COUNTER = {
  plain: ['no', '3.988.993 / 3.986.922 / 3.993.112', 'Đo (lab J2): mất 7.000–13.000 lần tăng mỗi lượt.'],
  volatile: ['no', 'Vẫn thiếu', 'Lab không chạy tổ hợp này. Theo cơ chế: volatile không làm đọc-cộng-ghi thành nguyên tử, nên vẫn mất lần tăng.'],
  sync: ['yes', '4.000.000 cả ba lần', 'Đo (lab J2).'],
  atomic: ['yes', '4.000.000 cả ba lần', 'Đo (lab J2).'],
};
function upd(root){
  root.querySelectorAll('[data-flag]').forEach(b => b.setAttribute('aria-pressed', b.dataset.flag === st.flag));
  root.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === st.mode));
  root.querySelectorAll('[data-counter]').forEach(b => b.setAttribute('aria-pressed', b.dataset.counter === st.counter));
  const [k1, h1, n1] = FLAG[st.flag + '-' + st.mode];
  root.querySelector('#c3flag').innerHTML = `<p class="status ${k1}">${h1}</p><p class="muted small">${n1}</p>`;
  const [k2, h2, n2] = COUNTER[st.counter];
  root.querySelector('#c3count').innerHTML = `<p class="status ${k2}">${h2}</p><p class="muted small">${n2}</p>`;
}

CH.push({
  id: 'jmm', short: 'Happens-before', vb: '0 0 720 300', title: 'Thread này ghi, thread kia có thấy không?',
  hook: 'data race, volatile, synchronized, happens-before, mất cập nhật, AtomicLong, LongAdder',
  lede: 'Code đa luồng sai thường không báo lỗi: nó cho kết quả hơi lệch, hoặc treo chỉ khi chạy thật. Chương này dùng hai thí nghiệm nhỏ để chỉ ra quy tắc duy nhất cần nhớ, happens-before, và công cụ nào cho bảo đảm nào.',
  steps,
  need: [{src: 'Chương 1', t: 'mỗi thread có stack riêng, heap dùng chung, và JIT tối ưu code nóng'}],
  goals: ['Giải thích vì sao một lần ghi có thể không bao giờ được thread khác thấy', 'Dựng chuỗi happens-before để chứng minh một đoạn code đúng', 'Chọn giữa volatile, Atomic, LongAdder và khóa theo bảo đảm cần có'],
  next: 'Biết cách để nhiều thread dùng chung dữ liệu cho đúng rồi, câu hỏi tiếp theo là quản lý chính các thread: pool cấu hình thế nào, và virtual thread đổi gì.',
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: hai thí nghiệm của lab J2</h2>
    <div class="two">
      <div>
        <h3>Cờ stop</h3>
        <div class="row"><span>Biến stop:</span><button data-flag="plain">thường</button><button data-flag="volatile">volatile</button></div>
        <div class="row" style="margin-top:8px"><span>Chạy:</span><button data-mode="jit">bình thường (có JIT)</button><button data-mode="xint">-Xint</button></div>
        <div class="card" id="c3flag" style="margin-top:12px"></div>
      </div>
      <div>
        <h3>4 thread × 1.000.000 lần tăng</h3>
        <div class="row">${[['plain', 'counter++ (int)'], ['volatile', 'counter++ (volatile int)'], ['sync', 'synchronized'], ['atomic', 'AtomicInteger']].map(([k, n]) => `<button data-counter="${k}">${n}</button>`).join('')}</div>
        <div class="card" id="c3count" style="margin-top:12px"></div>
      </div>
    </div>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Code dùng cờ boolean thường để dừng một worker. Test chạy qua 100 lần liên tiếp. Code có đúng không?', 'Không. Thiếu happens-before thì lần ghi không chắc được thấy; test qua chỉ cho biết JIT chưa tối ưu theo cách làm lộ lỗi trong lần chạy đó. Lab J2 với -Xint cũng "chạy đúng". Sửa bằng volatile.', 'Bước 1–2'],
       ['Một thread ghi config = new Config(...) rồi ghi loaded = true (volatile). Thread khác thấy loaded = true. Nó có chắc thấy config đầy đủ không?', 'Có, nếu ghi config trước loaded: thứ tự chương trình, quy tắc volatile và bắc cầu cho ra happens-before. Ghi loaded trước rồi mới ghi config thì mất bảo đảm.', 'Bước 4'],
       ['Bộ đếm request dùng AtomicLong, 64 thread cùng tăng, CPU cao bất thường ở chỗ đó. Đổi gì?', 'LongAdder: mỗi thread cộng vào ô riêng nên hết tranh dòng cache (lab J9: nhanh khoảng 3 lần với 8 thread). Giữ AtomicLong nếu cần giá trị chính xác ngay sau mỗi lần tăng.', 'Bước 7']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c3) st = extra.c3;
    root.querySelectorAll('[data-flag]').forEach(b => b.addEventListener('click', () => { st.flag = b.dataset.flag; upd(root); save(); }));
    root.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => { st.mode = b.dataset.mode; upd(root); save(); }));
    root.querySelectorAll('[data-counter]').forEach(b => b.addEventListener('click', () => { st.counter = b.dataset.counter; upd(root); save(); }));
    upd(root);
  },
  state: () => ({c3: st}),
});
}
