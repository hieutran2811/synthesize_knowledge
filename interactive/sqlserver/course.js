/* SQL Server course: topic settings read by interactive/engine/app.js. */
window.COURSE = {
  title: 'SQL Server từ đầu',
  lede: 'Một khóa học bằng sơ đồ: mỗi ý tưởng là một hình bạn bấm qua từng bước, kèm số đo thật từ lab trên SQL Server 2022. Khóa học là lối vào có dẫn dắt; khi muốn đi sâu, mỗi bước có link "Đọc thêm" tới đúng mục trong bộ tài liệu đầy đủ ngay trong trang này.',
  path: [
    ['Bắt đầu', 'Chương 1–2: một UPDATE đi tới đĩa thế nào, và vì sao log đầy.'],
    ['Đọc', 'Chương 3–4: index, thống kê và vì sao optimizer chọn sai.'],
    ['Ghi đồng thời', 'Chương 5: lock, blocking, RCSI và deadlock.'],
    ['Ra khỏi database', 'Chương 6–8: CDC, backup và restore, và tham số chuỗi từ Java.'],
  ],
  docsLede: 'Dựng từ chính các file Markdown của bộ tài liệu (docs/sqlserver), cùng anchor với site tài liệu. Đọc theo thứ tự lộ trình, hoặc tra khi khóa học trỏ tới.',
  docsNote: 'Mốc phiên bản SQL Server 2022 CU28 (16.0.4335.5); phần 2025 dùng 2025 CU11. Thư viện xếp theo thứ tự nên đọc, bắt đầu từ lộ trình.',
  // Names a chapter may cite in "Đọc thêm", longest first where one is a prefix of another.
  names: [
    ['Query optimization', 'query-optimization'], ['Reasoning cases', 'reasoning-cases'], ['Linux/containers', 'linux-containers'],
    ['SQL Server 2025', '2025'], ['Data movement', 'data-movement'], ['Architecture', 'architecture'], ['Transactions', 'transactions'],
    ['Partitioning', 'partitioning'], ['Monitoring', 'monitoring-troubleshooting'], ['Indexing', 'indexing'], ['Tổng quan', 'knowledge'],
    ['Security', 'security'], ['Backup', 'backup-recovery'], ['Glossary', 'glossary'], ['Roadmap', 'roadmap'], ['HA/DR', 'ha-dr'],
    ['T-SQL', 'tsql-advanced'], ['JDBC', 'jdbc-java'],
  ],
  order: ['roadmap', 'knowledge', 'architecture', 'transactions', 'indexing', 'query-optimization', 'partitioning',
    'monitoring-troubleshooting', 'tsql-advanced', 'data-movement', 'jdbc-java', 'backup-recovery', 'ha-dr', 'security',
    'linux-containers', '2025', 'reasoning-cases', 'glossary'],
  readerCheck: 'doc-architecture--72-vlf-va-ly-do-log-khong-uoc-tai-dung',
};
