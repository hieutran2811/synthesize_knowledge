/* Chapter 4: storage. Sources: storage §2, §3, §4, §5, §5.1, §5.2, §5.3, §7, §11.1; labs K13, K14 (cluster r1), K15 (cluster r2). */
{
const {T, box, arrow, chip, g, fmt} = L;

const steps = [
 {t: 'Một partition là một thư mục các segment',
  p: 'Trên đĩa, mỗi partition là một thư mục; log được cắt thành các <b>segment</b>, mỗi segment là một file <code>.log</code> đặt tên theo offset đầu tiên của nó (20 chữ số), kèm file index. Chỉ segment cuối (active segment) nhận ghi. Lab K13 với <code>segment.bytes</code> = 1 MB: mỗi segment chứa 1.024 record 1.000 byte.',
  trap: 'Mặc định segment 1 GB hoặc 7 ngày; retention và compaction làm việc theo đơn vị segment, không theo record.',
  src: 'Storage §2',
  draw: c => {
    const f = ['00000000000000000000.log', '00000000000000001024.log', '00000000000000002048.log', '00000000000000003072.log', '00000000000000004096.log (active)'];
    let out = T(14, 34, 'Lab K13: thư mục của một partition', {bold: true, size: 14});
    f.forEach((n, i) => { out += g(c.anim, box(14, 56 + i * 46, 420, 38, i === 4 ? {stroke: 'var(--acc)', sw: 3} : {}) + T(26, 80 + i * 46, n, {size: 13}), i * 0.1); });
    return out + g(c.anim, T(460, 140, 'mỗi file ≈ 1 MB', {size: 13}) + T(460, 165, '1.024 record × 1.000 B', {size: 13}), 0.5);
  }},
 {t: 'Index thưa: 1.024 record chỉ cần 63 entry',
  p: 'File <code>.index</code> không ghi mọi offset: broker thêm một entry sau mỗi <code>index.interval.bytes</code> (4 KB) dữ liệu. Lab K13: segment 1.024 record có index 504 byte, tức <b>63 entry</b>. Tìm offset = tìm nhị phân trong index để có vị trí gần nhất phía trước, rồi quét tiếp trong file log tới batch chứa offset đó (thường chỉ vài KB).',
  trap: 'Index của active segment được cấp sẵn 10 MB (lab K13: 10.485.760 byte) rồi thu gọn khi segment đóng; đừng hoảng khi thấy file index lớn.',
  src: 'Storage §3',
  draw: c => {
    let out = T(14, 34, 'Index thưa: mỗi entry trỏ vào một vị trí trong log', {bold: true, size: 14});
    for (let i = 0; i < 16; i++) out += g(c.anim, box(14 + i * 42, 160, 38, 40, {fill: 'var(--soft)'}), i * 0.02);
    [0, 5, 10, 15].forEach((k, j) => { out += g(c.anim, chip(14 + k * 42 - 6, 70, 52, String(k * 16)) + arrow(33 + k * 42, 98, 33 + k * 42, 156), 0.4 + j * 0.08); });
    return out + g(c.anim, T(14, 240, 'Lab K13: 1.024 record → 63 entry (mỗi 4 KB)', {size: 13}), 0.8);
  }},
 {t: 'ACK không có nghĩa là đã xuống đĩa',
  p: 'Broker nối batch vào file qua page cache của hệ điều hành và không gọi <code>fsync</code> cho từng lần ghi. ACK nghĩa là batch đã vào page cache của leader và của các follower trong ISR. Độ bền đến từ việc có nhiều bản sao trên nhiều máy, không đến từ đĩa của một máy.',
  trap: 'Ba máy mất điện cùng lúc trước khi hệ điều hành ghi xuống đĩa thì mất dữ liệu đã ACK. Đặt replica trên các miền lỗi khác nhau.',
  src: 'Storage §4',
  draw: c => {
    let out = T(14, 34, 'Đường ghi của một batch', {bold: true, size: 14});
    out += g(c.anim, box(14, 100, 150, 56) + T(89, 133, 'producer', {anchor: 'middle', size: 13}), 0);
    out += g(c.anim, arrow(168, 128, 236, 128) + box(240, 100, 170, 56, {stroke: 'var(--ok)', sw: 3}) + T(325, 133, 'page cache', {anchor: 'middle', size: 13, bold: true}), 0.15);
    out += g(c.anim, arrow(414, 128, 482, 128, {dash: true}) + box(486, 100, 170, 56, {dash: true}) + T(571, 133, 'đĩa (lúc sau)', {anchor: 'middle', size: 13}), 0.3);
    return out + g(c.anim, chip(240, 190, 170, 'ACK ở đây', {fill: 'var(--panel)', stroke: 'var(--ok)'}), 0.45);
  }},
 {t: 'Retention xóa cả segment',
  p: '<code>retention.ms</code> (7 ngày) xóa segment khi timestamp lớn nhất trong segment đã cũ hơn ngưỡng. Lab K14a: topic <code>retention.ms</code> 15 giây, 100 record đều nằm trong active segment; sau khi chờ, broker roll một segment rỗng mới rồi xóa segment cũ: <b>active segment cũng bị retention theo thời gian xóa</b>.',
  trap: 'Segment bị đổi tên thành .deleted và chỉ biến mất khỏi đĩa sau file.delete.delay.ms (60 s); retention kiểm mỗi 5 phút.',
  src: 'Storage §5, §5.1',
  draw: c => {
    let out = T(14, 34, 'Retention theo thời gian, theo từng segment', {bold: true, size: 14});
    [['segment cũ', 1], ['segment cũ', 1], ['segment còn hạn', 0], ['active', 0]].forEach(([n, del], i) => { out += g(c.anim, box(14 + i * 170, 100, 150, 60, del ? {dash: true, fill: 'var(--accbg)', stroke: 'var(--acc)'} : {}) + T(89 + i * 170, 135, n + (del ? ': xóa' : ''), {anchor: 'middle', size: 13}), i * 0.1); });
    return out;
  }},
 {t: 'retention.bytes giữ nhiều hơn ngưỡng',
  p: 'Retention theo dung lượng tính phần vượt (kích thước log, kể cả active segment, trừ <code>retention.bytes</code>) rồi xóa segment cũ nhất nếu nó nằm gọn trong phần vượt. Lab K14b, ngưỡng 1.048.576 byte: sau khi xóa 3 segment, phần vượt còn 915.725 byte, nhỏ hơn segment kế tiếp (1.043.264 byte), nên partition giữ <b>1.964.301 byte</b>.',
  trap: 'Ngay sau một lượt dọn, partition giữ dưới retention.bytes cộng một segment; giữa hai lượt (5 phút) còn lớn thêm theo tốc độ ghi.',
  src: 'Storage §5.2, §11.1',
  draw: c => {
    let out = T(14, 34, 'Lab K14b: ngưỡng 1 MB, segment 1 MB', {bold: true, size: 14});
    out += g(c.anim, box(14, 90, 380, 46, {fill: 'var(--panel)', stroke: 'var(--ok)'}) + T(24, 119, 'retention.bytes: 1.048.576', {size: 13}), 0.1);
    out += g(c.anim, box(394, 90, 332 * 0.9, 46, {fill: 'var(--accbg)', stroke: 'var(--acc)'}) + T(404, 119, 'vượt: 915.725', {size: 13, bold: true}), 0.25);
    return out + g(c.anim, T(14, 180, 'Giữ lại 1.964.301 byte = segment 1.043.264 + active 921.037', {size: 13}), 0.4);
  }},
 {t: 'Compaction giữ giá trị cuối cùng của mỗi key',
  p: 'Topic <code>cleanup.policy=compact</code> giữ bản ghi mới nhất của mỗi key, bỏ các bản cũ, và <b>không đánh số lại offset</b>. Lab K15: sau khi dọn, bản ghi sống sót bắt đầu từ offset 4.200 trong khi log start vẫn là 0. Record value <code>null</code> (tombstone) xóa key, được giữ thêm <code>delete.retention.ms</code> rồi mới bị dọn ở một lượt sau.',
  trap: 'Consumer đọc chậm hơn delete.retention.ms có thể bỏ lỡ lệnh xóa. Topic compact từ chối record không có key.',
  src: 'Storage §7',
  draw: c => {
    let out = T(14, 34, 'Trước và sau compaction', {bold: true, size: 14});
    const before = [['k1', 'a'], ['k2', 'b'], ['k1', 'c'], ['k3', 'd'], ['k2', 'null'], ['k1', 'e']];
    before.forEach(([k, v], i) => { out += g(c.anim, box(14 + i * 110, 70, 100, 46) + T(64 + i * 110, 98, i + ': ' + k + '=' + v, {anchor: 'middle', size: 12}), i * 0.05); });
    [[3, 'k3', 'd'], [4, 'k2', 'null'], [5, 'k1', 'e']].forEach(([o, k, v], j) => { out += g(c.anim, box(14 + o * 110, 170, 100, 46, {stroke: 'var(--ok)', sw: 3}) + T(64 + o * 110, 198, o + ': ' + k + '=' + v, {anchor: 'middle', size: 12}), 0.5 + j * 0.08); });
    return out + g(c.anim, T(14, 260, 'offset giữ nguyên; tombstone k2 còn tới hết delete.retention.ms', {size: 12, fill: 'var(--mute)'}), 0.8);
  }},
 {t: 'Timestamp tương lai giữ segment lâu hơn',
  p: 'Retention so với timestamp lớn nhất trong segment. Một record có timestamp ở tương lai (đồng hồ producer lệch) giữ cả segment lại tới khi thời điểm đó qua. Từ Kafka 4.0, broker mặc định từ chối timestamp đi trước quá 1 giờ (<code>message.timestamp.after.max.ms</code>); ở 3.x giới hạn này là vô hạn.',
  trap: 'Đĩa đầy mà retention "không chạy" thường là do timestamp: xem timestamp lớn nhất của segment cũ nhất.',
  src: 'Storage §5.3',
  draw: c => {
    let out = T(14, 34, 'Một record ở năm sau giữ cả segment', {bold: true, size: 14});
    out += g(c.anim, box(14, 90, 440, 60) + T(24, 125, 'segment: record hôm qua … record "năm sau"', {size: 13}), 0.1);
    return out + g(c.anim, chip(14, 180, 420, 'max timestamp ở tương lai → không bao giờ đủ cũ', {}), 0.35);
  }},
];

/* Disk use of one partition-replica (Storage §5.2, §11.1): right after a retention pass < R + one segment;
   before the next pass add write rate x check interval (5 min). K14b measured the first part at 1 MB scale. */
let st = {r: 10, seg: 1, rate: 2, parts: 12, rf: 3};
function upd(root){
  ['r', 'seg', 'rate', 'parts', 'rf'].forEach(k => { root.querySelector('#c4' + k).value = st[k]; root.querySelector('#c4' + k + 'v').textContent = st[k]; });
  const after = st.r + st.seg, between = st.rate * 300 / 1024, peak = after + between;
  const total = peak * st.parts * st.rf;
  const f = x => fmt(Math.round(x * 10) / 10);
  root.querySelector('#c4out').innerHTML = `<p class="status mid">Mỗi partition-replica: dưới ${f(after)} GB ngay sau lượt dọn, tới khoảng ${f(peak)} GB trước lượt kế tiếp</p>` +
    `<p>Cả topic (${st.parts} partition × RF ${st.rf}): tới khoảng <b>${f(total)} GB</b>, cộng index. ${between > st.seg ? 'Tốc độ ghi cao: phần ghi giữa hai lượt lớn hơn phần segment.' : 'Phần segment lớn hơn phần ghi giữa hai lượt.'}</p>` +
    `<p class="muted small">Theo cơ chế ở Storage §5.2 (kiểm retention mỗi 5 phút); lab K14b đo phần "ngưỡng + dưới một segment" ở quy mô 1 MB.</p>`;
}

CH.push({
  id: 'storage', short: 'Lưu trữ', vb: '0 0 720 300', title: 'Lưu trữ: segment, index, retention, compaction',
  hook: 'segment, index thưa, page cache, fsync, retention.ms, retention.bytes, compaction, tombstone, timestamp tương lai',
  lede: 'Dữ liệu của Kafka nằm trong các file segment trên đĩa của broker. Mở thư mục của một partition ra xem sẽ giải thích được vì sao retention giữ nhiều hơn ngưỡng, vì sao compaction không đánh lại offset, và ACK thật sự hứa điều gì.',
  steps,
  need: [{src: 'Chương 1', t: 'partition, offset, record có key'}, {src: 'Chương 2', t: 'producer gửi theo batch và chờ ACK'},
    {t: 'Mỗi partition có một bản chính (leader) trên một broker nhận ghi, và vài bản sao (follower) trên broker khác chép lại; ISR là các bản sao đang theo kịp. Chương 5 nói kỹ phần này.'}],
  goals: ['Đọc được thư mục của một partition', 'Ước lượng dung lượng đĩa theo cơ chế retention thật', 'Biết compaction giữ gì, bỏ gì, và giữ tombstone bao lâu'],
  next: 'Một bản trên một đĩa là không đủ: Kafka chép mỗi partition sang vài broker. Chương sau đo khi nào bản chép được coi là đủ, và chuyện gì xảy ra khi leader chết.',
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: topic dùng bao nhiêu đĩa?</h2>
    <div class="grid3">
      <div><label for="c4r">retention.bytes (GB): <b id="c4rv"></b></label><input type="range" id="c4r" min="1" max="100"></div>
      <div><label for="c4seg">segment.bytes (GB): <b id="c4segv"></b></label><input type="range" id="c4seg" min="1" max="4"></div>
      <div><label for="c4rate">Ghi vào mỗi partition (MB/s): <b id="c4ratev"></b></label><input type="range" id="c4rate" min="0" max="50"></div>
      <div><label for="c4parts">Số partition: <b id="c4partsv"></b></label><input type="range" id="c4parts" min="1" max="96"></div>
      <div><label for="c4rf">Replication factor: <b id="c4rfv"></b></label><input type="range" id="c4rf" min="1" max="5"></div>
    </div>
    <div class="card" id="c4out" style="margin-top:12px"></div>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Đặt retention.bytes 10 GB mà một partition chiếm gần 11 GB. Có lỗi không?', 'Không: retention xóa nguyên segment, nên ngay sau lượt dọn còn dưới ngưỡng cộng một segment (lab K14b: 1.964.301 byte với ngưỡng 1.048.576).', 'Bước 5'],
       ['Topic compact: consumer đọc lại từ đầu thấy offset nhảy cóc 0, 4.200, 4.201… Có mất dữ liệu không?', 'Không: compaction bỏ bản cũ của key nhưng không đánh số lại offset (lab K15).', 'Bước 6'],
       ['Đĩa đầy dù retention 7 ngày, segment cũ nhất đã hai tuần tuổi. Nghi gì?', 'Một record có timestamp ở tương lai giữ cả segment lại. Từ 4.0 broker từ chối timestamp đi trước quá 1 giờ.', 'Bước 7']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c4) st = extra.c4;
    ['r', 'seg', 'rate', 'parts', 'rf'].forEach(k => root.querySelector('#c4' + k).addEventListener('input', e => { st[k] = +e.target.value; upd(root); save(); }));
    upd(root);
  },
  state: () => ({c4: st}),
});
}
