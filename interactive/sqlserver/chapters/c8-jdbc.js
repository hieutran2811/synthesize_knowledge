/* Chapter 8: string parameters from Java. Sources: jdbc §3, indexing §7.4, labs L6, L17 (mssql-jdbc 12.10.2, Java 21). */
{
const {T, box, chip, arrow, g} = L;

function wire(c, o){
  let out = box(14, 70, 190, 90) + T(109, 100, 'Java', {anchor: 'middle', bold: true}) + T(109, 124, o.call, {anchor: 'middle', size: 12}) + (o.call2 ? T(109, 144, o.call2, {anchor: 'middle', size: 11, fill: 'var(--mute)'}) : '');
  out += g(c.anim, arrow(206, 115, 330, 115) + chip(214, 76, 110, o.sent, {size: 12, fill: o.sentBad ? 'var(--accbg)' : 'var(--panel)', stroke: o.sentBad ? 'var(--acc)' : 'var(--ok)'}));
  out += box(334, 60, 370, 110) + T(350, 88, 'SQL Server', {bold: true}) + T(350, 114, o.col, {size: 12}) + T(350, 140, o.result, {size: 13, bold: true, fill: o.result === '?' ? 'var(--mute)' : o.bad ? 'var(--acc)' : 'var(--ok)'});
  return out;
}

const steps = [
 {t: 'Driver mặc định gửi chuỗi dạng NVARCHAR',
  p: 'Với mssql-jdbc, <code>sendStringParametersAsUnicode</code> mặc định là <code>true</code>: <code>String</code> gán bằng <code>setString</code> được gửi lên server dạng nvarchar (lab L17 thấy khai báo <code>nvarchar(4000)</code>), dù cột trong bảng là VARCHAR hay NVARCHAR.',
  trap: 'Không nhìn thấy điều này trong code Java. Phải xem khai báo tham số trong plan cache hoặc trong plan của query.',
  src: 'JDBC §3',
  draw: c => T(14, 34, 'Lab L17: cột Code VARCHAR(20), mặc định của driver', {bold: true, size: 14}) +
    wire(c, {call: 'ps.setString(1, code)', call2: 'unicode = true (mặc định)', sent: 'nvarchar(4000)', sentBad: true, col: 'Code VARCHAR(20), có index', result: '?'})},
 {t: 'Kiểu cao hơn thắng: chuyển cả cột, mất seek',
  p: 'NVARCHAR có độ ưu tiên kiểu cao hơn VARCHAR, nên engine chuyển <b>cột</b> sang NVARCHAR để so sánh. Với SQL collation (<code>SQL_Latin1_General_CP1_CI_AS</code>), seek thành quét index: lab L6 đo <b>1.387</b> logical reads thay vì <b>3</b>.',
  trap: 'Query "có index mà vẫn chậm" trên bảng lớn từ ứng dụng Java: nghi kiểu tham số trước khi thêm index mới.',
  src: 'JDBC §3 · Indexing §7.4',
  draw: c => T(14, 34, 'Lab L6/L17, SQL collation', {bold: true, size: 14}) +
    wire(c, {call: 'ps.setString(1, code)', call2: 'unicode = true', sent: 'nvarchar(4000)', sentBad: true, col: 'CONVERT_IMPLICIT trên cột Code', result: '1.387 logical reads (quét)', bad: true})},
 {t: 'Windows collation vẫn seek được',
  p: 'Với Windows collation (<code>Latin1_General_CI_AS</code>), engine biết đổi giá trị tham số thành một khoảng seek trên cột VARCHAR, nên vẫn chỉ <b>3</b> logical reads (lab L6). Mức độ nghiêm trọng <b>phụ thuộc collation</b>.',
  trap: 'Kiểm tra collation thật trước khi kết luận: <code>SELECT collation_name FROM sys.databases</code>.',
  src: 'JDBC §3 · Indexing §7.4',
  draw: c => T(14, 34, 'Lab L6, Windows collation', {bold: true, size: 14}) +
    wire(c, {call: 'ps.setString(1, code)', call2: 'unicode = true', sent: 'nvarchar(4000)', sentBad: false, col: 'Latin1_General_CI_AS', result: '3 logical reads (vẫn seek)'})},
 {t: 'setObject(Types.VARCHAR) và @JdbcTypeCode không đổi được kiểu',
  p: 'Lab L17 đo từng cách. Khi <code>sendStringParametersAsUnicode=true</code>: <code>setString</code>, <code>setObject(i, v, Types.VARCHAR)</code> và <code>setNString</code> <b>đều gửi nvarchar(4000)</b>, đều 1.387 reads. Với Hibernate: chạy thật Hibernate 6.6.59 (lab J12 của topic Java), cả field <code>String</code> thường lẫn field <code>@JdbcTypeCode(SqlTypes.VARCHAR)</code> đều đến server dạng <code>nvarchar(4000)</code>.',
  trap: 'Lời khuyên setObject với Types.VARCHAR bị số đo bác bỏ. Lời khuyên @JdbcTypeCode cũng bị bác bỏ khi chạy Hibernate thật (lab J12).',
  src: 'JDBC §3',
  draw: c => {
    const rows = [['setString', 'nvarchar(4000)', '1.387'], ['setObject(…, Types.VARCHAR)', 'nvarchar(4000)', '1.387'], ['setNString', 'nvarchar(4000)', '1.387']];
    let out = T(14, 34, 'Lab L17, unicode = true (mặc định)', {bold: true, size: 14});
    ['Cách gán', 'Server nhận', 'Logical reads'].forEach((h, i) => { out += T(14 + i * 250, 74, h, {bold: true, size: 13}); });
    rows.forEach((r, j) => r.forEach((v, i) => { out += g(c.anim, T(14 + i * 250, 116 + j * 46, v, {size: 13, fill: i > 0 ? 'var(--acc)' : 'currentColor', bold: i > 0}), j * 0.1); }));
    return out;
  }},
 {t: 'Cách đo được có tác dụng: tắt ở mức kết nối',
  p: 'Đặt <code>sendStringParametersAsUnicode=false</code> trong connection string. Khi đó <code>setString</code> gửi <code>varchar(8000)</code>: lab L17 đo <b>3</b> logical reads. <code>setNString</code> vẫn gửi nvarchar, đúng ý: dành cho cột NVARCHAR.',
  trap: 'Đây là thay đổi cho cả kết nối, ảnh hưởng mọi câu SQL. Bước tiếp theo là cái giá phải trả nếu làm thiếu.',
  src: 'JDBC §3',
  draw: c => T(14, 34, 'Lab L17, unicode = false', {bold: true, size: 14}) +
    wire(c, {call: 'ps.setString(1, code)', call2: 'unicode = false', sent: 'varchar(8000)', col: 'Code VARCHAR(20), có index', result: '3 logical reads (seek)'})},
 {t: 'Bẫy: cột NVARCHAR chưa đánh dấu mất dấu tiếng Việt',
  p: 'Với <code>unicode=false</code>, một cột <b>NVARCHAR</b> mà code vẫn gán bằng <code>setString</code> sẽ nhận tham số <code>varchar</code>; ký tự ngoài bảng mã của collation bị thay bằng <code>?</code>. Lab L17: ghi "Nguyễn Thị Hằng" vào cột <code>NVARCHAR(50)</code> (collation bảng mã 1252), đọc lại được <b>"Nguy?n Th? H?ng"</b>, INSERT <b>không báo lỗi</b>.',
  trap: 'Cùng chuỗi ghi bằng <code>setNString</code> thì giữ nguyên. Với Hibernate 6, đánh dấu cột NVARCHAR bằng <code>@Nationalized</code>: lab J12 chạy Hibernate thật với <code>unicode=false</code>, field <code>@Nationalized</code> giữ nguyên chuỗi, field không đánh dấu mất 3 ký tự.',
  src: 'JDBC §3',
  draw: c => T(14, 34, 'Lab L17, unicode = false, cột CustomerName NVARCHAR(50)', {bold: true, size: 14}) +
    wire(c, {call: 'ps.setString(2, name)', call2: '"Nguyễn Thị Hằng"', sent: 'varchar(8000)', sentBad: true, col: 'đọc lại:', result: '"Nguy?n Th? H?ng", không lỗi', bad: true}) +
    g(c.anim, T(14, 220, 'setNString → nvarchar → "Nguyễn Thị Hằng" giữ nguyên (đo, L17)', {size: 13, bold: true, fill: 'var(--ok)'}) + T(14, 244, '@Nationalized (Hibernate 6.6) → giữ nguyên; cột NVARCHAR không đánh dấu → mất ký tự (đo, J12)', {size: 12, fill: 'var(--mute)'}), 0.3)},
 {t: 'Quy trình an toàn trước khi tắt',
  p: 'Trước khi đặt <code>sendStringParametersAsUnicode=false</code>: liệt kê <b>mọi cột NVARCHAR</b>, đánh dấu đủ (<code>@Nationalized</code> hoặc <code>setNString</code>), và thêm <b>một test ghi rồi đọc lại chuỗi có dấu</b> như lab L17 làm. Chỉ khi test đó qua mới bật trên production.',
  trap: 'Sót một cột là mất dữ liệu lặng lẽ. Test ghi rồi đọc lại là lưới an toàn bắt được lỗi này trước khi lên production.',
  src: 'JDBC §3, §2.1',
  draw: c => {
    const s = ['1. Liệt kê mọi cột NVARCHAR (sys.columns)', '2. Đánh dấu @Nationalized / dùng setNString', '3. Test ghi rồi đọc lại "Nguyễn Thị Hằng"', '4. Mới đặt sendStringParametersAsUnicode=false'];
    let out = T(14, 34, 'Thứ tự không được đảo', {bold: true, size: 14});
    s.forEach((a, i) => { out += g(c.anim, box(14, 60 + i * 62, 520, 46, i === 2 ? {stroke: 'var(--acc)', sw: 3} : {}) + T(28, 89 + i * 62, a, {size: 13}), i * 0.1); });
    return out;
  }},
];

/* Lab L17 results (JDBC §3). Cases not run in L17 are marked so instead of being guessed. */
const SENT = {'setString-true': 'nvarchar(4000)', 'setObject-true': 'nvarchar(4000)', 'setNString-true': 'nvarchar(4000)', 'setString-false': 'varchar(8000)', 'setNString-false': 'nvarchar(4000)', 'setObject-false': null};
let st = {how: 'setString', uni: 'true', col: 'varchar'};
function upd(root){
  root.querySelectorAll('[data-how]').forEach(b => b.setAttribute('aria-pressed', b.dataset.how === st.how));
  root.querySelectorAll('[data-uni]').forEach(b => b.setAttribute('aria-pressed', b.dataset.uni === st.uni));
  root.querySelectorAll('[data-col]').forEach(b => b.setAttribute('aria-pressed', b.dataset.col === st.col));
  const sent = SENT[st.how + '-' + st.uni];
  let html;
  if (!sent) html = '<p class="status mid">Chưa đo</p><p>Lab L17 không chạy setObject(…, Types.VARCHAR) với unicode = false. Khóa học không đoán kết quả.</p>';
  else if (st.col === 'varchar'){
    const ok = sent.startsWith('varchar');
    html = `<p class="status ${ok ? 'yes' : 'no'}">Server nhận ${sent}: ${ok ? '3' : '1.387'} logical reads</p><p>Cột Code VARCHAR(20) có index, database SQL collation (lab L17). ${ok ? 'Seek như mong đợi.' : 'Chuyển kiểu ngầm trên cột, mất seek.'}</p>`;
  } else {
    const lost = sent.startsWith('varchar');
    const measured = (st.how === 'setString') || (st.how === 'setNString' && st.uni === 'false');
    html = `<p class="status ${lost ? 'no' : 'yes'}">Server nhận ${sent}: ${lost ? 'đọc lại "Nguy?n Th? H?ng"' : 'giữ nguyên "Nguyễn Thị Hằng"'}</p>` +
      `<p>Cột NVARCHAR(50), collation bảng mã 1252. ${measured ? 'Đã đo ghi rồi đọc lại (lab L17).' : 'Suy ra từ kiểu tham số nvarchar; lab L17 đo ghi rồi đọc lại cho setString (cả hai cấu hình) và setNString với unicode = false.'}</p>`;
  }
  root.querySelector('#c8out').innerHTML = html;
}

CH.push({
  id: 'jdbc', short: 'Chuỗi từ Java', vb: '0 0 720 310', title: 'Từ Java: tham số chuỗi',
  hook: 'sendStringParametersAsUnicode, chuyển kiểu ngầm, setObject, @Nationalized, mất dấu tiếng Việt',
  lede: 'Một cấu hình mặc định của driver JDBC có thể làm query mất seek, và cách sửa nghe hợp lý nhất lại không có tác dụng. Chương này đi qua từng cách gán tham số với số đo từ Java thật (mssql-jdbc 12.10.2, Java 21).',
  steps,
  need: [{src: 'Chương 3', t: 'seek, scan và chuyển kiểu ngầm làm mất seek'}],
  goals: ['Biết driver gửi kiểu gì cho từng cách gán tham số', 'Chọn cách sửa có tác dụng và tránh hai cách không có tác dụng', 'Tắt sendStringParametersAsUnicode mà không làm mất dấu tiếng Việt'],
  next: 'Bạn đã đi hết tám chương. Thử vận dụng vào ba tình huống ra quyết định: UPDATE chậm sau deploy, log đầy lúc 2 giờ sáng, và báo cáo ở hệ đích lệch số.',
  nextSrc: "Reasoning cases A · Reasoning cases B · Reasoning cases C",
  extra: () => `
  <section class="band dark"><div class="wrap">
    <h2>Thử: driver gửi gì, và hậu quả là gì?</h2>
    <div class="row"><span>Cách gán:</span>${[['setString', 'setString'], ['setObject', 'setObject(…, Types.VARCHAR)'], ['setNString', 'setNString']].map(([k, n]) => `<button data-how="${k}">${n}</button>`).join('')}</div>
    <div class="row" style="margin-top:8px"><span>sendStringParametersAsUnicode:</span><button data-uni="true">true (mặc định)</button><button data-uni="false">false</button></div>
    <div class="row" style="margin-top:8px"><span>Cột đích:</span><button data-col="varchar">Code VARCHAR(20), tìm theo index</button><button data-col="nvarchar">CustomerName NVARCHAR(50), ghi rồi đọc lại</button></div>
    <div class="card" id="c8out" style="margin-top:12px"></div>
    <p class="note">Số đo lab L17 (JDBC §3): mssql-jdbc 12.10.2, Java 21, SQL Server 2022 CU28, database SQL collation.</p>
  </div></section>
  <section class="band"><div class="wrap">
    <h2>Tự kiểm tra</h2>
    ${[['Đồng nghiệp sửa query chậm bằng cách thêm <code>@JdbcTypeCode(SqlTypes.VARCHAR)</code> lên field Code. Có tác dụng không?', '<b>Không</b>, với cấu hình mặc định: chạy Hibernate 6.6.59 thật (lab J12 của topic Java), field <code>@JdbcTypeCode(VARCHAR)</code> vẫn đến server dạng <code>nvarchar(4000)</code>. Cách có tác dụng là sendStringParametersAsUnicode=false, kèm @Nationalized cho mọi cột NVARCHAR.', 'Bước 4–5'],
       ['Sau khi đặt unicode=false, khách báo tên hiển thị thành "Nguy?n". Không có lỗi nào trong log. Vì sao?', 'Cột NVARCHAR đó chưa được đánh dấu: code vẫn gán bằng setString nên server nhận varchar và thay ký tự ngoài bảng mã bằng ?. Đánh dấu @Nationalized hoặc dùng setNString, và sửa dữ liệu đã hỏng.', 'Bước 6'],
       ['Database của bạn dùng Latin1_General_CI_AS. Có cần đổi cấu hình driver không?', 'Không gấp vì hiệu năng: lab L6 vẫn seek (3 reads) với tham số nvarchar trên Windows collation. Quyết định dựa trên collation thật và plan thật.', 'Bước 3']]
      .map(([q, a, s], i) => `<details><summary>${i + 1}. ${q}</summary><p>${a}</p><p class="src">Xem lại: ${CH.refs(s)}</p></details>`).join('')}
  </div></section>`,
  init(root, save, extra){
    if (extra && extra.c8) st = extra.c8;
    root.querySelectorAll('[data-how]').forEach(b => b.addEventListener('click', () => { st.how = b.dataset.how; upd(root); save(); }));
    root.querySelectorAll('[data-uni]').forEach(b => b.addEventListener('click', () => { st.uni = b.dataset.uni; upd(root); save(); }));
    root.querySelectorAll('[data-col]').forEach(b => b.addEventListener('click', () => { st.col = b.dataset.col; upd(root); save(); }));
    upd(root);
  },
  state: () => ({c8: st}),
});
}
