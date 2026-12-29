---
title: "JPA & Hibernate"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-25
last_verified: null
version_scope: "Jakarta Persistence 3.1, Hibernate ORM 6.6.59.Final trên JDK 21; số đo lab J12 với SQL Server 2022 CU28 và mssql-jdbc 12.10.2; tài liệu Hibernate 6.6 (nguồn asciidoc nhánh 6.6)"
source_count: 2
---

# JPA & Hibernate

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [JDBC](jdbc.md) · Học tiếp: [Spring Data JPA](spring_data_jpa.md), [SQL Server từ Java](../../sqlserver/integration/jdbc_java.md).

**Bài này dành cho ai:** người dùng Spring Data JPA hay Hibernate hằng ngày nhưng thấy "ORM chậm" mà không rõ vì sao, hoặc từng gặp `LazyInitializationException`, N+1, batch insert không batch.

**Học xong bạn làm được:**

1. Giải thích persistence context: entity được quản lý, dirty checking, flush.
2. Phát hiện N+1 bằng số câu SQL, và chọn cách sửa: `join fetch`, entity graph, batch fetch, DTO projection.
3. Biết vì sao batch insert không chạy với id IDENTITY, và kiểu tham số chuỗi Hibernate thực sự gửi lên database.

Số đo lấy từ lab **J12** (`docs/java/labs/run_db_lab.py`): Hibernate **6.6.59.Final** chạy thật trên Java 21.0.12.1 (image `maven:3.9-eclipse-temurin-21`) với SQL Server 2022 CU28, đếm câu SQL bằng Hibernate statistics và đọc khai báo tham số trong plan cache của SQL Server.

<span id="what-jpa-hibernate-la-gi"></span>
<span id="why-tai-sao-jpahibernate"></span>

## 1. JPA, Hibernate, Spring Data: ai là ai

| Tầng | Là gì |
|---|---|
| **JPA** (Jakarta Persistence) | Đặc tả: annotation `@Entity`, `EntityManager`, JPQL |
| **Hibernate** | Cài đặt phổ biến nhất của JPA, có thêm tính năng riêng (`@BatchSize`, `@Nationalized`…) |
| **Spring Data JPA** | Sinh repository từ interface, chạy trên JPA ([Spring Data JPA](spring_data_jpa.md)) |
| **JDBC** | Mọi thứ trên cuối cùng đều là câu SQL qua JDBC ([JDBC](jdbc.md)) |

ORM đổi việc viết SQL tay lấy việc phải **biết SQL nào được sinh ra**. Hầu hết vấn đề hiệu năng của JPA là sinh ra quá nhiều câu SQL, không phải câu SQL chậm.

<span id="how-entity-mapping"></span>
<span id="basic-mapping"></span>
<span id="relationships"></span>

## 2. Ánh xạ entity

```java
@Entity
class PurchaseOrder {
    @Id Integer id;
    @ManyToOne(fetch = FetchType.LAZY) Customer customer;     // nên đặt LAZY rõ ràng
    int amount;
}
```

Quan hệ `@ManyToOne` và `@OneToOne` mặc định là **EAGER** theo đặc tả JPA; `@OneToMany`, `@ManyToMany` mặc định LAZY. Đặt mọi quan hệ thành LAZY rồi nạp có chủ đích khi cần (§4) là quy tắc an toàn: EAGER không cho bạn chọn, và thường sinh JOIN hoặc truy vấn thừa ở mọi chỗ nạp entity.

<span id="how-entity-lifecycle"></span>
<span id="how-persistence-context-first-level-cache"></span>
<span id="flush-modes"></span>

## 3. Persistence context: Hibernate nhớ gì trong một session

Mỗi `Session`/`EntityManager` có một **persistence context**: bảng các entity nó đang quản lý, theo id.

| Trạng thái | Nghĩa |
|---|---|
| Transient | Object mới `new`, Hibernate chưa biết |
| Managed | Trong persistence context; mọi thay đổi field được tự phát hiện |
| Detached | Từng được quản lý, session đã đóng |
| Removed | Đã đánh dấu xóa, sẽ `DELETE` lúc flush |

Ba hệ quả:

