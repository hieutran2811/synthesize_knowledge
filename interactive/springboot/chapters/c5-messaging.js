/* Chapter 5: messaging with Spring Kafka. Sources: springboot_messaging §1, §2, §3, §4.3, §5, §6, §7;
   lab B14 (r6; Kafka 4.4.0 embedded KRaft broker), lab J43 of the Java topic. */
{
const {T, box, arrow, chip, g, fmt} = L;

const steps = [
 {t: 'Ba kiểu "gửi tin", chỉ một kiểu là messaging thật',
  p: '<code>@EventListener</code> là lời gọi method được tổ chức lại: chạy ngay trên thread người phát, trong cùng JVM, mất khi ứng dụng sập. <code>@TransactionalEventListener</code> cũng vậy, chỉ đổi thời điểm sang sau commit. Chỉ khi gửi qua broker (Kafka, RabbitMQ), tin mới tới được service khác và còn sống khi ứng dụng sập.',
  trap: 'Listener @EventListener ném exception thì người phát nhận exception đó; nó không phải hàng đợi.',
  src: 'Messaging §1',
  draw: c => {
    const rows = [['@EventListener', 'cùng JVM, đồng bộ', 'mất khi sập'], ['@TransactionalEventListener', 'cùng JVM, sau commit', 'mất khi sập'], ['Kafka / RabbitMQ', 'service khác, bất đồng bộ', 'còn trên broker']];
    let out = T(14, 34, 'Ai nhận, và tin có sống sót không', {bold: true, size: 14});
    rows.forEach(([a, b, d], i) => { out += g(c.anim, T(14, 84 + i * 60, a, {size: 13, bold: true}) + T(270, 84 + i * 60, b, {size: 13}) + chip(520, 66 + i * 60, 140, d, {fill: i === 2 ? 'var(--panel)' : 'var(--accbg)', stroke: i === 2 ? 'var(--ok)' : 'var(--acc)'}), i * 0.12); });
    return out;
  }},
 {t: 'Spring Boot cấu hình sẵn gì cho Kafka',
  p: 'Lab B14 đọc lại cấu hình thật: listener commit offset theo <b>lô</b> (<code>AckMode.BATCH</code>), mỗi <code>@KafkaListener</code> một consumer, <code>auto.offset.reset</code> để Kafka quyết định (<code>latest</code>: group mới bỏ qua message có sẵn), error handler mặc định thử lại 10 lần rồi <b>bỏ qua</b> message (lab J43), và <code>max.block.ms</code> 60.000 ms.',
  trap: 'Ba mặc định cần quyết định có chủ ý: có đọc message cũ không, message lỗi đi đâu, và send() được phép chặn bao lâu.',
  src: 'Messaging §2',
  draw: c => {
    const rows = [['AckMode', 'BATCH'], ['concurrency', '1'], ['auto.offset.reset', 'không đặt → latest'], ['Error handler', '10 lần rồi bỏ qua'], ['max.block.ms', '60.000 ms']];
    let out = T(14, 34, 'Lab B14: cấu hình đọc từ bean thật', {bold: true, size: 14});
    rows.forEach(([a, b], i) => { out += g(c.anim, T(14, 76 + i * 44, a, {size: 13, bold: true}) + chip(260, 58 + i * 44, 220, b, {fill: i >= 2 ? 'var(--accbg)' : 'var(--panel)', stroke: i >= 2 ? 'var(--acc)' : 'var(--ok)'}), i * 0.08); });
    return out;
  }},
 {t: 'KafkaTemplate.send() thất bại theo ba đường',
  p: '<code>send()</code> trả về một future, nhưng lab B14 cho thấy ba kiểu thất bại: bản ghi 2 MB (quá <code>max.request.size</code>) làm <code>send()</code> <b>ném ngay</b> sau 3 ms; không có broker thì <code>send()</code> <b>chặn đúng 3002 ms</b> (<code>max.block.ms</code> 3000) rồi ném; topic giới hạn 1000 byte ở broker thì <code>send()</code> trả về sau 4 ms không ném gì, lỗi <b>chỉ có trong future</b>.',
  trap: 'Code chỉ đọc future bỏ sót lỗi ném ngay; code chỉ bắt exception bỏ sót lỗi phía broker. Và mặc định max.block.ms 60 giây có thể treo thread Tomcat của request web.',
  src: 'Messaging §3',
  draw: c => {
    const rows = [['2 MB > max.request.size', 'ném ngay, 3 ms'], ['Không có broker', 'chặn 3002 ms rồi ném'], ['Broker từ chối (max.message.bytes)', 'trả về 4 ms; lỗi trong future']];
    let out = T(14, 34, 'Lab B14: ba bản ghi hỏng', {bold: true, size: 14});
    rows.forEach(([a, b], i) => { out += g(c.anim, T(14, 86 + i * 60, a, {size: 13, bold: true}) + chip(360, 68 + i * 60, 300, b), i * 0.12); });
    return out;
  }},
 {t: 'Ghi database rồi gửi message trong một transaction',
  p: 'Method <code>@Transactional</code> lưu đơn hàng, gọi <code>kafka.send()</code>, rồi thanh toán bị từ chối và ném exception. Lab B14: bảng <code>orders</code> <b>0 dòng</b>, consumer <b>nhận 1 message</b>. Service khác được báo "đơn đã đặt" cho một đơn không tồn tại. <code>@Transactional</code> chỉ quản lý kết nối database; producer gửi bản ghi đi ngay.',
  trap: 'Gửi sau commit cũng không khỏi: sập đúng giữa commit và gửi thì có đơn hàng mà không ai được báo (suy luận từ thứ tự thao tác, lab chưa đo ca này).',
  src: 'Messaging §6',
  draw: c => {
    let out = T(14, 34, 'Lab B14: dual write', {bold: true, size: 14});
    out += g(c.anim, box(14, 70, 200, 60) + T(114, 105, 'orders.save()', {anchor: 'middle', size: 13}), 0) + g(c.anim, box(14, 150, 200, 60) + T(114, 185, 'kafka.send()', {anchor: 'middle', size: 13}), 0.1) + g(c.anim, box(14, 230, 200, 50, {stroke: 'var(--acc)', sw: 3}) + T(114, 260, 'exception: rollback', {anchor: 'middle', size: 13, bold: true}), 0.2);
    out += g(c.anim, arrow(220, 100, 400, 100) + chip(410, 86, 160, 'database: 0 dòng', {fill: 'var(--panel)', stroke: 'var(--ok)'}), 0.35);
    return out + g(c.anim, arrow(220, 180, 400, 180) + chip(410, 166, 200, 'consumer: 1 message', {}), 0.45);
  }},
 {t: 'Outbox: ghi sự kiện vào database trước',
  p: 'Ghi sự kiện vào bảng <code>outbox</code> trong cùng transaction với dữ liệu; một poller đọc dòng chưa gửi, gửi lên broker, chờ xác nhận, rồi đánh dấu đã gửi. Lab B14: transaction rollback thì 0 message; commit thì consumer nhận sau khoảng 150 ms (poller 200 ms); poller <b>lỗi ngay sau khi gửi</b>, trước khi đánh dấu, thì consumer nhận <b>2 bản</b>.',
  trap: 'Outbox bảo đảm ít nhất một lần, không phải đúng một lần. Nó luôn đi kèm consumer idempotent.',
  src: 'Messaging §7',
  draw: c => {
    let out = T(14, 34, 'Lab B14: outbox với poller 200 ms', {bold: true, size: 14});
    [['Transaction rollback', '0 message', 1], ['Transaction commit', '1 message, sau ~150 ms', 1], ['Poller lỗi sau khi gửi', '2 bản của cùng sự kiện', 0]].forEach(([a, b, ok], i) => { out += g(c.anim, T(14, 86 + i * 60, a, {size: 13, bold: true}) + chip(330, 68 + i * 60, 260, b, {fill: ok ? 'var(--panel)' : 'var(--accbg)', stroke: ok ? 'var(--ok)' : 'var(--acc)'}), i * 0.12); });
    return out;
  }},
 {t: 'Retry lặp lại việc đã commit; consumer idempotent chặn lại',
  p: 'Listener ghi một dòng sổ cái (commit ngay), rồi gọi dịch vụ phía sau, dịch vụ này lỗi hai lần đầu. Error handler thử lại tại chỗ. Lab B14: listener chạy 3 lần, sổ cái có <b>3 dòng</b> cho một message. Thêm bước chèn khóa message vào bảng <code>processed</code> (khóa chính) trong cùng transaction với dòng sổ cái: vẫn 3 lần chạy, <b>1 dòng</b>.',
  trap: 'Khóa chống trùng là ID sự kiện do người gửi đặt, không phải offset: bản gửi lại từ outbox có offset mới.',
  src: 'Messaging §4.3',
  draw: c => {
    let out = T(14, 34, 'Lab B14: một message, dịch vụ phía sau lỗi 2 lần', {bold: true, size: 14});
    [['Ghi thẳng', 3], ['Kiểm khóa trong bảng processed', 1]].forEach(([n, k], i) => {
      out += T(14, 90 + i * 90, n, {size: 13, bold: true});
      for (let j = 0; j < 3; j++) out += g(c.anim, box(320 + j * 70, 70 + i * 90, 60, 34, {fill: j < k ? (i ? 'var(--panel)' : 'var(--accbg)') : 'var(--soft)', dash: j >= k}) + T(350 + j * 70, 92 + i * 90, j < k ? 'dòng' : '—', {anchor: 'middle', size: 12}), j * 0.08);
      out += T(540, 92 + i * 90, k + ' dòng sổ cái', {size: 13, bold: true, fill: i ? 'var(--ok)' : 'var(--acc)'});
    });
    return out;
  }},
 {t: 'Thêm consumer không thêm thông lượng nếu thiếu partition',
  p: 'Trong một consumer group, mỗi partition chỉ giao cho một consumer. Lab B14, topic 3 partition: <code>concurrency=6</code> tạo 6 consumer, nhận <b>1, 1, 1, 0, 0, 0</b> partition; ba consumer thừa giữ thread và kết nối nhưng không làm gì. Tổng số consumer trên mọi instance không nên vượt số partition.',
  trap: 'Thứ tự chỉ được giữ trong một partition. Muốn mọi sự kiện của một đơn hàng đúng thứ tự, dùng mã đơn làm key.',
  src: 'Messaging §5',
  draw: c => {
    let out = T(14, 34, 'Lab B14: 3 partition, concurrency = 6', {bold: true, size: 14});
    for (let i = 0; i < 6; i++) out += g(c.anim, box(14 + i * 112, 80, 100, 70, i < 3 ? {stroke: 'var(--ok)', sw: 3} : {dash: true}) + T(64 + i * 112, 110, 'consumer ' + (i + 1), {anchor: 'middle', size: 12}) + T(64 + i * 112, 132, i < 3 ? 'partition ' + i : 'ngồi không', {anchor: 'middle', size: 12, fill: i < 3 ? 'var(--ok)' : 'var(--mute)'}), i * 0.08);
    return out;
  }},
];

/* Consumers in one group (Messaging §5): working = min(partitions, instances x concurrency). B14 measured 1 instance, 3 partitions. */
let st = {parts: 3, inst: 1, conc: 6};
function upd(root){
  ['parts', 'inst', 'conc'].forEach(k => { root.querySelector('#c5' + k).value = st[k]; root.querySelector('#c5' + k + 'v').textContent = st[k]; });
  const total = st.inst * st.conc, working = Math.min(st.parts, total), idle = total - working;
  const lab = st.inst === 1 && st.parts === 3 && (st.conc === 6 || st.conc === 3);
  root.querySelector('#c5out').innerHTML = `<p class="status ${idle ? 'mid' : 'yes'}">${working} consumer làm việc · ${idle} ngồi không</p>` +
    `<p>${total < st.parts ? 'Một số consumer nhận nhiều hơn một partition; thêm instance hoặc concurrency sẽ tăng song song.' : idle ? 'Thêm consumer nữa không tăng thông lượng; muốn tăng phải tăng số partition.' : 'Vừa khớp: mỗi consumer một partition.'}</p>` +
    `<p class="muted small">${lab ? 'Đúng cấu hình lab B14 (r6).' : 'Theo quy tắc một partition một consumer trong group; lab B14 đo 1 instance, 3 partition, concurrency 6 và 3.'}</p>`;
}

CH.push({
  id: 'messaging', short: 'Messaging', vb: '0 0 720 300', title: 'Messaging: Kafka, dual write, outbox và idempotency',
  hook: 'ack mode, max.block.ms, ba cách send() thất bại, dual write, outbox, retry, consumer idempotent, partition',
  lede: 'Gửi một message trông đơn giản, nhưng ghi database cùng gửi message là chỗ hệ thống phân tán hay sai nhất. Chương này dùng broker Kafka 4.4 chạy nhúng trong JVM của lab (cùng mã broker với Kafka thật, khởi động bởi spring-kafka-test) để đo từng kiểu sai và cách sửa.',
  steps,
  need: [{src: 'Chương 4', t: 'transaction gắn vào kết nối database, và sự kiện sau commit'},
    {t: 'Kafka cơ bản: một topic chia thành nhiều partition (log chỉ ghi nối thêm); mỗi bản ghi có số thứ tự gọi là offset; các consumer cùng một consumer group chia nhau các partition, và commit offset để nhớ đã đọc tới đâu. Bài Messaging trong Java của bộ tài liệu chung giải thích kỹ phần này.'}],
  goals: ['Bắt đủ ba đường thất bại của KafkaTemplate.send()', 'Giải thích vì sao send() trong @Transactional gửi đi sự kiện không có thật, và sửa bằng outbox', 'Thiết kế consumer chịu được message đến nhiều lần'],
  next: 'Poller của outbox là một job chạy định kỳ. Scheduler mặc định của Spring Boot, executor của @Async và Spring Batch đều có mặc định gây bất ngờ khi chạy nhiều instance hoặc khi tắt ứng dụng.',
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: bao nhiêu consumer thật sự làm việc?</h2>
    <div class="grid3">
      <div><label for="c5parts">Số partition: <b id="c5partsv"></b></label><input type="range" id="c5parts" min="1" max="24"></div>
      <div><label for="c5inst">Số instance: <b id="c5instv"></b></label><input type="range" id="c5inst" min="1" max="10"></div>
      <div><label for="c5conc">concurrency mỗi instance: <b id="c5concv"></b></label><input type="range" id="c5conc" min="1" max="12"></div>
    </div>
    <div class="card" id="c5out" style="margin-top:12px"></div>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Khi Kafka gặp sự cố, API đặt hàng treo đúng khoảng 60 giây rồi lỗi. Vì sao?', 'send() chờ metadata của topic tối đa max.block.ms (mặc định 60.000 ms) rồi mới ném (lab B14: 3002 ms với max.block.ms 3000). Giảm max.block.ms xuống dưới timeout của request.', 'Bước 3'],
       ['Service email gửi xác nhận cho đơn hàng không có trong database. Nghi gì?', 'Dual write: send() trong transaction đã rollback (lab B14: 0 đơn, 1 message). Chuyển sang outbox.', 'Bước 4'],
       ['Đã dùng outbox, nhưng thỉnh thoảng khách vẫn nhận hai email giống nhau. Vì sao, và sửa ở đâu?', 'Outbox giao ít nhất một lần: poller gửi xong mà chưa kịp đánh dấu thì gửi lại (lab B14: 2 bản). Sửa ở consumer: idempotent theo ID sự kiện (lab B14: 3 lần chạy, 1 dòng).', 'Bước 5–6']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c5) st = extra.c5;
    ['parts', 'inst', 'conc'].forEach(k => root.querySelector('#c5' + k).addEventListener('input', e => { st[k] = +e.target.value; upd(root); save(); }));
    upd(root);
  },
  state: () => ({c5: st}),
});
}
