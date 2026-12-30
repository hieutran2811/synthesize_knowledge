/* Chapter 8: operations and design. Sources: production §3.2, §4, §5.2, §6.3; event_driven_architecture §4.1, §6, §6.1, §7.1;
   reasoning cases; labs K38-K41 (ops r1), K7, K25, K29. */
{
const {T, box, arrow, chip, g, fmt} = L;

const steps = [
 {t: 'Bật phân quyền thì mặc định là từ chối',
  p: 'Lab K38 với SASL/SCRAM và <code>StandardAuthorizer</code>: sai mật khẩu thì <code>SaslAuthenticationException</code>; đăng nhập đúng nhưng chưa có ACL thì <code>TopicAuthorizationException</code>. Producer thường và idempotent chỉ cần <code>Write</code> trên topic; producer transactional cần thêm <code>Write</code> trên <code>transactional.id</code>; consumer trong group cần <code>Read</code> trên topic <b>và</b> trên group.',
  trap: 'ACL có tiền tố (prefixed) chỉ phủ đúng tiền tố đó: logs- phủ logs-app và logs-db, không phủ orders.',
  src: 'Production §6.3',
  draw: c => {
    let out = T(14, 34, 'Lab K38: quyền tối thiểu theo vai', {bold: true, size: 14});
    [['Producer, idempotent', 'Write trên topic'], ['Producer transactional', '+ Write trên transactional.id'], ['Consumer trong group', 'Read trên topic + Read trên group']].forEach(([a, b], i) => { out += g(c.anim, T(14, 96 + i * 60, a, {size: 13, bold: true}) + chip(260, 78 + i * 60, 400, b, {fill: 'var(--panel)', stroke: 'var(--ok)'}), i * 0.12); });
    return out;
  }},
 {t: 'Cấu hình nào đang thắng',
  p: 'Broker lấy giá trị theo thứ tự: động cho riêng broker, rồi động mặc định cả cụm, rồi file <code>server.properties</code>, rồi mặc định của Kafka. Lab K39 với <code>log.cleaner.threads</code> (file đặt 4): đặt mặc định cả cụm 2 thì thành 2; đặt riêng broker 3 thì thành 3; xóa giá trị riêng thì về 2, không về 4.',
  trap: 'Sửa server.properties rồi restart mà không đổi gì: còn một giá trị động cũ đang thắng. Luôn xem nguồn của giá trị bằng kafka-configs --describe --all.',
  src: 'Production §4',
  draw: c => {
    const rows = [['Ban đầu (file tĩnh)', '4'], ['Đặt mặc định cả cụm', '2'], ['Đặt riêng broker', '3'], ['Xóa giá trị riêng', '2']];
    let out = T(14, 34, 'Lab K39: log.cleaner.threads', {bold: true, size: 14});
    rows.forEach(([a, b], i) => { out += g(c.anim, T(14, 90 + i * 52, a, {size: 13, bold: true}) + chip(300, 72 + i * 52, 80, b, {fill: 'var(--panel)', stroke: 'var(--ok)'}), i * 0.1); });
    return out;
  }},
 {t: 'Record lớn phải qua bốn cửa',
  p: 'Một record đi qua producer, broker (topic), follower và consumer. Lab K40 với record 1,5 MB: bị chính producer từ chối (<code>max.request.size</code> 1 MB); nâng giới hạn producer thì bị broker từ chối (<code>max.message.bytes</code> của topic, mặc định lấy theo <code>message.max.bytes</code> của broker); nâng giới hạn topic lên 5 MiB thì ghi được. Giới hạn fetch của consumer (<code>max.partition.fetch.bytes</code>) và của follower (<code>replica.fetch.max.bytes</code>) chỉ là giới hạn mềm: consumer đặt 1 KiB vẫn nhận được record 1,5 MB.',
  trap: 'Record lớn làm nặng replication và page cache; thường nên lưu payload ở object storage và chỉ gửi tham chiếu (claim check).',
  src: 'Production §3.2 · EDA §9',
  draw: c => {
    const st = ['producer: max.request.size', 'topic/broker: max.message.bytes', 'follower: giới hạn mềm', 'consumer: giới hạn mềm'];
    let out = T(14, 34, 'Lab K40: record 1,5 MB', {bold: true, size: 14});
    st.forEach((s, i) => { out += g(c.anim, box(14 + i * 176, 100, 160, 64, i < 3 ? {} : {stroke: 'var(--ok)', sw: 3}) + T(94 + i * 176, 128, s.split(':')[0], {anchor: 'middle', size: 13, bold: true}) + T(94 + i * 176, 148, s.split(':')[1].trim(), {anchor: 'middle', size: 11}) + (i < 3 ? arrow(176 + i * 176, 132, 188 + i * 176, 132) : ''), i * 0.1); });
    return out;
  }},
 {t: 'Một key nóng biến cả nhóm thành một consumer',
  p: 'Lab K41: 120.000 record vào topic 12 partition, một nửa mang cùng key; nhóm 3 consumer. Partition nóng nhận <b>65.257</b> record (11 partition còn lại khoảng 5.000 mỗi cái). Consumer giữ partition đó xong lúc 19,0 s, hai consumer kia xong lúc 6,8 và 6,9 s: cả nhóm <b>19,5 s</b>, so với 14,4 s khi key đều.',
  trap: 'Thêm consumer hay thêm partition không chia nhỏ được một key. Chọn key theo đơn vị cần thứ tự (mã giao dịch), không theo thực thể lớn (mã cửa hàng).',
  src: 'EDA §4.1 · Production §5.2',
  draw: c => {
    let out = T(14, 34, 'Lab K41: record theo partition (12 partition)', {bold: true, size: 14});
    for (let i = 0; i < 12; i++){ const v = i === 6 ? 65257 : 5000; out += g(c.anim, box(14 + i * 56, 260 - v / 65257 * 200, 46, v / 65257 * 200, {fill: i === 6 ? 'var(--accbg)' : 'var(--panel)', stroke: i === 6 ? 'var(--acc)' : 'var(--ok)'}), i * 0.04); }
    return out + g(c.anim, T(14 + 6 * 56 + 23, 52, '65.257', {anchor: 'middle', size: 12, bold: true}), 0.6);
  }},
 {t: 'Mỗi mắt xích đều có thể gửi trùng',
  p: 'Exactly-once của Kafka chỉ bao phủ đọc–xử lý–ghi trong Kafka. Trong một hệ thống thật, mỗi mắt xích đều đã đo được bản trùng: Connect source khi worker chết (lab K25: 3.491.845), Kafka Streams at-least-once khi sập (lab K29: 11.820), consumer chết giữa xử lý và commit (lab K7: 100).',
  trap: '"Exactly-once toàn hệ thống" không có sẵn: phía nhận phải chịu được trùng.',
  src: 'EDA §6',
  draw: c => {
    const rows = [['Connect source', '3.491.845 (K25)'], ['Streams at-least-once', '11.820 (K29)'], ['Consumer', '100 (K7)']];
    let out = T(14, 34, 'Bản trùng đã đo ở từng mắt xích', {bold: true, size: 14});
    rows.forEach(([a, b], i) => { out += g(c.anim, box(14 + i * 230, 90, 210, 70) + T(119 + i * 230, 118, a, {anchor: 'middle', size: 13, bold: true}) + T(119 + i * 230, 142, b, {anchor: 'middle', size: 12, fill: 'var(--acc)'}) + (i < 2 ? arrow(226 + i * 230, 125, 242 + i * 230, 125) : ''), i * 0.12); });
    return out;
  }},
 {t: 'Outbox và consumer idempotent',
  p: 'Ghi database rồi gửi Kafka như hai việc riêng (dual write) thì một bên có thể thành công, bên kia thất bại. <b>Outbox</b>: ghi sự kiện vào bảng outbox trong cùng transaction với dữ liệu, rồi Debezium (hoặc một poller) chuyển sang Kafka; vẫn có thể gửi trùng. <b>Consumer idempotent</b>: ghi <code>event_id</code> vào bảng đã xử lý trong cùng transaction với thay đổi nghiệp vụ; trùng khóa thì bỏ qua.',
  trap: 'Khóa chống trùng là ID sự kiện do người gửi đặt, không phải offset: bản gửi lại có offset mới.',
  src: 'EDA §7.1, §6.1',
  draw: c => {
    let out = T(14, 34, 'Ghi rồi phát sự kiện, không mất, không trùng ở nghiệp vụ', {bold: true, size: 14});
    const st = ['transaction: dữ liệu + outbox', 'Debezium / poller', 'Kafka', 'consumer: kiểm event_id'];
    st.forEach((s, i) => { out += g(c.anim, box(14 + i * 176, 110, 160, 60, i === 0 || i === 3 ? {stroke: 'var(--ok)', sw: 3} : {}) + T(94 + i * 176, 145, s, {anchor: 'middle', size: 11}) + (i < 3 ? arrow(176 + i * 176, 140, 188 + i * 176, 140) : ''), i * 0.1); });
    return out;
  }},
 {t: 'Từ triệu chứng tới quyết định',
  p: 'Sự cố thật hiếm khi nằm trong một tầng. Bài tình huống suy luận có bốn ca trải qua nhiều chương: key nóng và tăng partition, mất đơn sau sự cố mất một vùng, CDC làm đầy đĩa database, và Kafka Streams đếm về 0 sau deploy. Với mỗi ca: dựng ít nhất ba giả thuyết, chọn phép đo cho kết quả khác nhau giữa chúng, rồi quyết định có điều kiện.',
  trap: 'Phép đo đầu tiên nên là phép rẻ nhất, hoặc phép chặn được rủi ro đang diễn ra; không phải phép đầu tiên nghĩ ra.',
  src: 'Reasoning cases A, B, C, D',
  draw: c => {
    let out = T(14, 34, 'Bốn tình huống trong bài suy luận', {bold: true, size: 14});
    [['A', 'key nóng, tăng partition'], ['B', 'mất đơn sau sự cố vùng'], ['C', 'CDC đầy đĩa, bản trùng'], ['D', 'Streams đếm về 0']].forEach(([k, s], i) => { const x = 14 + (i % 2) * 350, y = 70 + Math.floor(i / 2) * 100; out += g(c.anim, box(x, y, 330, 70) + T(x + 20, y + 42, k, {size: 22, bold: true, fill: 'var(--acc)'}) + T(x + 60, y + 42, s, {size: 13}), i * 0.1); });
    return out;
  }},
];

/* Hot key share (EDA §4.1): partitions assigned evenly to consumers; one key carries a share h, the rest spreads evenly.
   K41 measured 12 partitions, 3 consumers, h = 50 %: hottest partition 65,257 of 120,001. */
let st = {parts: 12, cons: 3, hot: 50};
function upd(root){
  ['parts', 'cons', 'hot'].forEach(k => { root.querySelector('#c8' + k).value = st[k]; root.querySelector('#c8' + k + 'v').textContent = st[k]; });
  const h = st.hot / 100, n = Math.min(st.cons, st.parts);
  const hotPart = h + (1 - h) / st.parts;
  const per = Math.ceil(st.parts / n);
  const hotCons = h + (1 - h) * per / st.parts;
  const even = 1 / n;
  const f = x => fmt(Math.round(x * 1000) / 10);
  root.querySelector('#c8out').innerHTML = `<p class="status">Partition nóng nhận ${f(hotPart)}% record · consumer giữ nó nhận ${f(hotCons)}%</p>` +
    `<p>Nếu key đều, mỗi consumer nhận khoảng ${f(even)}%. Consumer bận nhất phải làm gấp khoảng ${fmt(Math.round(hotCons / even * 10) / 10)} lần phần đều${st.cons > st.parts ? '; ' + (st.cons - st.parts) + ' consumer không có partition' : ''}.</p>` +
    `<p class="muted small">Phép chia tỉ lệ, không phải thời gian chạy. Lab K41 (12 partition, 3 consumer, key nóng 50%): partition nóng 65.257/120.001 record; cả nhóm 19,5 s so với 14,4 s khi key đều.</p>`;
}

CH.push({
  id: 'ops', short: 'Vận hành', vb: '0 0 720 300', title: 'Vận hành và thiết kế: quyền, cấu hình, key nóng, outbox',
  hook: 'ACL, SASL/SCRAM, cấu hình động, record lớn, claim check, key nóng, bản trùng, outbox, consumer idempotent, tình huống suy luận',
  lede: 'Chạy Kafka trên production là ghép các chương trước lại: ai được làm gì, cấu hình nào đang có hiệu lực, giới hạn kích thước ở đâu, và thiết kế phía ứng dụng thế nào để chịu được việc mỗi sự kiện có thể đến nhiều lần.',
  steps,
  need: [{src: 'Chương 3', t: 'commit offset và at-least-once'}, {src: 'Chương 6', t: 'Connect gửi trùng khi worker chết'}, {src: 'Chương 7', t: 'at-least-once của Kafka Streams'}],
  goals: ['Cấp quyền tối thiểu cho producer, consumer, producer transactional', 'Tìm ra giá trị cấu hình nào đang thắng và vì sao', 'Thiết kế đường "ghi rồi phát sự kiện" chịu được bản trùng'],
  next: 'Bạn đã đi hết tám chương. Thử vận dụng vào bốn tình huống: key nóng và tăng partition làm sai thứ tự, mất đơn sau sự cố mất một vùng, CDC làm đầy đĩa database, và Kafka Streams đếm về 0 sau deploy.',
  nextSrc: "Reasoning cases A · Reasoning cases B · Reasoning cases C · Reasoning cases D",
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: một key nóng dồn tải thế nào?</h2>
    <div class="grid3">
      <div><label for="c8parts">Số partition: <b id="c8partsv"></b></label><input type="range" id="c8parts" min="1" max="48"></div>
      <div><label for="c8cons">Số consumer: <b id="c8consv"></b></label><input type="range" id="c8cons" min="1" max="24"></div>
      <div><label for="c8hot">Phần của key nóng (%): <b id="c8hotv"></b></label><input type="range" id="c8hot" min="0" max="90"></div>
    </div>
    <div class="card" id="c8out" style="margin-top:12px"></div>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Consumer mới có quyền Read trên topic nhưng vẫn bị từ chối. Thiếu gì?', 'Quyền Read trên consumer group (lab K38).', 'Bước 1'],
       ['Đã sửa server.properties và restart broker, giá trị vẫn như cũ. Vì sao?', 'Một giá trị động (riêng broker hoặc mặc định cả cụm) đang thắng file tĩnh (lab K39). Xem nguồn bằng kafka-configs --describe --all và xóa giá trị động.', 'Bước 2'],
       ['Đã dùng outbox, nhưng thỉnh thoảng khách vẫn nhận hai email giống nhau. Sửa ở đâu?', 'Outbox giao ít nhất một lần, nên sửa ở consumer. Gửi email không nằm trong transaction database được: kiểm event_id trong bảng đã xử lý trước khi gửi và ghi nó ngay sau khi gửi, hoặc truyền event_id làm khóa chống trùng (idempotency key) cho dịch vụ email nếu dịch vụ hỗ trợ. Vẫn còn một khe nhỏ: gửi xong rồi sập trước khi ghi thì có thể gửi lại.', 'Bước 5–6']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c8) st = extra.c8;
    ['parts', 'cons', 'hot'].forEach(k => root.querySelector('#c8' + k).addEventListener('input', e => { st[k] = +e.target.value; upd(root); save(); }));
    upd(root);
  },
  state: () => ({c8: st}),
});
}
