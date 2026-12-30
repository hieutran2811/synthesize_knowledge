/* Chapter 2: the producer. Sources: producers §2, §4, §5, §6, §7, §8, §9; architecture §6;
   labs K1, K2, K4, K5, K6 (r5). */
{
const {T, box, arrow, chip, g, fmt} = L;

const steps = [
 {t: 'send() chỉ đưa record vào bộ nhớ',
  p: '<code>send()</code> tuần tự hóa key và value, chọn partition, rồi đặt record vào một batch trong bộ đệm của producer (<code>buffer.memory</code>, 32 MB). Một thread nền gom các batch theo broker và gửi đi. <code>send()</code> trả về ngay một future; kết quả thật đến sau.',
  trap: 'Không đọc future hay callback thì lỗi gửi bị bỏ qua hoàn toàn.',
  src: 'Producer §2, §3',
  draw: c => {
    const st = ['serializer', 'partitioner', 'batch trong bộ đệm', 'thread gửi', 'broker'];
    let out = T(14, 34, 'Bên trong KafkaProducer', {bold: true, size: 14});
    st.forEach((s, i) => { out += g(c.anim, box(14 + i * 140, 100, 122, 60, i === 4 ? {stroke: 'var(--ok)', sw: 3} : {}) + T(75 + i * 140, 135, s, {anchor: 'middle', size: 12}) + (i < 4 ? arrow(138 + i * 140, 130, 152 + i * 140, 130) : ''), i * 0.1); });
    return out + g(c.anim, T(14, 220, 'send() trả về ngay sau bước 3; ACK về qua future hoặc callback', {size: 12, fill: 'var(--mute)'}), 0.6);
  }},
 {t: 'linger.ms chỉ có tác dụng khi tải thưa',
  p: 'Producer chờ tối đa <code>linger.ms</code> (mặc định 5 ms từ Kafka 4.0, 0 ở 3.x) để gom thêm record vào batch. Lab K1, gửi đều 1 record mỗi ms: <code>linger.ms</code> 0 cho 1,0 record mỗi request, 5 cho 6,0, 50 cho 50. Một phép đo riêng gửi từng record lẻ, cách nhau 20 ms, rồi chờ kết quả: <code>send().get()</code> mất trung vị 1,5 / 6,5 / 51,4 ms, tức gần đúng thêm <code>linger.ms</code>.',
  trap: 'linger.ms lớn giảm số request nhưng cộng thẳng vào độ trễ của từng record khi tải thưa.',
  src: 'Producer §4',
  draw: c => {
    const rows = [['linger.ms = 0', 1.0, 1.5], ['linger.ms = 5', 6.0, 6.5], ['linger.ms = 50', 50, 51.4]];
    let out = T(14, 34, 'Lab K1: record mỗi request (tải đều 1 record/ms) và độ trễ gửi lẻ', {bold: true, size: 14}) + T(250, 60, 'record mỗi request', {size: 12, fill: 'var(--mute)'}) + T(540, 60, 'gửi lẻ, send().get() p50', {size: 12, fill: 'var(--mute)'});
    rows.forEach(([n, r, l], i) => { out += g(c.anim, T(14, 104 + i * 64, n, {size: 13, bold: true}) + box(250, 84 + i * 64, Math.max(6, r * 4.2), 30, {fill: 'var(--accbg)', stroke: 'var(--acc)'}) + T(258 + Math.max(6, r * 4.2), 104 + i * 64, String(r).replace('.', ','), {size: 12}) + T(540, 104 + i * 64, String(l).replace('.', ',') + ' ms', {size: 13}), i * 0.12); });
    return out;
  }},
 {t: 'Khi tải dồn dập, batch tự đầy',
  p: 'Gửi một loạt thật nhanh thì batch chạm <code>batch.size</code> (16 KB) trước khi hết <code>linger.ms</code>. Lab K1, gửi dồn dập: 141 request với <code>linger.ms</code> 5 và cũng 141 với 50. Chỉ tăng <code>batch.size</code> lên 128 KB mới giảm còn <b>22</b> request.',
  trap: 'Muốn tăng thông lượng khi tải cao: tăng batch.size và bật nén, đừng chỉ tăng linger.ms.',
  src: 'Producer §4',
  draw: c => {
    const rows = [['linger 5, batch 16 KB', 141], ['linger 50, batch 16 KB', 141], ['linger 50, batch 128 KB', 22]];
    let out = T(14, 34, 'Lab K1: tải dồn dập, số request', {bold: true, size: 14});
    rows.forEach(([n, r], i) => { out += g(c.anim, T(14, 104 + i * 64, n, {size: 13, bold: true}) + box(260, 84 + i * 64, r * 2.8, 30, {fill: i === 2 ? 'var(--panel)' : 'var(--accbg)', stroke: i === 2 ? 'var(--ok)' : 'var(--acc)'}) + T(268 + r * 2.8, 104 + i * 64, String(r), {size: 13, bold: true}), i * 0.12); });
    return out;
  }},
 {t: 'Nén cả batch, broker lưu nguyên dạng nén',
  p: 'Nén làm ở producer trên cả batch; broker lưu nguyên dạng nén và consumer tự giải nén. Lab K5, 50.000 record JSON: <code>none</code> 8,1 MB trên broker, <code>snappy</code> 2,0 MB, <code>lz4</code> 1,9 MB, <code>gzip</code> 1,2 MB, <code>zstd</code> 1,2 MB với thời gian gửi 136 ms so với 247 ms của gzip.',
  trap: 'Tỷ lệ nén phụ thuộc dữ liệu thật; đo trên dữ liệu của bạn trước khi tính dung lượng đĩa.',
  src: 'Producer §5',
  draw: c => {
    const rows = [['none', 8119834], ['snappy', 1981820], ['lz4', 1947504], ['gzip', 1165932], ['zstd', 1161285]];
    let out = T(14, 34, 'Lab K5: byte lưu trên broker', {bold: true, size: 14});
    rows.forEach(([n, b], i) => { out += g(c.anim, T(14, 86 + i * 44, n, {size: 13, bold: true}) + box(110, 68 + i * 44, b / 8119834 * 480, 26, {fill: i ? 'var(--panel)' : 'var(--accbg)', stroke: i ? 'var(--ok)' : 'var(--acc)'}) + T(118 + b / 8119834 * 480, 86 + i * 44, (b / 1e6).toFixed(1).replace('.', ',') + ' MB', {size: 12}), i * 0.08); });
    return out;
  }},
 {t: 'acks=1 âm thầm tắt idempotence',
  p: 'Producer idempotent (mặc định từ 3.0) có một producer id và đánh số batch theo partition, nên retry không tạo bản sao. Lab K2 đọc cấu hình cuối cùng của producer: đặt <code>acks=1</code> hoặc <code>retries=0</code> mà không đặt <code>enable.idempotence</code> thì idempotence bị tắt, không báo lỗi gì. Với <code>acks=1</code>, file log còn cho thấy producer id là <b>−1</b> (mặc định là một số ≥ 0).',
  trap: 'Đặt enable.idempotence=true tường minh: khi đó acks=1 hay retries=0 bị từ chối ngay thay vì âm thầm tắt idempotence. Riêng max.in.flight.requests.per.connection lớn hơn 5 thì luôn bị từ chối (lab K2).',
  src: 'Producer §8 · Producer §6',
  draw: c => {
    const rows = [['Không đặt gì', 'idempotent, acks=all', 1], ['acks=1', 'idempotence TẮT (PID −1), không báo', 0], ['retries=0', 'idempotence TẮT, không báo', 0], ['max.in.flight = 10', 'từ chối khi khởi tạo', 1], ['acks=1 + enable.idempotence=true', 'từ chối khi khởi tạo', 1]];
    let out = T(14, 34, 'Lab K2: cấu hình và kết quả', {bold: true, size: 14});
    rows.forEach(([a, b, ok], i) => { out += g(c.anim, T(14, 82 + i * 46, a, {size: 13, bold: true}) + chip(360, 64 + i * 46, 300, b, {fill: ok ? 'var(--panel)' : 'var(--accbg)', stroke: ok ? 'var(--ok)' : 'var(--acc)'}), i * 0.1); });
    return out;
  }},
 {t: '"Bất đồng bộ" vẫn có thể chặn',
  p: '<code>send()</code> cần metadata của topic để chọn partition và cần chỗ trống trong bộ đệm. Thiếu một trong hai, nó chặn luồng gọi tới <code>max.block.ms</code> (mặc định 60 s). Lab K4 gửi tới topic không tồn tại với <code>max.block.ms=3000</code>: <code>send()</code> chặn <b>3.002 ms</b> rồi báo <code>TimeoutException</code>.',
  trap: 'Trong một web request, mặc định 60 giây đủ để giữ thread tới khi client bỏ cuộc. Đặt max.block.ms ngắn hơn timeout của request.',
  src: 'Producer §7',
  draw: c => {
    let out = T(14, 34, 'Lab K4: topic không tồn tại, max.block.ms = 3000', {bold: true, size: 14});
    out += g(c.anim, box(14, 90, 600, 40, {fill: 'var(--accbg)', stroke: 'var(--acc)'}) + T(24, 116, 'send() đang chặn luồng gọi …', {size: 13}), 0.1);
    return out + g(c.anim, chip(14, 160, 360, '3.002 ms → TimeoutException', {}), 0.4);
  }},
 {t: 'Transaction: nguyên tử, nhưng có cái giá',
  p: 'Transaction ghi nhiều partition và commit offset cùng lúc. Lab K6: ba transaction (commit, abort, commit) mỗi cái 10 record cho offset cuối là <b>33</b> chứ không phải 30, vì mỗi lần kết thúc transaction tốn một control marker. Consumer mặc định thấy cả 30 record, kể cả phần bị abort; <code>read_committed</code> thấy 20. Một transaction đang mở chặn mọi consumer <code>read_committed</code>: 10 record với <code>read_uncommitted</code>, <b>0</b> với <code>read_committed</code>.',
  trap: 'Transaction chỉ bao phủ việc ghi vào Kafka; ghi ra database ngoài không nằm trong đó.',
  src: 'Producer §9 · Architecture §6',
  draw: c => {
    let out = T(14, 34, 'Lab K6: ba transaction × 10 record', {bold: true, size: 14});
    [['commit', 1], ['abort', 0], ['commit', 1]].forEach(([n, ok], i) => { out += g(c.anim, box(14 + i * 230, 70, 200, 50, {fill: ok ? 'var(--panel)' : 'var(--accbg)', stroke: ok ? 'var(--ok)' : 'var(--acc)', dash: !ok}) + T(114 + i * 230, 100, '10 record + marker (' + n + ')', {anchor: 'middle', size: 12}), i * 0.12); });
    out += g(c.anim, T(14, 170, 'Offset cuối = 33 · read_uncommitted: 30 · read_committed: 20', {size: 13, bold: true}), 0.45);
    return out + g(c.anim, T(14, 210, 'Transaction mở: read_committed thấy 0, kể cả record ghi thường', {size: 13, fill: 'var(--acc)'}), 0.6);
  }},
];

/* Records per request (Producer §4): a model, min(rate x linger + 1, batch.size / record size).
   K1 measured 1.0, 6.0 and 50 records per request at 1 record/ms for linger 0, 5, 50. */
let st = {rate: 1, linger: 5, size: 200, batch: 16, burst: false};
function upd(root){
  ['rate', 'linger', 'size', 'batch'].forEach(k => { root.querySelector('#c2' + k).value = st[k]; root.querySelector('#c2' + k + 'v').textContent = st[k]; });
  root.querySelector('#c2burst').checked = st.burst;
  const cap = Math.max(1, Math.floor(st.batch * 1024 / st.size));
  // burst: the application sends faster than requests complete, so batches fill to batch.size even with linger.ms = 0
  const byTime = st.burst ? Infinity : st.rate * st.linger + 1;
  const per = Math.min(byTime, cap);
  const full = byTime >= cap;
  const wait = st.burst ? 0 : full ? (cap - 1) / st.rate : st.linger;
  root.querySelector('#c2out').innerHTML = `<p class="status ${full ? 'yes' : 'mid'}">khoảng ${fmt(Math.round(per * 10) / 10)} record mỗi request · chờ thêm tới ${fmt(Math.round(wait * 10) / 10)} ms</p>` +
    `<p>${full ? 'Batch đầy trước khi hết linger.ms: tăng linger.ms không giúp gì thêm, tăng batch.size thì có.' : 'Batch gửi đi khi hết linger.ms: tăng linger.ms gom được nhiều hơn nhưng mỗi record chờ lâu hơn.'}${!st.burst && st.rate >= 20 ? ' Ở tốc độ này, ứng dụng thường gửi nhanh hơn broker kịp trả lời: thử bật ô "Tải dồn dập".' : ''}</p>` +
    `<p class="muted small">Mô hình đơn giản (bỏ qua nén, header và thời gian mạng). Lab K1 với 1 record/ms: linger 0 → 1,0; 5 → 6,0; 50 → 50 record mỗi request. Tải dồn dập với linger 0: 139 record mỗi request.</p>`;
}

CH.push({
  id: 'producer', short: 'Producer', vb: '0 0 720 300', title: 'Producer: batch, nén, acks, idempotence, transaction',
  hook: 'linger.ms, batch.size, nén, acks, idempotence, max.block.ms, transaction, read_committed',
  lede: 'Producer quyết định thông lượng, độ trễ và việc retry có tạo bản sao hay không. Phần lớn các bất ngờ đến từ mặc định: linger.ms đổi ở 4.0, acks=1 âm thầm tắt idempotence, và send() có thể chặn cả phút.',
  steps,
  need: [{src: 'Chương 1', t: 'partition, offset, key quyết định partition'}],
  goals: ['Chọn linger.ms và batch.size theo kiểu tải', 'Tránh các cấu hình âm thầm tắt idempotence', 'Biết khi nào send() chặn, và transaction che được gì'],
  next: 'Phía bên kia là consumer: nó đọc theo offset và tự quyết định commit lúc nào. Chỗ đặt commit quyết định dữ liệu mất hay lặp.',
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: mỗi request gom được bao nhiêu record?</h2>
    <div class="grid3">
      <div><label for="c2rate">Record mỗi ms: <b id="c2ratev"></b></label><input type="range" id="c2rate" min="1" max="100"></div>
      <div><label for="c2linger">linger.ms: <b id="c2lingerv"></b></label><input type="range" id="c2linger" min="0" max="100"></div>
      <div><label for="c2size">Byte mỗi record: <b id="c2sizev"></b></label><input type="range" id="c2size" min="50" max="5000" step="50"></div>
      <div><label for="c2batch">batch.size (KB): <b id="c2batchv"></b></label><input type="range" id="c2batch" min="16" max="1024" step="16"></div>
      <div><label><input type="checkbox" id="c2burst"> Tải dồn dập (gửi nhanh hơn broker kịp trả lời)</label></div>
    </div>
    <div class="card" id="c2out" style="margin-top:12px"></div>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Sau khi lên Kafka 4.0, độ trễ p50 của một API gửi sự kiện tăng khoảng 5 ms. Vì sao?', 'linger.ms mặc định đổi từ 0 thành 5. Ở tải thưa, mỗi record chờ thêm tới 5 ms (lab K1: send().get() 1,5 ms với linger 0, 6,5 ms với 5).', 'Bước 2'],
       ['Đội vận hành đặt acks=1 cho nhanh. Ngoài độ bền, họ còn mất gì?', 'Idempotence bị tắt âm thầm (lab K2: producer id −1), nên retry có thể tạo bản sao và đảo thứ tự.', 'Bước 5'],
       ['Consumer read_committed đứng yên dù topic vẫn có dữ liệu mới. Nghi gì?', 'Một transaction đang mở chặn last stable offset (lab K6: 0 so với 10 record).', 'Bước 7']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c2) st = extra.c2;
    ['rate', 'linger', 'size', 'batch'].forEach(k => root.querySelector('#c2' + k).addEventListener('input', e => { st[k] = +e.target.value; upd(root); save(); }));
    root.querySelector('#c2burst').addEventListener('change', e => { st.burst = e.target.checked; upd(root); save(); });
    upd(root);
  },
  state: () => ({c2: st}),
});
}
