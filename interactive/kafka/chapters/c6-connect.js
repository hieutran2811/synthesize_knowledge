/* Chapter 6: Kafka Connect and CDC. Sources: connect §2, §3, §4.1, §4.2, §4.3, §4.4, §6, §9.1, §9.2, §9.4;
   labs K24, K26 (eco r1), K25 (eco r2), K27 (eco r3). */
{
const {T, box, arrow, chip, g, fmt} = L;

const steps = [
 {t: 'Bốn vai: worker, connector, task, converter',
  p: '<b>Worker</b> là tiến trình JVM của Connect. <b>Connector</b> là cấu hình một luồng chép (source: hệ ngoài vào Kafka; sink: Kafka ra hệ ngoài). Connector chia việc thành <b>task</b> chạy trên các worker. <b>Converter</b> đổi dữ liệu thành byte (JSON, Avro). Lab K24: FileStreamSource với <code>tasks.max=4</code> vẫn chỉ tạo <b>1</b> task, vì một file không chia được.',
  trap: 'tasks.max chỉ là giới hạn trên; số task thật do connector quyết định.',
  src: 'Connect §2',
  draw: c => {
    let out = T(14, 34, 'Một connector, chạy trên cụm worker', {bold: true, size: 14});
    out += g(c.anim, box(14, 80, 180, 60) + T(104, 115, 'database / file', {anchor: 'middle', size: 13}), 0);
    out += g(c.anim, arrow(198, 110, 260, 110) + box(264, 70, 200, 80, {stroke: 'var(--ok)', sw: 3}) + T(364, 102, 'worker: task', {anchor: 'middle', size: 13, bold: true}) + T(364, 126, '+ converter', {anchor: 'middle', size: 12}), 0.15);
    return out + g(c.anim, arrow(468, 110, 530, 110) + box(534, 80, 160, 60) + T(614, 115, 'Kafka topic', {anchor: 'middle', size: 13}), 0.3);
  }},
 {t: 'Cụm Connect sống nhờ ba topic',
  p: 'Ở distributed mode, cấu hình, offset nguồn và trạng thái của mọi connector nằm trong ba topic compact (<code>configs</code> 1 partition, <code>offsets</code> 25, <code>status</code> 5). Replication factor mặc định của chúng là 3. Lab K24 trên cụm 1 broker: worker không tạo được topic nào, vẫn trả 200 cho <code>GET /connectors</code>, nhưng lệnh tạo connector <b>treo hơn 90 giây</b>.',
  trap: 'Môi trường dev một broker phải hạ RF của các topic nội bộ; trên production, đừng hạ.',
  src: 'Connect §3',
  draw: c => {
    let out = T(14, 34, 'Ba topic nội bộ của Connect', {bold: true, size: 14});
    [['configs', '1 partition'], ['offsets', '25 partition'], ['status', '5 partition']].forEach(([a, b], i) => { out += g(c.anim, box(14 + i * 230, 90, 210, 60) + T(119 + i * 230, 116, a, {anchor: 'middle', size: 13, bold: true}) + T(119 + i * 230, 138, b + ', compact', {anchor: 'middle', size: 12}), i * 0.1); });
    return out + g(c.anim, chip(14, 190, 470, 'RF mặc định 3: cụm 1 broker → tạo connector treo (lab K24)', {}), 0.45);
  }},
 {t: 'Worker chết giữa hai lần ghi offset thì gửi lại',
  p: 'Source connector chỉ ghi offset nguồn mỗi <code>offset.flush.interval.ms</code> (60 s). Worker chết giữa hai lần ghi thì task mới đọc lại từ offset cuối đã ghi. Lab K25, kill worker giữa chừng: cấu hình mặc định gửi lại <b>3.491.845</b> record; flush mỗi 1 s còn <b>456.183</b>; exactly-once source (KIP-618) <b>0</b> bản trùng với consumer <code>read_committed</code>.',
  trap: 'Exactly-once source ghi bằng transaction: consumer để mặc định read_uncommitted vẫn thấy 1.092 record bị abort.',
  src: 'Connect §4.1, §4.2, §4.3',
  draw: c => {
    const rows = [['Mặc định (flush 60 s)', 3491845], ['Flush mỗi 1 s', 456183], ['Exactly-once source', 0]];
    let out = T(14, 34, 'Lab K25: record gửi lại sau khi kill worker', {bold: true, size: 14});
    rows.forEach(([n, v], i) => { out += g(c.anim, T(14, 100 + i * 64, n, {size: 13, bold: true}) + box(250, 82 + i * 64, Math.max(4, v / 3491845 * 360), 28, {fill: v ? 'var(--accbg)' : 'var(--panel)', stroke: v ? 'var(--acc)' : 'var(--ok)'}) + T(258 + Math.max(4, v / 3491845 * 360), 101 + i * 64, fmt(v), {size: 13}), i * 0.12); });
    return out;
  }},
 {t: 'Offset gắn với tên connector',
  p: 'Offset nguồn được lưu theo khóa [tên connector, vị trí nguồn]. Xóa connector <b>không</b> xóa offset. Lab K24: tạo lại cùng tên thì đọc tiếp (1.000 record vẫn là 1.000); đặt tên mới thì đọc lại từ đầu (thành 2.000).',
  trap: 'Đổi tên connector khi deploy là cách vô tình chép lại toàn bộ dữ liệu.',
  src: 'Connect §4.4',
  draw: c => {
    let out = T(14, 34, 'Lab K24: xóa rồi tạo lại connector', {bold: true, size: 14});
    [['Cùng tên', '1.000 record (đọc tiếp)', 1], ['Tên mới', '2.000 record (đọc lại từ đầu)', 0]].forEach(([a, b, ok], i) => { out += g(c.anim, T(14, 100 + i * 70, a, {size: 14, bold: true}) + chip(160, 82 + i * 70, 340, b, {fill: ok ? 'var(--panel)' : 'var(--accbg)', stroke: ok ? 'var(--ok)' : 'var(--acc)'}), i * 0.15); });
    return out;
  }},
 {t: 'Record lỗi: dừng, bỏ qua, hay sang DLQ',
  p: 'Lab K26 với một dòng JSON hỏng: <code>errors.tolerance=none</code> (mặc định) làm task <b>FAILED</b> (connector vẫn ở trạng thái RUNNING); <code>all</code> bỏ qua record đó, không dấu vết. Dead letter queue (chỉ có cho sink) giữ record lỗi kèm header lý do; nhưng DLQ mặc định RF 3, nên trên cụm 1 broker task thất bại ngay khi khởi động.',
  trap: 'errors.tolerance=all mà không có DLQ là mất dữ liệu trong im lặng.',
  src: 'Connect §6',
  draw: c => {
    let out = T(14, 34, 'Lab K26: một record JSON hỏng', {bold: true, size: 14});
    [['tolerance = none', 'task FAILED (connector vẫn RUNNING)', 1], ['tolerance = all', 'bỏ qua, không dấu vết', 0], ['all + DLQ (RF 1)', 'record lỗi sang DLQ kèm header', 1]].forEach(([a, b, ok], i) => { out += g(c.anim, T(14, 96 + i * 60, a, {size: 13, bold: true}) + chip(240, 78 + i * 60, 340, b, {fill: ok ? 'var(--panel)' : 'var(--accbg)', stroke: ok ? 'var(--ok)' : 'var(--acc)'}), i * 0.12); });
    return out;
  }},
 {t: 'Debezium: snapshot, rồi đọc WAL',
  p: 'Debezium đọc toàn bộ bảng trước (event <code>op=r</code>; lab K27: 100 event), rồi đọc thay đổi từ WAL của Postgres. Với replica identity mặc định, event update có <code>before = null</code>, còn event delete có <code>before</code> chứa giá trị <b>rỗng giả</b> (<code>status: ""</code>, số tiền 0) cho cột NOT NULL. Cột <code>numeric</code> với JSON không schema thành chuỗi base64.',
  trap: 'Đừng đọc before của event delete như dữ liệu thật; cần dòng cũ thì đặt REPLICA IDENTITY FULL.',
  src: 'Connect §9.1, §9.2',
  draw: c => {
    let out = T(14, 34, 'Lab K27: event của Debezium (replica identity mặc định)', {bold: true, size: 14});
    [['INSERT', 'c', 'before: null'], ['UPDATE', 'u', 'before: null'], ['DELETE', 'd', 'before: {status: "", amount: 0}']].forEach(([a, o, b], i) => { out += g(c.anim, T(14, 96 + i * 60, a + ' → op=' + o, {size: 13, bold: true}) + chip(250, 78 + i * 60, 380, b, {fill: i === 2 ? 'var(--accbg)' : 'var(--panel)', stroke: i === 2 ? 'var(--acc)' : 'var(--ok)'}), i * 0.12); });
    return out;
  }},
 {t: 'Replication slot giữ WAL, kể cả sau khi connector đã đọc kịp',
  p: 'Postgres không xóa WAL nằm sau <code>restart_lsn</code> của slot. Lab K27: connector dừng, 300.000 insert, slot giữ <b>103 MB WAL</b>. Sau khi connector chạy lại và bắt kịp, vị trí xác nhận (<code>confirmed_flush_lsn</code>) đứng yên 100 giây và chỉ nhích sau khi bảng được theo dõi có thay đổi mới (tài liệu suy luận đó là vì Debezium cần một event để gửi kèm xác nhận). Kể cả khi đã nhích, <code>restart_lsn</code> vẫn đứng nguyên: <b>103,6 MB</b> vẫn bị giữ tới cuối lượt đo.',
  trap: "Connector chạy lại và lag bằng 0 không có nghĩa là đĩa đã được giải phóng: cảnh báo theo WAL sau restart_lsn, không theo lag của connector. Đặt thêm heartbeat.interval.ms và max_slot_wal_keep_size.",
  src: 'Connect §9.4',
  draw: c => {
    let out = T(14, 34, 'Lab K27: WAL bị giữ khi connector dừng', {bold: true, size: 14});
    for (let i = 0; i < 6; i++) out += g(c.anim, box(14 + i * 100, 140 - i * 16, 80, 40 + i * 16, {fill: 'var(--accbg)', stroke: 'var(--acc)'}), i * 0.08);
    return out + g(c.anim, T(14, 230, '300.000 insert → 103 MB WAL không xóa được', {size: 13, bold: true}), 0.6);
  }},
];

/* Records re-sent after a worker crash (Connect §4.2): rate x seconds since the last offset flush (at most the interval).
   K25 measured 3,491,845 (default 60 s), 456,183 (1 s) and 0 with exactly-once source. */
let st = {rate: 10000, flush: 60, since: 30, eos: false};
function upd(root){
  ['rate', 'flush', 'since'].forEach(k => { root.querySelector('#c6' + k).value = st[k]; root.querySelector('#c6' + k + 'v').textContent = fmt(st[k]); });
  root.querySelector('#c6since').max = st.flush;
  root.querySelector('#c6eos').checked = st.eos;
  const since = Math.min(st.since, st.flush);
  const dup = st.eos ? 0 : st.rate * since;
  root.querySelector('#c6out').innerHTML = `<p class="status">${st.eos ? '0 bản trùng với consumer read_committed' : 'khoảng ' + fmt(dup) + ' record gửi lại'}</p>` +
    `<p>${st.eos ? 'Record và offset nguồn ghi trong cùng transaction; consumer read_uncommitted vẫn thấy phần bị abort.' : 'Mọi record gửi sau lần ghi offset cuối được gửi lại; tối đa ' + fmt(st.rate * st.flush) + ' khi worker chết ngay trước lần ghi kế tiếp.'}</p>` +
    `<p class="muted small">Mô hình bỏ qua record đang nằm trong producer. Lab K25: 3.491.845 (flush 60 s), 456.183 (flush 1 s), 0 (exactly-once).</p>`;
}

CH.push({
  id: 'connect', short: 'Connect', vb: '0 0 720 300', title: 'Kafka Connect và CDC với Debezium',
  hook: 'worker, task, topic nội bộ, offset nguồn, gửi trùng, exactly-once source, DLQ, Debezium, replica identity, replication slot, WAL',
  lede: 'Kafka Connect chép dữ liệu vào và ra Kafka mà không phải tự viết producer, consumer. Đổi lại là những mặc định cần hiểu: offset ghi theo chu kỳ, lỗi dừng task, và với CDC, database phải giữ WAL cho tới khi connector đọc xong.',
  steps,
  need: [{src: 'Chương 2', t: 'transaction và read_committed'}, {src: 'Chương 3', t: 'commit offset, at-least-once'}, {t: 'Postgres ghi mọi thay đổi vào WAL (write-ahead log) trước khi ghi vào bảng; CDC đọc chính log đó.'}],
  goals: ['Ước lượng số bản trùng khi worker chết, và biết cách giảm', 'Chọn cách xử lý record lỗi', 'Giữ cho CDC không làm đầy đĩa database'],
  next: 'Dữ liệu đã vào Kafka thì xử lý tiếp bằng gì? Chương sau đi qua Kafka Streams (state, cửa sổ thời gian, exactly-once), Schema Registry và ksqlDB.',
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: worker chết thì bao nhiêu record bị gửi lại?</h2>
    <div class="grid3">
      <div><label for="c6rate">Record mỗi giây: <b id="c6ratev"></b></label><input type="range" id="c6rate" min="100" max="200000" step="100"></div>
      <div><label for="c6flush">offset.flush.interval (s): <b id="c6flushv"></b></label><input type="range" id="c6flush" min="1" max="120"></div>
      <div><label for="c6since">Giây kể từ lần ghi offset cuối: <b id="c6sincev"></b></label><input type="range" id="c6since" min="0" max="120"></div>
      <div><label><input type="checkbox" id="c6eos"> Exactly-once source</label></div>
    </div>
    <div class="card" id="c6out" style="margin-top:12px"></div>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Sau khi một worker Connect bị OOM kill, kho dữ liệu có hàng trăm nghìn dòng trùng. Vì sao, và sửa ở đâu trước?', 'Worker chết giữa hai lần ghi offset nên gửi lại (lab K25). Sửa trước ở sink: ghi upsert theo khóa chính; sau đó mới giảm offset.flush.interval.ms hoặc bật exactly-once source.', 'Bước 3'],
       ['Connector Debezium bị FAILED cả cuối tuần. Database chính bị gì?', 'Slot không hoạt động nên Postgres giữ toàn bộ WAL (lab K27: 103 MB sau 300.000 insert), có thể đầy đĩa.', 'Bước 7'],
       ['Đội deploy đổi tên connector cho gọn. Chuyện gì xảy ra?', 'Offset gắn với tên: connector tên mới đọc lại từ đầu (lab K24: 1.000 thành 2.000 record).', 'Bước 4']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c6) st = extra.c6;
    ['rate', 'flush', 'since'].forEach(k => root.querySelector('#c6' + k).addEventListener('input', e => { st[k] = +e.target.value; if (st.since > st.flush) st.since = st.flush; upd(root); save(); }));
    root.querySelector('#c6eos').addEventListener('change', e => { st.eos = e.target.checked; upd(root); save(); });
    upd(root);
  },
  state: () => ({c6: st}),
});
}
