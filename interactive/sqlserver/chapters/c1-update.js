/* Chapter 1: one UPDATE from the client to disk. Sources: knowledge §3, architecture §3-5, §7.1, §11. */
{
const {T, box, chip, arrow, g} = L;

/* The whole machine in one picture. o: what each part holds at this step, and what to highlight. */
function scene(c, o = {}){
  const hi = k => (o.hi || []).includes(k);
  const st = k => hi(k) ? {stroke: 'var(--acc)', sw: 3} : {};
  let out = '';
  out += box(14, 40, 118, 64, st('client')) + T(73, 68, 'Ứng dụng', {anchor: 'middle', bold: true}) + T(73, 88, o.client || '', {anchor: 'middle', size: 12, fill: 'var(--mute)'});
  out += box(156, 14, 352, 336, {dash: true, sw: 1.5}) + T(168, 34, 'RAM của SQL Server', {size: 12, fill: 'var(--mute)'});
  out += box(172, 46, 150, 54, st('plan')) + T(247, 70, 'Plan cache', {anchor: 'middle', bold: true, size: 13}) + T(247, 89, o.plan || 'chưa có plan', {anchor: 'middle', size: 11, fill: 'var(--mute)'});
  out += box(338, 46, 156, 54, st('lock')) + T(416, 70, 'Lock', {anchor: 'middle', bold: true, size: 13}) + T(416, 89, o.lock || 'chưa giữ lock', {anchor: 'middle', size: 11, fill: o.lock ? 'currentColor' : 'var(--mute)'});
  out += box(172, 116, 322, 104, st('pool')) + T(184, 138, 'Buffer pool (các page 8 KB)', {bold: true, size: 13});
  if (o.page){
    out += box(190, 152, 286, 52, {fill: o.dirty ? 'var(--accbg)' : 'var(--panel)', stroke: o.dirty ? 'var(--acc)' : 'currentColor'});
    out += T(204, 174, 'Page chứa đơn hàng 42', {size: 12}) + T(204, 194, `Amount = ${o.page}${o.dirty ? '   (dirty: khác data file)' : ''}`, {size: 12, bold: true, fill: o.dirty ? 'var(--acc)' : 'currentColor'});
  } else out += T(190, 182, 'page đơn hàng 42 chưa nằm trong RAM', {size: 12, fill: 'var(--mute)'});
  out += box(172, 236, 322, 98, st('logbuf')) + T(184, 258, 'Log buffer', {bold: true, size: 13});
  out += T(184, 284, o.logbuf || 'trống', {size: 12, fill: o.logbuf ? 'currentColor' : 'var(--mute)'});
  out += box(530, 14, 176, 336, {dash: true, sw: 1.5}) + T(542, 34, 'Đĩa', {size: 12, fill: 'var(--mute)'});
  out += box(546, 60, 144, 96, st('data')) + T(618, 86, 'Data file (.mdf)', {anchor: 'middle', bold: true, size: 13}) + T(618, 112, `Amount = ${o.data || 100}`, {anchor: 'middle', size: 12});
  out += box(546, 208, 144, 116, st('logfile')) + T(618, 234, 'Log file (.ldf)', {anchor: 'middle', bold: true, size: 13});
  out += T(618, 262, o.logfile || 'chưa có record mới', {anchor: 'middle', size: 11, fill: o.logfile ? 'currentColor' : 'var(--mute)'});
  if (o.logfile2) out += T(618, 282, o.logfile2, {anchor: 'middle', size: 11, fill: 'var(--ok)', bold: true});
  return out;
}
const cap = (s, c, color = 'var(--acc)') => g(c.anim, T(14, 388, s, {bold: true, fill: color, size: 14}));

const steps = [
 {t: 'Câu SQL tới, engine tìm plan',
  p: 'Đơn hàng 42 đang có <code>Amount = 100</code>. Ứng dụng gửi <code>UPDATE Sales.Orders SET Amount = 120 WHERE OrderID = 42</code>. Engine tìm sẵn một <b>plan</b> (cách thực thi) trong plan cache; chưa có thì biên dịch một plan mới và lưu lại cho lần sau.',
  trap: 'Biên dịch tốn CPU. Câu SQL nối chuỗi giá trị vào thay vì dùng tham số tạo ra plan mới cho từng giá trị.',
  src: 'Tổng quan §3 · Architecture §3.1 · Query optimization §2.1',
  draw: c => scene(c, {client: 'UPDATE … 42', plan: 'tìm, hoặc biên dịch', hi: ['client', 'plan']}) + arrow(134, 72, 170, 72) + cap('Bước 1: chưa có gì thay đổi', c, 'var(--mute)')},
 {t: 'Đi xuống B-tree, đưa page vào RAM',
  p: 'Dữ liệu nằm trong các <b>page 8 KB</b>. Bảng có clustered index theo <code>OrderID</code>, là một cây B-tree: đi từ gốc xuống lá mất khoảng 3–4 page. Page nào chưa có trong <b>buffer pool</b> thì engine đọc từ data file vào RAM; mọi thay đổi đều làm trên bản trong RAM.',
  trap: 'Lab L1: tìm một OrderID trên bảng 2 triệu dòng chỉ đọc 3 page. Đọc ít page là lý do index tồn tại.',
  src: 'Architecture §4.1, §5.1 · Indexing §3.1',
  draw: c => scene(c, {client: 'chờ', plan: 'có plan', page: 100, hi: ['pool', 'data']}) + g(c.anim, arrow(544, 108, 480, 170)) + cap('Bước 2: page được đọc vào buffer pool', c, 'var(--mute)')},
 {t: 'Lấy lock trên dòng 42',
  p: 'Trước khi sửa, engine xin lock: <b>U</b> rồi <b>X</b> (độc quyền) trên khóa 42, và <b>intent lock IX</b> trên page và bảng để báo "bên dưới có người đang sửa". Người khác muốn sửa dòng 42 phải chờ.',
  trap: 'Lock giữ tới khi transaction kết thúc, không phải tới khi câu lệnh xong. Transaction dài là lock dài. Chương 5 đi sâu.',
  src: 'Transactions §3.1, §3.2',
  draw: c => scene(c, {client: 'chờ', plan: 'có plan', page: 100, lock: 'X trên khóa 42, IX trên bảng', hi: ['lock']}) + cap('Bước 3: vẫn chưa có gì thay đổi', c, 'var(--mute)')},
 {t: 'Sửa trong RAM, ghi log record vào log buffer',
  p: 'Engine sửa dòng trên page trong RAM: page thành <b>dirty</b> (khác với data file). Đồng thời một <b>log record</b> "đơn hàng 42: 100 → 120" được ghi vào log buffer, cũng trong RAM. Lúc này chưa có gì chạm đĩa.',
  trap: 'Máy sập ở đây thì thay đổi mất, và đó là đúng: transaction chưa commit thì không được phép để lại dấu vết.',
  src: 'Tổng quan §3 · Architecture §11',
  draw: c => scene(c, {client: 'chờ', plan: 'có plan', page: 120, dirty: true, lock: 'X trên khóa 42, IX trên bảng', logbuf: 'LSN 1001: đơn 42, Amount 100 → 120', hi: ['pool', 'logbuf']}) + cap('Sập lúc này: mất, đúng như mong đợi', c)},
 {t: 'Commit: chờ log xuống đĩa (write-ahead log)',
  p: 'Khi commit (mặc định là <b>fully durable</b>), engine <b>chờ</b> log buffer được ghi xuống <b>log file</b> rồi mới đi tiếp. Đây là quy tắc <b>write-ahead logging</b>: log của một thay đổi phải xuống đĩa trước page dữ liệu tương ứng. Data file vẫn còn 100.',
  trap: 'Commit nhanh hay chậm phụ thuộc độ trễ ghi log file, không phụ thuộc data file. Wait type <code>WRITELOG</code> đo đúng chỗ chờ này.',
  src: 'Architecture §7.1 · Tổng quan §3',
  draw: c => scene(c, {client: 'COMMIT, chờ', plan: 'có plan', page: 120, dirty: true, lock: 'X trên khóa 42, IX trên bảng', logbuf: 'LSN 1001 (đang ghi xuống)', logfile: 'LSN 1001: 100 → 120', logfile2: 'commit đã bền', hi: ['logbuf', 'logfile']}) + g(c.anim, arrow(496, 284, 544, 266)) + cap('Sập lúc này: khởi động lại, recovery làm lại từ log → 120', c, 'var(--ok)')},
 {t: 'Trả OK, nhả lock',
  p: 'Log đã an toàn, engine trả "OK" cho ứng dụng và nhả lock. Người khác giờ sửa được dòng 42. Data file <b>vẫn ghi 100</b>, nhưng điều đó không sao: log file đã có đủ thông tin để dựng lại 120.',
  trap: 'Độ bền của "OK" nằm ở log file, không nằm ở data file.',
  src: 'Tổng quan §3',
  draw: c => scene(c, {client: 'nhận OK', plan: 'có plan', page: 120, dirty: true, logfile: 'LSN 1001: 100 → 120', logfile2: 'commit đã bền', hi: ['client']}) + g(c.anim, arrow(170, 92, 134, 92)) + cap('Data file vẫn là 100, và điều đó an toàn', c, 'var(--ok)')},
 {t: 'Checkpoint ghi page dirty xuống data file, sau đó',
  p: 'Một lúc sau, <b>checkpoint</b> ghi các page dirty xuống data file, theo lô, tách khỏi lúc commit: commit chỉ chờ log (bước 5). Checkpoint giúp recovery có ít log phải đọc lại hơn.',
  trap: 'Checkpoint không quyết định commit có bền hay không. Nó chỉ rút ngắn thời gian recovery.',
  src: 'Tổng quan §3 · Architecture §11',
  draw: c => scene(c, {client: 'đã xong', plan: 'có plan', page: 120, data: 120, logfile: 'LSN 1001: 100 → 120', hi: ['pool', 'data']}) + g(c.anim, arrow(480, 172, 544, 120)) + cap('Data file bắt kịp: 120', c, 'var(--ok)')},
 {t: 'Delayed durability: OK trước khi log xuống đĩa',
  p: 'Có một ngoại lệ có chủ đích: <b>delayed durability</b>. Commit trả "OK" <b>trước</b> khi log xuống đĩa; log buffer được ghi khi đầy hoặc có sự kiện flush. Commit nhanh hơn vì không chờ đĩa.',
  trap: 'Máy sập lúc log còn trong RAM thì <b>mất những commit đã báo OK</b>. Chỉ dùng cho dữ liệu chấp nhận được việc mất các commit gần nhất.',
  src: 'Architecture §7.1, §11',
  draw: c => scene(c, {client: 'nhận OK', plan: 'có plan', page: 120, dirty: true, logbuf: 'LSN 1001 vẫn chỉ ở RAM', hi: ['client', 'logbuf']}) + g(c.anim, arrow(170, 92, 134, 92)) + cap('Sập lúc này: có thể mất thay đổi đã báo OK', c)},
];

/* Crash simulator: Tổng quan §3 table plus Architecture §11. */
const CRASH = [
  ['1. Tìm plan', 'Không có gì thay đổi. Đơn 42 vẫn là 100.', 'yes'],
  ['2. Đọc page vào RAM', 'Không có gì thay đổi.', 'yes'],
  ['3. Lấy lock', 'Không có gì thay đổi.', 'yes'],
  ['4. Sửa trong RAM', 'Thay đổi mất, đúng như mong đợi vì chưa commit. Nếu page dirty đã lỡ được ghi xuống, recovery hoàn tác (undo) theo log.', 'yes'],
  ['5. Log xuống đĩa', 'Recovery đọc log và làm lại (redo): đơn 42 là 120.', 'yes'],
  ['6. Trả OK', 'Như bước 5: đơn 42 là 120.', 'yes'],
  ['7. Checkpoint', 'Như bước 5, recovery có ít việc hơn.', 'yes'],
];
let st = {at: 5, delayed: false};
function upd(root){
  root.querySelectorAll('[data-at]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.at === st.at));
  root.querySelector('#c1del').checked = st.delayed;
  let [name, txt, cls] = CRASH[st.at - 1];
  if (st.delayed && (st.at === 5 || st.at === 6)){
    txt = 'Với delayed durability, OK có thể đã trả về trong khi log vẫn ở RAM: thay đổi <b>có thể mất</b> dù ứng dụng đã nhận OK.';
    cls = 'no';
    name = st.at === 5 ? '5. Commit (không chờ log)' : name;
  }
  root.querySelector('#c1out').innerHTML = `<p class="stepno">Sập ngay sau bước ${L.esc(name)}</p><p class="status ${cls}">${cls === 'no' ? 'Có thể mất dữ liệu đã OK' : 'Không mất gì đã commit'}</p><p>${txt}</p>`;
}

CH.push({
  id: 'update', short: 'Một UPDATE', vb: '0 0 720 400', title: 'Một UPDATE đi tới đĩa',
  hook: 'Plan cache, page 8 KB, lock, log buffer, commit và checkpoint',
  lede: 'Lần theo một câu UPDATE từ lúc ứng dụng gửi tới lúc dữ liệu nằm trên đĩa. Đến cuối chương bạn trả lời được: "OK" bảo đảm điều gì, và vì sao data file cũ hơn RAM mà vẫn an toàn.',
  steps,
  need: [{t: 'Biết câu UPDATE và transaction là gì ở mức người dùng SQL'}, {t: 'Không cần biết gì về bên trong SQL Server'}],
  goals: ['Kể được 7 chặng của một UPDATE và chặng nào chạm đĩa', 'Giải thích vì sao "OK" bền nhờ log file chứ không nhờ data file', 'Nói được delayed durability đổi lấy tốc độ bằng cái gì'],
  next: 'Mọi thay đổi đều đi qua log file. Vậy log file có phình mãi không? Ai quyết định khi nào phần log cũ được tái dùng, và vì sao log có thể đầy cả đĩa?',
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: máy sập ngay sau bước nào?</h2>
    <div class="row">${CRASH.map((x, i) => `<button data-at="${i + 1}">${L.esc(x[0])}</button>`).join('')}</div>
    <p class="check" style="margin-top:12px"><input type="checkbox" id="c1del"><label for="c1del" style="margin:0">Bật delayed durability</label></p>
    <div class="card" id="c1out" style="margin-top:12px"></div>
    <p class="note">Theo bảng ở Tổng quan §3 và Architecture §11. Recovery luôn đưa database về trạng thái của các commit đã bền.</p>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Lúc OK trả về, data file vẫn ghi Amount = 100. Máy sập ngay lúc đó thì có mất 120 không?', '<b>Không.</b> Log record đã xuống log file trước khi OK trả về. Khi khởi động lại, recovery đọc log và làm lại thay đổi.', 'Bước 5–6'],
       ['Ứng dụng commit từng dòng một và <code>WRITELOG</code> nổi bật. Nên nghĩ tới hướng nào trước?', 'Mỗi commit bền chờ một lần ghi log. Gộp nhiều dòng vào một transaction giảm số lần chờ, đổi lại transaction dài hơn và giữ lock lâu hơn. Trước khi kết luận "đĩa log chậm", đo cùng lúc độ trễ ghi log file và số commit mỗi giây.', 'Bước 5 · Architecture §7.1'],
       ['"Checkpoint chạy thưa thì commit không an toàn." Đúng hay sai?', '<b>Sai.</b> Commit đã bền ngay khi log xuống đĩa. Checkpoint chỉ quyết định recovery phải đọc lại bao nhiêu log.', 'Bước 7']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c1) st = extra.c1;
    root.querySelectorAll('[data-at]').forEach(b => b.addEventListener('click', () => { st.at = +b.dataset.at; upd(root); save(); }));
    root.querySelector('#c1del').addEventListener('change', e => { st.delayed = e.target.checked; upd(root); save(); });
    upd(root);
  },
  state: () => ({c1: st}),
});
}
