/* Chapter 5: HashMap and lists from the inside. Sources: collections_internals §1.1–§1.3, §2.1, §2.2, §3; labs J1 (r1), J10 (r5). */
{
const {T, box, arrow, chip, g, fmt} = L;

/* Java String.hashCode and HashMap.hash, computed exactly as the JDK does (int arithmetic). */
function jhash(s){ let h = 0; for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0; return h; }
const spread = h => (h ^ (h >>> 16)) | 0;
const bits = (n, w) => (n >>> 0).toString(2).padStart(32, '0').slice(32 - w);

function table(c, n, filled, o = {}){
  let out = '';
  const w = Math.min(40, Math.floor(680 / n));
  for (let i = 0; i < n; i++){
    const k = filled[i] || 0;
    out += g(c.anim, `<rect x="${14 + i * w}" y="${o.y || 90}" width="${w - 3}" height="34" rx="4" fill="${k ? (k > 8 ? 'var(--acc)' : 'var(--accbg)') : 'var(--panel)'}" stroke="currentColor" stroke-width="1.5"/>` +
      (n <= 16 ? T(14 + i * w + (w - 3) / 2, (o.y || 90) + 52, String(i), {anchor: 'middle', size: 11, fill: 'var(--mute)'}) : '') +
      (k ? T(14 + i * w + (w - 3) / 2, (o.y || 90) + 22, String(k), {anchor: 'middle', size: 12, bold: true}) : ''), i * 0.01);
  }
  return out;
}

const steps = [
 {t: 'Từ khóa tới bucket: băm, trộn, lấy bit thấp',
  p: '<code>HashMap</code> giữ một mảng <code>table</code> có độ dài là lũy thừa của 2. <code>put(k, v)</code>: tính <code>h = k.hashCode()</code>, <b>trộn</b> nửa cao vào nửa thấp bằng <code>h ^ (h &gt;&gt;&gt; 16)</code>, rồi lấy vị trí <code>h &amp; (table.length - 1)</code>, tức các bit thấp. Bước trộn tồn tại vì hai hashCode chỉ khác ở bit cao sẽ rơi vào cùng bucket nếu không trộn.',
  trap: 'Độ dài lũy thừa của 2 là để phép AND thay cho phép chia lấy dư. Bạn có thể tự tính vị trí của một chuỗi bằng ô thử ở cuối chương.',
  src: 'Collections internals §1.1',
  draw: c => {
    const k = 'Hà Nội', h = jhash(k), m = spread(h), idx = m & 15;
    let out = T(14, 34, 'put("' + k + '", ...) vào bảng 16 ô', {bold: true, size: 14});
    const rows = [['hashCode()', h, 'var(--mute)'], ['h ^ (h >>> 16)', m, 'currentColor'], ['& 15 (4 bit thấp)', idx, 'var(--acc)']];
    rows.forEach(([n, v, col], i) => { out += g(c.anim, T(14, 76 + i * 34, n, {size: 13, bold: true}) + T(200, 76 + i * 34, i < 2 ? '…' + bits(v, 16) : 'bucket ' + v, {size: 13, fill: col}) + (i < 2 ? T(420, 76 + i * 34, '= ' + fmt(v), {size: 12, fill: 'var(--mute)'}) : ''), i * 0.15); });
    const f = {}; f[idx] = 1;
    return out + table(c, 16, f, {y: 190});
  }},
 {t: 'Cùng bucket thì so equals từng node',
  p: 'Bucket trống thì đặt node vào. Đã có node thì so <code>equals</code> với từng node trong bucket: bằng thì thay giá trị, không bằng thì nối thêm. Tra cứu cũng vậy: tìm bucket, rồi đi qua các node trong đó. Khi các khóa rải đều, mỗi bucket chỉ có 0–1 node và tra cứu gần như một bước.',
  trap: 'hashCode() trả về hằng số vẫn "đúng" theo hợp đồng, nhưng biến map thành một bucket duy nhất. Sửa equals mà quên hashCode thì tệ hơn: map không tìm thấy khóa vừa put.',
  src: 'Collections internals §1.1, §1.3',
  draw: c => {
    let out = T(14, 34, 'Ví dụ minh họa: ba khóa rơi vào cùng bucket 5', {bold: true, size: 14}) + table(c, 16, {5: 3, 2: 1, 11: 1}, {y: 60});
    out += g(c.anim, arrow(14 + 5 * 40 + 18, 100, 14 + 5 * 40 + 18, 140) + box(160, 146, 120, 40) + T(220, 171, 'node "an"', {anchor: 'middle', size: 12}) + arrow(282, 166, 312, 166) + box(316, 146, 120, 40) + T(376, 171, 'node "bình"', {anchor: 'middle', size: 12}) + arrow(438, 166, 468, 166) + box(472, 146, 120, 40) + T(532, 171, 'node "chi"', {anchor: 'middle', size: 12}), 0.2);
    return out + g(c.anim, T(14, 230, 'get("chi"): tìm bucket 5, rồi equals với "an", "bình", "chi".', {size: 13}), 0.4);
  }},
 {t: 'Vượt 75% thì bảng gấp đôi',
  p: 'Dung lượng mặc định <b>16</b>, hệ số tải <b>0,75</b>. Khi số phần tử vượt <code>dung lượng × 0,75</code>, bảng gấp đôi và mọi node được chia lại. Lab J10, 200 khóa vào <code>new HashMap&lt;&gt;()</code>: phần tử thứ 13 vượt 12 nên bảng lên 32, thứ 25 lên 64, thứ 49 lên 128, thứ 97 lên 256, thứ 193 lên 512.',
  trap: 'new HashMap<>() chưa cấp mảng nào: lần put đầu tiên mới tạo bảng 16 (lab J10: table_before = 0).',
  src: 'Collections internals §1.2',
  draw: c => {
    const r = [[1, 16], [13, 32], [25, 64], [49, 128], [97, 256], [193, 512]];
    let out = T(14, 34, 'Lab J10: phần tử thứ mấy làm bảng gấp đôi', {bold: true, size: 14});
    r.forEach(([s, t], i) => { out += g(c.anim, `<rect x="${14 + i * 112}" y="${250 - t * 0.33}" width="80" height="${t * 0.33}" fill="${i ? 'var(--accbg)' : 'var(--soft)'}" stroke="currentColor"/>` + T(54 + i * 112, 244 - t * 0.33, 'bảng ' + t, {anchor: 'middle', size: 12, bold: true}) + T(54 + i * 112, 272, 'thứ ' + s, {anchor: 'middle', size: 12}), i * 0.1); });
    return out;
  }},
 {t: 'new HashMap<>(200) vẫn resize trước khi đủ 200',
  p: 'Dung lượng truyền vào được làm tròn lên lũy thừa của 2: 200 thành 256, và 256 × 0,75 = <b>192</b>, nên phần tử thứ 193 vẫn làm bảng gấp đôi. Muốn chứa n phần tử không resize, dung lượng phải lớn hơn n / 0,75. Lab J10 tạo <code>new HashMap&lt;&gt;(267)</code> và nhận đúng bảng <b>512</b>, không resize lần nào. Từ JDK 19 có <code>HashMap.newHashMap(n)</code> làm sẵn phép tính này.',
  trap: 'Truyền đúng số phần tử dự kiến vào constructor là lỗi phổ biến nhất khi "khởi tạo sẵn kích thước".',
  src: 'Collections internals §1.2',
  draw: c => {
    let out = T(14, 34, 'Cần chứa 200 phần tử', {bold: true, size: 14});
    const r = [['new HashMap<>(200)', '256 ô, ngưỡng 192', 'resize ở phần tử 193', 'var(--acc)'], ['new HashMap<>(267)  (lab J10)', '512 ô, ngưỡng 384', 'không resize', 'var(--ok)'], ['HashMap.newHashMap(200)', 'tính 200 / 0,75 → 267 → 512 ô', 'không resize', 'var(--ok)']];
    r.forEach(([a, b, d, col], i) => { out += g(c.anim, T(14, 80 + i * 66, a, {size: 13, bold: true}) + T(14, 104 + i * 66, b, {size: 13}) + T(380, 104 + i * 66, d, {size: 13, bold: true, fill: col}), i * 0.15); });
    return out;
  }},
 {t: 'Bucket quá đông thì thành cây, nhưng bảng nhỏ thì resize trước',
  p: 'Khi nhiều khóa trùng bucket, danh sách thành <b>cây đỏ đen</b>, đưa tra cứu từ O(n) về O(log n). Lab J1, mọi khóa cùng hashCode: 8 khóa vẫn là danh sách trong bảng 16; khóa thứ 9 làm bảng lên 32; thứ 10 lên 64; thứ 11 mới thành <code>TreeNode</code>. Quy tắc: vượt 8 node <b>và</b> bảng có ít nhất 64 ô.',
  trap: 'Bảng nhỏ thì resize thay vì thành cây, vì trùng bucket ở bảng nhỏ thường do bảng nhỏ, không phải do hash xấu. Map khởi tạo sẵn 64 ô thì thành cây ngay ở khóa thứ 9 (lab J1).',
  src: 'Collections internals §1.3',
  draw: c => {
    const r = [['1–8', '16', 'Node (danh sách)'], ['9', '32', 'Node: resize thay vì thành cây'], ['10', '64', 'Node: resize lần nữa'], ['11', '64', 'TreeNode']];
    let out = T(14, 34, 'Lab J1: mọi khóa cùng hashCode, map mặc định', {bold: true, size: 14});
    ['Số khóa trong bucket', 'Bảng', 'Kiểu node'].forEach((h, i) => { out += T([14, 220, 320][i], 70, h, {size: 12, bold: true}); });
    r.forEach((row, j) => row.forEach((v, i) => { out += g(c.anim, T([14, 220, 320][i], 104 + j * 40, v, {size: 13, bold: j === 3, fill: j === 3 && i === 2 ? 'var(--acc)' : 'currentColor'}), j * 0.12); }));
    return out;
  }},
 {t: 'Cây chỉ nhanh khi khóa so sánh được',
  p: 'Cây sắp theo hash, rồi theo <code>compareTo</code> nếu khóa <code>Comparable</code>. Lab J1: 20.000 khóa cùng hash, tra 20.000 lần. Khóa <code>Comparable</code>: khoảng <b>1,3 ms</b>. Khóa không <code>Comparable</code> (cây phải dò cả hai nhánh): khoảng <b>1.100 ms</b>, chậm gần 900 lần.',
  trap: 'Cây là lưới an toàn khi hash xấu hoặc bị tấn công bằng khóa trùng hash, không phải lý do để bỏ qua một hashCode tốt.',
  src: 'Collections internals §1.3',
  draw: c => {
    let out = T(14, 34, 'Lab J1: 20.000 lần tra trong một bucket thành cây', {bold: true, size: 14});
    [['Khóa Comparable', 1.3, 'var(--ok)'], ['Khóa không Comparable', 1100, 'var(--acc)']].forEach(([n, ms, col], i) => {
      out += T(14, 84 + i * 80, n, {size: 13, bold: true}) + g(c.anim, `<rect x="14" y="${96 + i * 80}" width="${Math.max(4, ms * 0.5)}" height="30" fill="${col}"/>` + T(28 + Math.max(4, ms * 0.5), 117 + i * 80, 'khoảng ' + ms.toLocaleString('vi-VN') + ' ms', {size: 13, bold: true}), i * 0.2);
    });
    return out;
  }},
 {t: 'Xóa trong for-each: lúc ném lỗi, lúc lặng lẽ bỏ sót',
  p: 'Iterator của <code>ArrayList</code> đếm số lần danh sách bị sửa. Lab J10, danh sách [1, 2, 3, 4]: xóa 2 trong vòng for-each ném <code>ConcurrentModificationException</code>. Xóa 3 (phần tử áp chót) thì <b>không ném gì</b>, kết quả [1, 2, 4], và phần tử 4 <b>không bao giờ được duyệt</b>: <code>size</code> giảm đúng bằng vị trí con trỏ, vòng lặp tưởng đã hết.',
  trap: 'Fail-fast chỉ là "best-effort", không được dựa vào nó để đúng. Cách đúng: list.removeIf(x -> x == 3) hoặc Iterator.remove().',
  src: 'Collections internals §3',
  draw: c => {
    let out = T(14, 34, 'Lab J10: for (Integer x : list) if (x == 3) list.remove(x);', {bold: true, size: 14});
    [1, 2, 3, 4].forEach((v, i) => { out += g(c.anim, box(14 + i * 90, 70, 74, 50, v === 3 ? {stroke: 'var(--acc)', sw: 3} : v === 4 ? {dash: true} : {}) + T(51 + i * 90, 102, String(v), {anchor: 'middle', bold: true}), i * 0.08); });
    out += g(c.anim, T(14, 160, 'Sau khi xóa 3: con trỏ = 3, size = 3 → hasNext() trả false', {size: 13}) + T(14, 188, 'Phần tử 4 không được duyệt. Không có exception nào.', {size: 13, bold: true, fill: 'var(--acc)'}), 0.4);
    return out;
  }},
 {t: 'ArrayList tăng 1,5 lần; LinkedList hầu như không bao giờ đáng dùng',
  p: '<code>ArrayList</code> là mảng: đầy thì cấp mảng mới lớn hơn 1,5 lần và chép sang. Lab J10 thấy dung lượng 0, 10, 15, 22, 33, 49, 73, 109, 163, 244. <code>LinkedList.get(i)</code> phải đi từ đầu hoặc cuối tới vị trí i: lab J10, 100.000 phần tử, lấy phần tử giữa 2.000 lần chậm từ <b>603 tới 15.657 lần</b> so với <code>ArrayList</code>.',
  trap: 'Khoảng chênh rộng vì phía ArrayList chỉ mất vài micro giây nên dao động mạnh. Kết luận vẫn rõ: cần stack hay queue thì dùng ArrayDeque, cần danh sách thì dùng ArrayList.',
  src: 'Collections internals §2.1, §2.2',
  draw: c => {
    const caps = [0, 10, 15, 22, 33, 49, 73, 109, 163, 244];
    let out = T(14, 34, 'Lab J10: dung lượng của ArrayList khi thêm dần', {bold: true, size: 14});
    caps.forEach((v, i) => { out += g(c.anim, `<rect x="${14 + i * 70}" y="${250 - v * 0.75}" width="52" height="${Math.max(2, v * 0.75)}" fill="var(--accbg)" stroke="currentColor"/>` + T(40 + i * 70, 244 - v * 0.75, String(v), {anchor: 'middle', size: 12, bold: true}), i * 0.06); });
    return out + T(14, 280, 'Mỗi lần: mới = cũ + cũ / 2 (lần đầu thêm phần tử: 10).', {size: 12, fill: 'var(--mute)'});
  }},
];

/* Capacity model (Collections internals §1.2). */
const tableSizeFor = c => { let n = 1; while (n < c) n *= 2; return n; };
let st = {n: 200, init: 'default', key: 'Hà Nội'};
function plan(n, init){
  let t = init === 'default' ? 16 : init === 'n' ? tableSizeFor(n) : tableSizeFor(Math.ceil(n / 0.75));
  const resizes = [];
  for (let size = 1; size <= n; size++) if (size > t * 0.75){ t *= 2; resizes.push([size, t]); }
  return {t, resizes};
}
function upd(root){
  root.querySelector('#c5n').value = st.n; root.querySelector('#c5nv').textContent = fmt(st.n);
  root.querySelectorAll('[data-init]').forEach(b => b.setAttribute('aria-pressed', b.dataset.init === st.init));
  const p = plan(st.n, st.init);
  const label = {default: 'new HashMap<>()', n: `new HashMap<>(${st.n})`, calc: `HashMap.newHashMap(${st.n})`}[st.init];
  const measured = (st.init === 'default' && st.n === 200) || (st.init === 'calc' && st.n === 200);
  root.querySelector('#c5out').innerHTML = `<p class="status ${p.resizes.length ? 'mid' : 'yes'}">${label}: bảng cuối ${fmt(p.t)} ô, ${p.resizes.length} lần resize</p>` +
    (p.resizes.length ? `<p>${p.resizes.map(([s, t]) => `<span class="chipx">phần tử ${fmt(s)} → ${fmt(t)} ô</span>`).join(' ')}</p>` : '<p>Không resize lần nào.</p>') +
    `<p class="muted small">${measured ? (st.init === 'default' ? 'Đúng dãy lab J10 đo được.' : 'Lab J10 đo new HashMap<>(267), cùng phép tính: bảng 512, không resize.') : 'Tính theo quy tắc ở Collections internals §1.2; tổ hợp này chưa chạy trong lab.'}</p>`;
  const k = st.key, h = jhash(k), m = spread(h);
  root.querySelector('#c5key').value = k;
  root.querySelector('#c5hash').innerHTML = `<p>hashCode() = ${fmt(h)}<br>sau khi trộn = ${fmt(m)}<br>4 bit thấp: <b>${bits(m, 4)}</b> → <b>bucket ${m & 15}</b> trong bảng 16 ô; bucket ${m & 63} trong bảng 64 ô.</p>` +
    `<p class="muted small">Tính đúng như String.hashCode và HashMap.hash của JDK.</p>`;
}

CH.push({
  id: 'hashmap', short: 'HashMap', vb: '0 0 720 300', title: 'HashMap và danh sách từ bên trong',
  hook: 'băm, bucket, resize 0,75, khởi tạo sẵn kích thước, thành cây, fail-fast, ArrayList, LinkedList',
  lede: 'Collection là thứ code Java dùng nhiều nhất, và cũng là nơi nhiều hành vi ẩn nhất. Chương này mở HashMap ra từng bước, kèm số đo từ lab, rồi xem vì sao một vòng lặp xóa phần tử có thể sai mà không báo lỗi.',
  steps,
  need: [{src: 'Chương 1', t: 'object nằm trên heap và mỗi object có chi phí bộ nhớ'}],
  goals: ['Tính được một khóa rơi vào bucket nào và khi nào bảng resize', 'Khởi tạo HashMap đúng kích thước cho n phần tử', 'Tránh lỗi xóa phần tử trong vòng for-each và chọn đúng loại danh sách'],
  next: 'Nhiều đoạn code chậm không chậm vì thuật toán, mà vì những chi phí không nhìn thấy: chụp stack trace, đóng gói số thành object. Làm sao đo được chúng cho đúng?',
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: bao nhiêu lần resize, và khóa rơi vào đâu?</h2>
    <div class="two">
      <div>
        <label for="c5n">Số phần tử: <b id="c5nv"></b></label><input type="range" id="c5n" min="1" max="2000">
        <div class="row" style="margin-top:8px">${[['default', 'new HashMap<>()'], ['n', 'new HashMap<>(n)'], ['calc', 'HashMap.newHashMap(n)']].map(([k, nm]) => `<button data-init="${k}">${nm}</button>`).join('')}</div>
        <div class="card" id="c5out" style="margin-top:12px"></div>
      </div>
      <div>
        <label for="c5key">Khóa String:</label>
        <input id="c5key" type="text" maxlength="40" style="width:100%;font-size:18px;padding:8px;border:2px solid var(--ink);border-radius:8px">
        <div class="card" id="c5hash" style="margin-top:12px"></div>
      </div>
    </div>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Code tạo new HashMap<>(1000) rồi thêm đúng 1000 phần tử. Có resize không?', 'Có: 1000 làm tròn lên 1024, ngưỡng 1024 × 0,75 = 768, nên phần tử thứ 769 làm bảng lên 2048. Dùng HashMap.newHashMap(1000).', 'Bước 4'],
       ['Một class làm khóa có equals so sánh theo id nhưng không viết hashCode. Hai object cùng id, put một cái rồi get bằng cái kia trả null. Vì sao?', 'hashCode mặc định khác nhau cho hai object, nên chúng rơi vào hai bucket khác nhau; get không bao giờ tới được node để gọi equals. Viết hashCode theo đúng các field dùng trong equals.', 'Bước 2'],
       ['Vòng for-each xóa các đơn hàng đã hủy chạy không lỗi, nhưng thỉnh thoảng một đơn hủy vẫn còn. Vì sao?', 'Khi phần tử bị xóa là phần tử áp chót, vòng lặp kết thúc sớm và bỏ qua phần tử cuối mà không ném exception (lab J10). Dùng removeIf.', 'Bước 7']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c5) st = extra.c5;
    root.querySelector('#c5n').addEventListener('input', e => { st.n = +e.target.value; upd(root); save(); });
    root.querySelectorAll('[data-init]').forEach(b => b.addEventListener('click', () => { st.init = b.dataset.init; upd(root); save(); }));
    root.querySelector('#c5key').addEventListener('input', e => { st.key = e.target.value; const cur = e.target.selectionStart; upd(root); e.target.setSelectionRange(cur, cur); save(); });
    upd(root);
  },
  state: () => ({c5: st}),
});
}
