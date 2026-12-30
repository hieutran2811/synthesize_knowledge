/* Chapter 7: stream processing and schemas. Sources: kafka_streams §2, §3, §4.2, §5, §7.1, §7.2, §8.2, §9;
   schema_registry §4, §6, §6.2, §10; ksqldb §1, §4.1, §4.2; labs K28, K36, K37 (eco r2), K29, K31, K33, K34, K35 (eco r1), K30, K32 (eco r3). */
{
const {T, box, arrow, chip, g, fmt} = L;

const steps = [
 {t: 'KStream và KTable',
  p: 'Kafka Streams là một thư viện Java chạy trong ứng dụng của bạn, không phải một cụm riêng. <b>KStream</b> là luồng sự kiện: hai record cùng key là hai sự kiện. <b>KTable</b> là bảng: record sau ghi đè record trước cùng key. Code dựng một topology; mỗi partition của topic nguồn thành một task.',
  trap: 'Topic nguồn 6 partition thì có tối đa 6 task: chạy bản thứ 7 chỉ để dự phòng.',
  src: 'Kafka Streams §2, §3',
  draw: c => {
    let out = T(14, 34, 'Cùng ba record, hai cách hiểu', {bold: true, size: 14});
    [['kh1: 5', 0], ['kh2: 3', 1], ['kh1: 7', 2]].forEach(([s, i]) => { out += g(c.anim, box(14 + i * 110, 70, 96, 40) + T(62 + i * 110, 96, s, {anchor: 'middle', size: 13}), i * 0.08); });
    out += g(c.anim, T(380, 96, 'KStream: 3 sự kiện', {size: 13, bold: true}), 0.3);
    return out + g(c.anim, box(14, 160, 206, 70, {stroke: 'var(--ok)', sw: 3}) + T(117, 188, 'kh1 = 7', {anchor: 'middle', size: 13}) + T(117, 212, 'kh2 = 3', {anchor: 'middle', size: 13}) + T(380, 200, 'KTable: giá trị mới nhất mỗi key', {size: 13, bold: true}), 0.5);
  }},
 {t: 'Thêm một bước, state bắt đầu lại từ 0',
  p: 'Store và topic nội bộ không đặt tên thì mang tên tự sinh đánh số theo thứ tự bước. Lab K28: thêm một <code>filter</code> làm tên đổi từ <code>...0004</code> sang <code>...0005</code>; Streams coi đó là store mới rỗng, tổng đầu ra 1.000 thay vì 2.000. Cờ <code>ensure.explicit.internal.resource.naming</code> chặn tên tự sinh, nhưng chỉ khi builder được dựng với <code>TopologyConfig</code>; đặt riêng trong Properties thì không có tác dụng.',
  trap: 'Đặt tên cho mọi store và thao tác có state (Materialized.as, Grouped.as, Named.as) trước khi lên production.',
  src: 'Kafka Streams §4.2',
  draw: c => {
    let out = T(14, 34, 'Lab K28: tên tự sinh dịch đi khi thêm filter', {bold: true, size: 14});
    out += g(c.anim, chip(14, 80, 300, 'bản cũ: ...STORE-0000000004', {fill: 'var(--panel)', stroke: 'var(--ok)'}), 0.1);
    out += g(c.anim, chip(14, 130, 300, 'bản mới: ...STORE-0000000005', {}), 0.3);
    return out + g(c.anim, T(340, 150, '→ store mới rỗng, đếm lại từ 0', {size: 13, bold: true, fill: 'var(--acc)'}), 0.45);
  }},
 {t: 'State store khôi phục từ changelog',
  p: 'Mỗi task giữ state trong store cục bộ (RocksDB), và mọi thay đổi được ghi vào một topic changelog. Lab K31: còn file checkpoint thì khôi phục 0 record; xóa state thì đọc lại 200.000 record chỉ trong khoảng 0,3 s. Vậy phần lớn 42–44 s trước khi về RUNNING nằm ngoài việc khôi phục; tài liệu giải thích đó là thời gian chờ rebalance, nhưng lab không đo riêng phần này.',
  trap: 'Đặt state.dir trên ổ bền: mặc định nằm trong /tmp.',
  src: 'Kafka Streams §5',
  draw: c => {
    let out = T(14, 34, 'Lab K31: khôi phục state', {bold: true, size: 14});
    [['Còn checkpoint', '0 record đọc lại'], ['Xóa state', '200.000 record, ~0,3 s'], ['Tới RUNNING', '42–44 s (khôi phục chỉ ~0,3 s)']].forEach(([a, b], i) => { out += g(c.anim, T(14, 96 + i * 60, a, {size: 13, bold: true}) + chip(220, 78 + i * 60, 340, b, {fill: 'var(--panel)', stroke: 'var(--ok)'}), i * 0.12); });
    return out;
  }},
 {t: 'At-least-once: state đúng, đầu ra trùng',
  p: 'Mặc định Kafka Streams là at-least-once, commit mỗi 30 s. Lab K29, ứng dụng sập ở record 12.000 trên 20.000: topic đầu ra có <b>11.820</b> bản trùng với commit 30 s, <b>394</b> với commit 2 s, <b>0</b> với <code>exactly_once_v2</code>. Bộ đếm trong state store đúng 20.000 ở cả ba.',
  trap: 'Tra cứu state ra đúng không có nghĩa là topic đầu ra đúng. Phía sau phải ghi đè theo khóa, hoặc dùng exactly_once_v2.',
  src: 'Kafka Streams §9',
  draw: c => {
    const rows = [['at-least-once, commit 30 s', 11820], ['at-least-once, commit 2 s', 394], ['exactly_once_v2', 0]];
    let out = T(14, 34, 'Lab K29: bản trùng ở topic đầu ra sau khi sập', {bold: true, size: 14});
    rows.forEach(([n, v], i) => { out += g(c.anim, T(14, 100 + i * 64, n, {size: 13, bold: true}) + box(270, 82 + i * 64, Math.max(4, v / 11820 * 330), 28, {fill: v ? 'var(--accbg)' : 'var(--panel)', stroke: v ? 'var(--acc)' : 'var(--ok)'}) + T(278 + Math.max(4, v / 11820 * 330), 101 + i * 64, fmt(v), {size: 13}), i * 0.12); });
    return out;
  }},
 {t: 'Stream time chỉ tiến khi có record mới',
  p: 'Cửa sổ xếp record theo event time; một cửa sổ đóng khi <b>stream time</b> (timestamp lớn nhất đã thấy) vượt cuối cửa sổ cộng grace. Stream time không tự tiến theo đồng hồ. Lab K30 với <code>suppress</code>: chờ 12 giây đồng hồ thật không có record mới, chỉ 1 kết quả được phát; cửa sổ tiếp theo chỉ ra khi có record đẩy stream time lên.',
  trap: 'Cửa sổ cuối cùng của một luồng thưa có thể không bao giờ được phát nếu không còn record nào tới sau nó.',
  src: 'Kafka Streams §7.1, §7.2',
  draw: c => {
    const seq = [1, 2, 3, 12, 4, 16, 5];
    let out = T(14, 34, 'Lab K30: thứ tự gửi (giây event time)', {bold: true, size: 14});
    seq.forEach((v, i) => { out += g(c.anim, box(14 + i * 86, 80, 76, 44, {fill: v === 4 || v === 5 ? 'var(--accbg)' : 'var(--panel)'}) + T(52 + i * 86, 108, String(v), {anchor: 'middle', size: 14, bold: true}), i * 0.06); });
    return out + g(c.anim, T(14, 170, 'record 4 và 5 đến trễ: stream time lúc đó đã là 12 và 16', {size: 13}), 0.5);
  }},
 {t: 'Join cần cùng số partition, và Streams không phải lúc nào cũng kiểm',
  p: 'Join stream với table dựa trên việc cùng key nằm ở cùng partition số. Lab K32: stream 2 partition join bảng 3 partition vẫn chạy bình thường, chỉ khớp <b>6/20</b> đơn; cùng 2 partition thì khớp 20/20. Kafka Streams 4.4 chỉ kiểm điều kiện này khi topology có topic repartition; ksqlDB thì từ chối join như vậy (lab K37: HTTP 400).',
  trap: 'Tạo lại một topic với số partition khác là cách âm thầm làm hỏng join.',
  src: 'Kafka Streams §8.2',
  draw: c => {
    let out = T(14, 34, 'Lab K32: đơn hàng join khách hàng', {bold: true, size: 14});
    [['2 partition × 2 partition', '20/20 khớp', 1], ['2 partition × 3 partition', '6/20 khớp, không báo lỗi', 0]].forEach(([a, b, ok], i) => { out += g(c.anim, T(14, 100 + i * 70, a, {size: 13, bold: true}) + chip(300, 82 + i * 70, 300, b, {fill: ok ? 'var(--panel)' : 'var(--accbg)', stroke: ok ? 'var(--ok)' : 'var(--acc)'}), i * 0.15); });
    return out;
  }},
 {t: 'Schema Registry: 5 byte đầu mỗi record, và luật tiến hóa',
  p: 'Record Avro qua Schema Registry bắt đầu bằng 1 byte magic và 4 byte schema ID (lab K33: một record nhỏ chỉ 14 byte). Chế độ mặc định <code>BACKWARD</code> chỉ so với bản ngay trước: lab K34, bản 3 qua <code>BACKWARD</code> nhưng bị <code>BACKWARD_TRANSITIVE</code> từ chối (409). Lab K35: xóa cứng một schema còn dữ liệu dùng làm consumer dừng ngay (<code>Schema 5 not found</code>).',
  trap: 'Thêm trường phải có giá trị mặc định; dữ liệu giữ lâu thì dùng chế độ _TRANSITIVE.',
  src: 'Schema Registry §4, §6, §10',
  draw: c => {
    let out = T(14, 34, 'Wire format của một record', {bold: true, size: 14});
    out += g(c.anim, box(14, 80, 60, 50, {stroke: 'var(--acc)', sw: 3}) + T(44, 110, '00', {anchor: 'middle', size: 13}), 0.05);
    out += g(c.anim, box(78, 80, 180, 50, {stroke: 'var(--acc)', sw: 3}) + T(168, 110, 'schema ID (4 byte)', {anchor: 'middle', size: 12}), 0.15);
    out += g(c.anim, box(262, 80, 300, 50) + T(412, 110, 'dữ liệu Avro', {anchor: 'middle', size: 13}), 0.25);
    return out + g(c.anim, T(14, 180, 'Lab K33: một record nhỏ chỉ 14 byte; consumer không có registry thì không đọc được', {size: 13}), 0.4);
  }},
 {t: 'ksqlDB: Kafka Streams viết bằng SQL',
  p: 'ksqlDB biến câu SQL thành một ứng dụng Kafka Streams chạy trên server của nó. Query mới mặc định bắt đầu từ <b>bây giờ</b>: lab K36, push query thấy 0 dòng dữ liệu cũ, 5 dòng khi đặt <code>earliest</code>. Sau khi restart server, query đã RUNNING nhưng pull query lỗi "not available yet" khoảng 30 s (lab K37). Confluent hiện khuyến nghị Flink cho workload xử lý luồng mới; ksqlDB còn được hỗ trợ cho ứng dụng hiện có.',
  trap: 'Không khai GRACE PERIOD thì ksqlDB dùng grace 24 giờ: kết quả EMIT FINAL ra sau một ngày.',
  src: 'ksqlDB §1, §4.1, §4.2',
  draw: c => {
    let out = T(14, 34, 'Lab K36: push query trên dữ liệu đã có', {bold: true, size: 14});
    [['Mặc định (latest)', '0 dòng'], ['auto.offset.reset = earliest', '5 dòng']].forEach(([a, b], i) => { out += g(c.anim, T(14, 100 + i * 70, a, {size: 13, bold: true}) + chip(330, 82 + i * 70, 160, b, {fill: i ? 'var(--panel)' : 'var(--accbg)', stroke: i ? 'var(--ok)' : 'var(--acc)'}), i * 0.15); });
    return out;
  }},
];

/* Late records and grace (Kafka Streams §7.1): the K30 sequence for key a, tumbling 10 s windows.
   A record is dropped when its window end + grace <= stream time before it. K30 measured grace 0 (2 dropped) and 5 s (1 dropped). */
const SEQ = [1, 2, 3, 12, 4, 16, 5, 40];
let st = {grace: 5};
function upd(root){
  root.querySelector('#c7grace').value = st.grace; root.querySelector('#c7gracev').textContent = st.grace;
  let stream = -Infinity, dropped = [], w0 = 0, rows = '';
  SEQ.forEach(t => {
    const end = Math.floor(t / 10) * 10 + 10;
    const late = end + st.grace <= stream;
    if (late) dropped.push(t); else if (t < 10) w0++;
    stream = Math.max(stream, t);
    rows += `<span class="chip" style="display:inline-block;margin:2px;padding:2px 8px;border-radius:10px;border:1px solid ${late ? 'var(--acc)' : 'var(--ok)'}">${t}${late ? ' bỏ' : ''}</span>`;
  });
  const lab = st.grace === 0 || st.grace === 5;
  root.querySelector('#c7out').innerHTML = `<p class="status">${dropped.length} record bị bỏ · cửa sổ [0,10) đếm ${w0}</p><p>${rows}</p>` +
    `<p class="muted small">Theo quy tắc đóng cửa sổ ở Kafka Streams §7.1, cửa sổ 10 giây, đúng chuỗi gửi của lab K30.${lab ? ' Lab K30 đo đúng giá trị grace này.' : ' Lab K30 đo grace 0 (bỏ 2) và 5 s (bỏ 1, cửa sổ [0,10) = 4).'}</p>`;
}

CH.push({
  id: 'streams', short: 'Streams', vb: '0 0 720 300', title: 'Xử lý luồng: Kafka Streams, Schema Registry, ksqlDB',
  hook: 'KStream, KTable, tên tự sinh, changelog, at-least-once, exactly_once_v2, stream time, grace, suppress, co-partitioning, wire format, BACKWARD, ksqlDB',
  lede: 'Xử lý luồng có state là chỗ các bất ngờ khó thấy nhất: state mất vì đổi tên, kết quả trùng dù state đúng, cửa sổ không bao giờ đóng, join âm thầm thiếu. Chương này đo từng cái, cùng với hợp đồng dữ liệu qua Schema Registry và vị trí hiện nay của ksqlDB.',
  steps,
  need: [{src: 'Chương 3', t: 'consumer group, commit, read_committed'}, {src: 'Chương 4', t: 'topic compact'}, {src: 'Chương 1', t: 'key quyết định partition'}],
  goals: ['Giữ state khi đổi code bằng cách đặt tên tường minh', 'Chọn at-least-once hay exactly-once theo phía sau', 'Dự đoán khi nào cửa sổ đóng và join có khớp không'],
  next: 'Chương cuối ghép mọi thứ lại cho production: quyền truy cập, cấu hình nào đang thắng, record lớn, key nóng, và cách thiết kế hệ thống chịu được việc mỗi sự kiện đến nhiều lần.',
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: grace bao nhiêu thì record trễ được nhận?</h2>
    <div class="grid3">
      <div><label for="c7grace">grace (giây): <b id="c7gracev"></b></label><input type="range" id="c7grace" min="0" max="30"></div>
    </div>
    <div class="card" id="c7out" style="margin-top:12px"></div>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Sau một bản deploy thêm bước lọc, bộ đếm theo ngày về 0. Vì sao, và chặn thế nào?', 'Tên tự sinh của store dịch đi nên Streams dùng store mới rỗng (lab K28). Đặt tên tường minh và bật ensure.explicit.internal.resource.naming qua TopologyConfig.', 'Bước 2'],
       ['Pod Streams bị OOM kill; topic đầu ra có hàng nghìn dòng trùng nhưng tra state vẫn đúng. Có mâu thuẫn không?', 'Không: at-least-once ghi lại đầu ra từ lần commit cuối, còn state khôi phục từ changelog (lab K29: 11.820 bản trùng, store đúng 20.000).', 'Bước 4'],
       ['Cửa sổ cuối ngày không xuất kết quả cho tới sáng. Vì sao?', 'Stream time chỉ tiến khi có record mới; ban đêm không có record nên cửa sổ không đóng (lab K30).', 'Bước 5']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c7) st = extra.c7;
    root.querySelector('#c7grace').addEventListener('input', e => { st.grace = +e.target.value; upd(root); save(); });
    upd(root);
  },
  state: () => ({c7: st}),
});
}
