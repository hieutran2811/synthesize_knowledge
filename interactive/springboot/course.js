/* Spring Boot course: topic settings read by interactive/engine/app.js. */
window.COURSE = {
  title: 'Spring Boot từ đầu',
  lede: 'Một khóa học bằng sơ đồ: mỗi ý tưởng là một hình bạn bấm qua từng bước, kèm số đo thật từ 21 thí nghiệm trên Spring Boot 4.2.1 (Spring Framework 7.1.1, Java 21). Khóa học là lối vào có dẫn dắt; khi muốn đi sâu, mỗi bước có link "Đọc thêm" tới đúng mục trong bộ tài liệu ngay trong trang này.',
  path: [
    ['Container và cấu hình', 'Chương 1–2: bean được tạo thế nào, proxy bọc gì, auto-configuration chọn gì và cấu hình nào thắng.'],
    ['Request và dữ liệu', 'Chương 3–4: thread của Tomcat, lỗi 400 hay 500, Spring Security, transaction, pool kết nối, cache.'],
    ['Việc bất đồng bộ', 'Chương 5–6: Kafka, outbox, retry, scheduler, executor của @Async, ShedLock, Spring Batch.'],
    ['Kiểm thử và vận hành', 'Chương 7–8: context cache, test che lỗi, probe, metric, graceful shutdown, CDS, Spring Cloud.'],
  ],
  docsLede: 'Dựng từ chính các file Markdown của bộ tài liệu (docs/springboot), cùng anchor với site tài liệu. Đọc theo thứ tự lộ trình, hoặc tra khi khóa học trỏ tới.',
  docsNote: 'Mốc phiên bản: Spring Boot 4.2.1, Spring Framework 7.1.1, Spring Security 7.2.1, Spring Kafka 4.2.1, Spring Batch 6.1.1, Spring Cloud 2026.0.1, Temurin 21.0.12.1. Bộ tài liệu đã qua review độc lập (mức accepted_docs); phần chưa chạy runtime được ghi trong Roadmap.',
  // Names a chapter may cite in "Đọc thêm", longest first where one is a prefix of another.
  names: [
    ['Reasoning cases', 'reasoning-cases'], ['Spring Cloud', 'spring-cloud'], ['Spring Core', 'spring-core'], ['Spring AOP', 'spring-aop'],
    ['Scheduling', 'scheduling'], ['Production', 'production'], ['Messaging', 'messaging'], ['Boot Core', 'core'], ['Security', 'spring-security'],
    ['Glossary', 'glossary'], ['Roadmap', 'roadmap'], ['Testing', 'testing'], ['Data', 'data'], ['Web', 'web'],
  ],
  order: ['roadmap', 'spring-core', 'spring-aop', 'core', 'web', 'spring-security', 'data', 'messaging', 'scheduling', 'testing',
    'production', 'spring-cloud', 'reasoning-cases', 'glossary'],
  readerCheck: 'doc-data--4-quy-tac-rollback',
};
