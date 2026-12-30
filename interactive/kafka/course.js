/* Kafka course: topic settings read by interactive/engine/app.js. */
window.COURSE = {
  title: 'Kafka từ đầu',
  lede: 'Một khóa học bằng sơ đồ: mỗi ý tưởng là một hình bạn bấm qua từng bước, kèm số đo thật từ 41 thí nghiệm trên Apache Kafka 4.4.0 (cùng Debezium 3.8.0, Schema Registry và ksqlDB của Confluent Platform 8.4.1). Khóa học là lối vào có dẫn dắt; khi cần chi tiết, mỗi bước trỏ thẳng tới đúng mục trong bộ tài liệu đầy đủ ngay trong trang này.',
  path: [
    ['Log, producer, consumer', 'Chương 1–3: partition và key, batch và acks, idempotence, commit offset, rebalance.'],
    ['Dữ liệu sống sót thế nào', 'Chương 4–5: segment, retention, compaction, ISR, min.insync.replicas, mất leader, unclean election.'],
    ['Tích hợp và xử lý luồng', 'Chương 6–7: Kafka Connect, Debezium, Kafka Streams, Schema Registry, ksqlDB.'],
    ['Vận hành và thiết kế', 'Chương 8: ACL, cấu hình động, record lớn, key nóng, outbox và consumer idempotent.'],
  ],
  docsLede: 'Dựng từ chính các file Markdown của bộ tài liệu (docs/kafka), cùng anchor với site tài liệu. Đọc theo thứ tự lộ trình, hoặc tra khi khóa học trỏ tới.',
  docsNote: 'Mốc phiên bản: Apache Kafka 4.4.0 (KRaft, client 4.4.0 trên Java 21), Debezium 3.8.0, Confluent Platform 8.4.1, Postgres 17.12. Phần chưa chạy runtime được ghi trong Roadmap.',
  // Names a chapter may cite in "Đọc thêm", longest first where one is a prefix of another.
  names: [
    ['Event-driven architecture', 'event-driven-architecture'], ['Cluster operations', 'cluster-operations'], ['Schema Registry', 'schema-registry'],
    ['Reasoning cases', 'reasoning-cases'], ['Kafka Streams', 'streams'], ['Architecture', 'architecture'], ['Replication', 'replication'],
    ['Production', 'production'], ['Tổng quan', 'knowledge'], ['Consumer', 'consumers'], ['Producer', 'producers'], ['Connect', 'connect'],
    ['Storage', 'storage'], ['Glossary', 'glossary'], ['Roadmap', 'roadmap'], ['ksqlDB', 'ksqldb'], ['EDA', 'event-driven-architecture'],
  ],
  order: ['roadmap', 'knowledge', 'architecture', 'producers', 'consumers', 'storage', 'replication', 'cluster-operations', 'connect',
    'schema-registry', 'streams', 'ksqldb', 'event-driven-architecture', 'production', 'reasoning-cases', 'glossary'],
  readerCheck: 'doc-replication--5-acks-mininsyncreplicas-va-quy-tac-strict-min-isr',
};
