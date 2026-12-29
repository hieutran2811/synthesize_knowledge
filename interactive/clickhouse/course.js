/* ClickHouse course: topic settings read by interactive/engine/app.js. */
window.COURSE = {
  title: 'ClickHouse từ đầu',
  lede: 'Một khóa học bằng sơ đồ: mỗi ý tưởng là một hình bạn bấm qua từng bước. Khóa học là lối vào có dẫn dắt; khi muốn đi sâu, mỗi bước có link "Đọc thêm" tới đúng mục trong bộ tài liệu đầy đủ ngay trong trang này.',
  path: [
    ['Bắt đầu', 'Chương 1–2: dữ liệu nằm trên đĩa thế nào.'],
    ['Đọc', 'Chương 3: vì sao một query đọc ít hay nhiều.'],
    ['Ghi', 'Chương 4–5: OK nghĩa là gì, replica và Keeper.'],
    ['Tính', 'Chương 6–7: RAM của GROUP BY, JOIN, và số liệu mới nhất.'],
  ],
  docsLede: 'Dựng từ chính các file Markdown của bộ tài liệu (docs/clickhouse), cùng anchor với site tài liệu. Đọc theo thứ tự lộ trình, hoặc tra khi khóa học trỏ tới.',
  docsNote: 'Mốc phiên bản 25.8.1.5101-lts. Tài liệu và khóa học đều đã qua review độc lập. Thư viện xếp theo thứ tự nên đọc, bắt đầu từ lộ trình.',
  // Names a chapter may cite in "Đọc thêm", longest first where one is a prefix of another.
  names: [
    ['Cluster internals', 'cluster-internals'], ['Source walkthrough', 'source-walkthrough'], ['Storage internals', 'storage-internals'],
    ['Query execution', 'query-execution'], ['Reasoning cases', 'reasoning-cases'], ['Write path', 'write-consistency'],
    ['Fundamentals', 'fundamentals'], ['Engines', 'engines'], ['Functions', 'functions'], ['Performance', 'performance'],
    ['Lifecycle', 'lifecycle-internals'], ['SQL/types', 'sql'], ['Ingestion', 'ingestion-formats'], ['Operations', 'operations'],
    ['Security', 'security'], ['Production', 'production'], ['Số đo', 'measurements'], ['Lab', 'internals-lab'], ['Glossary', 'glossary'],
  ],
  order: ['roadmap', 'fundamentals', 'storage-internals', 'write-consistency', 'engines', 'query-execution', 'performance',
    'lifecycle-internals', 'cluster-internals', 'sql', 'functions', 'ingestion-formats', 'operations', 'security', 'production',
    'measurements', 'reasoning-cases', 'source-walkthrough', 'internals-lab', 'glossary'],
  tokens: 'E\\d+b?|[SC]\\d{2}',      // measurement ids (E1) and lab observation ids (S01, C03)
  special: (key, tok) => key === 'internals-lab' && /^[SC]\d/.test(tok) ? `#doc-${key}--quan-sat-that-ngay-2026-12-10` : null,
  readerCheck: 'doc-storage-internals--53-vi-sao-nhieu-insert-nho-la-co-hai',
};
