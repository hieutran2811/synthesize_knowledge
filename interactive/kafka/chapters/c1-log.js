/* Chapter 1: the log, partitions and keys. Sources: architecture §1, §2, §3.1, §4, §7; producers §10;
   labs K3 (r5 for keys; r6 for the null-key runs), K10 (r5). */
{
const {T, box, arrow, chip, g, fmt} = L;

const steps = [
 {t: 'Kafka là một quyển sổ chỉ viết thêm',
  p: 'Mỗi record được nối vào cuối log và nhận một số thứ tự gọi là <b>offset</b>. Đọc không xóa gì: mỗi nhóm consumer tự nhớ mình đã đọc tới offset nào, nên nhiều nhóm đọc cùng một log độc lập, và đọc lại được lịch sử. Log chỉ bị dọn theo thời gian, dung lượng hoặc theo key.',
  trap: 'Hàng đợi truyền thống xóa tin khi đã giao; Kafka thì không. "Tin đã được đọc" chỉ là một con số của từng nhóm.',
  src: 'Architecture §1, §3.1',
  draw: c => {
    let out = T(14, 34, 'Một partition: record và offset', {bold: true, size: 14});
    for (let i = 0; i < 9; i++) out += g(c.anim, box(14 + i * 72, 70, 64, 56, {fill: i < 8 ? 'var(--panel)' : 'var(--soft)', dash: i === 8}) + T(46 + i * 72, 104, i < 8 ? String(i) : 'ghi', {anchor: 'middle', size: 14, bold: i < 8}), i * 0.05);
    out += g(c.anim, arrow(46 + 3 * 72, 190, 46 + 3 * 72, 132) + T(46 + 3 * 72, 210, 'nhóm thanh toán đọc tới 3', {anchor: 'middle', size: 12}), 0.5);
    out += g(c.anim, arrow(46 + 7 * 72, 250, 46 + 7 * 72, 132) + T(46 + 6 * 72, 270, 'nhóm thống kê đọc tới 7', {anchor: 'middle', size: 12}), 0.6);
    return out;
  }},
 {t: 'Topic chia thành partition; thứ tự chỉ có trong một partition',
  p: 'Một topic gồm nhiều partition, mỗi partition là một log riêng với offset riêng. Partition là đơn vị song song (mỗi partition một consumer trong nhóm) và là ranh giới của thứ tự: Kafka chỉ bảo đảm thứ tự <b>trong một partition</b>, không giữa các partition.',
  trap: 'Hai sự kiện của cùng một đơn hàng nằm ở hai partition khác nhau có thể được xử lý ngược thứ tự.',
  src: 'Architecture §3.1, §7',
  draw: c => {
    let out = T(14, 34, 'Topic "orders" với 3 partition', {bold: true, size: 14});
    [5, 3, 7].forEach((n, r) => {
      out += T(14, 88 + r * 70, 'partition ' + r, {size: 13, bold: true});
      for (let i = 0; i < n; i++) out += g(c.anim, box(130 + i * 66, 66 + r * 70, 58, 36) + T(159 + i * 66, 90 + r * 70, String(i), {anchor: 'middle', size: 13}), (r * 7 + i) * 0.03);
    });
    return out;
  }},
 {t: 'Key quyết định partition',
  p: 'Producer băm key (murmur2) rồi chia lấy dư theo số partition. Cùng key thì cùng partition, nên mọi sự kiện của một khách hàng giữ đúng thứ tự. Lab K3 gửi cùng một key 20 lần: cả 20 record vào <b>1</b> partition.',
  trap: 'Key nên là thứ cần giữ thứ tự (mã đơn, mã tài khoản), không phải thứ tiện tay (mã cửa hàng có thể tạo key nóng, chương 8).',
  src: 'Architecture §3.2 · Producer §10',
  draw: c => {
    let out = T(14, 34, 'partition = murmur2(key) mod số partition', {bold: true, size: 14});
    out += g(c.anim, box(14, 90, 170, 56) + T(99, 124, 'key = "kh-42"', {anchor: 'middle', size: 14, bold: true}), 0);
    out += g(c.anim, arrow(190, 118, 290, 118) + box(296, 90, 170, 56) + T(381, 124, 'murmur2 mod 6', {anchor: 'middle', size: 13}), 0.15);
    out += g(c.anim, arrow(472, 118, 540, 118) + chip(546, 104, 150, 'partition 5', {fill: 'var(--panel)', stroke: 'var(--ok)'}), 0.3);
    return out + g(c.anim, T(14, 210, 'Lab K3: 20 lần gửi cùng key → 1 partition', {size: 13}), 0.45);
  }},
 {t: 'Tăng số partition làm key đổi chỗ',
  p: 'Đổi số partition là đổi phép chia lấy dư, nên nhiều key sang partition khác. Lab K3: 1.000 key trên topic 6 partition, tăng lên 12: <b>531/1.000</b> key đổi partition. Record cũ của key đó vẫn nằm ở partition cũ, record mới vào partition mới, nên consumer có thể đọc record mới trước record cũ.',
  trap: 'Không giảm được số partition. Chọn một lần cho đủ dùng; nếu buộc phải tăng mà cần thứ tự, dừng producer cho tới khi consumer đọc hết phần cũ.',
  src: 'Architecture §3.2 · EDA §4.2',
  draw: c => {
    let out = T(14, 34, 'Lab K3: 1.000 key, 6 → 12 partition', {bold: true, size: 14});
    out += g(c.anim, box(14, 80, 469 * 1.2 / 1.0 * 0.7, 46, {fill: 'var(--panel)', stroke: 'var(--ok)'}) + T(24, 109, '469 giữ nguyên', {size: 13}), 0.1);
    out += g(c.anim, box(14, 150, 531 * 1.2 * 0.7, 46, {fill: 'var(--accbg)', stroke: 'var(--acc)'}) + T(24, 179, '531 đổi partition', {size: 13, bold: true}), 0.25);
    return out + g(c.anim, T(14, 240, 'Lý thuyết khi 12 là bội của 6: đúng một nửa số key đổi chỗ', {size: 12, fill: 'var(--mute)'}), 0.4);
  }},
 {t: 'Record không có key đi thành từng đoạn',
  p: 'Từ Kafka 3.3, record không key không chia đều từng cái: producer "dính" một partition cho tới khi đủ một batch rồi mới chuyển (partitioner sticky thích nghi). Lab K3, chạy riêng (lần r6): 5.779 record được xác nhận rơi thành <b>19 đoạn liên tiếp</b>, trung bình 304 record mỗi đoạn.',
  trap: 'Trong phép đo này, 221 record khác hết hạn ở một partition mà chưa rõ nguyên nhân; con số phân bổ chỉ để minh họa hình dạng "từng đoạn dài".',
  src: 'Producer §10 · Architecture §3.2',
  draw: c => {
    let out = T(14, 34, 'Record không key: từng đoạn, không xen kẽ', {bold: true, size: 14});
    const seq = [2, 2, 2, 2, 5, 5, 5, 0, 0, 0, 0, 3, 3, 1, 1, 1, 4, 4];
    seq.forEach((p, i) => { out += g(c.anim, box(14 + i * 38, 90, 32, 40, {fill: ['var(--panel)', 'var(--accbg)', 'var(--soft)'][p % 3]}) + T(30 + i * 38, 115, String(p), {anchor: 'middle', size: 12}), i * 0.03); });
    return out + g(c.anim, T(14, 170, 'số trong ô = partition nhận record (minh họa)', {size: 12, fill: 'var(--mute)'}), 0.6);
  }},
 {t: 'Consumer group: mỗi partition một consumer',
  p: 'Các consumer cùng <code>group.id</code> chia nhau partition; mỗi partition chỉ giao cho một consumer trong nhóm. Lab K10: 5 consumer trên topic 3 partition nhận <b>1, 1, 1, 0, 0</b>. Hai consumer thừa chỉ có ích làm dự phòng khi một consumer chết.',
  trap: 'Muốn tăng song song phải tăng số partition, mà tăng partition lại làm key đổi chỗ (bước 4).',
  src: 'Consumer §2 · Architecture §4',
  draw: c => {
    let out = T(14, 34, 'Lab K10: 3 partition, 5 consumer', {bold: true, size: 14});
    for (let i = 0; i < 5; i++) out += g(c.anim, box(14 + i * 136, 90, 120, 70, i < 3 ? {stroke: 'var(--ok)', sw: 3} : {dash: true}) + T(74 + i * 136, 120, 'consumer ' + (i + 1), {anchor: 'middle', size: 12}) + T(74 + i * 136, 142, i < 3 ? 'partition ' + i : 'ngồi không', {anchor: 'middle', size: 12, fill: i < 3 ? 'var(--ok)' : 'var(--mute)'}), i * 0.08);
    return out;
  }},
 {t: 'Một record đi qua tám chặng',
  p: 'Producer gom record thành <b>batch</b> (một nhóm record gửi cùng lúc); broker giữ partition (leader) ghi batch vào <b>page cache</b> (bộ nhớ đệm file của hệ điều hành); các bản sao trên broker khác chép lại; khi đủ bản sao, mốc <b>high watermark</b> (phần consumer được phép đọc) tiến lên và producer nhận ACK; consumer đọc, xử lý rồi commit offset; cuối cùng retention dọn dữ liệu cũ. Mỗi chặng có một cách dữ liệu mất hoặc lặp; chương 2 tới 5 đi qua từng chặng với số đo.',
  trap: 'ACK không có nghĩa là dữ liệu đã nằm trên đĩa, và commit offset không có nghĩa là việc xử lý đã đúng một lần.',
  src: 'Architecture §2 · Tổng quan §1',
  draw: c => {
    const st = ['send', 'batch', 'leader ghi', 'follower chép', 'ACK', 'poll', 'commit', 'dọn sổ'];
    let out = T(14, 34, 'Tám chặng của một record', {bold: true, size: 14});
    st.forEach((s, i) => { const x = 14 + (i % 4) * 176, y = 70 + Math.floor(i / 4) * 100; out += g(c.anim, box(x, y, 150, 56) + T(x + 75, y + 33, (i + 1) + '. ' + s, {anchor: 'middle', size: 13}) + (i % 4 < 3 ? arrow(x + 152, y + 28, x + 174, y + 28) : ''), i * 0.08); });
    return out;
  }},
];

/* Keys that move when partitions change (Architecture §7). A deterministic string hash stands in for murmur2;
   K3 measured 531/1000 for 6 -> 12 with the real partitioner. */
let st = {from: 6, to: 12};
function hash(s){ let h = 2166136261; for (let i = 0; i < s.length; i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function upd(root){
  if (st.to < st.from) st.to = st.from;   // Kafka can only add partitions
  root.querySelector('#c1to').min = st.from;
  ['from', 'to'].forEach(k => { root.querySelector('#c1' + k).value = st[k]; root.querySelector('#c1' + k + 'v').textContent = st[k]; });
  let moved = 0;
  for (let i = 0; i < 1000; i++){ const h = hash('key-' + i); if (h % st.from !== h % st.to) moved++; }
  const lab = st.from === 6 && st.to === 12;
  root.querySelector('#c1out').innerHTML = `<p class="status ${moved ? 'mid' : 'yes'}">${fmt(moved)}/1.000 key đổi partition</p>` +
    `<p>${st.to === st.from ? 'Không đổi số partition thì không key nào đổi chỗ.' : st.to % st.from === 0 ? 'Số mới là bội của số cũ: tỉ lệ đổi chỗ gần 1 − ' + st.from + '/' + st.to + '.' : 'Số mới không là bội của số cũ: khoảng ' + Math.round(moved / 10) + '% key đổi chỗ.'}</p><p class="muted small">Kafka không cho giảm số partition, nên số mới không nhỏ hơn số hiện tại.</p>` +
    `<p class="muted small">Mô hình dùng một hàm băm thay cho murmur2 trên 1.000 key giả.${lab ? ' Lab K3 với partitioner thật: 531/1.000.' : ' Lab K3 chỉ đo 6 → 12 (531/1.000).'}</p>`;
}

CH.push({
  id: 'log', short: 'Log', vb: '0 0 720 300', title: 'Log, partition và key',
  hook: 'offset, partition, thứ tự, key, murmur2, tăng partition, record không key, consumer group',
  lede: 'Kafka là một log phân tán: một quyển sổ chỉ viết thêm, chia thành nhiều phần. Hiểu offset, partition và key là hiểu được gần hết các quyết định thiết kế về sau: thứ tự, song song và chuyện gì vỡ khi đổi số partition.',
  steps,
  need: [{t: 'Không cần biết Kafka trước. Nên biết khái niệm hàng đợi tin nhắn (một bên gửi, một bên nhận) và hàm băm (biến một chuỗi thành một số).'}],
  goals: ['Giải thích offset và vì sao nhiều nhóm đọc cùng một log độc lập', 'Chọn key cho một luồng sự kiện cần thứ tự', 'Nói trước điều gì xảy ra khi tăng số partition'],
  next: 'Producer không gửi từng record một: nó gom batch, nén, chờ ACK và tự retry. Chương sau đo từng bước đó, kể cả những cấu hình âm thầm tắt idempotence.',
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: tăng partition thì bao nhiêu key đổi chỗ?</h2>
    <div class="grid3">
      <div><label for="c1from">Số partition hiện tại: <b id="c1fromv"></b></label><input type="range" id="c1from" min="1" max="24"></div>
      <div><label for="c1to">Số partition mới: <b id="c1tov"></b></label><input type="range" id="c1to" min="1" max="48"></div>
    </div>
    <div class="card" id="c1out" style="margin-top:12px"></div>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Một nhóm consumer mới đọc lại topic từ đầu có làm nhóm cũ mất dữ liệu không?', 'Không. Đọc không thay đổi log; mỗi nhóm giữ offset riêng.', 'Bước 1'],
       ['Dịch vụ cần thứ tự sự kiện của từng đơn hàng. Key là gì, và cần cẩn thận gì sau này?', 'Key là mã đơn. Đừng tăng số partition khi đang có dữ liệu cần thứ tự: khoảng một nửa key đổi partition (lab K3: 531/1.000 khi 6 lên 12).', 'Bước 3–4'],
       ['Topic có 4 partition, nhóm có 6 consumer. Thêm consumer thứ 7 có nhanh hơn không?', 'Không: chỉ 4 consumer có partition (lab K10: 5 consumer trên 3 partition ra 1, 1, 1, 0, 0).', 'Bước 6']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c1) st = extra.c1;
    ['from', 'to'].forEach(k => root.querySelector('#c1' + k).addEventListener('input', e => { st[k] = +e.target.value; upd(root); save(); }));
    upd(root);
  },
  state: () => ({c1: st}),
});
}
