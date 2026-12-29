---
title: "Spring Boot Data Layer – Deep Dive"
topic: springboot
level: mixed
review_status: in_review
content_updated: 2026-12-28
last_verified: null
version_scope: "Spring Boot 4.2.1, Spring Framework 7.1.1, Spring Data 2026.1.1 (Spring Data JPA 4.2.1), Hibernate 7.4.18, HikariCP 7.1.0, Java 21; có khung Boot 2.7 / 3.x khác gì"
source_count: 11
---
# Spring Boot Data Layer – Deep Dive

> Thuật ngữ: [glossary](glossary.md) · Đọc trước: [Spring AOP](spring_aop.md), [JDBC](../java/data/jdbc.md), [JPA/Hibernate](../java/data/jpa_hibernate.md) · Học tiếp: [Spring Data JPA](../java/data/spring_data_jpa.md), [Spring Boot Messaging](springboot_messaging.md)

**Bài này dành cho ai:** người viết service có `@Transactional`, dùng Spring Data JPA và cache trong Spring Boot. Người mới đọc mục 1–4 theo thứ tự. Người đã đi làm đọc mục 4–5 (rollback và propagation), mục 7 (sự kiện sau commit), mục 9 (open-in-view) và mục 11 (cache).

**Học xong bạn làm được:**

1. Đoán đúng một method `@Transactional` sẽ commit hay rollback khi có exception, kể cả khi exception bị bắt ở tầng trên.
2. Tính được pool kết nối tối thiểu để REQUIRES_NEW không làm ứng dụng treo.
3. Chọn cấu hình cache và open-in-view phù hợp, và biết cái giá của mặc định.

