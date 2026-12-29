---
title: "Spring Data JPA"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-25
last_verified: null
version_scope: "Spring Boot 4.2.1 (Spring Data JPA 4.2.1, Hibernate 7.4.18, mssql-jdbc 13.6.3) trên SQL Server 2022 CU28, chạy trên JDK 21 (Temurin 21.0.12.1 trong image build `maven:3.9-eclipse-temurin-21` của lab); Spring Data JPA reference; Spring Boot và Spring Framework reference; số đo lab J28 (dblab r5), J12; khung \"Java 11 khác gì\""
source_count: 13
---

# Spring Data JPA

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [JPA/Hibernate](jpa_hibernate.md), [JDBC](jdbc.md) · Học tiếp: [Testing](../core/testing.md), [SQL Server: tối ưu truy vấn](../../sqlserver/performance/query_optimization.md).

**Bài này dành cho ai:** người viết repository `extends JpaRepository` hằng ngày, và muốn biết mỗi method sinh ra bao nhiêu câu SQL, vì sao một vòng `saveAll` chậm gấp đôi, vì sao trang cuối của danh sách chậm hơn trang đầu, và vì sao dữ liệu đôi khi được ghi xuống dù không ai gọi `save()`.

**Học xong bạn làm được:**

1. Đoán số câu SQL của các thao tác repository thường dùng, và kiểm bằng thống kê của Hibernate.
2. Chọn đúng cách lưu entity có id tự gán, cách phân trang, cách xóa hàng loạt.
3. Tránh dữ liệu cũ sau bulk update, và hiểu dirty checking cùng transaction chỉ đọc.

