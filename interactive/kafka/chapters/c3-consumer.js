/* Chapter 3: the consumer. Sources: consumers §2, §3, §4, §5, §6, §7, §8; labs K6, K7, K8, K9, K11, K12 (r5). */
{
const {T, box, arrow, chip, g, fmt} = L;

const steps = [
 {t: 'Vòng poll: đọc, xử lý, commit',
  p: 'Consumer gọi <code>poll()</code> để lấy một lô record (tối đa <code>max.poll.records</code>, mặc định 500), xử lý, rồi <b>commit offset</b>: ghi vị trí đã xử lý vào topic nội bộ <code>__consumer_offsets</code>. Mỗi nhóm có một broker làm group coordinator giữ danh sách thành viên và offset.',
  trap: 'Mọi việc chậm trong vòng này (gọi API, ghi database) đều tính vào giới hạn thời gian giữa hai lần poll (bước 5).',
  src: 'Consumer §3 · Consumer §2',
  draw: c => {
    const st = ['poll()', 'xử lý lô', 'commit offset'];
    let out = T(14, 34, 'Vòng lặp của consumer', {bold: true, size: 14});
    st.forEach((s, i) => { out += g(c.anim, box(40 + i * 220, 110, 180, 60) + T(130 + i * 220, 145, s, {anchor: 'middle', size: 14, bold: true}) + (i < 2 ? arrow(222 + i * 220, 140, 258 + i * 220, 140) : ''), i * 0.12); });
    return out + g(c.anim, arrow(570, 180, 130, 230, {}) + T(350, 250, 'lặp lại', {anchor: 'middle', size: 12, fill: 'var(--mute)'}), 0.45);
  }},
 {t: 'Chỗ đặt commit quyết định mất hay lặp',
  p: 'Lab K7: topic 1.000 record, consumer A nhận một lô 100 record rồi chết (ngừng poll). Consumer B cùng nhóm đọc tiếp. Commit <b>trước</b> khi xử lý: 100 record đó không bao giờ được xử lý (at-most-once). Commit <b>sau</b> khi xử lý, hoặc auto-commit chưa tới lượt: B xử lý lại 100 record (at-least-once).',
  trap: 'Không có chỗ đặt commit nào cho "đúng một lần" khi xử lý ghi ra hệ ngoài Kafka. Cách sửa là làm phần xử lý idempotent (chương 8).',
  src: 'Consumer §4',
  draw: c => {
    let out = T(14, 34, 'Lab K7: lô 100 record, consumer chết giữa chừng', {bold: true, size: 14});
    [['Commit trước, xử lý sau', 'mất 100 record', 0], ['Xử lý xong mới commit', 'xử lý lại 100 record', 1], ['Auto-commit (5 s)', 'xử lý lại 100 record', 1]].forEach(([a, b, ok], i) => { out += g(c.anim, T(14, 90 + i * 64, a, {size: 13, bold: true}) + chip(330, 72 + i * 64, 260, b, {fill: ok ? 'var(--panel)' : 'var(--accbg)', stroke: ok ? 'var(--ok)' : 'var(--acc)'}), i * 0.12); });
    return out;
  }},
 {t: 'Nhóm mới mặc định bắt đầu từ cuối',
  p: 'Khi một nhóm chưa có offset (nhóm mới, hoặc offset đã hết hạn sau 7 ngày không có thành viên), <code>auto.offset.reset</code> quyết định chỗ bắt đầu. Mặc định là <code>latest</code>. Lab K11: ghi 100 record, rồi một nhóm mới subscribe: đọc được <b>0/100</b> record có sẵn, chỉ đọc 10 record ghi sau đó.',
  trap: 'Dịch vụ mới triển khai "bỏ lỡ" dữ liệu cũ không phải lỗi của Kafka: đặt earliest nếu cần đọc từ đầu.',
  src: 'Consumer §5',
  draw: c => {
    let out = T(14, 34, 'Lab K11: nhóm mới với auto.offset.reset mặc định', {bold: true, size: 14});
    out += g(c.anim, box(14, 90, 500, 50, {fill: 'var(--soft)', dash: true}) + T(264, 120, '100 record có sẵn: không đọc', {anchor: 'middle', size: 13}), 0.1);
    out += g(c.anim, box(520, 90, 120, 50, {fill: 'var(--panel)', stroke: 'var(--ok)'}) + T(580, 120, '10 mới: đọc', {anchor: 'middle', size: 13}), 0.3);
    return out + g(c.anim, arrow(520, 190, 520, 146) + T(520, 210, 'nhóm mới bắt đầu ở đây', {anchor: 'middle', size: 12}), 0.45);
  }},
 {t: 'Rebalance: eager dừng cả nhóm',
  p: 'Khi thành viên vào hoặc ra, partition được chia lại. Lab K9: consumer A giữ cả 6 partition, consumer B vào nhóm. Eager (classic): A trả <b>6/6</b> partition, xong sau 1,9 s. Cooperative (classic) và giao thức consumer mới (KIP-848, GA ở 4.0): A chỉ trả <b>3/6</b>, nhưng mất 4,9–5,2 s.',
  trap: 'Cooperative và KIP-848 ít gián đoạn hơn nhưng không nhanh hơn: chúng đi nhiều vòng, theo nhịp heartbeat.',
  src: 'Consumer §6.1, §6.2, §6.3',
  draw: c => {
    const rows = [['Eager', '6/6 partition', '1,9 s'], ['Cooperative', '3/6 partition', '4,9–5,2 s'], ['KIP-848', '3/6 partition', '4,9–5,2 s']];
    let out = T(14, 34, 'Lab K9: consumer thứ hai vào nhóm 6 partition', {bold: true, size: 14}) + T(220, 62, 'A phải trả', {size: 12, fill: 'var(--mute)'}) + T(500, 62, 'thời gian', {size: 12, fill: 'var(--mute)'});
    rows.forEach(([n, a, t], i) => { out += g(c.anim, T(14, 104 + i * 60, n, {size: 13, bold: true}) + chip(220, 86 + i * 60, 220, a, {fill: i ? 'var(--panel)' : 'var(--accbg)', stroke: i ? 'var(--ok)' : 'var(--acc)'}) + T(500, 104 + i * 60, t, {size: 13}), i * 0.12); });
    return out;
  }},
 {t: 'Xử lý chậm bị loại khỏi nhóm',
  p: 'Heartbeat chạy ở thread nền nên vẫn đều khi xử lý chậm; thứ phát hiện xử lý chậm là <code>max.poll.interval.ms</code> (mặc định 5 phút). Lab K8: xử lý 50 record mất 6 giây với giới hạn 3 giây. Giao thức classic: consumer bị loại, <code>commitSync()</code> ném <code>CommitFailedException</code>, 50 record được xử lý lại.',
  trap: 'Tăng session.timeout.ms không chữa xử lý chậm; nó chỉ làm chậm việc phát hiện consumer chết thật. Giảm max.poll.records thì có.',
  src: 'Consumer §7',
  draw: c => {
    let out = T(14, 34, 'Lab K8: xử lý 6 s, max.poll.interval.ms = 3 s', {bold: true, size: 14});
    out += g(c.anim, box(14, 90, 600, 40) + box(14, 90, 300, 40, {fill: 'var(--panel)', stroke: 'var(--ok)'}) + T(164, 116, '3 s: giới hạn', {anchor: 'middle', size: 12}) + T(464, 116, 'quá giới hạn: bị loại', {anchor: 'middle', size: 12}), 0.1);
    return out + g(c.anim, chip(14, 170, 420, 'commitSync() → CommitFailedException; 50 record xử lý lại', {}), 0.4);
  }},
 {t: 'Static membership cho lần khởi động lại nhanh',
  p: 'Mỗi lần một consumer khởi động lại là một lần rời và vào nhóm. Đặt <code>group.instance.id</code> (static membership, giao thức classic) thì consumer quay lại trong <code>session.timeout.ms</code> giữ nguyên partition của mình. Lab K12, B khởi động lại sau 3 giây: thành viên động khiến A bị thu hồi partition <b>2</b> lần; thành viên tĩnh: <b>0</b> lần.',
  trap: 'Cái giá: consumer chết thật thì partition của nó chờ hết session timeout mới được chia lại.',
  src: 'Consumer §6.4',
  draw: c => {
    let out = T(14, 34, 'Lab K12: B khởi động lại sau 3 giây', {bold: true, size: 14});
    [['Thành viên động', 2], ['Thành viên tĩnh (group.instance.id)', 0]].forEach(([n, k], i) => { out += g(c.anim, T(14, 96 + i * 70, n, {size: 13, bold: true}) + chip(400, 78 + i * 70, 240, k + ' lần A bị thu hồi partition', {fill: k ? 'var(--accbg)' : 'var(--panel)', stroke: k ? 'var(--acc)' : 'var(--ok)'}), i * 0.15); });
    return out;
  }},
 {t: 'read_committed: chỉ đọc phần đã commit',
  p: '<code>isolation.level</code> mặc định là <code>read_uncommitted</code>: consumer thấy cả record của transaction đã abort. Với <code>read_committed</code>, consumer chỉ đọc tới <b>last stable offset</b> và bỏ record bị abort. Lab K6: 30 record với mặc định, 20 với <code>read_committed</code>; offset nhảy từ 9 sang 22.',
  trap: 'Producer transactional mà consumer vẫn để mặc định thì vẫn thấy dữ liệu bị abort.',
  src: 'Consumer §8',
  draw: c => {
    let out = T(14, 34, 'Lab K6: commit, abort, commit (10 record mỗi cái)', {bold: true, size: 14});
    [['read_uncommitted (mặc định)', '30 record, kể cả phần abort', 0], ['read_committed', '20 record; offset 9 → 22', 1]].forEach(([a, b, ok], i) => { out += g(c.anim, T(14, 96 + i * 70, a, {size: 13, bold: true}) + chip(330, 78 + i * 70, 300, b, {fill: ok ? 'var(--panel)' : 'var(--accbg)', stroke: ok ? 'var(--ok)' : 'var(--acc)'}), i * 0.15); });
    return out;
  }},
];

/* Commit placement (Consumer §4): what a crash after processing k of a batch of n leaves behind.
   K7 measured n = 100 with the crash after the whole batch was handed over. */
let st = {mode: 'after', n: 100, k: 60};
function upd(root){
  root.querySelector('#c3mode').value = st.mode;
  ['n', 'k'].forEach(x => { root.querySelector('#c3' + x).value = st[x]; root.querySelector('#c3' + x + 'v').textContent = st[x]; });
  root.querySelector('#c3k').max = st.n;
  const k = Math.min(st.k, st.n);
  const lost = st.mode === 'before' ? st.n - k : 0;
  const dup = st.mode === 'after' ? k : 0;
  root.querySelector('#c3out').innerHTML = `<p class="status ${lost ? 'no' : dup ? 'mid' : 'yes'}">${lost ? 'Mất ' + fmt(lost) + ' record' : dup ? 'Xử lý lại ' + fmt(dup) + ' record' : 'Không mất, không lặp'}</p>` +
    `<p>${st.mode === 'before' ? 'Offset đã commit cho cả lô nên consumer thay thế bắt đầu sau lô: phần chưa xử lý mất.' : 'Offset chưa commit nên consumer thay thế bắt đầu lại từ đầu lô: phần đã xử lý chạy lại.'}</p>` +
    `<p class="muted small">Mô hình cho một lô. Lab K7 đo lô 100 record: commit trước thì mất 100, commit sau thì xử lý lại 100.</p>`;
}

CH.push({
  id: 'consumer', short: 'Consumer', vb: '0 0 720 300', title: 'Consumer: commit, rebalance, xử lý chậm',
  hook: 'poll, commit offset, auto.offset.reset, rebalance eager và cooperative, KIP-848, max.poll.interval.ms, static membership, read_committed',
  lede: 'Consumer tự quyết định commit offset lúc nào, và đó là nơi quyết định dữ liệu mất hay lặp. Chương này cũng đo rebalance: cái gì làm cả nhóm dừng, và cái gì chỉ làm chậm một phần.',
  steps,
  need: [{src: 'Chương 1', t: 'offset, partition, consumer group'}, {src: 'Chương 2', t: 'transaction và control marker'}],
  goals: ['Chọn chỗ commit và nói trước hậu quả khi consumer chết', 'Chọn kiểu rebalance và static membership cho deploy', 'Phân biệt xử lý chậm với consumer chết'],
  next: 'Consumer đọc từ log; log nằm trên đĩa của broker thành các segment. Chương sau mở thư mục của một partition ra xem, và đo retention, compaction thật sự dọn gì.',
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: consumer chết sau khi xử lý được k record của lô</h2>
    <div class="grid3">
      <div><label for="c3mode">Chỗ commit</label><select id="c3mode"><option value="before">Commit trước khi xử lý</option><option value="after">Xử lý xong mới commit</option></select></div>
      <div><label for="c3n">Số record trong lô: <b id="c3nv"></b></label><input type="range" id="c3n" min="1" max="500"></div>
      <div><label for="c3k">Đã xử lý trước khi chết: <b id="c3kv"></b></label><input type="range" id="c3k" min="0" max="500"></div>
    </div>
    <div class="card" id="c3out" style="margin-top:12px"></div>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Sau mỗi lần deploy, có vài đơn bị trừ tiền hai lần. Consumer xử lý xong mới commit. Vì sao?', 'Consumer bị dừng giữa lô trước khi commit, nên lô đó được giao lại (lab K7: 100 record xử lý lại). Sửa ở phần xử lý: idempotent theo mã sự kiện.', 'Bước 2'],
       ['Nhóm consumer cứ vài phút rebalance một lần, log có CommitFailedException. Tăng session.timeout.ms có giúp không?', 'Không: xử lý chậm bị phát hiện bởi max.poll.interval.ms (lab K8). Giảm max.poll.records hoặc làm xử lý nhanh hơn.', 'Bước 5'],
       ['Mỗi lần deploy, cả nhóm 6 consumer dừng vài giây. Đổi gì?', 'Đang dùng eager (lab K9: trả 6/6). Chuyển sang cooperative hoặc group.protocol=consumer, và static membership cho lần khởi động lại (lab K12: 0 lần thu hồi).', 'Bước 4, 6']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c3) st = extra.c3;
    root.querySelector('#c3mode').addEventListener('change', e => { st.mode = e.target.value; upd(root); save(); });
    ['n', 'k'].forEach(x => root.querySelector('#c3' + x).addEventListener('input', e => { st[x] = +e.target.value; if (st.k > st.n) st.k = st.n; upd(root); save(); }));
    upd(root);
  },
  state: () => ({c3: st}),
});
}