- **Cache cấp 1:** `find(Order.class, 1)` hai lần trong một session chỉ chạy một câu SELECT.
- **Dirty checking:** sửa field của entity managed rồi commit là có `UPDATE`, không cần gọi `save`. Cái giá: lúc flush, Hibernate so từng entity với bản chụp ban đầu; session giữ hàng chục nghìn entity thì flush chậm và tốn bộ nhớ.
- **Flush:** Hibernate gom thay đổi và gửi SQL lúc commit, hoặc trước một truy vấn có thể bị ảnh hưởng (`FlushMode.AUTO`). Vì vậy `persist` không có nghĩa là đã có `INSERT`.

<span id="how-n1-problem-quan-trong-nhat"></span>

## 4. N+1: vấn đề hiệu năng số một

Nạp 100 đơn hàng, rồi đọc tên khách hàng của từng đơn:

```java
List<PurchaseOrder> orders = s.createQuery("from PurchaseOrder o where o.id <= 100", PurchaseOrder.class).list();
for (PurchaseOrder o : orders) o.getCustomer().getName();    // mỗi khách hàng chưa nạp: một SELECT
```

**Lab J12,** 100 đơn thuộc 100 khách hàng khác nhau, đếm số câu SQL bằng `Statistics.getPrepareStatementCount()`:

| Cách nạp | Số câu SQL |
|---|---|
| LAZY mặc định, đọc từng `getCustomer().getName()` | **101** (1 lấy đơn + 100 lấy khách) |
| `join fetch o.customer` trong JPQL | **1** |
| `hibernate.default_batch_fetch_size = 25` | **5** (1 + 100 / 25) |