Đặc tả: [Spring Data JPA reference](https://docs.spring.io/spring-data/jpa/reference/). Số đo lấy từ lab **J28** (`docs/java/labs/springapp`, Spring Boot 4.2.1, Hibernate 7.4.18) chạy trên SQL Server 2022 CU28, lần chạy `t11-dblab-2026-12-25-r5`. Số câu SQL lấy từ thống kê của Hibernate (`getPrepareStatementCount`), tức số lần Hibernate **chuẩn bị** một câu lệnh JDBC; nội dung câu SQL ghi lại bằng một `StatementInspector`. Lab không bật JDBC batching, nên mỗi câu được chuẩn bị là một lần gửi tới database; khi bật batching, con số này không giảm dù số lần gửi giảm.

<span id="what-spring-data-jpa-la-gi"></span>
<span id="why-tai-sao-spring-data-jpa"></span>
<span id="how-repository-hierarchy"></span>
<span id="components-repository-interface-comparison"></span>

## 1. Spring Data JPA là gì

Ba tầng, từ dưới lên ([JPA/Hibernate §1](jpa_hibernate.md#1-jpa-hibernate-spring-data-ai-la-ai)):

- **JDBC:** gửi câu SQL tới database.
- **JPA (Hibernate):** ánh xạ entity sang bảng, quản lý persistence context, sinh SQL.
- **Spring Data JPA:** từ một **interface** bạn khai báo, sinh lúc chạy một lớp cài đặt repository gọi vào JPA.

Bạn viết `interface OrderRepo extends JpaRepository<PurchaseOrder, Long>` và có sẵn `save`, `findById`, `findAll`, phân trang, sắp xếp. Cái lợi là bớt code lặp lại; cái giá là SQL bị giấu đi sau tên method, nên phải biết mỗi method thực sự làm gì.

| Interface | Thêm gì |
|---|---|
| `Repository` | Chỉ là dấu hiệu, không có method |
| `CrudRepository`, `ListCrudRepository` | `save`, `findById`, `findAll`, `delete`...; bản `List` trả `List` thay vì `Iterable` |
| `PagingAndSortingRepository` | `findAll(Pageable)`, `findAll(Sort)` |
| `JpaRepository` | Các method riêng của JPA: `flush`, `saveAndFlush`, `deleteAllInBatch`, `getReferenceById` |

Chỉ phơi ra những method thật sự cần: một repository `extends Repository<Order, Long>` với vài method tự khai báo khó bị dùng sai hơn một `JpaRepository` có `deleteAll()`.

<span id="how-query-derivation-method-name-queries"></span>
<span id="query-derivation-keywords-reference"></span>

## 2. Truy vấn sinh từ tên method

Spring Data đọc tên method và sinh truy vấn JPQL ([reference, query methods](https://docs.spring.io/spring-data/jpa/reference/repositories/query-methods-details.html)). Lab J28 khai báo `findByStatus(String status, Pageable page)`; Hibernate 7 sinh cho SQL Server:

```sql
select top (?) po1_0.id,po1_0.customer_id,po1_0.status,po1_0.total
from purchase_order po1_0 where po1_0.status=? order by po1_0.id
```

| Từ khóa trong tên | Thành |
|---|---|
| `findBy`, `readBy`, `countBy`, `existsBy`, `deleteBy` | Loại truy vấn |
| `And`, `Or` | Kết hợp điều kiện |
| `GreaterThan`, `LessThanEqual`, `Between`, `In`, `Like`, `StartingWith`, `IsNull` | Toán tử |
| `OrderByIdAsc` | `order by` |
| `First20`, `Top20` | Giới hạn số dòng |
| `IgnoreCase` | So sánh không phân biệt hoa thường (thường bọc cột bằng `upper(...)`, làm mất index; với collation mặc định không phân biệt hoa thường của SQL Server, `upper` còn thừa vì so sánh thường đã không phân biệt) |

Tên dài hơn ba điều kiện là dấu hiệu nên chuyển sang `@Query`.

<span id="how-query-custom-queries"></span>

## 3. `@Query`: viết JPQL hoặc SQL

```java
@Query("select o from PurchaseOrder o where o.status = :status and o.total > :min")
List<PurchaseOrder> bigOrders(@Param("status") String status, @Param("min") long min);

@Query(value = "select top 10 * from purchase_order with (index(ix_status)) where status = :status", nativeQuery = true)
List<PurchaseOrder> nativeExample(@Param("status") String status);
```

JPQL làm việc với entity và field, Hibernate dịch sang SQL của database. `nativeQuery = true` gửi nguyên câu SQL, dùng khi cần tính năng riêng của SQL Server (hint, hàm cửa sổ, `MERGE`) và chấp nhận mất tính độc lập với database. Luôn dùng tham số (`:status`), không ghép chuỗi: cùng lý do với `PreparedStatement` ([JDBC §3](jdbc.md#3-preparedstatement-an-toan-va-co-plan-dung-lai)).

<span id="how-optimistic-lock-voi-spring-data-jpa"></span>

## 4. `save()`: `persist` hay `merge`, và vì sao có thể tốn gấp đôi

`save()` không biết entity là mới hay đã có. [Tài liệu](https://docs.spring.io/spring-data/jpa/reference/jpa/entity-persistence.html) ghi cách nó đoán:

1. Nếu entity có field `@Version` kiểu wrapper (`Long`, `Integer`): mới khi version là `null`.
2. Nếu không: mới khi **id là `null`**.
3. Nếu entity cài `Persistable`: hỏi `isNew()`.

Mới thì gọi `entityManager.persist(...)` (một `INSERT`). Không mới thì gọi `merge(...)`: Hibernate **`SELECT` trước** để xem bản ghi có chưa, rồi mới `INSERT` hay `UPDATE`.

Vấn đề nằm ở entity có **id do ứng dụng tự gán** (mã SKU, UUID sinh trong code, mã đơn của đối tác): id không bao giờ `null`, nên `save()` luôn đi đường `merge`. Lab J28 lưu 100 entity mới bằng `saveAll`:

| Entity | Số câu SQL cho 100 entity mới (lab J28) |
|---|---|
| Id tự gán (`String sku`), không `@Version` | **200** (mỗi entity một `SELECT` rồi một `INSERT`) |
| Cùng entity, cài `Persistable` với `isNew()` đúng | 100 |
| Id do database sinh (`IDENTITY`) | 100 |

Câu SQL đầu tiên trong trường hợp id tự gán là `select p1_0.sku,p1_0.name from product p1_0 where p1_0.sku=?`. Với nhập dữ liệu hàng loạt, đó là gấp đôi số vòng gọi tới database. Ba cách sửa:

- Thêm `@Version Long version` (vừa để Spring Data nhận ra entity mới, vừa có khóa lạc quan, [JPA/Hibernate §8](jpa_hibernate.md#8-khoa-lac-quan-va-khoa-bi-quan)).
- Cài `Persistable<ID>` với một cờ `@Transient` đặt thành `false` trong `@PostPersist` và `@PostLoad` (cách lab J28 làm).
- Với nhập hàng loạt thật lớn, đi thẳng JDBC batch hoặc bulk copy ([JDBC §5](jdbc.md#5-ghi-hang-loat-bon-cach-bon-toc-o)).

Cả `@Version` lẫn `Persistable` đổi hành vi khi khóa **đã có** trong database: `save()` giờ gọi `persist`, và lúc flush database báo vi phạm khóa chính, thay vì `merge` lặng lẽ cập nhật bản ghi cũ. Dùng chúng khi bạn biết chắc dòng là mới (nhập dữ liệu mới), hoặc bắt lỗi trùng khóa một cách tường minh. (Suy luận từ cơ chế ở trên; lab chỉ lưu entity mới.)

!!! warning "Dễ nhầm"
    "`save()` trả về chính object mình truyền vào, nên bỏ qua giá trị trả về cũng được." Khi `save()` đi đường `merge` (id tự gán, hoặc entity đã tách khỏi session), nó trả về **một object khác**: bản được quản lý. Sửa object cũ sau đó không được dirty checking. [Javadoc `CrudRepository.save`](https://docs.spring.io/spring-data/commons/docs/current/api/org/springframework/data/repository/CrudRepository.html) dặn dùng object được trả về cho các thao tác tiếp theo.

Nhớ thêm rằng id `IDENTITY` tắt batch insert của Hibernate (lab J12, [JPA/Hibernate §6](jpa_hibernate.md#6-chen-hang-loat-qua-orm-identity-tat-batching)): 100 entity là 100 lần gửi riêng.

<span id="how-pagination-sorting"></span>
<span id="real-world-usage-production"></span>
<span id="1-efficient-pagination-voi-cursor-based-vs-offset"></span>

## 5. Phân trang: `Page`, `Slice` và keyset

### 5.1 `Page` đếm, `Slice` thì không

Một method trả `Page<T>` thường chạy **hai** câu: lấy dữ liệu của trang, và **đếm** tổng số dòng để biết tổng số trang. Spring Data bỏ câu đếm khi tổng suy ra được từ chính trang vừa lấy: trang đầu có ít dòng hơn kích thước trang, hoặc một trang sau không rỗng nhưng chưa đầy ([`PageableExecutionUtils.getPage`](https://github.com/spring-projects/spring-data-commons/blob/4.2.1/src/main/java/org/springframework/data/support/PageableExecutionUtils.java), Spring Data Commons 4.2.1). Lab chỉ lấy trang đầy (25.000 dòng, trang 20 dòng), nên luôn thấy hai câu. `Slice<T>` chỉ lấy dư một dòng để biết còn trang sau không ([reference](https://docs.spring.io/spring-data/jpa/reference/repositories/query-methods-details.html)). Lab J28 trên bảng 100.000 đơn hàng:

| Kiểu trả về | Số câu SQL (lab J28) | Câu thứ hai |
|---|---|---|
| `Page<PurchaseOrder>` | 2 | `select count_big(po1_0.id) from purchase_order po1_0 where po1_0.status=?` |
| `Slice<PurchaseOrder>` | 1 | không có |

Câu đếm quét mọi dòng thỏa điều kiện, mỗi lần xem một trang. Với bảng lớn và điều kiện lọc rộng, nó thường đắt hơn chính câu lấy dữ liệu. Giao diện "cuộn vô hạn" hay nút "trang sau" không cần tổng số: dùng `Slice`.

### 5.2 Trang càng sâu càng chậm: dùng keyset

Phân trang bằng `OFFSET` bắt database **đọc rồi bỏ** mọi dòng trước trang cần lấy. Lab J28 lấy trang cuối (trang 1.249, offset 24.980) trong 25.000 đơn trạng thái `PAID`, trung vị 5 lần:

| Cách | Thời gian (lab J28) |
|---|---|
| Trang đầu, `Slice` | 1,4 ms |
| Trang cuối, `Slice` (offset 24.980) | 10,6 ms |
| Trang cuối, `Page` (offset cộng câu đếm) | 19,7 ms |
| Trang cuối bằng **keyset**: `findTop20ByStatusAndIdGreaterThanOrderByIdAsc(status, lastId)` | **1,3 ms** |

Keyset (còn gọi là phân trang theo con trỏ) nhớ id cuối của trang trước và hỏi "20 dòng tiếp theo có id lớn hơn"; database nhảy thẳng tới đó qua index, nên trang thứ một nghìn nhanh như trang đầu. Lab J28 kiểm hai cách trả về **cùng 20 dòng**.

Keyset nhanh khi database đi được theo **đúng thứ tự của khóa sắp xếp** và dừng ngay khi đủ 20 dòng. Ở lab, khóa chính clustered trên `id` đã cho thứ tự đó: database tìm tới `id > lastId` rồi đọc tiếp cho tới khi gặp đủ 20 dòng `PAID`, và vì cứ 4 đơn có một đơn `PAID`, nó chỉ đọc khoảng 80 dòng, không phải sắp xếp gì. Một lần chạy lại của reviewer đã bỏ index trên `status`, và keyset vẫn nhanh (1.177 µs so với 1.279 µs ở trang đầu). Index `(status, id)` chỉ quan trọng khi trạng thái được lọc **hiếm**: nếu chỉ 0,1% đơn là `PAID`, đi theo khóa chính phải đọc khoảng 20.000 dòng để gom 20 kết quả, còn index `(status, id)` nhảy thẳng tới đúng nhóm. Điều kiện chung: có một index mà thứ tự khớp khóa sắp xếp, và khi điều kiện lọc chọn lọc mạnh, cột lọc đứng trước khóa sắp xếp trong index đó. Lab không ghi lại plan. Thời gian là trung vị 5 lần trên một máy (một lần chạy lại của reviewer cho 1,3 / 10,1 / 18,6 / 1,3 ms), nên đọc như tỉ lệ.

<span id="how-projections-partial-data-loading"></span>
<span id="interface-projection-closed"></span>
<span id="dto-projection-recordclass"></span>
<span id="dynamic-projection"></span>

## 6. Projection: chỉ lấy các cột cần

Trả entity nghĩa là lấy mọi cột và đưa entity vào persistence context (để dirty checking, mục 8). Màn hình danh sách thường chỉ cần vài cột. Lab J28 khai báo một **interface projection đóng** (chỉ có getter của các thuộc tính có thật):

```java
interface TotalOnly { Long getId(); long getTotal(); }
List<TotalOnly> findTotalsFirst20ByStatusOrderByIdAsc(String status);
```

Hibernate sinh `select po1_0.id,po1_0.total from purchase_order po1_0 where po1_0.status=? order by po1_0.id`: không có `status`, `customer_id` (lab J28). [Tài liệu](https://docs.spring.io/spring-data/jpa/reference/repositories/projections.html) nói projection đóng cho phép tối ưu truy vấn như vậy; projection **mở** (getter dùng `@Value` với biểu thức) thì không, vì Spring không biết trước cần thuộc tính nào.

Các dạng khác:

- **DTO là record:** `List<OrderRow> findBy...` với `record OrderRow(Long id, long total)`, hoặc JPQL `select new com.example.OrderRow(o.id, o.total) from ...`.
- **Projection động:** thêm tham số `Class<T> type` (`<T> List<T> findByStatus(String status, Class<T> type)`), để người gọi chọn entity hay projection.

Kết quả projection không được quản lý: sửa nó không ghi gì xuống database. Đó thường đúng là điều bạn muốn cho dữ liệu chỉ đọc.

## 7. N+1 trên truy vấn sinh từ tên method

Quan hệ `@ManyToOne(fetch = LAZY)` chỉ nạp khi chạm tới. Lab J28 lấy 50 đơn bằng `findFirst50ByStatusOrderByIdAsc` rồi đọc tên khách hàng của từng đơn:

| Cách | Số câu SQL (lab J28) |
|---|---|
| Truy vấn sinh từ tên, quan hệ lazy | **51** (1 câu lấy đơn, 50 câu lấy khách) |
| `@EntityGraph(attributePaths = "customer")` trên `@Query` | 1 |

Đây là N+1 ([JPA/Hibernate §4](jpa_hibernate.md#4-n1-van-e-hieu-nang-so-mot)); Spring Data không gây ra nó, nhưng tên method gọn làm người ta quên rằng có quan hệ phía sau. `@EntityGraph` khai báo trên method repository yêu cầu Hibernate nạp kèm quan hệ bằng một `join`. Dấu hiệu nhận biết: số câu SQL tăng theo số dòng trả về.

Con số 51 bằng 1 cộng 50 chỉ vì 50 đơn thuộc 50 khách khác nhau. N là số **khách khác nhau**: khách đã nạp nằm sẵn trong persistence context, nên đơn thứ hai của cùng khách không sinh câu mới.

**`@EntityGraph` với quan hệ một-nhiều cộng `Pageable`.** Join một quan hệ một-nhiều nhân số dòng, nên Hibernate không cắt trang trong SQL được: nó lấy hết rồi cắt trong bộ nhớ, và ghi cảnh báo `HHH90003004` (hoặc ném lỗi nếu bật `hibernate.query.fail_on_pagination_over_collection_fetch`). Lab chỉ nạp quan hệ nhiều-một (`customer`), nên không gặp. Với quan hệ một-nhiều: lấy trang id trước rồi nạp kèm quan hệ theo danh sách id đó, hoặc dùng batch fetch (`@BatchSize`, `hibernate.default_batch_fetch_size`).

## 8. Dirty checking: sửa mà không gọi `save()`

Trong một transaction, entity đọc từ repository được persistence context **quản lý**: Hibernate nhớ trạng thái lúc đọc, và lúc commit so sánh để tự sinh `UPDATE` cho các field đã đổi. Lab J28:

| Trong transaction | Tên khách hàng trong database sau commit (lab J28) |
|---|---|
| Đọc khách hàng, `setName("changed-in-rw")`, **không gọi `save()`** | `changed-in-rw` |
| Transaction `readOnly = true`, đọc, `setName("changed-in-ro")` | vẫn `changed-in-rw` |

Dòng đầu làm nhiều người bất ngờ: một hàm "chỉ để tính toán" sửa entity cho tiện (định dạng lại tên, gán giá trị tạm) trong một method `@Transactional` sẽ **ghi** thay đổi đó xuống database. `save()` trên một entity đã được quản lý là thừa.

Dòng thứ hai: với transaction chỉ đọc, Spring báo cho Hibernate không flush, nên thay đổi bị bỏ. Javadoc của Spring gọi `readOnly` là "một gợi ý" cho hệ thống transaction bên dưới, không bảo đảm chặn ghi ([`TransactionDefinition`](https://docs.spring.io/spring-framework/docs/current/javadoc-api/org/springframework/transaction/TransactionDefinition.html)); lab J28 xác nhận hành vi với Hibernate 7.4. Đặt `@Transactional(readOnly = true)` cho các service chỉ đọc: vừa tránh ghi nhầm, vừa bỏ được chi phí so sánh lúc commit.

<span id="3-bulk-operations-voi-modifying"></span>

## 9. Thao tác hàng loạt: `@Modifying` và `deleteAll`

### 9.1 Bulk update đi vòng qua persistence context

`@Modifying @Query("update ...")` chạy thẳng một câu `UPDATE` trên database. Entity đã nạp trong persistence context **không** được cập nhật theo. [Tài liệu](https://docs.spring.io/spring-data/jpa/reference/jpa/query-methods.html) nói `EntityManager` có thể chứa entity đã lỗi thời, và Spring không tự xóa nó trừ khi bật `clearAutomatically`. Lab J28, trong một transaction:

| Bước | Trạng thái đọc lại bằng `findById` (lab J28) |
|---|---|
| Đọc đơn (status `NEW`), bulk update thành `PAID`, đọc lại | **`NEW`** (bản cũ trong persistence context) |
| Như trên với `@Modifying(clearAutomatically = true)`, đổi thành `SHIPPED` | `SHIPPED` |
| Trong database | `SHIPPED` |

Nguy hiểm hơn: nếu code sau đó sửa và lưu entity cũ, nó có thể ghi đè giá trị mà bulk update vừa đặt. Bulk update cũng bỏ qua callback của entity (`@PreUpdate`), cascade và `@Version`. Dùng nó cho thao tác hàng loạt thật sự (đánh dấu hết hạn hàng nghìn bản ghi), với `clearAutomatically = true`, và không trộn với việc sửa từng entity trong cùng transaction.

### 9.2 `deleteAll()` xóa từng dòng

Lab J28 xóa 100 dòng:

| Method | Số câu SQL (lab J28) |
|---|---|
| `deleteAll()` | **101** (một `SELECT` lấy mọi entity, rồi một `DELETE` cho mỗi entity) |
| `deleteAllInBatch()` | 1 |

`deleteAll()` nạp từng entity để chạy callback và cascade của JPA; với bảng lớn, nó nạp cả bảng vào bộ nhớ. `deleteAllInBatch()` là một câu `DELETE` duy nhất, bỏ qua callback và cascade. Chọn theo việc bạn cần callback hay không, và không bao giờ gọi `deleteAll()` trên bảng lớn. Các method `deleteBy...` sinh từ tên cũng nạp entity rồi xóa từng cái, theo cùng lý do.

<span id="how-specification-dynamic-queries"></span>

## 10. Điều kiện động: Specification

Màn hình tìm kiếm với nhiều bộ lọc tùy chọn không viết được bằng một tên method. `JpaSpecificationExecutor` nhận một `Specification<T>`, ghép các điều kiện lúc chạy bằng Criteria API ([reference, Specifications](https://docs.spring.io/spring-data/jpa/reference/jpa/specifications.html)):

```java
Specification<PurchaseOrder> spec = Specification.where(hasStatus(status)).and(minTotal(min));
Page<PurchaseOrder> page = orders.findAll(spec, pageable);
```

Mỗi bộ lọc là một hàm nhỏ dùng lại được. Vẫn cần kiểm: mỗi tổ hợp bộ lọc là một câu SQL khác, và mỗi câu cần index phù hợp ([SQL Server: indexing](../../sqlserver/fundamentals/indexing.md)). (Lab chưa đo Specification.)

<span id="how-auditing"></span>

## 11. Auditing

`@CreatedDate`, `@LastModifiedDate`, `@CreatedBy`, `@LastModifiedBy` trên field, cộng `@EntityListeners(AuditingEntityListener.class)` và `@EnableJpaAuditing`, để Spring Data tự điền thời gian và người tạo, sửa ([reference, Auditing](https://docs.spring.io/spring-data/jpa/reference/auditing.html)). Người tạo lấy từ một `AuditorAware` (thường đọc từ Spring Security). Thời gian lấy từ một `DateTimeProvider`: cấu hình nó dùng `Clock` được tiêm để test được, và lưu `Instant` thay vì `LocalDateTime` ([Date/Time §6](../core/datetime.md#6-mui-gio-mac-inh-va-vi-sao-khong-nen-phu-thuoc-vao-no)). Auditing chạy qua callback của entity, nên bulk update (mục 9.1) **không** cập nhật các field này.

<span id="how-custom-repository-implementation"></span>

## 12. Tự cài một phần repository

Khi một method cần JDBC thuần, bulk copy hay truy vấn quá phức tạp: khai báo một interface "fragment", cài nó trong lớp có hậu tố `Impl`, và cho repository kế thừa cả hai ([reference, custom implementations](https://docs.spring.io/spring-data/jpa/reference/repositories/custom-implementations.html)):

```java
interface OrderBulkOps { void importOrders(List<OrderRow> rows); }
class OrderBulkOpsImpl implements OrderBulkOps { /* JdbcTemplate.batchUpdate hoặc bulk copy */ }
interface OrderRepo extends JpaRepository<PurchaseOrder, Long>, OrderBulkOps { }
```

Code gọi vẫn thấy một repository duy nhất.

## 13. Open EntityManager in View

Với ứng dụng web, Spring Boot mặc định đăng ký `OpenEntityManagerInViewInterceptor`, giữ `EntityManager` mở suốt request để view và lớp serialize JSON vẫn nạp được quan hệ lazy ([Spring Boot reference, SQL](https://docs.spring.io/spring-boot/reference/data/sql.html)). Tiện, nhưng N+1 xảy ra ngoài service, ngay lúc Jackson duyệt object, và kết nối database bị giữ lâu hơn. Đặt `spring.jpa.open-in-view=false`, nạp đủ dữ liệu trong service (`@EntityGraph`, projection; với quan hệ một-nhiều có phân trang, xem cảnh báo ở §7), và trả DTO thay vì entity.

<span id="2-datajpatest-integration-test-voi-in-memory-db"></span>

## 14. Test repository

`@DataJpaTest` dựng phần JPA của context, mặc định dùng database nhúng và rollback mỗi test. Rollback có thể che lỗi lúc flush, và database nhúng không phải SQL Server: chi tiết và cách sửa (gọi `flush()`, Testcontainers với image của production) ở [Testing §6–7](../core/testing.md#6-test-voi-spring-slice-va-cache-context). Test nên kiểm cả **số câu SQL** của các method quan trọng: bật `hibernate.generate_statistics` trong test và assert trên `getPrepareStatementCount()`, như lab J28 làm, để N+1 hay `SELECT` thừa của `save()` làm test fail thay vì lọt lên production.

<span id="trade-offs"></span>

## 15. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| `save()` đoán mới hay cũ theo version, id hoặc `Persistable` | Spring Data reference (entity persistence) | Một method cho cả thêm và sửa | Id tự gán làm mỗi lần lưu thêm một `SELECT` (lab J28: 200 so với 100) |
| `Page` đếm, trừ khi tổng suy ra được từ trang vừa lấy | Spring Data reference (query methods), mã nguồn `PageableExecutionUtils` | Có tổng số trang cho giao diện | Một câu đếm cho mỗi trang (lab J28: `count_big`) |
| `@Modifying` không tự xóa persistence context | Spring Data reference (query methods) | Không vứt bỏ thay đổi chưa flush của người dùng | Đọc ra dữ liệu cũ (lab J28: `NEW` thay vì `PAID`) |
| `deleteAll()` nạp rồi xóa từng entity | Spring Data reference | Chạy callback và cascade của JPA | 101 câu cho 100 dòng (lab J28) |
| Dirty checking tự ghi entity đã sửa | Đặc tả JPA (persistence context) | Không phải gọi `save()` cho entity đang quản lý | Sửa "tạm" cũng bị ghi (lab J28) |
| `readOnly` chỉ là gợi ý | Javadoc `TransactionDefinition` | Mỗi hệ transaction tự tối ưu | Hành vi phụ thuộc cài đặt; với Hibernate 7.4 thì không flush (lab J28) |
| Open EntityManager in View mặc định với web | Spring Boot reference | Lazy loading "cứ chạy" trong view | N+1 ngoài service, kết nối giữ lâu |

## 16. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| Nhập dữ liệu bằng `saveAll` chậm gấp đôi dự kiến | Id tự gán, `save()` đi đường `merge` (`SELECT` trước mỗi `INSERT`) | Bật thống kê Hibernate; thấy `select ... where id=?` trước mỗi `INSERT` |
| Danh sách chậm dần khi lật trang | `OFFSET` sâu, và câu đếm của `Page` | So thời gian trang đầu và trang cuối; chuyển sang keyset |
| Số câu SQL tăng theo số dòng trả về | N+1 trên quan hệ lazy | Thống kê Hibernate; thêm `@EntityGraph` (quan hệ một-nhiều có phân trang: xem §7) |
| Log có `HHH90003004`, một trang nạp rất nhiều dòng | `@EntityGraph`/`join fetch` quan hệ một-nhiều cùng `Pageable`: phân trang trong bộ nhớ | Lấy trang id trước, hoặc batch fetch |
| Đọc lại thấy giá trị cũ sau bulk update | Persistence context giữ entity đã lỗi thời | Thêm `clearAutomatically = true`, hoặc đọc trong transaction mới |
| Dữ liệu bị đổi dù không ai gọi `save()` | Dirty checking trong transaction ghi | Tìm chỗ gọi setter trên entity trong method `@Transactional` |
| `deleteAll()` hết bộ nhớ hoặc chạy rất lâu | Nạp cả bảng rồi xóa từng dòng | Dùng `deleteAllInBatch()` hoặc `@Modifying` delete |
| `LazyInitializationException` khi `open-in-view=false` | Quan hệ lazy đọc ngoài transaction | Nạp trong service bằng `@EntityGraph` hoặc projection |
| Ngày tạo, sửa không cập nhật | Thay đổi đi qua bulk update, bỏ qua callback auditing | Kiểm câu `@Modifying` liên quan |

## 17. Tự giải thích theo Feynman

1. Vì sao lưu 100 sản phẩm có mã SKU do ứng dụng tự đặt tốn 200 câu SQL, còn 100 khách hàng có id tự tăng chỉ tốn 100?
2. Khi nào nên trả `Slice` thay vì `Page`, và cái giá là gì?
3. Vì sao lấy trang cuối bằng keyset (1,3 ms) nhanh gần bằng trang đầu, trong khi `OFFSET` tốn 10,6 ms, dù cả hai trả về cùng 20 dòng?
4. Một service gọi `orderRepo.markExpired()` (một `@Modifying` update), rồi đọc lại một đơn trong cùng transaction và thấy trạng thái cũ. Giải thích và sửa.
5. Một method `@Transactional` tính báo cáo, trong lúc tính có gọi `customer.setName(name.trim())` để hiển thị cho đẹp. Sau đó dữ liệu khách hàng trong database đổi. Vì sao, và nên viết lại thế nào?
6. **Dự đoán (chưa chạy trong lab):** thêm `@EntityGraph(attributePaths = "items")` (quan hệ một-nhiều tới các dòng của đơn) cho một method trả `Page<PurchaseOrder>`, rồi lấy trang 20 đơn trên bảng 100.000 đơn. Câu SQL lấy bao nhiêu dòng, và bạn thấy gì trong log? Ghi dự đoán trước khi đọc đáp án.
7. **Phát biểu sai, hãy bác bỏ:** "`Page` luôn chạy câu đếm, nên đổi sang `Slice` là trang nào cũng nhanh."
8. **Đổi một dữ kiện:** xóa index trên `status` rồi chạy lại phép đo keyset của lab J28. Keyset còn nhanh gần bằng trang đầu không?

**Sai câu nào thì đọc lại:** câu 1 → §4 · câu 2 → §5.1 · câu 3 → §5.2 · câu 4 → §9.1 · câu 5 → §8 · câu 6 → §7 · câu 7 → §5 · câu 8 → §5.2.

??? note "Đáp án"
    1. `save()` coi entity là mới khi id là `null` (nếu không có `@Version`). SKU tự đặt không bao giờ `null`, nên `save()` gọi `merge`, và `merge` phải `SELECT` để biết bản ghi đã có chưa rồi mới `INSERT` (lab J28: 200 câu). Id tự tăng là `null` trước khi lưu, nên đi thẳng `persist` (100 câu). Sửa bằng `@Version Long` hoặc `Persistable` (lab J28: 100 câu).
    2. Khi giao diện không cần tổng số trang (cuộn vô hạn, nút "trang sau"). `Page` chạy thêm một câu đếm mỗi lần (lab J28: 2 câu so với 1), và câu đếm quét mọi dòng thỏa điều kiện. Cái giá của `Slice`: không biết tổng số dòng và tổng số trang.
    3. `OFFSET 24980` bắt database đọc rồi bỏ 24.980 dòng trước khi trả 20 dòng. Keyset hỏi `id > lastId`, nên database tìm thẳng vị trí đó qua index rồi đọc 20 dòng, y như trang đầu (lab J28: 1,3 ms so với 1,4 ms ở trang đầu).
    4. Bulk update chạy thẳng trên database; entity đã nạp trong persistence context không được cập nhật, nên `findById` trả bản cũ (lab J28: `NEW` thay vì `PAID`). Sửa: `@Modifying(clearAutomatically = true)`, hoặc chạy bulk update ở transaction riêng và không sửa từng entity trong cùng transaction.
    5. Entity đọc trong transaction được quản lý; lúc commit, dirty checking thấy `name` đã đổi và tự sinh `UPDATE` (lab J28: thay đổi được ghi dù không gọi `save()`). Viết lại: tính báo cáo trong `@Transactional(readOnly = true)` (lab J28: không ghi), và định dạng dữ liệu trên một DTO hay projection thay vì trên entity.
    6. Câu SQL không còn `OFFSET ... FETCH`: nó lấy **mọi** đơn thỏa điều kiện kèm mọi dòng của chúng, rồi Hibernate cắt 20 đơn trong bộ nhớ, và log có cảnh báo `HHH90003004`. Với 100.000 đơn, đó là hàng trăm nghìn dòng cho một trang 20 đơn. Join một-nhiều nhân số dòng, nên `OFFSET` theo dòng không còn khớp với "20 đơn" (§7). (Suy luận từ cơ chế; lab chỉ nạp quan hệ nhiều-một.)
    7. Sai cả hai vế. `Page` bỏ câu đếm khi tổng suy ra được từ trang vừa lấy (trang chưa đầy). Và `Slice` chỉ bỏ câu đếm, không bỏ được `OFFSET`: lab J28 đo trang cuối bằng `Slice` vẫn mất 10,6 ms so với 1,4 ms ở trang đầu. Trang sâu nhanh là nhờ keyset, không nhờ `Slice`.
    8. Vẫn nhanh. Một lần chạy lại của reviewer bỏ index trên `status` và đo keyset 1.177 µs so với 1.279 µs ở trang đầu. Lý do: khóa chính clustered trên `id` đã sắp đúng thứ tự `ORDER BY id`, nên database tìm tới `id > lastId` rồi đọc tiếp cho tới khi đủ 20 dòng `PAID`; với 25% số đơn là `PAID`, đó là khoảng 80 dòng. Kết luận sẽ đổi nếu `PAID` hiếm: khi đó đi theo khóa chính phải đọc rất nhiều dòng mới gom đủ 20, và index `(status, id)` mới tạo ra khác biệt (§5.2). Câu hỏi đúng không phải "có index trên cột lọc không" mà là "có index nào cho đi theo thứ tự sắp xếp và dừng sớm không".

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (kiểu id, có hay không index, quan hệ nhiều-một hay một-nhiều, transaction chỉ đọc hay ghi) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 18. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-dblab-2026-12-25-r5`; r4 trước đó có một kiểm tra sai vì bộ dò không nhận ra `count_big`):

```bash
python docs/java/labs/run_db_lab.py --run --output artifacts/runs/<run-id> --only J28 --docker-data D:/
```

Runner khởi động SQL Server 2022 trong một container và một container Maven chung mạng, build `docs/java/labs/springapp` (Spring Boot 4.2.1), rồi chạy `lab.SpringDataLab`. Mật khẩu SA sinh cho mỗi lần chạy và đưa cho chương trình Java qua stdin; container SQL Server nhận nó qua một env-file tạm, xóa ngay sau khi container khởi động, nên trong lúc chạy nó vẫn đọc được bằng `docker inspect` trên máy đó. Kết quả đã xóa mật khẩu. Chương trình in số câu SQL và câu SQL của: ba cách lưu 100 entity, `Page` và `Slice`, bốn cách lấy trang, N+1 và `@EntityGraph`, projection, `deleteAll` và `deleteAllInBatch`, bulk update có và không có `clearAutomatically`, dirty checking với transaction ghi và chỉ đọc.

Tự thử thêm (chưa chạy trong lab): thêm `@Version Long version` vào `Product` và xác nhận `saveAll` còn 100 câu; bật `hibernate.jdbc.batch_size=50` cho entity có id tự gán cộng `Persistable`, và đếm số lần gửi bằng một proxy JDBC (datasource-proxy), log batch của Hibernate hay Extended Events của SQL Server (không phải bằng `getPrepareStatementCount`, vì con số đó không đổi khi gộp lô), để thấy số lần gửi giảm tiếp.

!!! note "Java 11 khác gì"
    Spring Boot 3 trở lên cần Java 17, nên dự án Java 11 thường ở Spring Boot 2.7 với Spring Data JPA 2.7, Hibernate 5.6 và namespace `javax.persistence` thay cho `jakarta.persistence`. Cơ chế trong bài (cách `save()` đoán entity mới, `Page` đếm, `@Modifying` không tự xóa persistence context, `deleteAll()` xóa từng entity, dirty checking) đã có từ các bản đó, nhưng số câu và câu SQL ở đây đo trên Spring Boot 4.2.1 và Hibernate 7.4; `ListCrudRepository` chỉ có từ Spring Data 3.0. Lab J28 chạy trên JDK 21.

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 19. Học tiếp

- [JPA/Hibernate](jpa_hibernate.md): persistence context, N+1, batching, khóa.
- [Testing](../core/testing.md): test repository với database thật.
- [SQL Server: tối ưu truy vấn](../../sqlserver/performance/query_optimization.md): đọc plan của câu SQL mà Hibernate sinh ra.
