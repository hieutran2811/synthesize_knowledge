/* Chapter 2: why the transaction log fills up. Sources: architecture §7.2-7.3, backup §2, data movement §4.2, labs L3, L12, L14. */
{
const {T, box, chip, arrow, g} = L;

/* The log as a ring of VLFs. state[i]: 'free' | 'active' | 'held' (kept for a reason) | 'new' */
function ring(c, state, o = {}){
  const n = state.length, w = Math.min(84, 640 / n), x0 = 20, y = o.y || 70;
  let out = '';
  state.forEach((s, i) => {
    const fill = s === 'active' ? 'var(--accbg)' : s === 'held' ? 'var(--acc)' : s === 'new' ? 'var(--soft)' : 'var(--panel)';
    out += box(x0 + i * w, y, w - 6, 56, {fill, stroke: s === 'held' ? 'var(--acc)' : 'currentColor', r: 6});
    out += T(x0 + i * w + (w - 6) / 2, y + 24, 'VLF ' + (i + 1), {anchor: 'middle', size: 11, fill: s === 'held' ? '#fff' : 'currentColor'});
    out += T(x0 + i * w + (w - 6) / 2, y + 42, s === 'free' ? 'tái dùng được' : s === 'active' ? 'đang ghi' : s === 'held' ? 'bị giữ' : 'mới grow', {anchor: 'middle', size: 10, fill: s === 'held' ? '#fff' : 'var(--mute)'});
  });
  if (o.label) out += T(20, y - 12, o.label, {bold: true, size: 14});
  return out;
}
const legend = (y = 360) => box(20, y, 18, 14, {fill: 'var(--accbg)', stroke: 'currentColor', r: 3}) + T(44, y + 12, 'đang chứa log cần giữ', {size: 12}) +
  box(220, y, 18, 14, {fill: 'var(--acc)', stroke: 'var(--acc)', r: 3}) + T(244, y + 12, 'bị một lý do giữ lại', {size: 12}) +
  box(410, y, 18, 14, {r: 3}) + T(434, y + 12, 'tái dùng được', {size: 12});

const steps = [
 {t: 'Log là một vòng các VLF',
  p: 'Log file không phải một khối liền. Nó chia thành các <b>VLF</b> (virtual log file). Log được ghi vòng tròn: VLF nào không còn ai cần thì được tái dùng. Việc này gọi là <b>truncate log</b>, và nó <b>không làm file nhỏ đi</b>; nó chỉ đánh dấu chỗ trống bên trong.',
  trap: 'Log "truncate" rồi mà file vẫn 50 GB là bình thường. Kích thước file chỉ giảm khi shrink.',
  src: 'Architecture §7.2',
  draw: c => ring(c, ['free', 'free', 'active', 'active', 'free', 'free', 'free', 'free'], {label: 'Log file 8 VLF: ghi tới VLF 4, rồi quay vòng'}) +
    g(c.anim, arrow(380, 150, 560, 150) + T(470, 172, 'ghi tiếp, quay về VLF 1', {anchor: 'middle', size: 12})) + legend()},
 {t: 'Ai giữ VLF lại: log_reuse_wait_desc',
  p: 'Một VLF chỉ được tái dùng khi <b>không còn ai cần</b> phần log trong đó. Cột <code>log_reuse_wait_desc</code> của <code>sys.databases</code> cho biết lý do đang chặn. Đây là cột chẩn đoán quan trọng nhất khi log phình.',
  trap: 'Đừng đoán. Câu đầu tiên khi log đầy luôn là <code>SELECT name, log_reuse_wait_desc FROM sys.databases</code>.',
  src: 'Architecture §7.2',
  draw: c => {
    const rows = [['LOG_BACKUP', 'FULL, chưa có log backup mới'], ['ACTIVE_TRANSACTION', 'có transaction mở rất lâu'], ['REPLICATION', 'CDC hoặc replication chưa đọc tới'],
      ['AVAILABILITY_REPLICA', 'replica Always On chưa nhận kịp'], ['NOTHING', 'log tái dùng được']];
    let out = T(20, 34, 'Các giá trị hay gặp của log_reuse_wait_desc', {bold: true, size: 15});
    rows.forEach(([k, v], i) => { out += g(c.anim, box(20, 54 + i * 58, 250, 44, {fill: i === 4 ? 'var(--panel)' : 'var(--accbg)', stroke: i === 4 ? 'currentColor' : 'var(--acc)'}) + T(32, 82 + i * 58, k, {size: 13, bold: true}) + T(290, 82 + i * 58, v, {size: 13}), i * 0.08); });
    return out;
  }},
 {t: 'Recovery model quyết định khi nào log được dọn',
  p: '<b>SIMPLE</b>: log được tái dùng sau checkpoint; không có log backup, không khôi phục tới thời điểm được. <b>FULL</b>: log chỉ được tái dùng <b>sau log backup</b> (bản sao lưu phần log mới từ lần trước; chương 7 nói kỹ); đổi lại khôi phục được tới từng thời điểm.',
  trap: 'Bẫy hay gặp nhất: database ở FULL nhưng <b>không có job BACKUP LOG</b>. Log tăng tới khi hết đĩa, rồi database ngừng nhận ghi.',
  src: 'Architecture §7.3 · Backup §2',
  draw: c => {
    let out = T(20, 34, 'Cùng một lượng ghi, hai recovery model', {bold: true, size: 15});
    out += ring(c, ['free', 'free', 'active', 'free', 'free', 'free'], {y: 80, label: 'SIMPLE: checkpoint xong là tái dùng'});
    out += g(c.anim, ring(c, ['held', 'held', 'held', 'active', 'new', 'new'], {y: 230, label: 'FULL, không có log backup: giữ hết, phải grow thêm'}));
    return out + legend(380);
  }},
 {t: 'Pseudo-simple: FULL nhưng chưa có full backup',
  p: 'Database vừa đặt FULL mà <b>chưa có full backup nào</b> thì chưa có gì để chuỗi log nối vào, nên log được tái dùng như SIMPLE. Lab L14: sau một loạt ghi, <code>NOTHING</code>, log dùng <b>0,6%</b>. Cùng lượng ghi đó sau full backup đầu tiên: <code>LOG_BACKUP</code>, log dùng <b>77%</b> của 200 MB.',
  trap: 'Hai hệ quả: database "FULL" mới tạo <b>chưa khôi phục tới thời điểm được</b>; và ngay sau full backup đầu tiên, thiếu job log backup là log bắt đầu phình.',
  src: 'Backup §2',
  draw: c => {
    const bar = (y, pct, label, val) => T(20, y - 10, label, {bold: true, size: 14}) + box(20, y, 600, 32, {fill: 'var(--panel)'}) +
      g(c.anim, box(20, y, Math.max(6, 6 * pct), 32, {fill: 'var(--acc)', stroke: 'var(--acc)'})) + T(632, y + 22, val, {size: 14, bold: true});
    return T(20, 34, 'Lab L14: log đã dùng, cùng một lượng ghi', {bold: true, size: 15}) +
      bar(90, 0.6, 'FULL, trước full backup đầu tiên → NOTHING', '0,6%') + bar(200, 77, 'FULL, sau full backup đầu tiên → LOG_BACKUP', '77%') +
      T(20, 300, 'Log 136 MB trước full backup đầu, 200 MB sau. Số đo trên SQL Server 2022 CU28.', {size: 12, fill: 'var(--mute)'});
  }},
 {t: 'Transaction mở quá lâu giữ cả phần log phía sau',
  p: 'Một transaction mở rất lâu (quên commit, hoặc chờ người dùng) cũng giữ log lại: phần log từ lúc nó bắt đầu chưa được tái dùng, kể cả log của các transaction khác đã commit sau đó. <code>log_reuse_wait_desc</code> = <code>ACTIVE_TRANSACTION</code>.',
  trap: 'Giết session đó thì transaction phải rollback, và rollback cũng tốn thời gian. Tìm nó sớm bằng <code>sys.dm_tran_database_transactions</code>.',
  src: 'Architecture §7.2 · Transactions §5',
  draw: c => ring(c, ['held', 'held', 'held', 'held', 'active', 'new', 'new'], {label: 'Transaction mở ở VLF 1 giữ mọi thứ phía sau'}) +
    g(c.anim, chip(20, 160, 300, 'BEGIN TRAN lúc 08:00, chưa COMMIT', {size: 13}) + arrow(60, 158, 60, 130)) + legend()},
 {t: 'CDC dừng: log đầy cả ở SIMPLE',
  p: 'Nếu database bật CDC (cơ chế đọc log để xuất các thay đổi ra ngoài, chương 6), log chỉ được tái dùng khi <b>capture job</b> của CDC đã đọc qua, <b>kể cả ở SIMPLE</b>. Lab L12: tắt capture job trên database SIMPLE, log đầy <b>93,9%</b> (392 MB) với <code>REPLICATION</code>. Bật lại job: <code>NOTHING</code>, log còn <b>5,1%</b>.',
  trap: '"Database SIMPLE thì log không bao giờ đầy" là sai. CDC, replication, Always On và log backup đều đọc chung một log file. Chương 6 nói kỹ về CDC.',
  src: 'Data movement §4.2 · Tổng quan §3',
  draw: c => {
    const bar = (y, pct, label, val) => T(20, y - 10, label, {bold: true, size: 14}) + box(20, y, 600, 32) +
      g(c.anim, box(20, y, Math.max(6, 6 * pct), 32, {fill: 'var(--acc)', stroke: 'var(--acc)'})) + T(632, y + 22, val, {size: 14, bold: true});
    return T(20, 34, 'Lab L12: database SIMPLE có bật CDC', {bold: true, size: 15}) +
      bar(90, 93.9, 'Capture job dừng → REPLICATION', '93,9%') + bar(200, 5.1, 'Bật lại capture job → NOTHING', '5,1%');
  }},
 {t: 'Mỗi lần grow tạo thêm VLF',
  p: 'Khi log phải lớn thêm (autogrowth), mỗi lần grow tạo thêm VLF. Lab L3 và L3b trên SQL Server 2022 CU28: khi log còn nhỏ, mỗi lần grow 64 MB tạo <b>4 VLF × 16 MB</b>; grow 1.024 MB tạo 8 VLF; khi log đã 1.192 MB (64 MB nhỏ hơn 1/8 kích thước log), grow 64 MB chỉ tạo <b>1 VLF</b>. Hàng nghìn VLF làm chậm khởi động database, log backup và recovery.',
  trap: 'Microsoft Learn ghi từ bản 2022 mỗi lần grow ≤ 64 MB tạo 1 VLF, nhưng trên log nhỏ lab đo được 4 VLF: kết quả khớp quy tắc từ bản 2014. Cách phòng không phụ thuộc chi tiết đó: <b>đặt sẵn kích thước log đủ dùng</b>. Shrink log định kỳ là anti-pattern: nó tạo vòng shrink rồi grow.',
  src: 'Architecture §7.2',
  draw: c => {
    let out = T(20, 34, 'Lab L3: grow +64 MB bốn lần liên tiếp', {bold: true, size: 15});
    for (let k = 0; k < 4; k++){
      out += g(c.anim, [0, 1, 2, 3].map(j => box(20 + (k * 4 + j) * 40, 70, 34, 50, {fill: 'var(--soft)', r: 4})).join('') +
        T(20 + k * 160 + 72, 142, `+64 MB → 4 VLF`, {anchor: 'middle', size: 12}), k * 0.12);
    }
    out += T(20, 200, '16 VLF mới sau 256 MB grow, cộng 4 VLF lúc tạo log = 20 VLF', {size: 13}) + T(20, 222, 'Log đã 1.192 MB thì +64 MB chỉ tạo 1 VLF (lab L3b)', {size: 13, fill: 'var(--mute)'});
    out += T(20, 240, 'Phòng bằng cách đặt sẵn kích thước log, không phải bằng shrink định kỳ', {bold: true, fill: 'var(--ok)', size: 14});
    return out;
  }},
];

/* Simulator: which reasons hold the log. Follows the diagnosis table in Architecture §7.2 and the labs above. */
let st = {model: 'FULL', fullbk: true, logjob: false, opentx: false, cdcstop: false};
function upd(root){
  root.querySelectorAll('[data-model]').forEach(b => b.setAttribute('aria-pressed', b.dataset.model === st.model));
  ['fullbk', 'logjob', 'opentx', 'cdcstop'].forEach(k => { root.querySelector('#c2' + k).checked = st[k]; });
  root.querySelector('#c2fullbk').disabled = root.querySelector('#c2logjob').disabled = st.model === 'SIMPLE';
  const reasons = [];
  if (st.opentx) reasons.push(['ACTIVE_TRANSACTION', 'Transaction cũ nhất còn mở giữ mọi VLF từ điểm nó bắt đầu.']);
  if (st.cdcstop) reasons.push(['REPLICATION', 'Capture job của CDC chưa đọc tới; đúng cả ở SIMPLE (lab L12).']);
  if (st.model === 'FULL' && st.fullbk && !st.logjob) reasons.push(['LOG_BACKUP', 'FULL đã có full backup nhưng không có log backup: log chỉ tái dùng sau BACKUP LOG.']);
  let pitr;
  if (st.model === 'SIMPLE') pitr = 'Không khôi phục tới thời điểm được (SIMPLE không có log backup).';
  else if (!st.fullbk) pitr = 'Pseudo-simple: chưa có full backup nên chưa khôi phục tới thời điểm được, và log được tái dùng như SIMPLE (lab L14).';
  else if (!st.logjob) pitr = 'Không có log backup: nếu mất cả log file thì chỉ về được full backup gần nhất. Nếu log file còn, chụp ngay một log backup (tail-log) để khôi phục tới thời điểm (chương 7).';
  else pitr = 'Khôi phục được tới thời điểm, trong phạm vi các log backup còn giữ.';
  root.querySelector('#c2out').innerHTML = reasons.length
    ? `<p class="status no">Log phình: ${reasons.map(r => `<code>${r[0]}</code>`).join(', ')}</p><ul>${reasons.map(r => `<li><b>${r[0]}</b>: ${r[1]}</li>`).join('')}</ul>`
    : `<p class="status yes">Log tái dùng được: <code>NOTHING</code></p><p>Không có lý do nào giữ VLF. Log lớn (nếu có) là vì đã từng cần lớn.</p>`;
  root.querySelector('#c2pitr').textContent = pitr;
}

CH.push({
  id: 'log', short: 'Log đầy', vb: '0 0 720 400', title: 'Vì sao transaction log đầy',
  hook: 'VLF, log_reuse_wait_desc, recovery model, pseudo-simple và CDC',
  lede: 'Log đầy đĩa là sự cố SQL Server phổ biến và phòng được hoàn toàn. Chương này cho bạn cách đọc nguyên nhân trong một câu query, thay vì shrink rồi hy vọng.',
  steps,
  need: [{src: 'Chương 1', t: 'mọi thay đổi đều ghi log record vào log file trước khi commit'}],
  goals: ['Đọc log_reuse_wait_desc và biết bước xử lý cho từng giá trị', 'Chọn recovery model và lịch log backup đi kèm', 'Giải thích vì sao database SIMPLE vẫn có thể đầy log'],
  next: 'Log là chuyện của phía ghi. Phía đọc thì sao: vì sao một query đọc 3 page còn query khác đọc 9.534 page trên cùng một bảng?',
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: log của database này có phình không?</h2>
    <div class="row"><span>Recovery model:</span>${['SIMPLE', 'FULL'].map(m => `<button data-model="${m}">${m}</button>`).join('')}</div>
    <div class="grid3" style="margin-top:12px">
      <p class="check"><input type="checkbox" id="c2fullbk"><label for="c2fullbk" style="margin:0">Đã có full backup</label></p>
      <p class="check"><input type="checkbox" id="c2logjob"><label for="c2logjob" style="margin:0">Có job BACKUP LOG định kỳ</label></p>
      <p class="check"><input type="checkbox" id="c2opentx"><label for="c2opentx" style="margin:0">Có transaction mở từ sáng</label></p>
      <p class="check"><input type="checkbox" id="c2cdcstop"><label for="c2cdcstop" style="margin:0">Bật CDC, capture job đang dừng</label></p>
    </div>
    <div class="card" id="c2out" style="margin-top:12px"></div>
    <p class="status" id="c2pitr" style="font-size:17px"></p>
    <p class="note">Cột log_reuse_wait_desc chỉ chứa một giá trị tại mỗi thời điểm; mô phỏng liệt kê mọi lý do đang giữ log theo bảng chẩn đoán ở Architecture §7.2.</p>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Database ở SIMPLE nhưng log đầy 94%. Có thể không? Nhìn vào đâu?', '<b>Có thể.</b> Xem <code>log_reuse_wait_desc</code>. Hay gặp nhất: <code>REPLICATION</code> (capture job CDC dừng) hoặc <code>ACTIVE_TRANSACTION</code> (transaction mở lâu).', 'Bước 5–6'],
       ['Database mới đặt FULL, chưa backup gì, log vẫn nhỏ. Có an toàn không?', '<b>Chưa.</b> Đây là pseudo-simple: chưa khôi phục tới thời điểm được. Ngay sau full backup đầu tiên phải có job log backup, nếu không log bắt đầu phình.', 'Bước 4'],
       ['Log đầy hằng đêm, đồng nghiệp đề xuất job shrink log lúc 1 giờ sáng. Nên làm gì?', 'Shrink định kỳ là anti-pattern: tạo vòng shrink rồi grow và sinh thêm VLF. Tìm lý do bằng <code>log_reuse_wait_desc</code>, sửa nó (lịch log backup, transaction dài…), rồi đặt sẵn kích thước log đủ dùng.', 'Bước 2 · Bước 7']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c2) st = extra.c2;
    root.querySelectorAll('[data-model]').forEach(b => b.addEventListener('click', () => { st.model = b.dataset.model; upd(root); save(); }));
    ['fullbk', 'logjob', 'opentx', 'cdcstop'].forEach(k => root.querySelector('#c2' + k).addEventListener('change', e => { st[k] = e.target.checked; upd(root); save(); }));
    upd(root);
  },
  state: () => ({c2: st}),
});
}
