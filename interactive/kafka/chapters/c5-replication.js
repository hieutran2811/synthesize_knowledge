/* Chapter 5: replication. Sources: replication §2, §3, §5, §5.1, §6, §6.1, §7; cluster_operations §9, §10.1;
   labs K16, K19, K23 (cluster r1), K17, K18 (cluster r2). */
{
const {T, box, arrow, chip, g, fmt} = L;

const steps = [
 {t: 'ISR: những bản sao đang theo kịp',
  p: 'Mỗi partition có một leader nhận ghi và vài follower kéo dữ liệu về. <b>ISR</b> (in-sync replicas) là tập bản sao đang theo kịp leader. Follower tụt quá <code>replica.lag.time.max.ms</code> (30 s), hoặc broker của nó bị controller fence vì mất heartbeat (9 s), thì bị đưa ra khỏi ISR.',
  trap: 'RF là số bản sao được cấu hình; ISR là số bản sao đang thật sự an toàn lúc này. Hai số này khác nhau đúng lúc sự cố.',
  src: 'Replication §2',
  draw: c => {
    let out = T(14, 34, 'RF 3: một leader, hai follower', {bold: true, size: 14});
    [['broker 1: leader', 'var(--ok)', 0], ['broker 2: follower', 'var(--ok)', 0], ['broker 3: tụt hậu', 'var(--acc)', 1]].forEach(([n, s, d], i) => { out += g(c.anim, box(14 + i * 230, 90, 200, 60, {stroke: s, sw: 3, dash: !!d}) + T(114 + i * 230, 125, n, {anchor: 'middle', size: 13}), i * 0.12); });
    return out + g(c.anim, chip(14, 190, 430, 'ISR = {1, 2}; broker 3 ra khỏi ISR', {fill: 'var(--panel)', stroke: 'var(--ok)'}), 0.45);
  }},
 {t: 'High watermark: consumer chỉ đọc phần đã chép đủ',
  p: 'Leader nhận batch, follower trong ISR kéo về; khi mọi bản trong ISR đã có, <b>high watermark</b> tiến lên và producer <code>acks=all</code> nhận ACK. Consumer chỉ đọc tới high watermark, nên không bao giờ thấy dữ liệu có thể biến mất khi đổi leader.',
  trap: 'Log end offset (cuối log của leader) và high watermark là hai mốc khác nhau; phần giữa đã nằm trên leader nhưng consumer chưa thấy.',
  src: 'Replication §3',
  draw: c => {
    let out = T(14, 34, 'Hai mốc trên log của leader', {bold: true, size: 14});
    for (let i = 0; i < 10; i++) out += g(c.anim, box(14 + i * 66, 90, 58, 44, {fill: i < 7 ? 'var(--panel)' : 'var(--accbg)', stroke: i < 7 ? 'var(--ok)' : 'var(--acc)'}) + T(43 + i * 66, 117, String(i), {anchor: 'middle', size: 13}), i * 0.04);
    out += g(c.anim, arrow(14 + 7 * 66, 190, 14 + 7 * 66, 140) + T(14 + 7 * 66, 210, 'high watermark (7)', {anchor: 'middle', size: 12}), 0.5);
    return out + g(c.anim, arrow(14 + 10 * 66 - 4, 250, 14 + 10 * 66 - 4, 140) + T(560, 270, 'log end offset (10)', {anchor: 'middle', size: 12}), 0.6);
  }},
 {t: 'min.insync.replicas chỉ bảo vệ acks=all',
  p: 'Lab K16, RF 3 và <code>min.insync.replicas=2</code>, dừng hai broker để ISR còn mỗi leader. <code>acks=all</code>: ứng dụng nhận <code>TimeoutException</code> sau <code>delivery.timeout.ms</code>. <code>acks=1</code>: ghi vẫn được nhận, nhưng từ 3.7 high watermark không tiến khi ISR nhỏ hơn ngưỡng: <b>220 record trên đĩa, consumer chỉ thấy 200</b>, cho tới khi follower quay lại.',
  trap: 'Mặc định min.insync.replicas là 1: ISR co còn leader thì acks=all vẫn được ACK với một bản duy nhất.',
  src: 'Replication §5',
  draw: c => {
    let out = T(14, 34, 'Lab K16: RF 3, min ISR 2, ISR chỉ còn leader', {bold: true, size: 14});
    [['acks=all', 'TimeoutException, không ghi', 1], ['acks=1', 'nhận; 220 trên đĩa, consumer thấy 200', 0]].forEach(([a, b, ok], i) => { out += g(c.anim, T(14, 100 + i * 70, a, {size: 14, bold: true}) + chip(160, 82 + i * 70, 400, b, {fill: ok ? 'var(--panel)' : 'var(--accbg)', stroke: ok ? 'var(--ok)' : 'var(--acc)'}), i * 0.15); });
    return out;
  }},
 {t: 'Một follower đứng hình: ghi chờ, không lỗi',
  p: 'Lab K17 dùng <code>docker pause</code> làm đóng băng một follower trong lúc producer <code>acks=all</code> gửi đều. Mọi lệnh ghi chờ, độ trễ lớn nhất <b>8,45 s</b>, không lệnh nào lỗi; ISR bỏ follower đó sau 8,5 s vì controller fence broker không còn heartbeat (9 s), trước cả khi <code>replica.lag.time.max.ms</code> (30 s) tới.',
  trap: 'Với acks=all, một follower chậm làm chậm mọi lệnh ghi của partition cho tới khi nó bị loại khỏi ISR.',
  src: 'Replication §5.1',
  draw: c => {
    let out = T(14, 34, 'Lab K17: follower bị pause', {bold: true, size: 14});
    out += g(c.anim, box(14, 100, 8.45 * 70, 44, {fill: 'var(--accbg)', stroke: 'var(--acc)'}) + T(24, 128, 'ghi acks=all chờ tới 8,45 s', {size: 13}), 0.1);
    return out + g(c.anim, arrow(14 + 8.5 * 70, 190, 14 + 8.5 * 70, 150) + T(14 + 8.5 * 70, 210, 'ISR bỏ follower: 8,5 s', {anchor: 'middle', size: 12}), 0.35);
  }},
 {t: 'Leader chết: bầu nhanh, producer đứng lâu',
  p: 'Lab K18. Leader bị <code>docker kill</code>: leader mới có sau 9,7 s, nhưng producer đứng tới <b>30,3 s</b>, khớp với <code>request.timeout.ms</code> (30 s), không record nào lỗi. Leader được dừng sạch (<code>docker stop</code>): leader chuyển trong <b>0,07 s</b>, không lệnh ghi nào quá 0,2 s.',
  trap: 'Giải thích hợp lý nhất cho 30 s là request đã gửi tới broker chết phải chờ hết request.timeout.ms; lab chưa ghi log client nên điều này chưa được xác nhận. Điều chắc chắn: rolling restart phải dừng sạch.',
  src: 'Replication §6 · Cluster operations §10.1',
  draw: c => {
    let out = T(14, 34, 'Lab K18: kill so với dừng sạch', {bold: true, size: 14});
    out += g(c.anim, T(14, 96, 'kill', {size: 13, bold: true}) + box(120, 78, 9.7 * 15, 30, {fill: 'var(--soft)'}) + box(120, 78, 30.3 * 15, 30, {fill: 'none', stroke: 'var(--acc)', sw: 2}) + T(130, 98, 'leader mới 9,7 s', {size: 12}) + T(130 + 30.3 * 15 + 8, 98, 'producer đứng 30,3 s', {size: 12}), 0.1);
    return out + g(c.anim, T(14, 166, 'dừng sạch', {size: 13, bold: true}) + box(120, 148, 6, 30, {fill: 'var(--panel)', stroke: 'var(--ok)'}) + T(136, 168, 'leader chuyển 0,07 s', {size: 12}), 0.35);
  }},
 {t: 'Unclean election: đổi dữ liệu đã ACK lấy khả năng phục vụ',
  p: 'Khi không còn bản nào trong ISR (hay trong ELR, Kafka 4.x), partition không có leader. Bật <code>unclean.leader.election.enable</code> cho phép bầu một bản tụt hậu. Lab K19: mất <b>50 record đã được acks=all xác nhận</b>, và record mới dùng lại đúng các offset đó (100–109). Bật cấu hình cũng không bầu ngay: KRaft quét mỗi 5 phút, muốn ngay phải chạy <code>kafka-leader-election --election-type unclean</code>.',
  trap: 'Offset bị dùng lại làm consumer đã đọc tới đó lệch vị trí. Chỉ bật unclean cho dữ liệu chấp nhận mất.',
  src: 'Replication §7, §6.1',
  draw: c => {
    let out = T(14, 34, 'Lab K19: bầu bản tụt hậu làm leader', {bold: true, size: 14});
    for (let i = 0; i < 8; i++) out += g(c.anim, box(14 + i * 80, 80, 72, 40, {fill: i < 5 ? 'var(--panel)' : 'var(--accbg)', stroke: i < 5 ? 'var(--ok)' : 'var(--acc)', dash: i >= 5}) + T(50 + i * 80, 105, i < 5 ? 'giữ' : 'mất', {anchor: 'middle', size: 12}), i * 0.05);
    return out + g(c.anim, T(14, 170, 'leader cũ có thêm 50 record đã ACK → mất khi bầu bản tụt hậu', {size: 13}) + T(14, 200, 'record mới ghi đè lên chính các offset đó (100–109)', {size: 13, fill: 'var(--acc)'}), 0.5);
  }},
 {t: 'Đặt replica theo vùng lỗi',
  p: 'Với <code>broker.rack</code>, Kafka rải bản sao của mỗi partition sang các rack (vùng) khác nhau. Lab K23 với ba broker ở az1, az1, az2: broker duy nhất ở az2 nằm trong <b>6/6</b> partition, và một broker ở az1 không dẫn partition nào. Vùng lệch làm tải lệch.',
  trap: 'Mất vùng có hai trong ba bản sao thì ISR co về 1; với min.insync.replicas=2, ghi acks=all bị từ chối thay vì mất dữ liệu.',
  src: 'Cluster operations §9',
  draw: c => {
    let out = T(14, 34, 'Lab K23: rack az1, az1, az2', {bold: true, size: 14});
    [['b1 (az1)', 'không dẫn partition nào'], ['b2 (az1)', 'một phần partition'], ['b3 (az2)', 'có mặt trong 6/6 partition']].forEach(([a, b], i) => { out += g(c.anim, box(14 + i * 230, 90, 210, 70, i === 2 ? {stroke: 'var(--acc)', sw: 3} : {}) + T(119 + i * 230, 118, a, {anchor: 'middle', size: 13, bold: true}) + T(119 + i * 230, 142, b, {anchor: 'middle', size: 12}), i * 0.12); });
    return out;
  }},
];

/* Write outcome (Replication §5): RF, min.insync.replicas, in-sync replicas alive, acks.
   Effective min ISR = min(min.insync.replicas, RF); strict min ISR from 3.7 hides acks=1 data below it. K16 measured RF 3, min 2, ISR 1. */
let st = {rf: 3, min: 2, isr: 1, acks: 'all'};
function upd(root){
  ['rf', 'min', 'isr'].forEach(k => { root.querySelector('#c5' + k).value = st[k]; root.querySelector('#c5' + k + 'v').textContent = st[k]; });
  root.querySelector('#c5acks').value = st.acks;
  const isr = Math.min(st.isr, st.rf), eff = Math.min(st.min, st.rf);
  let cls, head, body;
  if (isr === 0){ cls = 'no'; head = 'Không có leader'; body = 'Không bản nào trong ISR: partition không nhận ghi cho tới khi một bản quay lại (hoặc ELR, hoặc unclean election).'; }
  else if (st.acks === 'all'){
    if (isr >= eff){ cls = isr >= 2 ? 'yes' : 'mid'; head = 'Ghi được ACK, có ' + isr + ' bản'; body = isr >= 2 ? 'Mất một broker không mất dữ liệu đã ACK.' : 'Chỉ một bản giữ dữ liệu đã ACK: leader chết lúc này là mất.'; }
    else { cls = 'no'; head = 'Ghi bị từ chối (TimeoutException sau delivery.timeout.ms)'; body = 'ISR ' + isr + ' nhỏ hơn min.insync.replicas hiệu lực ' + eff + ': đổi khả năng ghi lấy độ bền.'; }
  } else {
    cls = 'mid'; head = 'Ghi được ACK khi leader nhận';
    body = (isr >= eff ? 'Consumer thấy ngay.' : 'Từ 3.7, high watermark không tiến khi ISR < ' + eff + ': dữ liệu nằm trên leader nhưng consumer chưa thấy.') + ' Leader chết trước khi follower chép kịp là mất dữ liệu đã ACK.';
  }
  const lab = st.rf === 3 && st.min === 2 && st.isr === 1;
  root.querySelector('#c5out').innerHTML = `<p class="status ${cls}">${head}</p><p>${body}</p>` +
    `<p class="muted small">Theo quy tắc ở Replication §5.${lab ? ' Đúng cấu hình lab K16: acks=all lỗi, acks=1 nhận nhưng consumer thấy 200/220.' : ' Lab K16 đo RF 3, min.insync.replicas 2, ISR 1.'}</p>`;
}

CH.push({
  id: 'replication', short: 'Replication', vb: '0 0 720 300', title: 'Replication: ISR, mất leader, unclean election',
  hook: 'ISR, high watermark, min.insync.replicas, follower đứng hình, kill và dừng sạch, ELR, unclean election, rack',
  lede: 'Kafka giữ dữ liệu an toàn bằng cách chép mỗi partition sang vài broker. Chương này đo các ranh giới: khi nào ACK nghĩa là an toàn, ghi bị chặn hay bị ẩn khi bản sao biến mất, và cái giá của việc cứu dịch vụ bằng unclean election.',
  steps,
  need: [{src: 'Chương 2', t: 'acks và retry của producer'}, {src: 'Chương 4', t: 'ACK là page cache, không phải fsync'},
    {t: 'Controller là thành phần giữ metadata của cụm (broker nào sống, ai là leader). Mỗi broker gửi heartbeat (tín hiệu còn sống) cho controller vài giây một lần; mất heartbeat quá 9 giây thì controller fence broker đó: coi như đã chết, không giao việc cho nó nữa.'}],
  goals: ['Chọn RF, min.insync.replicas và acks cho mức độ bền cần có', 'Dự đoán producer gặp gì khi follower hoặc leader gặp sự cố', 'Biết unclean election mất gì và khi nào được dùng'],
  next: 'Kafka hiếm khi đứng một mình: dữ liệu đến từ database và đi sang hệ khác qua Kafka Connect. Chương sau đo Connect gửi trùng bao nhiêu khi worker chết, và vì sao CDC có thể làm đầy đĩa database.',
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: lệnh ghi này có an toàn không?</h2>
    <div class="grid3">
      <div><label for="c5rf">Replication factor: <b id="c5rfv"></b></label><input type="range" id="c5rf" min="1" max="5"></div>
      <div><label for="c5min">min.insync.replicas: <b id="c5minv"></b></label><input type="range" id="c5min" min="1" max="5"></div>
      <div><label for="c5isr">Bản trong ISR còn sống: <b id="c5isrv"></b></label><input type="range" id="c5isr" min="0" max="5"></div>
      <div><label for="c5acks">acks</label><select id="c5acks"><option value="all">all</option><option value="1">1</option></select></div>
    </div>
    <div class="card" id="c5out" style="margin-top:12px"></div>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Topic RF 3, min.insync.replicas mặc định, producer acks=all. Dữ liệu đã ACK có thể mất không?', 'Có: mặc định min ISR là 1, ISR co còn leader mà ghi vẫn được ACK; leader đó chết là mất. Đặt min.insync.replicas=2.', 'Bước 3'],
       ['Rolling restart cụm Kafka làm API treo khoảng 30 giây mỗi broker. Vì sao?', 'Broker bị kill thay vì dừng sạch (lab K18: producer đứng 30,3 s khi kill, leader chuyển 0,07 s khi dừng sạch). Cho broker đủ thời gian controlled shutdown.', 'Bước 5'],
       ['Partition offline lúc nửa đêm, có người bật unclean.leader.election.enable mà 3 phút sau vẫn offline. Vì sao, và cái giá là gì?', 'KRaft chỉ quét mỗi 5 phút; muốn ngay phải chạy kafka-leader-election --election-type unclean. Cái giá: mất dữ liệu đã ACK và offset bị dùng lại (lab K19: 50 record).', 'Bước 6']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c5) st = extra.c5;
    ['rf', 'min', 'isr'].forEach(k => root.querySelector('#c5' + k).addEventListener('input', e => { st[k] = +e.target.value; upd(root); save(); }));
    root.querySelector('#c5acks').addEventListener('change', e => { st.acks = e.target.value; upd(root); save(); });
    upd(root);
  },
  state: () => ({c5: st}),
});
}