Đây là "N+1" ([tài liệu Hibernate, Fetching](https://github.com/hibernate/hibernate-orm/blob/6.6/documentation/src/main/asciidoc/userguide/chapters/fetching/Fetching.adoc)). Mỗi câu nhanh, nhưng 100 lượt đi về mạng cộng lại thành độ trễ lớn, và nó tăng theo dữ liệu: 1.000 đơn là 1.001 câu.

<span id="fix-1-join-fetch-jpql"></span>
<span id="fix-2-entitygraph"></span>
<span id="fix-3-batchsize-hibernate"></span>
<span id="fix-4-dto-projection-tot-nhat-cho-reporting"></span>

| Cách sửa | Khi dùng | Lưu ý |
|---|---|---|
| `join fetch` | Biết chắc cần quan hệ đó cho truy vấn này | `join fetch` collection kèm phân trang: Hibernate lấy hết rồi phân trang trong bộ nhớ, kèm cảnh báo trong log |
| `@EntityGraph` (Spring Data) | Muốn chọn quan hệ cần nạp theo từng method repository | Cùng cơ chế với `join fetch` |
| Batch fetch (`default_batch_fetch_size` hoặc `@BatchSize`) | Lưới an toàn chung cho cả ứng dụng | Vẫn nhiều câu hơn `join fetch`, nhưng không còn tăng theo N |
| DTO projection (`select new OrderView(o.id, c.name) ...`) | Báo cáo, danh sách chỉ đọc | Không có entity managed: không dirty checking, ít bộ nhớ |

**Phát hiện N+1:** bật `hibernate.generate_statistics` trong môi trường thử và so số câu SQL với kỳ vọng (lab J12 dùng đúng cách này), hoặc log SQL kèm đếm theo request.

<span id="1-avoid-lazyinitializationexception"></span>

### 4.1 `LazyInitializationException` và bẫy proxy

Quan hệ LAZY được thay bằng một **proxy** (class con do Hibernate sinh). Gọi method của proxy khi session còn mở thì Hibernate nạp dữ liệu; session đã đóng thì ném `LazyInitializationException`. Sửa bằng cách nạp đủ trong transaction (§4), không phải bằng "open session in view" kéo dài session qua cả tầng web.

**Bẫy ít người biết, lab J12 đo được:** proxy chặn **lời gọi method**, không chặn **truy cập field**. Trên một `PurchaseOrder` vừa nạp, `o.customer.name` (đọc thẳng field) trả về `null`, còn `o.getCustomer().getName()` trả về "Khách 1". Đọc field trực tiếp chỉ xảy ra khi code nằm cùng class hoặc cùng package với entity (field không `private`, `equals`/`hashCode` viết tay so `other.name`): luôn dùng getter khi đối tượng có thể là proxy.

<span id="how-jpql-vs-criteria-api-vs-native-sql"></span>
<span id="jpql-java-persistence-query-language"></span>
<span id="criteria-api-type-safe-dynamic-queries"></span>
<span id="native-sql-khi-jpql-khong-u"></span>
<span id="compare-jpql-vs-criteria-api-vs-native-sql"></span>

## 5. JPQL, Criteria, SQL thuần

| | JPQL | Criteria API | SQL thuần (native query) |
|---|---|---|---|
| Viết theo | Entity và field | Code Java, kiểm tra kiểu | Bảng và cột |
| Hợp với | Truy vấn cố định | Truy vấn ghép động (bộ lọc tùy chọn) | Tính năng riêng của database (window function, hint, CTE đệ quy) |
| Nhược điểm | Không có mọi tính năng SQL | Dài, khó đọc | Mất tính độc lập database, kết quả không tự thành entity managed |

## 6. Chèn hàng loạt qua ORM: IDENTITY tắt batching

Với `hibernate.jdbc.batch_size`, Hibernate gom các câu INSERT thành batch JDBC. Nhưng tài liệu Hibernate ghi rõ: *"Hibernate disables insert batching at the JDBC level transparently if you use an identity identifier generator"* ([Batching](https://github.com/hibernate/hibernate-orm/blob/6.6/documentation/src/main/asciidoc/userguide/chapters/batch/Batching.adoc)). Lý do: với cột IDENTITY, database mới sinh id, nên Hibernate phải chạy từng INSERT ngay để lấy id cho entity.

**Lab J12,** `persist` 2.000 entity trong một transaction, `batch_size = 50`, đo hai lần:

| Chiến lược id | Câu lệnh chuẩn bị | Thời gian |
|---|---|---|
| `GenerationType.IDENTITY` | 2.000 | 463 / 410 ms |
| `GenerationType.SEQUENCE`, `allocationSize = 50` | 42 / 41 | **51 / 37 ms** |

Với SEQUENCE, Hibernate lấy trước một khối 50 id (một câu gọi sequence cho mỗi 50 entity), rồi gửi INSERT theo lô: nhanh khoảng 10 lần. Chọn chiến lược id là quyết định thiết kế bảng: bảng ghi nhiều theo lô nên dùng sequence; bảng ít ghi thì IDENTITY tiện hơn. Ghi hàng chục nghìn dòng trở lên thì cân nhắc JDBC batch trực tiếp ([JDBC §5](jdbc.md#5-ghi-hang-loat-bon-cach-bon-toc-o)).

## 7. Kiểu tham số chuỗi: Hibernate thực sự gửi gì

Mặc định, driver SQL Server gửi chuỗi dạng `nvarchar` (chi tiết và hậu quả ở [SQL Server từ Java §3](../../sqlserver/integration/jdbc_java.md#3-kieu-tham-so-co-index-ma-van-scan)). **Lab J12** đọc khai báo tham số trong plan cache của SQL Server cho các truy vấn Hibernate:

| Cấu hình | Ánh xạ field | Server nhận |
|---|---|---|
| Driver mặc định | `String code` | `(@P0 nvarchar(4000))` |
| Driver mặc định | `@JdbcTypeCode(SqlTypes.VARCHAR) String code` | `(@P0 nvarchar(4000))`: **annotation không đổi được kiểu** |
| `sendStringParametersAsUnicode=false` | `String code` | `(@P0 varchar(8000))` |

Và với `sendStringParametersAsUnicode=false`, ghi chuỗi "Nguyễn Thị Hằng" rồi đọc lại:

| Cột | Ánh xạ | Kết quả |
|---|---|---|
| `NVARCHAR(50)` | `@Nationalized String name` | Giữ nguyên |
| `NVARCHAR(50)` | `String text` (không đánh dấu) | **Mất 3 ký tự thành `?`**, không có lỗi nào |

Quy trình đúng khi cần tham số `varchar` (cột `VARCHAR` có index, collation kiểu SQL): đặt `sendStringParametersAsUnicode=false` ở URL kết nối, đánh dấu **mọi** field ánh xạ cột `NVARCHAR` bằng `@Nationalized`, và giữ một test ghi rồi đọc lại chuỗi có dấu.

<span id="how-optimistic-vs-pessimistic-locking"></span>
<span id="optimistic-locking-version"></span>
<span id="pessimistic-locking"></span>

## 8. Khóa lạc quan và khóa bi quan

```java
@Version Long version;     // Hibernate thêm "WHERE version = ?" vào UPDATE và tăng version
```

**Lạc quan (`@Version`):** không khóa lúc đọc; lúc ghi, nếu ai đó đã đổi dòng (version khác) thì `UPDATE` ảnh hưởng 0 dòng và Hibernate ném `OptimisticLockException`. Hợp khi xung đột hiếm (sửa hồ sơ khách hàng). Trên SQL Server, cột `ROWVERSION` làm việc này ở phía database ([SQL Server Transactions §6.2](../../sqlserver/fundamentals/transactions.md#62-rowversion-optimistic-concurrency)).

**Bi quan (`LockModeType.PESSIMISTIC_WRITE`):** khóa dòng ngay lúc đọc (`SELECT ... FOR UPDATE`, trên SQL Server là hint `UPDLOCK`). Hợp khi xung đột thường xuyên và phải xếp hàng (trừ tồn kho của sản phẩm bán chạy). Giữ transaction ngắn.

<span id="how-inheritance-mapping"></span>

## 9. Ánh xạ kế thừa

| Chiến lược | Bảng | Truy vấn đa hình | Ghi chú |
|---|---|---|---|
| `SINGLE_TABLE` (mặc định) | Một bảng, cột phân loại | Nhanh nhất | Cột của lớp con phải cho phép `NULL` |
| `JOINED` | Một bảng mỗi lớp | Cần JOIN | Chuẩn hóa, ghi chậm hơn |
| `TABLE_PER_CLASS` | Một bảng mỗi lớp cụ thể | Cần `UNION` | Hiếm khi đáng |

<span id="trade-offs"></span>

## 10. Vì sao thiết kế như vậy

| Quyết định | Lý do được công bố | Suy luận của tác giả |
|---|---|---|
| Persistence context với dirty checking | Đặc tả JPA: entity managed được đồng bộ lúc flush | Code nghiệp vụ không phải gọi `update`; cái giá là chi phí so sánh và bộ nhớ theo số entity |
| Proxy cho quan hệ LAZY | Tài liệu Hibernate (fetching) | Hoãn truy vấn tới lúc cần; sinh ra N+1 và `LazyInitializationException` khi dùng không có chủ đích |
| IDENTITY tắt insert batching | Tài liệu Hibernate (batching) | Đúng đắn hơn nhanh: id phải có ngay sau `persist` |

<span id="real-world-usage-production"></span>
<span id="2-hibernate-statistics-debug-n1"></span>
<span id="3-soft-delete-voi-sqldelete"></span>

## 11. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân hay gặp | Bằng chứng, cách sửa |
|---|---|---|
| Một trang danh sách chạy hàng trăm câu SQL | N+1 (lab J12: 101 câu) | Statistics; `join fetch` hoặc batch fetch |
| `LazyInitializationException` | Đọc quan hệ LAZY sau khi session đóng | Nạp đủ trong transaction; DTO projection |
| Giá trị `null` lạ trên quan hệ vừa nạp | Đọc field thẳng trên proxy (lab J12) | Dùng getter |
| Batch insert không nhanh hơn | Id IDENTITY (lab J12: 2.000 câu) | SEQUENCE với `allocationSize`, hoặc JDBC batch |
| Truy vấn theo mã chuỗi quét cả index | Tham số `nvarchar` trên cột `VARCHAR` (lab J12) | §7 |
| Flush chậm, heap lớn trong job nạp dữ liệu | Session giữ quá nhiều entity | `flush()` + `clear()` theo lô; hoặc `StatelessSession` |

Xóa mềm (`@SQLDelete` + `@SQLRestriction` trong Hibernate 6) đổi `DELETE` thành `UPDATE deleted = true` và lọc tự động; nhớ rằng mọi truy vấn native và báo cáo phải tự lọc theo cột đó.

!!! note "Java 11 khác gì"
    Hibernate 6 cần Java 11 trở lên và dùng namespace `jakarta.persistence` (Hibernate 5 dùng `javax.persistence`): nâng Spring Boot 2 lên 3 là đổi toàn bộ import. Các cơ chế trong bài (N+1, batching, kiểu tham số) giống nhau trên Java 11 và 21.

## 12. Tự giải thích theo Feynman

1. Một API danh sách trả 50 đơn hàng kèm tên khách hàng và chạy 51 câu SQL. Giải thích và nêu hai cách sửa, kèm số câu SQL sau khi sửa.
2. Vì sao `persist` 10.000 entity với `batch_size = 50` vẫn chạy 10.000 câu INSERT riêng lẻ?
3. Đồng nghiệp đánh dấu field `code` bằng `@JdbcTypeCode(SqlTypes.VARCHAR)` để sửa lỗi "có index mà vẫn quét". Lab J12 nói gì?
4. Sau khi đặt `sendStringParametersAsUnicode=false`, tên khách hàng mới có dấu `?`. Vì sao không có lỗi nào, và sửa ở đâu?
5. `equals()` của entity viết `return name.equals(((Customer) o).name)`. Có thể sai khi nào?

**Sai câu nào thì đọc lại:** câu 1 → §4 · câu 2 → §6 · câu 3 → §7 · câu 4 → §7 · câu 5 → §4.1.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (số CPU, phiên bản JDK, cấu hình) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

??? note "Đáp án 1"

    N+1: một câu lấy 50 đơn, rồi mỗi lần đọc khách hàng của một đơn là một câu. Sửa bằng `join fetch o.customer` (1 câu) hoặc `default_batch_fetch_size = 25` (1 + 2 = 3 câu); lab J12 với 100 đơn cho 101 → 1 và 101 → 5.

??? note "Đáp án 2"

    Id dùng `GenerationType.IDENTITY`: Hibernate phải chạy từng INSERT ngay để database sinh id, nên tắt batching (tài liệu Hibernate; lab J12: 2.000 câu cho 2.000 entity). Dùng SEQUENCE với `allocationSize` (lab: 41–42 câu, nhanh khoảng 10 lần), hoặc JDBC batch.

??? note "Đáp án 3"

    Không có tác dụng với cấu hình mặc định: lab J12 thấy server vẫn nhận `(@P0 nvarchar(4000))`. Cách có tác dụng là `sendStringParametersAsUnicode=false` ở URL, kèm `@Nationalized` cho mọi cột NVARCHAR.

??? note "Đáp án 4"

    Cột NVARCHAR đó chưa được đánh dấu `@Nationalized`, nên Hibernate gán bằng `setString` và driver gửi `varchar`; ký tự ngoài bảng mã của collation bị thay bằng `?` ngay khi chuyển kiểu, và đó là chuyển kiểu hợp lệ nên không có lỗi (lab J12: mất 3 ký tự). Đánh dấu `@Nationalized` cho field đó, sửa dữ liệu đã hỏng, thêm test ghi rồi đọc lại.

??? note "Đáp án 5"

    Khi `o` là proxy Hibernate chưa nạp: đọc thẳng field `name` của proxy ra `null` (lab J12), nên `equals` trả sai hoặc ném NPE. Dùng getter (`other.getName()`), và nói chung so entity theo id ổn định.

## 13. Thử trên máy của bạn

```bash
python docs/java/labs/run_db_lab.py --run --output artifacts/runs/<thư-mục-mới> --docker-data D:/
```

## 14. Học tiếp

- [Spring Data JPA](spring_data_jpa.md): repository, `@EntityGraph`, projection.
- [SQL Server từ Java](../../sqlserver/integration/jdbc_java.md): kiểu tham số, timeout, retry deadlock.

<span id="ghi-chu-chu-e-tiep-theo"></span>
