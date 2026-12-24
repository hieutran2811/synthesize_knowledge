/* Chapter 5: replication and Keeper. Sources: cluster internals §1-5, §8; write consistency §6; lab C01-C03. */
{
const {T, box, chip, arrow, curve, g} = L;

function cluster(o, c){
  const st = o.st || {};
  const node = (x, y, w, h, name, sub, k) => {
    const down = st[k] === 'down', hl = st[k] === 'hl';
    return box(x, y, w, h, {fill: hl ? 'var(--accbg)' : 'var(--panel)', stroke: down ? 'var(--mute)' : hl ? 'var(--acc)' : 'currentColor', dash: down, op: down ? 0.5 : 1, sw: hl ? 3 : 2}) +
      T(x + w / 2, y + 24, name + (down ? ' ✕' : ''), {anchor: 'middle', bold: true, fill: down ? 'var(--mute)' : 'currentColor'}) +
      (sub ? T(x + w / 2, y + 44, sub, {anchor: 'middle', size: 11, fill: 'var(--mute)'}) : '');
  };
  let out = '';
  out += node(20, 30, 140, 56, 'Client', '', 'client');
  out += node(250, 30, 200, 56, 'Initiator', 'chia query, gộp kết quả', 'init');
  out += `<rect x="20" y="120" width="440" height="160" rx="12" fill="var(--bg)" opacity=".6"/>` + T(34, 142, 'Shard A: hai bản sao của cùng dữ liệu', {size: 12, fill: 'var(--mute)'});
  out += node(40, 156, 170, 104, 'Replica A1', o.a1 || 'part: ' + (o.parts1 || '1, 2'), 'a1');
  out += node(270, 156, 170, 104, 'Replica A2', o.a2 || 'part: ' + (o.parts2 || '1, 2'), 'a2');
  out += `<rect x="490" y="120" width="210" height="270" rx="12" fill="var(--bg)" opacity=".6"/>` + T(504, 142, 'Keeper (Raft): chỉ metadata', {size: 12, fill: 'var(--mute)'});
  ['k1', 'k2', 'k3'].forEach((k, i) => out += node(510, 156 + i * 74, 170, 60, 'Keeper ' + (i + 1), i === 0 && !st.k1 ? 'leader' : '', k));
  out += L.line(160, 58, 248, 58, {op: 0.5});
  out += L.line(350, 88, 125, 154, {op: 0.4}) + L.line(350, 88, 355, 154, {op: 0.4});
  return out + (o.more ? o.more(c) : '');
}

const steps = [
 {t: 'Ai giữ gì trong một cluster',
  p: '<b>Shard</b> giữ một phần dữ liệu. <b>Replica</b> là bản sao đầy đủ của một shard. <b>Initiator</b> nhận query, gửi tới các shard và gộp kết quả. <b>Keeper</b> chỉ giữ metadata: part nào có ở đâu, log việc cần làm, block_id chống trùng. <b>Byte dữ liệu không đi qua Keeper.</b>',
  trap: '3 Keeper và 2 replica <b>không</b> có nghĩa là 5 bản sao của mỗi dòng. Chỉ có 2 bản dữ liệu (A1, A2).',
  src: 'Cluster internals §1',
  draw: c => cluster({}, c)},
 {t: 'INSERT vào A1: một multi-request tới Keeper',
  p: 'A1 ghi part vào đĩa của nó, rồi gửi Keeper <b>một</b> multi-request gồm ba việc: tạo <code>/blocks/&lt;block_id&gt;</code>, đăng ký part dưới <code>/replicas/A1/parts</code>, và thêm log entry <code>GET_PART</code>. Ba việc cùng thành công hoặc cùng thất bại. Sau đó A1 trả OK.',
  trap: 'Không có "write leader": ghi vào A2 cũng được, và A1 sẽ tải part từ A2.',
  src: 'Write path §6.1 · Source walkthrough §3',
  draw: c => cluster({st: {a1: 'hl', k1: 'hl'}, parts1: '1, 2, 3 (mới)', more: c => g(c.anim,
    curve(212, 190, 506, 182) + chip(250, 92, 230, 'multi: /blocks + part + /log GET_PART', {size: 11}) +
    T(20, 310, '1. A1 ghi part 3 vào đĩa  2. commit metadata lên Keeper (cần majority)  3. trả OK', {size: 12, bold: true}))}, c)},
 {t: 'A2 đọc log rồi tự tải part',
  p: 'A2 theo dõi log trong Keeper, chép entry <code>GET_PART</code> vào hàng đợi của nó, rồi <b>tải part trực tiếp từ A1</b> qua cổng interserver (mặc định 9009). Khi tải xong và commit, SELECT trên A2 mới thấy dữ liệu.',
  trap: 'Merge cũng được điều phối qua log: entry <code>MERGE_PARTS</code>. Replica khác hoặc tự merge giống hệt, hoặc tải part đã merge.',
  src: 'Write path §6.1 · Cluster internals §3',
  draw: c => cluster({st: {a2: 'hl'}, parts1: '1, 2, 3', parts2: '1, 2 → 3 (đang tải)', more: c => g(c.anim,
    arrow(212, 230, 266, 230, {w: 3}) + T(239, 222, '9009', {anchor: 'middle', size: 11, fill: 'var(--acc)'}) +
    curve(506, 250, 442, 200, {dash: true}) + T(20, 310, 'A2: đọc /log → hàng đợi → GET_PART → tải byte từ A1', {size: 12, bold: true}))}, c)},
 {t: 'Đọc ở A2 trước khi tải xong: thiếu dữ liệu mới',
  p: 'Query qua Distributed chọn ngẫu nhiên một replica ít lỗi (<code>load_balancing = random</code>). Nếu rơi vào A2 khi A2 chưa tải xong part 3, kết quả thiếu dữ liệu mới, và <b>không có lỗi nào</b>. Replica trễ quá 300 giây bị tránh, nhưng nếu mọi replica đều trễ thì vẫn đọc (<code>fallback_to_stale_replicas = true</code>).',
  trap: 'Lab C01 trên 25.8.1.5101: khi dừng fetch ở ch2, ch1 có 2 dòng còn ch2 có 1. Đọc thiếu chưa chắc là ghi lỗi.',
  src: 'Cluster internals §5 · Lab C01',
  draw: c => cluster({st: {a2: 'hl'}, parts1: '1, 2, 3', parts2: '1, 2 (chưa có 3)', more: c => g(c.anim,
    curve(350, 88, 360, 154) + chip(250, 92, 220, 'SELECT rơi vào A2 → thiếu part 3', {size: 11}))}, c)},
 {t: 'Keeper cần đa số',
  p: 'Keeper dùng Raft: mọi thay đổi metadata phải được <b>đa số</b> node xác nhận, và mỗi thay đổi được fsync (<code>force_sync = true</code>). Với 3 node, mất 1 vẫn còn 2/3: ghi và đọc bình thường.',
  trap: '4 node không tốt hơn 3: cần 3/4 để có đa số, nên cũng chỉ chịu mất 1. Đặt Keeper ở 3 vị trí lỗi khác nhau.',
  src: 'Cluster internals §2 · Lab C02',
  draw: c => cluster({st: {k1: 'down'}, more: c => g(c.anim, T(20, 310, 'Mất Keeper 1: còn 2/3 → vẫn đủ đa số, vẫn ghi được', {bold: true, fill: 'var(--ok)'}))}, c)},
 {t: 'Mất đa số: ghi bị chặn, bảng chuyển readonly',
  p: 'Mất 2/3 Keeper thì không commit được metadata. INSERT vào bảng replicated tự retry thao tác Keeper (tối đa 20 lần, chờ từ 100 ms tới 10 s), rồi lỗi hoặc treo. Server mất session Keeper quá 30 giây thì bảng chuyển <code>is_readonly = 1</code>. <b>Đọc dữ liệu đã có vẫn được.</b>',
  trap: 'Lab C03: mất đa số, client timeout sau 50 giây với kết quả không xác định; sau khi phục hồi, dòng đó không có. Đó là quan sát của một lần chạy, không phải bảo đảm "timeout = rollback".',
  src: 'Cluster internals §4 · Lab C03',
  draw: c => cluster({st: {k1: 'down', k2: 'down'}, a1: 'readonly', a2: 'readonly', more: c => g(c.anim,
    T(20, 310, 'Còn 1/3 Keeper → INSERT lỗi hoặc treo; SELECT dữ liệu cũ vẫn chạy', {bold: true, fill: 'var(--acc)'}))}, c)},
 {t: 'Phục hồi: kiểm tra đủ hai lớp',
  p: 'Bật lại Keeper chưa phải là xong. (1) Keeper có leader và đủ đa số. (2) Trên <b>từng replica</b>: <code>is_readonly = 0</code>, <code>is_session_expired = 0</code>, <code>active_replicas</code> đủ. Chỉ khi đó mới cho ghi lại, rồi đối soát dữ liệu.',
  trap: 'Lab gặp lỗi <code>TOO_FEW_LIVE_REPLICAS</code> khi Keeper đã có leader nhưng data replica chưa nối lại session. Đừng xóa metadata Keeper để "chữa" readonly.',
  src: 'Cluster internals §4 · Operations §1.4',
  draw: c => cluster({st: {k1: 'hl', a1: 'hl', a2: 'hl'}, a1: 'is_readonly = 0 ✓', a2: 'is_readonly = 0 ✓', more: c => g(c.anim,
    T(20, 310, 'Lớp 1: Keeper có leader  →  Lớp 2: mọi replica hết readonly  →  ghi thử và đối soát', {bold: true, size: 12}))}, c)},
];

let st = {k1: true, k2: true, k3: true, a1: true, a2: true};
function upd(root){
  const kup = ['k1', 'k2', 'k3'].filter(k => st[k]).length, maj = kup >= 2;
  const ok = (cond, why1, why0) => cond ? ['Được', 'yes', why1] : ['Không', 'no', why0];
  const rows = [
    ['INSERT vào A1 (quorum 0)', ...ok(st.a1 && maj, 'A1 ghi part và commit metadata', !st.a1 ? 'A1 không chạy' : `Keeper chỉ còn ${kup}/3: không đủ đa số để commit`)],
    ['INSERT vào A2 (quorum 0)', ...ok(st.a2 && maj, 'A2 ghi; A1 sẽ tải part về sau', !st.a2 ? 'A2 không chạy' : 'Không đủ đa số Keeper')],
    ['INSERT với insert_quorum = 2', ...ok(st.a1 && st.a2 && maj, 'Chờ cả 2 replica có part', !maj ? 'Không đủ đa số Keeper' : 'Cần cả 2 replica sống')],
    ['SELECT dữ liệu đã có', ...ok(st.a1 || st.a2, 'Đọc không cần Keeper', 'Không còn replica nào')],
    ['Bảng replicated chuyển readonly', ...(maj ? ['Không', 'yes', 'Session Keeper bình thường'] : ['Có', 'no', 'Sau khoảng 30 s mất session: is_readonly = 1'])],
  ];
  root.querySelectorAll('[data-n]').forEach(b => b.setAttribute('aria-pressed', !st[b.dataset.n]));
  root.querySelector('#c5out').innerHTML = '<table><thead><tr><th>Thao tác</th><th>Kết quả</th><th>Vì sao</th></tr></thead><tbody>' +
    rows.map(([a, r, cls, why]) => `<tr><td>${a}</td><td class="${cls}">${r}</td><td>${why}</td></tr>`).join('') + '</tbody></table>';
}

CH.push({
  id: 'replica', short: 'Replica và Keeper', title: 'Replica và Keeper',
  hook: 'Ai giữ dữ liệu, ai giữ metadata, và mất máy nào thì còn làm được gì',
  lede: 'Replication trong ClickHouse là bất đồng bộ và không có write leader: Keeper chỉ điều phối metadata, còn byte dữ liệu đi thẳng giữa các replica. Hiểu điều đó là đủ để dự đoán chuyện gì xảy ra khi một máy chết.',
  steps,
  need: [{"src": "Chương 4", "t": "mốc ACK và block_id"}],
  goals: ["Vẽ được ai giữ dữ liệu, ai giữ metadata trong cluster", "Dự đoán còn ghi, đọc được gì khi mất từng node", "Kiểm tra phục hồi đủ hai lớp trước khi cho ghi lại"],
  next: "Dữ liệu đã nằm đúng chỗ. Giờ một query tổng hợp chạy trên nó tốn bao nhiêu RAM, và vì sao?",
  extra: () => `
  <section class="band dark"><div class="wrap two">
    <div>
      <h2>Thử: tắt node nào?</h2>
      <p class="lede">Bấm để tắt hoặc bật lại từng node. Một shard, 2 replica, 3 Keeper.</p>
      <div class="row">${['k1', 'k2', 'k3'].map((k, i) => `<button data-n="${k}">Keeper ${i + 1}</button>`).join('')}</div>
      <div class="row" style="margin-top:8px">${['a1', 'a2'].map(k => `<button data-n="${k}">Replica ${k.toUpperCase()}</button>`).join('')}</div>
      <p class="note" style="margin-top:12px">Nút tô đỏ = node đang tắt. Mô hình theo default 25.8; chưa tính chia mạng hay replica trễ.</p>
    </div>
    <div class="card tbl" id="c5out"></div>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Keeper có 4 node, chia 2–2 ở hai datacenter. Mạng giữa hai nơi đứt. Chuyện gì xảy ra?', 'Mỗi phía chỉ có 2/4, không phía nào đủ đa số (cần 3). <b>Cả cluster không ghi được</b> vào bảng replicated. Dùng 3 node ở 3 vị trí, hoặc 5 node chia 2–2–1.', 'Bước 5'],
       ['"ON CLUSTER đổi schema trên mọi node cùng lúc." Đúng hay sai?', '<b>Sai.</b> DDL đi qua hàng đợi trong Keeper, mỗi node tự thực thi vào lúc khác nhau. Initiator chờ tối đa 180 giây; timeout không có nghĩa là rollback.', 'Cluster internals §6'],
       ['Báo cáo tài chính bật skip_unavailable_shards = 1 để không bao giờ lỗi. Một shard chết. Rủi ro?', 'Kết quả <b>thiếu cả một shard</b> mà không có lỗi nào. Với báo cáo cần đủ dữ liệu, để setting này bằng 0 cho query lỗi rõ ràng.', 'Cluster internals §5.2']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c5) st = extra.c5;
    root.querySelectorAll('[data-n]').forEach(b => b.addEventListener('click', () => { st[b.dataset.n] = !st[b.dataset.n]; upd(root); save(); }));
    upd(root);
  },
  state: () => ({c5: st}),
});
}
