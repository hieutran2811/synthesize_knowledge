/* Java course: topic settings read by interactive/engine/app.js. */
window.COURSE = {
  title: 'Java từ đầu',
  lede: 'Một khóa học bằng sơ đồ: mỗi ý tưởng là một hình bạn bấm qua từng bước, kèm số đo thật từ lab trên JDK 21 (đối chiếu JDK 11) và SQL Server 2022. Khóa học là lối vào có dẫn dắt; khi muốn đi sâu, mỗi bước có link "Đọc thêm" tới đúng mục trong bộ tài liệu ngay trong trang này.',
  path: [
    ['Bên trong JVM', 'Chương 1–2: từ file .java tới mã máy, heap, GC và cấu hình mà JVM tự chọn trong container.'],
    ['Nhiều thread', 'Chương 3–4: happens-before, thread pool, CompletableFuture và virtual thread.'],
    ['Dữ liệu và chi phí', 'Chương 5–6: HashMap bên trong, cái giá của exception và cấp phát.'],
    ['Database và quyết định', 'Chương 7–8: JDBC, JPA, pool kết nối, rồi quy trình từ triệu chứng tới quyết định.'],
  ],
  docsLede: 'Dựng từ chính các file Markdown của bộ tài liệu (docs/java), cùng anchor với site tài liệu. Đọc theo thứ tự lộ trình, hoặc tra khi khóa học trỏ tới.',
  docsNote: 'Mốc phiên bản: Temurin 21.0.13.1+2 (mã nguồn tag jdk-21.0.13+9), đối chiếu Temurin 11.0.33.1+1. Thư viện chỉ gồm 17 bài đã viết lại và đã qua review độc lập (làn sóng A); các bài Java khác chưa rà soát nên không đưa vào, link tới chúng hiện dạng chữ kèm đường dẫn trong repository. Trang Glossary còn giữ bảng thuật ngữ cũ của các bài đó, có nhãn "chưa rà soát"; các thuật ngữ trong bảng ấy không dùng cho chú thích bật lên trong khóa học.',
  // Names a chapter may cite in "Đọc thêm", longest first where one is a prefix of another.
  names: [
    ['Concurrency nâng cao', 'concurrency-advanced'], ['Collections internals', 'collections-internals'], ['Runtime Data Areas', 'runtime-data-areas'],
    ['Java Memory Model', 'memory-model'], ['Performance tuning', 'performance-tuning'], ['Reasoning cases', 'reasoning-cases'],
    ['Virtual threads', 'virtual-threads'], ['JPA/Hibernate', 'jpa-hibernate'], ['Concurrency', 'concurrency'], ['ClassLoader', 'classloader'],
    ['Exceptions', 'exceptions'], ['Tổng quan', 'knowledge'], ['Glossary', 'glossary'], ['Roadmap', 'roadmap'], ['JDBC', 'jdbc'],
    ['JIT', 'jit-compiler'], ['GC', 'gc'],
  ],
  order: ['roadmap', 'knowledge', 'runtime-data-areas', 'classloader', 'jit-compiler', 'gc', 'memory-model', 'concurrency',
    'concurrency-advanced', 'virtual-threads', 'collections-internals', 'exceptions', 'performance-tuning', 'jdbc', 'jpa-hibernate',
    'reasoning-cases', 'glossary'],
  readerCheck: 'doc-gc--4-so-o-mot-tai-bon-collector',
};