**Nguồn:** [Spring Boot 4.2 – SQL databases](https://docs.spring.io/spring-boot/4.2/reference/data/sql.html), [Caching](https://docs.spring.io/spring-boot/4.2/reference/io/caching.html), [Data access how-to](https://docs.spring.io/spring-boot/4.2/how-to/data-access.html), [Application properties](https://docs.spring.io/spring-boot/4.2/appendix/application-properties/index.html), [Spring Framework 7.1 – Rolling back](https://docs.spring.io/spring-framework/reference/7.1/data-access/transaction/declarative/rolling-back.html), [Transaction propagation](https://docs.spring.io/spring-framework/reference/7.1/data-access/transaction/declarative/tx-propagation.html), [Transaction-bound events](https://docs.spring.io/spring-framework/reference/7.1/data-access/transaction/event.html), [`TransactionSynchronization` javadoc](https://docs.spring.io/spring-framework/docs/7.1.1/javadoc-api/org/springframework/transaction/support/TransactionSynchronization.html), [Cache annotations](https://docs.spring.io/spring-framework/reference/7.1/integration/cache/annotations.html), [HikariCP](https://github.com/brettwooldridge/HikariCP), [HikariCP – About pool sizing](https://github.com/brettwooldridge/HikariCP/wiki/About-Pool-Sizing). Số đo: lab B11, B12, B13 trong [run_lab.py](labs/run_lab.py) (project `labs/webapp`, H2 trong bộ nhớ), lần chạy `t12-lab-2026-12-28-r5`; lab B3 của bài [Spring AOP](spring_aop.md); lab J23–J28 của topic Java.

---

## 1. Data layer gồm những mảnh nào

<span id="what-data-layer-la-gi"></span>
<span id="why-vi-sao-can-thiet-ke-rieng"></span>
<span id="components-cac-manh-ghep-chinh"></span>
<span id="when-chon-cong-cu-nao"></span>
<span id="muc-luc"></span>

Khi bạn thêm `spring-boot-starter-data-jpa` và một driver database, Spring Boot dựng một chuỗi bốn mảnh. Mỗi mảnh có mặc định riêng, và phần lớn sự cố production nằm ở chỗ nối giữa chúng:

| Mảnh | Spring Boot tạo | Việc chính | Mặc định đáng nhớ |
|---|---|---|---|
| `DataSource` | `HikariDataSource` | Giữ sẵn kết nối tới database, cho mượn và nhận lại | 10 kết nối, chờ tối đa 30 giây (mục 2) |
| Transaction manager | `JpaTransactionManager` | Mở, commit, rollback; gắn kết nối vào thread hiện tại | Rollback chỉ với unchecked exception (mục 4) |
| JPA provider | Hibernate (`EntityManagerFactory`) | Ánh xạ object ↔ bảng, persistence context, dirty checking | open-in-view bật (mục 9) |
| Repository | Spring Data JPA | Sinh cài đặt từ interface | Xem bài [Spring Data JPA](../java/data/spring_data_jpa.md) |

Chọn công cụ truy cập dữ liệu theo việc:

| Việc | Công cụ |
|---|---|
| CRUD trên đồ thị object, nghiệp vụ nhiều quy tắc | JPA + Spring Data JPA |
| Báo cáo, SQL phức tạp, cần kiểm soát từng câu | `JdbcClient`/`JdbcTemplate`, hoặc jOOQ |
| Nạp hàng loạt lớn | JDBC batch hoặc bulk copy ([JDBC](../java/data/jdbc.md)) |
| Ứng dụng reactive toàn bộ | R2DBC (mục 14) |

Hai cách có thể dùng chung trong một ứng dụng và chung một transaction, vì cả hai lấy kết nối gắn trên thread từ cùng một `DataSource`.

## 2. Pool kết nối HikariCP

Mở kết nối database tốn hàng chục mili giây (TCP, TLS, xác thực). Pool giữ sẵn một số kết nối mở và cho mượn. Lab B11 đọc cấu hình mà Spring Boot tạo:

| Thuộc tính (`spring.datasource.hikari.*`) | Mặc định (B11, r5) | Nghĩa |
|---|---|---|
| `maximum-pool-size` | 10 | Số kết nối tối đa |
| `minimum-idle` | 10 | Số kết nối nhàn rỗi giữ sẵn (bằng max: pool cố định) |
| `connection-timeout` | 30000 ms | Chờ mượn kết nối bao lâu trước khi báo lỗi |
| `idle-timeout` | 600000 ms | Đóng kết nối nhàn rỗi thừa sau 10 phút |
| `max-lifetime` | 1800000 ms | Thay kết nối sau 30 phút, kể cả khi đang tốt |
| `keepalive-time` | 120000 ms | Kiểm kết nối nhàn rỗi mỗi 2 phút |
| `leak-detection-threshold` | 0 (tắt) | Cảnh báo khi một kết nối bị mượn quá lâu |

Bao nhiêu kết nối là đủ? Wiki của HikariCP đưa điểm xuất phát `số kết nối ≈ số nhân CPU × 2 + số đĩa hiệu dụng` **của máy database**, rồi đo tải thật quanh con số đó. Nhiều kết nối hơn không làm database xử lý nhanh hơn: database chỉ có từng ấy nhân CPU, và thêm kết nối chỉ thêm tranh chấp. Đổi lại, nhớ phép nhân ở phía ứng dụng: 10 instance × 10 kết nối là 100 kết nối tới database, có thể vượt giới hạn của database.

Pool 10 kết nối đứng sau 200 worker thread của Tomcat (bài [Web](springboot_web.md)), hay hàng nghìn virtual thread, là chuyện bình thường, miễn là mỗi request chỉ giữ kết nối trong thời gian ngắn. Mục 5, 8 và 9 là ba cách làm request giữ kết nối lâu hơn bạn nghĩ.

## 3. `@Transactional` làm gì

Một method `@Transactional` được gọi qua proxy (bài [Spring AOP](spring_aop.md)). Proxy nhờ transaction manager:

1. Mượn một kết nối từ pool, tắt auto-commit, gắn kết nối (và `EntityManager`) vào thread hiện tại.
2. Gọi method thật. Mọi repository và `JdbcTemplate` trên thread đó dùng chung kết nối đã gắn.
3. Method trả về bình thường thì commit; ném exception thì xét quy tắc rollback (mục 4).
4. Trả kết nối về pool.

Vì đi qua proxy nên mọi giới hạn ở bài AOP áp dụng nguyên vẹn: gọi qua `this` không có transaction mới, method `final` không được bọc (lab B2, B3).

## 4. Quy tắc rollback

Lab B11 cho mỗi method lưu một dòng rồi ném exception, sau đó đếm xem dòng còn không:

| Method | Exception | Dòng còn lại (B11, r5) |
|---|---|---|
| `@Transactional` | `IllegalStateException` (unchecked) | 0: rollback |
| `@Transactional` | `Exception` tự định nghĩa (checked) | **1: commit** |
| `@Transactional(rollbackFor = Exception.class)` | Cùng exception checked | 0: rollback |

Mặc định của Spring là **chỉ rollback với `RuntimeException` và `Error`**. Lý do lịch sử: checked exception được coi là "kết quả nghiệp vụ dự kiến" mà người gọi xử lý được. Hệ quả thực tế: method khai báo `throws IOException`, ghi dữ liệu một nửa rồi lỗi I/O, vẫn commit nửa đó. Hoặc đặt `rollbackFor` cho rõ, hoặc dùng exception unchecked cho lỗi nghiệp vụ.

Bắt exception trong method rồi không ném lại cũng là commit: proxy không thấy exception nào.

**Exception bị bắt ở tầng trên vẫn rollback toàn bộ.** Lab B11: method ngoài (`REQUIRED`) lưu một dòng, gọi method trong (`REQUIRED`, cùng transaction) và method trong ném exception, method ngoài bắt exception rồi chạy tiếp:

| Ca | Người gọi nhận | Dòng của method ngoài | Dòng của method trong |
|---|---|---|---|
| Method trong `REQUIRED` | **`UnexpectedRollbackException`** lúc commit | 0 | 0 |
| Method trong `REQUIRES_NEW` | Thành công | 1 | 0 |

Ở ca đầu, khi exception đi qua proxy của method trong, transaction chung bị đánh dấu "chỉ được rollback". Method ngoài bắt exception và tưởng mọi việc ổn, nhưng lúc commit, Spring thấy dấu đó, rollback hết, và ném `UnexpectedRollbackException` để báo rằng việc commit bạn yêu cầu đã không xảy ra.

!!! warning "Dễ nhầm"
    `try { inner.save(); } catch (Exception e) { log.warn(...); }` **không** cô lập lỗi của `inner` khi hai method chung transaction. Muốn phần của `inner` lỗi mà phần ngoài vẫn commit, `inner` phải có transaction riêng (`REQUIRES_NEW`, xem cái giá ở mục 5), hoặc phải kiểm tra điều kiện trước để không cần ném exception.

## 5. Propagation và cái giá của REQUIRES_NEW

Propagation quyết định method làm gì khi đã có, hoặc chưa có, transaction trên thread:

| Propagation | Đã có transaction | Chưa có |
|---|---|---|
| `REQUIRED` (mặc định) | Tham gia | Mở mới |
| `REQUIRES_NEW` | **Tạm treo transaction cũ, mở transaction mới với kết nối mới** | Mở mới |
| `NESTED` | Savepoint trong transaction cũ. Với `JpaTransactionManager` phải bật `nestedTransactionAllowed` (mặc định `false`), và savepoint chỉ lùi dữ liệu trên kết nối JDBC, không lùi các entity JPA đang nhớ | Mở mới |
| `SUPPORTS` | Tham gia | Chạy không transaction |
| `MANDATORY` | Tham gia | Ném exception |
| `NOT_SUPPORTED` | Tạm treo, chạy không transaction | Chạy không transaction |
| `NEVER` | Ném exception | Chạy không transaction |

`REQUIRES_NEW` cần **kết nối thứ hai** trong khi kết nối thứ nhất vẫn bị giữ bởi transaction đang tạm treo. Lab B11 cho 2 luồng chạy cùng lúc, mỗi luồng giữ một transaction rồi gọi một method `REQUIRES_NEW`, `connection-timeout` đặt 1 giây:

| Pool | Kết quả (B11, r5) | Thời gian |
|---|---|---|
| 2 kết nối | Cả hai luồng lỗi `CannotCreateTransactionException` (gốc `SQLTransientConnectionException`) | 1007 ms |
| 3 kết nối | Cả hai thành công | 34 ms |

Với pool 2, mỗi luồng giữ một kết nối và chờ kết nối thứ hai mà không bao giờ có: một dạng deadlock, chỉ được giải khi hết `connection-timeout`. Với mặc định 30 giây, request treo 30 giây rồi lỗi. Wiki của HikariCP cho công thức tối thiểu để không bao giờ kẹt:

```
pool tối thiểu = Tn × (Cm − 1) + 1
Tn: số thread tối đa cùng dùng database, Cm: số kết nối tối đa một thread giữ cùng lúc
```

Lab khớp công thức: Tn = 2, Cm = 2 cho ra 3. Với 200 worker thread của Tomcat và một tầng `REQUIRES_NEW`, con số là 201, xa hơn mặc định 10. Thực tế thì giới hạn số thread được vào đoạn code đó, hoặc tránh `REQUIRES_NEW` trên đường xử lý request chính (ví dụ ghi audit sau commit, mục 7).

## 6. Isolation và `readOnly`

`@Transactional(isolation = ...)` mặc định là `DEFAULT`, tức mức của database (thường là READ COMMITTED; SQL Server và PostgreSQL đều vậy). Chỉ đổi khi bạn hiểu hiện tượng nào cần chặn; bài [SQL Server: transaction](../sqlserver/fundamentals/transactions.md) giải thích các mức và cái giá.

`readOnly = true` là một **gợi ý**, mỗi tầng hiểu theo cách riêng. Với JPA, Spring báo cho Hibernate không flush, nên thay đổi trên entity bị bỏ qua thay vì ghi xuống. Lab J27 của topic Java đo: sửa entity trong transaction `readOnly` không ghi gì ([Spring Data JPA](../java/data/spring_data_jpa.md#8-dirty-checking-sua-ma-khong-goi-save)). Nhờ vậy Hibernate bỏ được bước so sánh snapshot, và một số driver hay `DataSource` định tuyến có thể gửi truy vấn sang bản sao chỉ đọc.

## 7. Sự kiện sau commit: `@TransactionalEventListener`

Bài toán: sau khi đơn hàng được lưu, gửi email hoặc ghi audit, nhưng chỉ khi đơn thực sự commit. `@TransactionalEventListener` (mặc định pha `AFTER_COMMIT`) giữ sự kiện lại và chỉ gọi listener sau khi transaction commit. Lab B11:

| Tình huống | Kết quả (B11, r5) |
|---|---|
| Method phát sự kiện rồi ném exception (rollback) | Listener **không** được gọi |
| Method phát sự kiện và commit | Listener được gọi 1 lần |
| Listener gọi `repository.save(audit)`, không có annotation transaction | Listener thấy "có transaction đang hoạt động", **nhưng dòng audit không được lưu** (0 dòng) |
| Listener có `@Transactional(propagation = REQUIRES_NEW)` | Dòng audit được lưu (1 dòng) |
| Listener có `@Transactional` (REQUIRED) | Ứng dụng **không khởi động**: `@TransactionalEventListener method must not be annotated with @Transactional unless when declared as REQUIRES_NEW or NOT_SUPPORTED` |

Hàng thứ ba là bẫy nguy hiểm nhất, vì không có lỗi nào. Javadoc của `TransactionSynchronization.afterCommit` giải thích: lúc này transaction **đã commit xong**, nhưng tài nguyên của nó vẫn còn gắn trên thread. Code truy cập dữ liệu sẽ "tham gia" vào transaction cũ, và sẽ không có lần commit nào nữa. Câu lưu nằm trong persistence context rồi biến mất. Javadoc khuyên dùng `REQUIRES_NEW` cho mọi thao tác transaction trong giai đoạn này, và Spring 6.1+ chặn ngay lúc khởi động cách khai báo `REQUIRED`.

Hai giới hạn còn lại của cách này: listener chạy **sau** commit, nên nếu ứng dụng chết giữa chừng thì sự kiện mất; và listener mặc định chạy đồng bộ trên thread của request. Cần độ tin cậy (gửi message ra Kafka, gọi hệ thống khác) thì dùng mẫu outbox: ghi sự kiện vào bảng trong **cùng** transaction, rồi một tiến trình khác gửi đi ([Messaging](../java/core/messaging.md#8-ghi-db-va-gui-message-outbox)).

## 8. Transaction dài và lời gọi ra ngoài

Mỗi transaction giữ một kết nối từ lúc bắt đầu tới lúc kết thúc. Gọi HTTP sang dịch vụ khác, gửi email, hay chờ người dùng **bên trong** transaction nghĩa là giữ kết nối (và có thể cả khóa dòng) trong suốt thời gian chờ. Với pool 10, mười request như vậy là đủ để mọi request khác phải chờ.

Cách làm: đọc dữ liệu cần thiết trong một transaction ngắn, gọi ra ngoài **không** trong transaction, rồi ghi kết quả trong một transaction ngắn khác. Nếu cần nhất quán giữa database và hệ thống ngoài, dùng outbox (mục 7) hoặc thiết kế bù trừ (saga), không kéo dài transaction database.

## 9. Open-in-view: mặc định giữ kết nối suốt request

Spring Boot bật `spring.jpa.open-in-view=true` theo mặc định. Nó mở một `EntityManager` từ đầu tới cuối mỗi request web, để controller và tầng hiển thị đọc được quan hệ lazy sau khi transaction của service đã xong. Lab B13 đo cái giá của sự tiện lợi đó:

| Đo | open-in-view bật (mặc định) | `open-in-view=false` |
|---|---|---|
| Controller không có `@Transactional`, đọc `author.books.size()` (lazy) | 200, `books=2` | 500 (lab chỉ ghi mã trạng thái; nguyên nhân là lần đọc lazy sau khi persistence context đã đóng, tức `LazyInitializationException`, suy ra từ cơ chế, không bắt tên exception) |
| 8 request đồng thời, mỗi request 1 truy vấn nhanh rồi 400 ms việc khác | **8 kết nối bị mượn cùng lúc** | 0 kết nối bị mượn trong lúc chờ |
| Log lúc khởi động | WARN: `spring.jpa.open-in-view is enabled by default...` | Không có |

Hàng thứ hai là lý do nên tắt. Với open-in-view, kết nối bị giữ từ truy vấn đầu tiên cho tới khi response được ghi xong, kể cả 400 ms không đụng database. Mười request chậm như vậy là hết pool mặc định. Spring Boot biết điều này nên in cảnh báo mỗi lần khởi động cho tới khi bạn đặt giá trị tường minh.

Tắt open-in-view thì phải lấy đủ dữ liệu trong service: trả DTO, dùng `join fetch` hoặc `@EntityGraph` cho đúng quan hệ cần. Lỗi `LazyInitializationException` xuất hiện ngay khi thử, thay vì một vấn đề hiệu năng âm thầm ở production.

## 10. Hiệu năng truy vấn JPA: N+1, projection, truy vấn động

<span id="1-jpa-n1-problem-solutions"></span>
<span id="11-reproduce-n1"></span>
<span id="12-solution-1-join-fetch-jpql"></span>
<span id="13-solution-2-entitygraph"></span>
<span id="14-solution-3-batch-fetching-hibernate"></span>
<span id="15-solution-4-fetchfetchmodesubselect"></span>
<span id="16-hibernate-statistics-diagnose"></span>
<span id="2-projections"></span>
<span id="21-interface-projection-closed"></span>
<span id="22-interface-projection-open-dynamic-spel"></span>
<span id="23-dto-projection-class-based"></span>
<span id="24-dynamic-projection"></span>
<span id="25-native-query-projection"></span>
<span id="3-specifications-querydsl"></span>
<span id="31-specification-pattern-composable-dynamic-queries"></span>
<span id="32-querydsl-more-powerful-compile-time-safe"></span>

Phần này đã được viết và đo kỹ trong topic Java (lab J12 dùng Hibernate 6.6.59 trên SQL Server; lab J28 dùng Spring Boot 4.2.1 và Hibernate 7.4.18). Đọc ở đó thay vì lặp lại ở đây:

| Chủ đề | Số đo chính | Đọc |
|---|---|---|
| N+1 và cách sửa (`join fetch`, `@EntityGraph`, batch fetch) | 100 đơn hàng: lazy 101 câu SQL, `join fetch` 1 câu, batch fetch 25 là 5 câu (lab J12) | [JPA/Hibernate §4](../java/data/jpa_hibernate.md#4-n1-van-e-hieu-nang-so-mot) |
| `save()` gọi `persist` hay `merge` | Id tự gán: 200 câu SQL cho 100 dòng (lab J28) | [Spring Data JPA §4](../java/data/spring_data_jpa.md) |
| Phân trang `Page`, `Slice`, keyset | Trang cuối: 19,7 / 10,6 / 1,3 ms (lab J28) | [Spring Data JPA §5](../java/data/spring_data_jpa.md#5-phan-trang-page-slice-va-keyset) |
| Projection (interface, DTO, động) | Chỉ lấy cột cần | [Spring Data JPA §6](../java/data/spring_data_jpa.md) |
| Truy vấn động: Specification | — | [Spring Data JPA §10](../java/data/spring_data_jpa.md) |

Bật thống kê Hibernate (`spring.jpa.properties.hibernate.generate_statistics=true`) trong test để đếm số câu SQL của một request; đó là cách rẻ nhất để bắt N+1 trước khi lên production.

## 11. Cache: mặc định của Spring Boot và các bẫy

<span id="4-spring-cache-deep-dive"></span>
<span id="41-basic-setup"></span>
<span id="42-cache-annotations"></span>
<span id="43-redis-cache-configuration-ttl-per-cache"></span>
<span id="44-multi-level-cache-l1-caffeine-l2-redis"></span>
<span id="45-cache-key-generation"></span>
<span id="46-cache-serialization-null-safety"></span>

Spring có một lớp trừu tượng cho cache: đặt `@Cacheable("prices")` lên method, proxy kiểm cache trước khi gọi method thật, lần sau cùng tham số thì trả giá trị đã lưu. Khóa mặc định tạo từ tham số (`SimpleKey`). Nhà cung cấp thật (bộ nhớ, Caffeine, Redis) nằm sau interface `CacheManager`.

Lab B12 đo với cấu hình Spring Boot chọn khi chỉ có `spring-boot-starter-cache` và `@EnableCaching`:

| Đo | Kết quả (B12, r5) |
|---|---|
| `CacheManager` Boot chọn | `ConcurrentMapCacheManager`, mỗi cache là một `ConcurrentHashMap` |
| Gọi `price(id)` với 100.000 id khác nhau | Cache giữ **100.000** mục: không giới hạn kích thước, không hết hạn |
| Gọi hai lần qua proxy / qua `this` | Method thật chạy 1 lần / **2 lần** |
| Method trả `null`, gọi hai lần | Chạy 1 lần: **`null` được cache**. Thêm `unless = "#result == null"` thì chạy 2 lần |
| Người gọi sửa `List` nhận từ cache | Lần gọi sau nhận **chính object đã bị sửa** |
| `userName(7)` và `userAge(7)` cùng cache `"users"` | Lần thứ hai ném **`ClassCastException`**: hai method dùng chung khóa `7` |
| `@CacheEvict` trên method ném exception | Không xóa (method thật không chạy lại sau đó). Với `beforeInvocation = true` thì xóa |
| Không có `@EnableCaching` | Không có proxy, không có `CacheManager`, method chạy mỗi lần |

Đọc bảng theo từng hệ quả:

- **Mặc định không dùng được cho production.** Cache không giới hạn sẽ lớn mãi theo số khóa khác nhau tới khi hết heap, và dữ liệu không bao giờ hết hạn. Thêm Caffeine vào classpath thì Spring Boot chọn Caffeine; đặt `spring.cache.caffeine.spec=maximumSize=10000,expireAfterWrite=10m`. Chạy nhiều instance cần dữ liệu thống nhất thì dùng Redis, đặt `spring.cache.redis.time-to-live` (mặc định không bao giờ hết hạn).
- **Cache trong bộ nhớ trả về chính object.** Người gọi sửa nó là sửa cho mọi người gọi sau. Trả object bất biến (`record`, `List.copyOf`). Redis thì không có vấn đề này vì mỗi lần đọc là một bản giải tuần tự hóa mới, nhưng đổi lại tốn chi phí tuần tự hóa và class phải tương thích qua các lần deploy.
- **Tên cache là không gian khóa.** Hai method khác nhau dùng chung tên cache và cùng tham số sẽ ghi đè lên nhau. Mỗi method một tên cache, hoặc đặt `key` tường minh.
- **Self-invocation** giống `@Transactional`: gọi qua `this` không qua cache.
- **Xóa cache khi cập nhật thất bại**: mặc định chỉ xóa sau khi method thành công, nên dữ liệu cũ vẫn trong cache; thường đó là điều bạn muốn, vì database cũng chưa đổi.

Cache hai tầng (Caffeine cục bộ trước Redis) giảm độ trễ nhưng thêm bài toán làm mất hiệu lực bản cục bộ trên mọi instance; chỉ dùng khi đã đo được Redis là chỗ nghẽn.

## 12. Nhiều DataSource và tách đọc/ghi

<span id="5-multiple-datasources"></span>
<span id="51-two-datasources-configuration"></span>
<span id="52-routing-datasource-readwrite-splitting"></span>

Khi bạn tự khai báo một bean `DataSource`, auto-configuration của Spring Boot lùi lại (lab B6 của bài [Spring Boot Core](springboot_core.md)). Với hai database, bạn khai báo cả hai, đánh dấu một cái `@Primary` (cái mà JPA và các bean không chỉ định sẽ dùng), và với mỗi database cần JPA riêng thì khai báo `EntityManagerFactory` và transaction manager riêng, kèm `@EnableJpaRepositories` trỏ đúng package. Transaction không tự trải qua hai database; mỗi `@Transactional` chỉ thuộc về một transaction manager (chỉ định bằng `transactionManager = "..."`).

Tách đọc/ghi sang bản sao: `AbstractRoutingDataSource` chọn `DataSource` thật theo một khóa (ví dụ transaction có `readOnly` hay không). Bọc nó trong `LazyConnectionDataSourceProxy` để việc chọn diễn ra ở câu SQL đầu tiên, khi cờ `readOnly` đã được đặt, chứ không phải lúc transaction mở. Nhớ độ trễ sao chép: đọc từ bản sao ngay sau khi ghi có thể chưa thấy dữ liệu mới. Lab chưa đo mục này; nội dung theo tài liệu Spring Boot và Spring Framework.

## 13. Migration schema: Flyway và Liquibase

<span id="6-flyway-liquibase"></span>
<span id="61-flyway"></span>
<span id="62-liquibase"></span>

Thêm Flyway hoặc Liquibase vào classpath, Spring Boot chạy migration lúc khởi động, trước khi JPA dùng database. Khi có công cụ migration, `spring.jpa.hibernate.ddl-auto` mặc định là `none`; chỉ với database nhúng và không có công cụ migration thì mặc định mới là `create-drop` (theo tài liệu thuộc tính của Spring Boot). Không dùng `ddl-auto=update` ở production: Hibernate không xóa cột, không đổi kiểu an toàn, và không có lịch sử thay đổi.

Ba quy tắc khi deploy không dừng dịch vụ: thay đổi theo kiểu **mở rộng rồi thu hẹp** (thêm cột mới, ghi cả hai, chuyển đọc, rồi mới xóa cột cũ ở một lần deploy sau) vì bản cũ và bản mới chạy song song trong lúc deploy; không sửa file migration đã chạy; và migration dài (thêm index trên bảng lớn) nên chạy riêng, ngoài lúc khởi động ứng dụng, vì nhiều instance cùng khởi động sẽ chờ nhau qua khóa của công cụ migration.

## 14. R2DBC: truy cập dữ liệu reactive

<span id="7-r2dbc-reactive-data"></span>
<span id="71-setup"></span>
<span id="72-entity-repository"></span>
<span id="73-r2dbcentitytemplate-complex-queries"></span>
<span id="74-reactive-transaction"></span>
<span id="75-handling-relations-in-r2dbc"></span>

R2DBC là driver non-blocking cho database quan hệ, đi cùng WebFlux. Nó không phải JPA: không có lazy loading, không có persistence context, không tự ánh xạ quan hệ; bạn tự viết truy vấn và tự ghép dữ liệu liên quan. Transaction dùng `@Transactional` trên method trả `Mono`/`Flux` hoặc `TransactionalOperator`, và chạy theo context reactive chứ không theo thread. Chỉ chọn R2DBC khi cả ứng dụng đã reactive (bài [Reactive](../java/core/reactive.md#8-spring-webflux-webclient-va-r2dbc)); với Spring MVC, JDBC cộng virtual thread đơn giản hơn nhiều.

## 15. Vì sao thiết kế như vậy

<span id="compare-trade-offs"></span>

| Thiết kế | Vì sao | Cái giá |
|---|---|---|
| Transaction gắn vào thread | Mọi repository trên thread tự dùng chung kết nối, không phải truyền tham số | Không sang thread khác; `@Async` có transaction riêng |
| Chỉ rollback với unchecked exception | Checked exception được coi là kết quả nghiệp vụ dự kiến | Lỗi I/O khai báo `throws` vẫn commit phần đã ghi |
| Lỗi ở method con đánh dấu cả transaction | Không commit một nửa đơn vị công việc | Bắt exception ở tầng trên không cứu được (mục 4) |
| REQUIRES_NEW dùng kết nối mới | Transaction con độc lập thật sự | Cần pool lớn hơn; dễ kẹt (mục 5) |
| Open-in-view bật mặc định | Người mới không gặp `LazyInitializationException` | Mỗi request giữ một kết nối tới hết (mục 9) |
| Cache mặc định là `ConcurrentHashMap` | Chạy ngay không cần thư viện | Không giới hạn, không hết hạn (mục 11) |

## 16. Bảng chẩn đoán

<span id="production-checklist"></span>
<span id="bang-quyet-inh-nhanh"></span>

| Triệu chứng | Nghi phạm | Kiểm tra |
|---|---|---|
| `SQLTransientConnectionException ... request timed out after 30000ms` | Pool cạn: transaction dài, open-in-view, REQUIRES_NEW lồng, hoặc rò kết nối | Metric `hikaricp.connections.pending` và `.active`; bật `leak-detection-threshold` tạm thời |
| Ứng dụng treo đúng 30 giây rồi lỗi dưới tải | REQUIRES_NEW với pool nhỏ (mục 5) | Thread dump: thread chờ trong `HikariPool.getConnection` khi đang giữ transaction |
| `UnexpectedRollbackException` | Method con chung transaction ném exception, tầng trên bắt | Tìm `catch` quanh lời gọi service có `@Transactional` |
| Dữ liệu ghi một nửa vẫn commit | Exception checked, hoặc exception bị nuốt | `rollbackFor`; tìm `catch` không ném lại |
| Ghi trong listener sau commit không thấy trong database | `@TransactionalEventListener` thiếu `REQUIRES_NEW` | Thêm `@Transactional(propagation = REQUIRES_NEW)` |
| `LazyInitializationException` sau khi tắt open-in-view | Controller đọc quan hệ lazy | Trả DTO, `join fetch` trong service |
| Heap tăng dần, nhiều `ConcurrentHashMap` lớn | Cache mặc định không giới hạn | Heap dump; chuyển sang Caffeine có `maximumSize` |
| `ClassCastException` từ method `@Cacheable` | Hai method chung tên cache và khóa | Tách tên cache |
| Dữ liệu cache "tự đổi" | Người gọi sửa object lấy từ cache trong bộ nhớ | Trả object bất biến |

Checklist trước khi lên production: đặt `spring.jpa.open-in-view=false`; kích thước pool tính theo số thread và độ sâu REQUIRES_NEW; `connection-timeout` ngắn hơn timeout của request; cache có giới hạn và thời hạn; có test đếm số câu SQL cho các endpoint chính; migration bằng Flyway hoặc Liquibase, không `ddl-auto`.

## 17. Tự kiểm tra kiểu Feynman

1. Giải thích bằng lời thường vì sao method `@Transactional` ném `IOException` vẫn commit dữ liệu đã ghi.
2. Method ngoài bắt exception của method trong (cùng transaction) rồi chạy tiếp. Vì sao người gọi vẫn nhận exception, và dữ liệu nào còn lại?
3. Ứng dụng có tối đa 50 thread cùng dùng database, mỗi thread giữ tối đa 2 kết nối cùng lúc do REQUIRES_NEW. Pool tối thiểu bao nhiêu để không bao giờ kẹt?
4. Vì sao open-in-view làm pool cạn nhanh hơn, dù số câu SQL không đổi?
5. Kể ba lý do cache mặc định của Spring Boot không nên dùng ở production.
6. **Dự đoán (chưa chạy trong lab):** lab B11, ca pool, nhưng hai luồng gọi method `REQUIRES_NEW` **không** từ bên trong transaction nào. Với pool 2 kết nối, kết quả thế nào?
7. **Phát biểu sai:** "Listener `@TransactionalEventListener` chạy sau commit nên mọi thứ nó ghi đều được lưu." Sửa lại cho đúng.
8. **Đổi một dữ kiện (chưa chạy trong lab):** lab B12 dùng Redis làm cache thay cho `ConcurrentMapCacheManager`. Ca "người gọi sửa `List` từ cache" cho kết quả gì?

**Sai câu nào thì đọc lại:** câu 1, 2 → mục 4; câu 3, 6 → mục 5; câu 4 → mục 9; câu 5, 8 → mục 11; câu 7 → mục 7.

??? note "Đáp án"
    1. Spring chỉ rollback mặc định với `RuntimeException` và `Error`; `IOException` là checked exception, được coi là kết quả dự kiến mà người gọi xử lý. Lab B11: method ném exception checked giữ lại 1 dòng; thêm `rollbackFor = Exception.class` thì 0 dòng. (Đã đo.)
    2. Exception đi qua proxy của method trong đánh dấu transaction chung là "chỉ được rollback". Method ngoài bắt exception nhưng lúc commit Spring thấy dấu đó, rollback tất cả, và ném `UnexpectedRollbackException`. Lab B11: cả dòng của method ngoài lẫn method trong đều là 0. (Đã đo.)
    3. Theo công thức của HikariCP: 50 × (2 − 1) + 1 = 51 kết nối. (Tính theo công thức; lab kiểm công thức ở quy mô Tn = 2, Cm = 2.)
    4. Open-in-view giữ kết nối từ truy vấn đầu tiên tới khi response ghi xong, kể cả thời gian không dùng database. Lab B13: 8 request, mỗi request một truy vấn nhanh rồi 400 ms việc khác, giữ 8 kết nối cùng lúc; tắt open-in-view thì 0. (Đã đo.)
    5. Không giới hạn kích thước (lab B12: 100.000 mục cho 100.000 khóa), không hết hạn, và trả về chính object nên người gọi sửa được dữ liệu trong cache. Ngoài ra không chia sẻ giữa các instance. (Ba ý đầu đã đo; ý cuối là tính chất của cache trong bộ nhớ.)
    6. Suy luận, chưa đo: cả hai thành công. Không có transaction ngoài nên không luồng nào giữ kết nối trong lúc chờ kết nối thứ hai; mỗi luồng chỉ cần một kết nối, pool 2 là đủ. (Suy luận từ công thức với Cm = 1.)
    7. Lúc `AFTER_COMMIT`, transaction đã commit nhưng tài nguyên còn gắn trên thread; code ghi dữ liệu "tham gia" transaction đã xong và không có commit nào nữa. Lab B11: listener thấy có transaction đang hoạt động nhưng dòng audit không được lưu; thêm `REQUIRES_NEW` thì lưu được. (Đã đo.)
    8. Suy luận, chưa đo: lần gọi sau nhận `List` chỉ có `"a"`, không có phần người gọi thêm vào. Redis lưu bản tuần tự hóa, mỗi lần đọc giải tuần tự hóa thành object mới, nên sửa object đã nhận không ảnh hưởng tới cache. (Suy luận từ cách Redis lưu dữ liệu.)

**Sau khi đối chiếu:** nếu sai câu 2, 6 hoặc 7, hãy vẽ dòng thời gian của một request: lúc nào mượn kết nối, lúc nào commit, lúc nào trả kết nối, và code của bạn chạy ở điểm nào trên dòng đó.

## 18. Thử trên máy

```bash
python docs/springboot/labs/run_lab.py --run --output artifacts/runs/t12-lab-<ngày>-r1 --only B11,B12,B13
```

Kết quả chính (r5): exception checked commit 1 dòng; bắt lỗi của method con `REQUIRED` cho `UnexpectedRollbackException` và mất cả hai dòng; pool 2 với REQUIRES_NEW lỗi sau 1007 ms, pool 3 xong trong 34 ms; ghi trong listener sau commit mất nếu thiếu `REQUIRES_NEW`; cache mặc định giữ 100.000 mục; open-in-view giữ 8 kết nối cho 8 request chậm. Thử thêm: câu 6 ở mục 17.

!!! note "Boot 2.7 / 3.x khác gì"
    - **Boot 2.7:** `javax.persistence`, Hibernate 5.6; `spring.jpa.open-in-view` cũng bật mặc định kèm cảnh báo; Spring 5.3 cho phép `@Transactional` (REQUIRED) trên `@TransactionalEventListener` mà không báo lỗi, nên bẫy ghi mất ở mục 7 xảy ra im lặng.
    - **Boot 3.0–3.5:** `jakarta.persistence`, Hibernate 6.x; từ Spring 6.1 (Boot 3.2), khai báo `@Transactional` REQUIRED trên listener bị chặn lúc khởi động. `JdbcClient` có từ Spring 6.1.
    - **Boot 4 (Spring 7, Hibernate 7.x):** module auto-configuration tách riêng (`spring-boot-jdbc`, `spring-boot-hibernate`, `spring-boot-data-jpa`...); HikariCP 7.x. Các mặc định trong bài (pool 10, timeout 30 giây, open-in-view bật, cache `ConcurrentMapCacheManager`) đo trên 4.2.1.

## Học tiếp

<span id="ghi-chu-chu-e-tiep-theo"></span>

- [Spring Data JPA](../java/data/spring_data_jpa.md): repository, phân trang, dirty checking, có số đo.
- [JPA/Hibernate](../java/data/jpa_hibernate.md): persistence context, N+1, khóa.
- [Spring Boot Messaging](springboot_messaging.md): gửi message sau khi ghi dữ liệu.
