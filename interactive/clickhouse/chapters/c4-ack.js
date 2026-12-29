/* Chapter 4: what an INSERT's OK confirms. Sources: write consistency §2-7, source walkthrough §2.4, §3, measurements E2. */
{
const {T, box, chip, arrow, curve, g, fmt} = L;
const MS = ['M0 Client gửi', 'M1 Server nhận, parse', 'M2 Part commit', 'M3 Byte xuống đĩa', 'M4 Replica khác có', 'M5 MV đích xong'];

function timeline(okAt, c, o = {}){
  let out = '';
  const x = i => 30 + i * 128;
  out += L.line(x(0), 120, x(5), 120, {w: 3});
  MS.forEach((m, i) => {
    const done = o.done ? o.done.includes(i) : i <= okAt, ok = i === okAt;
    out += `<circle cx="${x(i)}" cy="120" r="${ok ? 13 : 9}" fill="${done ? (ok ? 'var(--acc)' : 'currentColor') : 'var(--panel)'}" stroke="currentColor" stroke-width="2"/>`;
    const [code, ...rest] = m.split(' ');
    out += T(x(i), 160, code, {anchor: 'middle', bold: true, fill: done ? 'currentColor' : 'var(--mute)'});
    out += T(x(i), 180, rest.join(' '), {anchor: 'middle', size: 11, fill: done ? 'currentColor' : 'var(--mute)'});
  });
  if (okAt != null) out += g(c.anim, chip(x(okAt) - 46, 70, 92, 'OK trả về', {size: 13}) + arrow(x(okAt), 96, x(okAt), 106, {w: 2}));
  return out;
}
const steps = [
 {t: 'Sáu mốc của một lần ghi',
  p: 'Một batch đi qua nhiều mốc: client gửi, server parse, part được commit (SELECT trên node đó thấy dữ liệu), byte thật sự xuống thiết bị lưu trữ, replica khác có bản sao, và materialized view đích ghi xong. <b>"OK" chỉ xác nhận tới một mốc</b>, tùy cấu hình.',
  trap: 'Không có một "OK" chung cho mọi cấu hình. Câu hỏi đúng là: OK này xác nhận mốc nào, và chưa xác nhận mốc nào?',
  src: 'Write path §2',
  draw: c => T(20, 30, 'Dòng thời gian của một INSERT', {bold: true, size: 15}) + timeline(null, c, {done: []})},
 {t: 'INSERT đồng bộ vào MergeTree: OK sau khi part commit',
  p: 'Mặc định, server ghi part, đổi tên từ thư mục tạm, đưa vào trạng thái Active (mốc M2), chạy luôn các MV, rồi trả OK. Nhưng <b>không fsync</b>: <code>fsync_after_insert = false</code>. Byte có thể vẫn nằm trong page cache của hệ điều hành.',
  trap: 'Một node đơn mất điện ngay sau OK có thể mất part vừa ghi. ClickHouse dựa vào replication (nhiều máy) để bền, không dựa vào fsync từng INSERT.',
  src: 'Write path §3 · Storage internals §10',
  draw: c => T(20, 30, 'MergeTree, INSERT đồng bộ (default)', {bold: true, size: 15}) + timeline(2, c, {done: [0, 1, 2, 5]}) +
    T(30, 240, 'M3 chưa chắc: mặc định không fsync', {fill: 'var(--acc)', bold: true}) +
    T(30, 264, 'M4 không áp dụng: bảng không có replica', {fill: 'var(--mute)'})},
 {t: 'Mất ACK: server đã ghi, client không biết',
  p: 'Server commit xong part, nhưng gói OK bị mất trên mạng. Client thấy <b>timeout</b>, và không phân biệt được "server chưa ghi" với "đã ghi nhưng OK bị mất". Gửi lại thì có thể trùng; không gửi lại thì có thể mất.',
  trap: 'Timeout phía client <b>không</b> chứng minh server đã rollback. Đây là bài toán chung của mọi hệ phân tán.',
  src: 'Write path §5.1',
  draw: c => {
    let out = box(20, 60, 170, 80) + T(105, 106, 'Client', {anchor: 'middle', bold: true, size: 15});
    out += box(520, 60, 180, 80) + T(610, 96, 'Server', {anchor: 'middle', bold: true, size: 15}) + T(610, 118, 'part đã commit ✓', {anchor: 'middle', size: 12, fill: 'var(--ok)'});
    out += arrow(192, 84, 516, 84) + T(354, 76, 'batch B', {anchor: 'middle', size: 12});
    out += g(c.anim, L.line(516, 122, 360, 122, {c: 'var(--acc)', w: 2.5, dash: true}) + T(340, 127, '✕', {size: 22, fill: 'var(--acc)', bold: true, anchor: 'middle'}) + T(430, 146, 'OK mất trên mạng', {anchor: 'middle', size: 12, fill: 'var(--acc)'}));
    out += g(c.anim, chip(20, 170, 260, 'Client: timeout. Ghi rồi hay chưa?', {size: 13}), 0.3);
    return out;
  }},
 {t: 'Retry y hệt: server nhận ra và bỏ qua',
  p: 'Trước hết, hai khái niệm (chương 5 nói kỹ): <b>replica</b> là các máy giữ cùng một bảng, <code>ReplicatedMergeTree</code> là engine giúp chúng tự đồng bộ. <b>Keeper</b> là dịch vụ điều phối nhỏ lưu sổ chung dạng cây node mà mọi replica cùng đọc và ghi. Với <code>ReplicatedMergeTree</code>, mỗi part mới từ INSERT có một <b>block_id</b> = partition + một hash SipHash128 tính trên <b>dữ liệu của part sau khi parse và sắp xếp</b>. Lúc commit, server tạo node <code>/blocks/&lt;block_id&gt;</code> trong Keeper. Gửi lại đúng batch đó thì node đã tồn tại: server bỏ part mới và vẫn trả OK.',
  trap: 'Cửa sổ có hạn: 1.000 block gần nhất, tối đa 7 ngày. Và <b>MergeTree thường mặc định không dedup</b> (<code>non_replicated_deduplication_window = 0</code>).',
  src: 'Write path §5.2 · Source walkthrough §3',
  draw: c => {
    let out = T(20, 30, 'Lần 1 và lần retry gửi cùng tập dòng', {bold: true, size: 15});
    out += chip(20, 50, 220, 'batch B → hash = 202612_8841…', {size: 12}) + arrow(244, 63, 340, 63) + box(344, 44, 356, 40) + T(360, 69, 'Keeper: tạo /blocks/202612_8841… ✓', {size: 13});
    out += g(c.anim, chip(20, 120, 220, 'retry B → hash = 202612_8841…', {size: 12}) + arrow(244, 133, 340, 133) +
      box(344, 114, 356, 40, {stroke: 'var(--acc)', sw: 3}) + T(360, 139, 'Đã có node → bỏ part, vẫn trả OK', {size: 13, fill: 'var(--acc)', bold: true}));
    out += T(20, 200, 'Kết quả: dữ liệu chỉ có một bản, client nhận OK', {fill: 'var(--ok)', bold: true});
    return out;
  }},
 {t: 'Retry khác batch: không còn dedup',
  p: 'Consumer Kafka gom lại từ offset cũ nhưng lần này được thêm vài message mới: tập dòng khác, nên <b>hash khác</b>. Server coi đây là batch mới, và phần dữ liệu cũ bị ghi hai lần.',
  trap: 'Quy tắc: retry đúng batch cũ, cùng ranh giới batch. Hoặc đặt <code>insert_deduplication_token</code> từ danh tính ổn định, ví dụ <code>topic-partition-offsetĐầu-offsetCuối</code>.',
  src: 'Write path §5.2–5.3 · Ingestion §8',
  draw: c => {
    let out = T(20, 30, 'Lần 1: 5.000 dòng → hash A', {bold: true, size: 15});
    out += box(20, 44, 500, 30, {fill: 'var(--accbg)', stroke: 'var(--acc)'}) + T(30, 64, 'offset 100–5099', {size: 12});
    out += g(c.anim, T(20, 120, 'Retry: 5.200 dòng (thêm message mới) → hash B ≠ A', {bold: true, size: 15}) +
      box(20, 134, 500, 30, {fill: 'var(--accbg)', stroke: 'var(--acc)'}) + box(520, 134, 60, 30, {fill: 'var(--acc)', stroke: 'var(--acc)'}) + T(30, 154, 'offset 100–5099', {size: 12}) + T(530, 154, '+200', {size: 12, fill: '#fff'}));
    out += T(20, 210, '5.000 dòng đầu bị ghi hai lần; dedup không phát hiện được', {fill: 'var(--acc)', bold: true});
    return out;
  }},
 {t: 'Async insert: OK có thể đến trước khi ghi',
  p: 'Async insert để server gom nhiều INSERT nhỏ thành một part. Với <code>wait_for_async_insert = 1</code> (default khi bật async), client chờ tới lúc buffer được flush thành part (M2). Với <code>= 0</code>, OK trả về ngay khi dữ liệu mới vào <b>buffer RAM</b> (M1): node crash trước flush là mất dữ liệu đã nhận OK.',
  trap: 'Số đo E2: 8 client đồng thời với <code>wait = 1</code> tạo 100 part thay vì 800, mỗi INSERT chờ khoảng 170 ms. Một client gửi tuần tự với <code>wait = 1</code> vẫn tạo 100 part cho 100 INSERT.',
  src: 'Write path §4 · Số đo E2',
  draw: c => T(20, 30, 'async_insert = 1, wait_for_async_insert = 0', {bold: true, size: 15}) + timeline(1, c, {done: [0, 1]}) +
    T(30, 240, 'OK chỉ nghĩa là "đã vào buffer RAM"', {fill: 'var(--acc)', bold: true}) +
    T(30, 264, 'Lỗi lúc flush (sai kiểu…) chỉ thấy trong log và system.asynchronous_insert_log', {fill: 'var(--mute)'})},
 {t: 'ReplicatedMergeTree: OK trước khi replica khác có',
  p: 'Replica nhận ghi commit part, rồi đăng ký với Keeper ba thứ: block_id, tên part và một mục log <code>GET_PART</code> (lời nhắn "hãy tải part này" cho replica khác). Cả ba gửi trong <b>một multi-request</b>, tức thành công cùng nhau hoặc không cái nào, rồi mới trả OK. Replica khác đọc log và tải part về <b>sau đó</b>. Đọc ngay ở replica khác có thể chưa thấy dữ liệu.',
  trap: 'Đọc không thấy dữ liệu ở replica khác chưa chắc là ghi lỗi. Có thể chỉ là trễ replication. Chương 5 đi sâu.',
  src: 'Write path §6.1 · Chương 5',
  draw: c => T(20, 30, 'ReplicatedMergeTree, insert_quorum = 0 (default)', {bold: true, size: 15}) + timeline(2, c, {done: [0, 1, 2, 5]}) +
    T(30, 240, 'M4 chưa có lúc OK: replica khác fetch part sau', {fill: 'var(--acc)', bold: true})},
 {t: 'insert_quorum: chờ thêm replica',
  p: 'Với <code>insert_quorum = 2</code>, OK chỉ trả về khi <b>hai</b> replica đã có part (M4). Mất một máy ngay sau OK vẫn còn bản kia. Cái giá: ghi chậm hơn, và khi thiếu replica thì INSERT lỗi.',
  trap: 'Quorum không làm mọi SELECT thấy ngay dữ liệu mới. <code>select_sequential_consistency = 1</code> chỉ hoạt động khi <code>insert_quorum_parallel = 0</code>, và khi đó INSERT đồng thời vào cùng bảng bị <b>từ chối</b>, không được xếp hàng.',
  src: 'Write path §6.2',
  draw: c => T(20, 30, 'ReplicatedMergeTree, insert_quorum = 2', {bold: true, size: 15}) + timeline(4, c, {done: [0, 1, 2, 4, 5]}) +
    T(30, 240, 'M3 vẫn chưa chắc: quorum không phải fsync', {fill: 'var(--mute)'})},
];

const CFG = [
  {id: 'async0', n: 'Async, wait = 0', m: [1, 0, 0, 0], note: 'OK khi dữ liệu mới vào buffer RAM. Nhanh nhất, nhưng có thể mất dữ liệu đã nhận OK.'},
  {id: 'async1', n: 'Async, wait = 1', m: [1, 1, 0, 0], note: 'OK sau khi buffer flush thành part. Thêm tới khoảng 200 ms mỗi INSERT (đo được khoảng 170 ms với 8 client).'},
  {id: 'mt', n: 'MergeTree đồng bộ', m: [1, 1, 0, 0], note: 'OK sau khi part commit trên node. Không fsync, không có replica.'},
  {id: 'rmt', n: 'Replicated, quorum 0', m: [1, 1, 0, 0], note: 'OK sau khi part commit và đăng ký Keeper. Replica khác có sau.'},
  {id: 'rmtq', n: 'Replicated, quorum 2', m: [1, 1, 0, 1], note: 'OK sau khi 2 replica có part. Ghi chậm hơn, thiếu replica thì lỗi.'},
  {id: 'dist', n: 'Distributed, mặc định', m: [1, 0, 0, 0], note: 'OK khi batch vào hàng đợi trên đĩa của initiator. Chưa tới shard nào.'},
];
const COLS = ['Server đã nhận', 'Part đã commit (đọc được)', 'Chắc chắn xuống đĩa', 'Có trên ≥ 2 replica'];
let st = {cfg: 'mt'};
function upd(root){
  const c = CFG.find(x => x.id === st.cfg);
  root.querySelectorAll('[data-cfg]').forEach(b => b.setAttribute('aria-pressed', b.dataset.cfg === st.cfg));
  root.querySelector('#c4tbl').innerHTML = `<table><thead><tr>${COLS.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody><tr>${c.m.map(v => `<td class="${v ? 'yes' : 'no'}">${v ? 'Có' : 'Chưa chắc'}</td>`).join('')}</tr></tbody></table>`;
  root.querySelector('#c4note').textContent = c.note;
}

CH.push({
  id: 'ack', short: 'Ý nghĩa của OK', title: '"OK" nghĩa là gì',
  hook: 'Mốc ACK, mất ACK, retry không trùng, async insert và quorum',
  lede: 'Khi INSERT trả OK, dữ liệu đã an toàn tới đâu? Câu trả lời đổi theo cấu hình, và hiểu sai nó là nguyên nhân của phần lớn sự cố mất dữ liệu hay trùng dữ liệu.',
  steps,
  need: [{"src": "Chương 2", "t": "INSERT tạo part và commit"}, {"t": "Không bắt buộc: replica và Keeper. Bước 4 giới thiệu ngắn; chương 5 giải thích đầy đủ"}],
  goals: ["Nói được OK của một cấu hình ghi xác nhận mốc nào", "Thiết kế retry không tạo bản trùng", "Chọn giữa ghi đồng bộ, async insert và quorum theo yêu cầu"],
  next: "Với bảng replicated, OK đến trước khi replica khác có dữ liệu. Vậy replica khác lấy dữ liệu bằng cách nào, và khi Keeper chết thì sao?",
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: OK của cấu hình này bảo đảm gì?</h2>
    <div class="row">${CFG.map(c => `<button data-cfg="${c.id}">${c.n}</button>`).join('')}</div>
    <div class="tbl card" style="margin-top:16px" id="c4tbl"></div>
    <p class="status" id="c4note" style="font-size:18px"></p>
    <p class="note">Theo default của 25.8. "Chắc chắn xuống đĩa" cần <code>fsync_after_insert = 1</code>; không cấu hình nào ở đây bật nó.</p>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Bảng MergeTree (không replicated). Client timeout rồi gửi lại y hệt batch. Có thể có mấy bản?', '<b>Có thể 2 bản.</b> <code>non_replicated_deduplication_window</code> mặc định 0, nên MergeTree thường không dedup. Đặt window > 0 trong SETTINGS của bảng, dùng ReplicatedMergeTree, hoặc đối soát trước khi retry.', 'Bước 4'],
       ['"Dùng ReplacingMergeTree thì retry không bao giờ làm số liệu gấp đôi." Đúng hay sai?', '<b>Sai.</b> Replacing chỉ gộp khi merge hoặc đọc FINAL; SELECT thường vẫn thấy 2 bản, và mọi MV đã cộng cả hai lần insert. Chương 7.', 'Bước 4–5'],
       ['Ghi vào replica A1 thành công, đọc ngay qua load balancer không thấy. Kết luận ghi lỗi được không?', '<b>Không.</b> Có thể query rơi vào A2 chưa fetch part. Đọc trực tiếp A1 và A2, xem <code>system.replicas.absolute_delay</code>.', 'Bước 7']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c4) st = extra.c4;
    root.querySelectorAll('[data-cfg]').forEach(b => b.addEventListener('click', () => { st.cfg = b.dataset.cfg; upd(root); save(); }));
    upd(root);
  },
  state: () => ({c4: st}),
});
}
