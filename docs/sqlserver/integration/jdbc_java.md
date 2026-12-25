---
title: "SQL Server từ Java: JDBC, Spring Boot & JPA"
topic: sqlserver
level: intermediate
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "SQL Server 2022 (16.x); Microsoft JDBC Driver for SQL Server (mssql-jdbc) 12.x, default đối chiếu trang connection properties trên Microsoft Learn; Hibernate 6, HikariCP; hành vi phía server đo trên 2022-CU28-GDR1; kiểu tham số từ Java đo bằng mssql-jdbc 12.10.2.jre11 trên eclipse-temurin 21 (lab L17)"
source_count: 5
---

# SQL Server từ Java: JDBC, Spring Boot & JPA

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Indexing](../fundamentals/indexing.md), [Transactions](../fundamentals/transactions.md) · Liên quan: [Spring Boot](../../springboot/roadmap.md).

**Bài này dành cho ai:** lập trình viên Java/Spring dùng SQL Server, cần hiểu vì sao cùng một câu SQL chạy nhanh trong công cụ quản trị nhưng chậm khi ứng dụng gọi.

**Học xong bạn làm được:**

1. Cấu hình connection string và pool có lý do cho từng tham số.
2. Nhận ra và sửa bốn lỗi tầng driver/ORM hay gặp: kiểu tham số, không tham số hóa, đọc kết quả chậm, N+1.
3. Viết retry và timeout đúng với trạng thái transaction phía SQL Server.

Bài chịu trách nhiệm I02, I12 (một phần) và I15 (một phần) trong [ma trận roadmap](../roadmap.md). Default của driver lấy từ [JDBC connection properties](https://learn.microsoft.com/en-us/sql/connect/jdbc/setting-the-connection-properties?view=sql-server-ver16). Hành vi phía server (chuyển kiểu ngầm, lock, deadlock) đã đo bằng `docs/sqlserver/labs/run_lab.py`. Kiểu tham số gửi từ Java đo bằng thí nghiệm L17 của cùng runner (`--only L17`): chương trình [`labs/jdbc/ParamTypes.java`](../labs/jdbc/ParamTypes.java) chạy trong container Java 21 dùng chung mạng với container SQL Server. Hibernate chạy thật được đo ở lab J12 của topic Java (`docs/java/labs/run_db_lab.py`, Hibernate 6.6.59.Final, run `t11-dblab-2026-12-25-r3`); phần giải thích cơ chế vẫn dẫn mã nguồn Hibernate 6.6.0.

## 1. Vì sao cần một chương riêng cho Java

Nhiều sự cố hiệu năng SQL Server của ứng dụng Java **không nằm ở câu SQL**, mà ở tầng driver và ORM. Những lỗi này không nhìn thấy được khi chỉ đọc T-SQL:

| Nguyên nhân | Triệu chứng phía database | Mục |
|---|---|---|
| Driver gửi chuỗi dạng `NVARCHAR`, cột là `VARCHAR` | Chuyển kiểu ngầm, có thể mất seek (tùy collation) | 3 |
| Không tham số hóa (nối chuỗi) | Plan cache phình, plan dùng một lần | 4 |
| Ứng dụng đọc kết quả chậm | Wait `ASYNC_NETWORK_IO` cao | 5 |
| Hibernate N+1 | Rất nhiều query nhỏ giống nhau | 8 |

## 2. Connection string

<span id="21-cau-hinh-ay-u-cho-production"></span>

### 2.1 Cấu hình cho production

```properties
# sendStringParametersAsUnicode=false CHỈ khi mọi cột NVARCHAR đã đánh dấu @Nationalized / setNString (mục 3);
# sót một cột thì chuỗi tiếng Việt mất ký tự thành '?' mà không báo lỗi (lab L17)
spring.datasource.url=jdbc:sqlserver://sales-listener:1433;\
  databaseName=SalesDB;\
  encrypt=true;trustServerCertificate=false;hostNameInCertificate=*.corp.local;\
  sendStringParametersAsUnicode=false;\
  applicationName=sales-api;\
  loginTimeout=15;socketTimeout=60000;cancelQueryTimeout=5;\
  multiSubnetFailover=true
```

| Tham số | Mặc định (driver 12.x) | Vì sao đặt |
|---|---|---|
| `encrypt` | `true` từ bản 10.2 (trước đó `false`) | Mã hóa kết nối |
| `trustServerCertificate` | `false` | Giữ `false` để **xác minh** server, chống giả mạo |
| `sendStringParametersAsUnicode` | `true` | Đặt `false` khi cột `VARCHAR` bị scan do chuyển kiểu, **và** mọi cột `NVARCHAR` đã đánh dấu `@Nationalized`/`setNString` (mục 3) |
| `applicationName` | không đặt | Hiện trong `sys.dm_exec_sessions.program_name`; DBA biết query từ service nào |
| `socketTimeout` | 0 (không giới hạn) | Không có nó, một query treo giữ kết nối mãi và làm cạn pool |
| `multiSubnetFailover` | `false` | Bật khi kết nối qua listener của Always On có nhiều IP ([HA/DR](../administration/ha_dr.md)) |
| `applicationIntent=ReadOnly` | `ReadWrite` | Cho datasource chỉ đọc, để route sang secondary |

`applicationName` là tham số rẻ nhất và có ích nhất: nó biến câu hỏi "query này của service nào" thành một câu `SELECT`.

<span id="22-nang-cap-len-driver-12x"></span>

### 2.2 Nâng driver lên 10.2 trở lên

Từ mssql-jdbc **10.2**, `encrypt` mặc định là `true` và driver xác minh certificate. Hệ thống đang chạy với certificate tự ký thường gặp lỗi khi nâng:

```text
SQLServerException: The driver could not establish a secure connection to SQL Server by using
Secure Sockets Layer (SSL) encryption. Error: "PKIX path building failed..."
```

```properties
# ĐÚNG: đưa certificate (hoặc CA) của server vào truststore
encrypt=true;trustServerCertificate=false;hostNameInCertificate=sql1.corp.local
# CHỈ cho dev/test: bỏ xác minh. Không dùng trên production
encrypt=true;trustServerCertificate=true
```

<span id="3-kieu-du-lieu-nguyen-nhan-so-mot-cua-co-index-ma-van-scan"></span>

## 3. Kiểu tham số: "có index mà vẫn scan"

Mặc định driver gửi `String` dạng `NVARCHAR`. Nếu cột là `VARCHAR`, `NVARCHAR` có độ ưu tiên kiểu cao hơn, nên SQL Server phải chuyển **cột** sang `NVARCHAR` để so sánh.

**Số đo phía server (lab L6):** 500.000 khách hàng, index trên `Code VARCHAR(20)`.

| Collation của database | Tham số `VARCHAR` | Tham số `NVARCHAR` (mặc định của driver) |
|---|---|---|
| `SQL_Latin1_General_CP1_CI_AS` | 3 logical reads | **1.387** logical reads (mất seek) |
| `Latin1_General_CI_AS` | 3 logical reads | 3 logical reads (vẫn seek) |

Mức độ nghiêm trọng **phụ thuộc collation**: với SQL collation, mất seek; với Windows collation, engine vẫn seek được nhờ chuyển giá trị tham số thành khoảng. Kiểm tra collation thật (`SELECT collation_name FROM sys.databases`) trước khi kết luận. Chi tiết ở [Indexing §7.4](../fundamentals/indexing.md#74-warning-trong-plan-va-cach-xu-ly).

**Số đo phía Java (lab L17):** cùng bảng trên với SQL collation, gọi từ mssql-jdbc 12.10.2 (Java 21). Mỗi cách gán tham số chạy 3 lần; cột "server nhận" là khai báo tham số trong plan cache.

| Cách gán tham số | `sendStringParametersAsUnicode` | Server nhận | Logical reads |
|---|---|---|---|
| `setString` | `true` (mặc định) | `nvarchar(4000)` | **1.387** |
| `setObject(i, v, Types.VARCHAR)` | `true` | `nvarchar(4000)` | **1.387** |
| `setNString` | `true` | `nvarchar(4000)` | 1.387 |
| `setString` | `false` | `varchar(8000)` | **3** |
| `setNString` | `false` | `nvarchar(4000)` | 1.387 (đúng ý: dành cho cột `NVARCHAR`) |

Hai điều số đo này bác bỏ:

- **`setObject(..., Types.VARCHAR)` không đổi được kiểu** khi `sendStringParametersAsUnicode=true`: driver vẫn gửi `nvarchar`.
- **`@JdbcTypeCode(SqlTypes.VARCHAR)` của Hibernate cũng không đổi được.** Hibernate 6.6 gán kiểu VARCHAR bằng chính `setString` ([`VarcharJdbcType`](https://github.com/hibernate/hibernate-orm/blob/6.6.0/hibernate-core/src/main/java/org/hibernate/type/descriptor/jdbc/VarcharJdbcType.java)), giống hệt ánh xạ `String` mặc định, nên driver vẫn gửi `nvarchar`. **Đo bằng Hibernate chạy thật** (lab J12 của topic Java, Hibernate 6.6.59.Final, mssql-jdbc 12.10.2): truy vấn trên field `String` thường và trên field `@JdbcTypeCode(SqlTypes.VARCHAR)` đều đến server với khai báo `(@P0 nvarchar(4000))` ([JPA/Hibernate §7](../../java/data/jpa_hibernate.md#7-kieu-tham-so-chuoi-hibernate-thuc-su-gui-gi)).

Cách duy nhất đo được là **tắt ở mức kết nối**, rồi đánh dấu riêng các cột `NVARCHAR`:

```properties
sendStringParametersAsUnicode=false     # setString gửi varchar; setNString vẫn gửi nvarchar
```

```java
// Hibernate 6: cột NVARCHAR đánh dấu @Nationalized -> NVarcharJdbcType -> setNString
@Nationalized
@Column(name = "CustomerName")
private String customerName;

// JDBC thuần: cột NVARCHAR dùng setNString
ps.setString(1, code);          // cột VARCHAR
ps.setNString(2, name);         // cột NVARCHAR
```

**Dễ nhầm:** với `sendStringParametersAsUnicode=false`, một cột `NVARCHAR` chưa được đánh dấu sẽ nhận tham số `varchar`, và ký tự ngoài bảng mã của collation bị thay bằng `?`. **Số đo (lab L17):** ghi "Nguyễn Thị Hằng" vào cột `NVARCHAR(50)` (collation bảng mã 1252) bằng `setString` thì đọc lại được "Nguy?n Th? H?ng", INSERT **không báo lỗi**; cùng chuỗi ghi bằng `setNString` thì giữ nguyên. Trước khi tắt, liệt kê mọi cột `NVARCHAR` và đánh dấu đủ; thêm một test ghi rồi đọc lại chuỗi có dấu, như lab L17 làm. `@Nationalized` gọi `setNString` vì Hibernate 6.6 coi SQL Server hỗ trợ các hàm "N" ([`NVarcharJdbcType`](https://github.com/hibernate/hibernate-orm/blob/6.6.0/hibernate-core/src/main/java/org/hibernate/type/descriptor/jdbc/NVarcharJdbcType.java)). Lab J12 của topic Java đo lại bằng Hibernate chạy thật với `sendStringParametersAsUnicode=false`: field `@Nationalized` ghi "Nguyễn Thị Hằng" và đọc lại nguyên vẹn; field ánh xạ cột `NVARCHAR(50)` mà không đánh dấu thì mất 3 ký tự thành `?`, không có lỗi; còn field `String` thường gửi `(@P0 varchar(8000))`.

### 3.1 Bảng ánh xạ kiểu

| SQL Server | Java | Ghi chú |
|---|---|---|
| `INT` / `BIGINT` | `Integer` / `Long` | |
| `DECIMAL(p,s)` | `BigDecimal` | **Không dùng `double`** cho tiền |
| `VARCHAR(n)` / `NVARCHAR(n)` | `String` | Xem mục 3 |
| `DATETIME2(p)` | `LocalDateTime` | Cho thiết kế mới |
| `DATETIMEOFFSET` | `OffsetDateTime` | Khi cần giữ múi giờ |
| `DATE` / `TIME` | `LocalDate` / `LocalTime` | |
| `BIT` | `Boolean` | |
| `UNIQUEIDENTIFIER` | `UUID` hoặc `String` | Thứ tự byte khi so sánh khác Java |
| `ROWVERSION` | `byte[]` | Dùng với `@Version` (mục 7.2) |

**Dễ nhầm:** trộn `DATETIME2` (không múi giờ) với `DATETIMEOFFSET` trong cùng schema, cộng với JVM chạy múi giờ khác server, là nguồn lệch giờ rất khó tìm. Thống nhất lưu UTC hoặc lưu kèm offset.

<span id="4-preparedstatement-va-plan-reuse"></span>

## 4. PreparedStatement và plan dùng lại

```java
String sql = "SELECT OrderID, CustomerID, TotalAmount FROM Sales.Orders WHERE TenantID = ? AND Status = ? AND OrderDate >= ?";
try (PreparedStatement ps = conn.prepareStatement(sql)) {
    ps.setInt(1, tenantId);
    ps.setString(2, status);      // cột VARCHAR: cần sendStringParametersAsUnicode=false (mục 3)
    ps.setObject(3, from);
    try (ResultSet rs = ps.executeQuery()) { /* ... */ }
}
// ✗ Nối chuỗi: mỗi giá trị một plan mới, và mở lỗ SQL injection
```

<span id="41-preparemethod-prepexec-vs-sp_prepare"></span>

### 4.1 `prepareMethod` và statement pooling

| `prepareMethod` | Cơ chế |
|---|---|
| `prepexec` (mặc định) | `sp_prepexec`: chuẩn bị và chạy trong một lượt khứ hồi, tham số có kiểu |
| `prepare` | `sp_prepare` riêng, rồi chạy bằng handle |
| `none` | Driver tự thay giá trị vào văn bản SQL (không gửi tham số có kiểu); hành vi có thể khác `prepexec` về kiểu và độ chính xác |

Statement pooling phía driver **mặc định tắt** (`disableStatementPooling = true`, `statementPoolingCacheSize = 0`). Bật bằng cả hai tham số:

```properties
disableStatementPooling=false;statementPoolingCacheSize=200
```

**Dễ nhầm:** `prepareMethod=none` trông giống "nhanh hơn vì bỏ prepare", nhưng nó đưa giá trị thẳng vào văn bản SQL, nên mỗi giá trị là một văn bản khác nhau và plan cache có thể phình như nối chuỗi.

<span id="42-truyen-danh-sach-tham-so-in-clause"></span>

### 4.2 Danh sách tham số (`IN`)

`WHERE Id IN (?, ?, ?)` với số phần tử thay đổi tạo ra mỗi số lượng một câu SQL khác nhau, nên nhiều plan.

```java
// Table-valued parameter: một hình dạng query duy nhất
SQLServerDataTable idTable = new SQLServerDataTable();
idTable.addColumnMetadata("Id", java.sql.Types.BIGINT);
for (Long id : ids) idTable.addRow(id);
try (SQLServerPreparedStatement ps = (SQLServerPreparedStatement) conn.prepareStatement(
        "SELECT o.* FROM Sales.Orders o JOIN ? i ON o.OrderID = i.Id")) {
    ps.setStructured(1, "dbo.IdList", idTable);
}
```

```sql
CREATE TYPE dbo.IdList AS TABLE (Id BIGINT NOT NULL PRIMARY KEY);
-- Hoặc không cần type: truyền chuỗi JSON rồi
SELECT o.* FROM Sales.Orders o JOIN OPENJSON(@ids) WITH (Id BIGINT '$') i ON o.OrderID = i.Id;
```

<span id="5-fetch-size-va-async_network_io"></span>

## 5. Đọc kết quả và `ASYNC_NETWORK_IO`

Với cấu hình mặc định (`selectMethod=direct`, `responseBuffering=adaptive`), driver **đọc kết quả theo luồng**: nó chỉ đệm lượng dữ liệu tối thiểu, và đọc tiếp từ mạng khi ứng dụng gọi `rs.next()`. Nếu ứng dụng xử lý chậm từng dòng, SQL Server phải chờ ứng dụng lấy dữ liệu và tích lũy wait `ASYNC_NETWORK_IO`. Nguồn: [Adaptive buffering](https://learn.microsoft.com/en-us/sql/connect/jdbc/using-adaptive-buffering?view=sql-server-ver16).

**Dễ nhầm: `setFetchSize()` không phải nút chỉnh tốc độ ở chế độ mặc định.** Theo tài liệu driver, fetch size quyết định số dòng nạp vào bộ nhớ mỗi lần với **result set cuộn được** hoặc **server cursor** (`selectMethod=cursor`). Với result set chỉ đọc tiến (forward-only, read-only) ở chế độ mặc định, dữ liệu vốn đã đi theo luồng. Muốn giảm `ASYNC_NETWORK_IO`, sửa cách ứng dụng đọc:

| Tình huống | Cách đúng |
|---|---|
| Ứng dụng kéo 2 triệu dòng về để tính tổng | Viết `SUM()` trong SQL |
| Xử lý nặng cho từng dòng trong lúc đọc | Đọc hết vào lô (hoặc theo trang bằng keyset), rồi xử lý |
| Kết quả quá lớn để chứa trong bộ nhớ | Đọc theo luồng với `responseBuffering=adaptive` (mặc định); tránh `full` |

```java
try (PreparedStatement ps = conn.prepareStatement(sql, ResultSet.TYPE_FORWARD_ONLY, ResultSet.CONCUR_READ_ONLY);
     ResultSet rs = ps.executeQuery()) {
    while (rs.next()) { batch.add(map(rs)); if (batch.size() == 1000) { flush(batch); } }
}
```

## 6. Connection pool (HikariCP)

```yaml
spring:
  datasource:
    hikari:
      maximum-pool-size: 20
      minimum-idle: 5
      connection-timeout: 10000      # chờ lấy kết nối từ pool
      max-lifetime: 900000           # nhỏ hơn timeout của firewall/load balancer
      keepalive-time: 120000
      leak-detection-threshold: 60000
      data-source-properties:
        applicationName: sales-api
        socketTimeout: 60000
        cancelQueryTimeout: 5
```

### 6.1 Chọn `maximum-pool-size`

Pool lớn không có nghĩa là nhanh hơn. Mỗi kết nối đang chạy query tranh CPU, memory grant và lock trên cùng một instance.

```text
Điểm khởi đầu (HikariCP wiki): kết nối ≈ số core của database server × 2 + số "đĩa" hiệu dụng
Thực tế: thường 10–30 cho một service; chỉ tăng khi đo được thời gian chờ lấy kết nối và database CHƯA nghẽn
```

**Phép tính bằng tay:** 10 instance service, mỗi pool 50 kết nối, là 500 kết nối tới một SQL Server 16 core. Khi tải cao, 500 query chạy cùng lúc trên 16 core: mỗi query chậm đi, lock giữ lâu hơn, blocking lan rộng. Giảm pool thì request chờ ở phía ứng dụng (nơi có thể timeout và trả lỗi gọn) thay vì chờ trong database.

```sql
SELECT program_name, host_name, COUNT(*) AS Connections,
       SUM(CASE WHEN status = 'sleeping' AND open_transaction_count > 0 THEN 1 ELSE 0 END) AS SleepingWithOpenTran
FROM sys.dm_exec_sessions WHERE is_user_process = 1
GROUP BY program_name, host_name ORDER BY Connections DESC;
```

`SleepingWithOpenTran` lớn hơn 0 là dấu hiệu ứng dụng giữ transaction qua ranh giới request ([Transactions §2.2](../fundamentals/transactions.md#22-transaction-ngan-va-vi-sao)).

### 6.2 `max-lifetime` và timeout của tầng mạng

Firewall hoặc load balancer đóng kết nối nhàn rỗi sau 15 phút mà pool vẫn giữ thì ứng dụng gặp lỗi "connection reset" ngẫu nhiên. `max-lifetime` phải **nhỏ hơn** timeout ngắn nhất trên đường đi.

<span id="63-datasource-rieng-cho-read-only"></span>

### 6.3 Datasource riêng cho đọc

Hai datasource (`applicationIntent=ReadWrite` và `ReadOnly`) cộng `AbstractRoutingDataSource` đẩy việc đọc sang secondary của Always On. **Dễ nhầm:** secondary trễ hơn primary theo hàng đợi redo, nên chỉ dùng cho nghiệp vụ chấp nhận đọc dữ liệu hơi cũ, và không bao giờ cho "ghi rồi đọc lại ngay".

## 7. Transaction và concurrency từ Java

### 7.1 Isolation level

```java
@Transactional(isolation = Isolation.READ_COMMITTED, timeout = 10)
public void payOrder(long orderId) { /* ... */ }
```

Nếu database bật **RCSI**, `READ_COMMITTED` từ Java tự đọc bằng row version, không cần sửa code (lab L5: người đọc trả giá trị cũ sau 0,19 giây thay vì chờ). Đây là lý do RCSI thường là biện pháp lợi nhiều tốn ít cho ứng dụng Java bị blocking, **sau khi** đã thử bằng hai session rằng logic không dựa vào việc đọc phải chờ ([Transactions §4.3](../fundamentals/transactions.md#43-rcsi-oc-ban-a-commit-thay-vi-cho-lock)).

`Isolation.READ_UNCOMMITTED` tương đương `NOLOCK`: có thể đọc trùng hoặc sót dòng. Không dùng để chống blocking.

### 7.2 Optimistic locking với `ROWVERSION`

```java
@Entity @Table(name = "Products", schema = "Catalog")
public class Product {
    @Id private Integer productId;
    private Integer stock;
    @Version @Column(name = "RowVer", insertable = false, updatable = false)
    private byte[] rowVer;      // ROWVERSION do engine tự tăng
}
```

Hibernate sinh `UPDATE ... WHERE ProductID = ? AND RowVer = ?` và ném `OptimisticLockException` nếu không dòng nào bị ảnh hưởng.

### 7.3 Retry cho deadlock và lock timeout

| Mã lỗi | Transaction phía server | Làm lại được? |
|---|---|---|
| 1205 deadlock victim | Đã rollback | Có, làm lại cả transaction |
| 3960 snapshot update conflict | Đã rollback | Có, đọc lại rồi làm lại |
| 1222 lock timeout | **Có thể vẫn mở** (khi `XACT_ABORT` tắt) | Rollback trước |
| Mất kết nối lúc commit | **Không biết** | Đối soát trước (idempotency key) |

```java
private static final Set<Integer> RETRIABLE = Set.of(1205, 1222, 3960, 41302, 41305, 41325, 41301);

public <T> T withRetry(Supplier<T> work) {       // work tự mở transaction MỚI mỗi lần gọi
    for (int attempt = 1; ; attempt++) {
        try { return work.get(); }
        catch (DataAccessException e) {
            Integer code = (e.getMostSpecificCause() instanceof SQLServerException s) ? s.getErrorCode() : null;
            if (code == null || !RETRIABLE.contains(code) || attempt >= 3) throw e;
            sleepWithJitter(attempt);    // backoff có ngẫu nhiên
        }
    }
}
```

**Dễ nhầm:**

- Vòng retry phải nằm **ngoài** `@Transactional`. Retry bên trong một transaction đã bị rollback chỉ chạy tiếp trên một transaction đã chết.
- Hai transaction deadlock rồi cùng retry sau đúng 50 ms có thể tái tạo đúng deadlock đó; cần jitter.
- Một deadlock mất vài giây mới được phát hiện (lab L10: khoảng 4 giây). Timeout của request phải chừa chỗ cho việc đó.

<span id="74-timeout-ba-tang"></span>

### 7.4 Ba tầng timeout

| Tầng | Cấu hình | Tác dụng |
|---|---|---|
| Query | `@Transactional(timeout = 10)` hoặc `Statement.setQueryTimeout(10)` | Driver gửi lệnh hủy câu lệnh tới server |
| Socket | `socketTimeout=60000` | Chặn treo mãi khi mạng đứt |
| Lock (phía server) | `SET LOCK_TIMEOUT 5000` | Lỗi 1222 thay vì chờ mãi |

`cancelQueryTimeout` cho chính lệnh hủy một thời hạn; không có nó, lệnh hủy có thể tự treo khi mạng có vấn đề.

## 8. Hibernate/JPA với SQL Server

### 8.1 Cấu hình

```yaml
spring:
  jpa:
    open-in-view: false
    properties:
      hibernate:
        jdbc: { batch_size: 50, time_zone: UTC }
        order_inserts: true
        order_updates: true
        query: { in_clause_parameter_padding: true }
```

- `open-in-view: false`: mặc định `true` của Spring Boot giữ `EntityManager` (và có thể cả kết nối) suốt request, làm pool cạn dưới tải cao và giấu các lazy load.
- `in_clause_parameter_padding: true`: làm tròn số tham số `IN` lên lũy thừa của 2, giảm số câu SQL khác nhau.

### 8.2 Chiến lược sinh ID

```java
// ✓ SEQUENCE: Hibernate cấp id trước, gom được INSERT thành batch
@Id @GeneratedValue(strategy = GenerationType.SEQUENCE, generator = "order_seq")
@SequenceGenerator(name = "order_seq", sequenceName = "Sales.OrderSeq", allocationSize = 50)
private Long orderId;
// ✗ IDENTITY: phải chèn từng dòng để biết id → batch insert không hoạt động
```

```sql
CREATE SEQUENCE Sales.OrderSeq AS BIGINT START WITH 1 INCREMENT BY 50 CACHE 100;
```

**Phép tính bằng tay:** chèn 10.000 đơn. `IDENTITY`: 10.000 lượt khứ hồi. `SEQUENCE` với `batch_size = 50` và `allocationSize = 50`: khoảng 200 lượt cho `INSERT` cộng 200 lượt lấy sequence. `allocationSize` phải khớp `INCREMENT BY`, nếu không id bị trùng hoặc nhảy bậc.

### 8.3 N+1 query

```java
// ✗ Một query lấy orders, rồi N query lấy items
orders.forEach(o -> o.getItems().size());
// ✓ JOIN FETCH, @EntityGraph, hoặc @BatchSize(size = 50) trên collection
@EntityGraph(attributePaths = {"items"})
List<Order> findByTenantId(int tenantId);
```

Nhận ra N+1 từ phía database: cùng một câu SQL có `execution_count` rất lớn, mỗi lần 1–3 ms, nhưng **tổng** thời gian lớn ([Query optimization §10](../performance/query_optimization.md#10-real-world-quy-trinh-tuning-co-ky-luat)).

### 8.4 Khi nào bỏ ORM

| Tình huống | Nên dùng |
|---|---|
| CRUD theo aggregate | JPA/Hibernate |
| Query nhiều JOIN, cần kiểm soát plan | JdbcTemplate hoặc native query |
| Báo cáo, tổng hợp lớn | Native SQL, view, procedure |
| Nạp hàng trăm nghìn dòng | Bulk copy ([Data movement §2.4](data_movement.md#24-tu-java-sqlserverbulkcopy)) |
| Cần hint SQL Server | Native query, hoặc Query Store hints ([Query optimization §4.5](../performance/query_optimization.md#45-query-store-hints-sql-server-2022)) |

## 9. Gọi stored procedure

```java
try (CallableStatement cs = conn.prepareCall("{call Sales.usp_CreateOrder(?, ?, ?)}")) {
    cs.setInt(1, tenantId);
    cs.setBigDecimal(2, amount);
    cs.registerOutParameter(3, Types.BIGINT);
    cs.execute();
    long newId = cs.getLong(3);
}
```

- Procedure luôn có `SET NOCOUNT ON`: không có nó, mỗi câu lệnh gửi về một thông điệp "rows affected" mà driver phải đọc qua, và có thể bị hiểu nhầm là result set.
- Chỉ lỗi severity ≥ 11 mới thành `SQLException`. `THROW` luôn dùng severity 16; `RAISERROR` với severity thấp hơn chỉ là thông báo, ứng dụng **không** thấy lỗi.

## 10. Multi-tenant với RLS và session context

Nếu dùng Row-Level Security ([Security](../administration/security.md)), ứng dụng đặt tenant vào session context sau khi lấy kết nối:

```java
try (CallableStatement cs = conn.prepareCall("{call sys.sp_set_session_context(N'TenantID', ?, 1)}")) {   // 1 = read_only
    cs.setInt(1, tenantId);
    cs.execute();
}
```

**Dễ nhầm:** nếu pool không reset kết nối khi trả về (HikariCP với mssql-jdbc mặc định không reset), kết nối dùng lại vẫn giữ session context của tenant trước. Với `@read_only = 1`, giá trị không đặt lại được trên cùng kết nối. Hai lựa chọn, mỗi cái một giá:

1. Không dùng `read_only`, đặt lại context mỗi lần lấy kết nối: đơn giản, nhưng code nào đó quên đặt lại sẽ đọc dữ liệu tenant khác.
2. Giữ `read_only` và **xóa kết nối khỏi pool sau mỗi lần dùng** (hoặc dùng pool riêng theo tenant khi số tenant nhỏ): an toàn hơn, tốn chi phí mở kết nối.

## 11. Always Encrypted từ Java

```properties
jdbc:sqlserver://sql1:1433;databaseName=SalesDB;encrypt=true;columnEncryptionSetting=Enabled;...
```

Cột đã mã hóa **phải** so sánh qua tham số (driver mã hóa giá trị trước khi gửi), và chỉ so sánh bằng được với cột mã hóa kiểu deterministic. Không `LIKE`, không so sánh khoảng, không `SUM` trên cột đã mã hóa; logic tìm kiếm phải đổi thiết kế ([Security](../administration/security.md)).

## 12. Quan sát từ hai phía

| Triệu chứng phía Java | Kiểm tra phía SQL Server | Kết luận hay gặp |
|---|---|---|
| `hikaricp.connections.pending` cao | Có blocking trong `sys.dm_exec_requests`? | Có: sửa ở database. Không: pool nhỏ hoặc query chậm |
| Latency cao, CPU database thấp | Wait `ASYNC_NETWORK_IO` | Ứng dụng đọc kết quả chậm (mục 5) |
| `SQLServerException` 1205 | `xml_deadlock_report` | Deadlock: retry và xem thứ tự truy cập |
| `SQLTimeoutException` | Request đang chờ wait gì | Blocking hay query thật sự chậm |
| Latency tăng sau deploy | Query Store "Regressed Queries" | Query mới hoặc plan đổi |
| Cảnh báo leak detection | Session `sleeping` có transaction mở | Transaction vượt ranh giới request |
| Connection reset ngẫu nhiên | — | `max-lifetime` lớn hơn timeout của firewall |

<span id="13-trade-offs"></span>

## 13. Trade-off

| Quyết định | Được | Mất | Khi nào |
|---|---|---|---|
| `sendStringParametersAsUnicode=false` | Seek trên cột `VARCHAR` (lab L17: 3 thay vì 1.387 page) | Cột `NVARCHAR` chưa đánh dấu `@Nationalized`/`setNString` mất ký tự ngoài bảng mã, không báo lỗi | Khi đo được scan do chuyển kiểu, và đã đánh dấu đủ cột `NVARCHAR` |
| `encrypt=true` + xác minh certificate | Chống giả mạo | Quản lý truststore | Luôn trên production |
| Pool lớn | Nhiều request song song | Tranh tài nguyên trong database | Chỉ khi đo được chờ kết nối và database chưa nghẽn |
| `SEQUENCE` thay `IDENTITY` | Batch insert | Id có khoảng trống | Ứng dụng chèn theo lô |
| `open-in-view: false` | Không giữ kết nối suốt request | Phải xử lý lazy load rõ ràng | Luôn |
| Datasource đọc riêng | Giảm tải primary | Dữ liệu trễ | Có Always On, nghiệp vụ chấp nhận |

## 14. Checklist

```text
Kết nối
□ encrypt=true, trustServerCertificate=false, certificate trong truststore
□ applicationName đặt theo tên service
□ sendStringParametersAsUnicode khớp schema (kiểm tra collation)
□ socketTimeout, loginTimeout, cancelQueryTimeout đặt rõ
□ multiSubnetFailover=true nếu dùng listener Always On
□ Mật khẩu từ kho bí mật, không trong file commit vào repo

Pool
□ maximum-pool-size dựa trên đo lường
□ max-lifetime nhỏ hơn timeout ngắn nhất của firewall/load balancer

Query
□ Mọi query tham số hóa; IN dùng TVP/JSON hoặc padding
□ Không kéo dữ liệu về Java để làm việc SQL làm tốt hơn

Transaction
□ Không bao trọn lời gọi bên ngoài; retry nằm ngoài @Transactional
□ Phân biệt 1205/3960 (đã rollback), 1222 (có thể còn mở), mất kết nối lúc commit (không rõ)
□ open-in-view = false

Kiểm thử
□ Integration test dùng Testcontainers với image SQL Server thật, không dùng H2
□ Có kịch bản concurrency (deadlock, xung đột optimistic)
```

## 15. Tự giải thích theo Feynman

1. Câu `SELECT ... WHERE Code = ?` chạy 2 ms trong SSMS (gõ literal) nhưng 300 ms từ ứng dụng Java. Nêu nguyên nhân có thể và hai bước kiểm chứng.
2. Đồng nghiệp đặt `setFetchSize(5000)` để "sửa" `ASYNC_NETWORK_IO`. Có tác dụng không với cấu hình mặc định của driver? Nên làm gì?
3. Batch insert 10.000 đơn bằng Hibernate vẫn ra 10.000 câu `INSERT` dù đã đặt `batch_size = 50`. Vì sao?
4. Service bị deadlock, đội thêm `@Retryable` lên chính method `@Transactional`. Lỗi vẫn ném ra. Vì sao?
5. Ứng dụng multi-tenant dùng RLS và HikariCP. Một khách thấy dữ liệu của khách khác. Kịch bản nào gây ra?

**Sai câu nào thì đọc lại:** câu 1 → §3 và [Indexing §7.4](../fundamentals/indexing.md#74-warning-trong-plan-va-cach-xu-ly) · câu 2 → §5 · câu 3 → §8.2 · câu 4 → §7.3 · câu 5 → §10.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi thử biến thể: ở câu 1, nếu database dùng Windows collation, triệu chứng còn không, và nguyên nhân nào bạn kiểm tiếp?

??? note "Đáp án 1"

    Driver gửi tham số dạng `NVARCHAR` (mặc định `sendStringParametersAsUnicode=true`), cột là `VARCHAR`; với SQL collation, engine phải chuyển cột và mất seek (lab L6: 3 so với 1.387 page). Trong SSMS, literal `'C0004242'` là `VARCHAR` nên seek. Kiểm chứng: (1) lấy plan của ứng dụng từ Query Store hoặc plan cache, tìm `CONVERT_IMPLICIT`; (2) kiểm tra `collation_name` của database. Sửa: `sendStringParametersAsUnicode=false`, kèm `@Nationalized` (hoặc `setNString`) cho mọi cột `NVARCHAR`. Khai `setObject(..., Types.VARCHAR)` hay `@JdbcTypeCode(SqlTypes.VARCHAR)` **không** đủ: lab L17 cho thấy driver vẫn gửi `nvarchar`. Một khả năng khác cần loại trừ: parameter sniffing (plan của ứng dụng biên dịch cho giá trị khác).

??? note "Đáp án 2"

    Gần như không. Với mặc định `selectMethod=direct` và `responseBuffering=adaptive`, driver đã đọc theo luồng; fetch size chủ yếu có tác dụng với result set cuộn được hoặc server cursor. `ASYNC_NETWORK_IO` nghĩa là ứng dụng lấy dữ liệu chậm. Sửa ở ứng dụng: không kéo dữ liệu về để làm việc SQL làm được (tổng, lọc), không xử lý nặng xen giữa các lần `next()`, hoặc chia kết quả theo trang bằng keyset.

??? note "Đáp án 3"

    Entity dùng `@GeneratedValue(strategy = IDENTITY)`. Với `IDENTITY`, Hibernate phải chèn từng dòng để nhận id do database sinh ra, nên tắt batch insert cho entity đó. Đổi sang `SEQUENCE` với `allocationSize` khớp `INCREMENT BY`, và bật `order_inserts`.

??? note "Đáp án 4"

    Khi deadlock, SQL Server đã rollback transaction. Nếu proxy retry nằm **bên trong** proxy transaction (thứ tự advice sai), lần thử lại chạy trong cùng transaction Spring đã bị đánh dấu rollback-only, nên lỗi vẫn ném ra lúc commit. Vòng retry phải bọc **ngoài** transaction: một method không `@Transactional` gọi method `@Transactional`, hoặc cấu hình thứ tự advice để retry ở ngoài; mỗi lần thử là một transaction mới.

??? note "Đáp án 5"

    Session context được đặt trên kết nối, và kết nối được tái dùng qua pool. Nếu code đặt context khi lấy kết nối mà không dùng `read_only`, một đường code quên đặt lại (ví dụ một job nền, hoặc một nhánh lỗi) sẽ dùng kết nối vẫn mang `TenantID` của request trước. Phòng ngừa: đặt context ở **một** chỗ bắt buộc (bọc DataSource), kiểm tra context ở predicate RLS (từ chối khi NULL), hoặc dùng `read_only` kèm bỏ kết nối khỏi pool sau mỗi lần dùng.

<span id="15-ghi-chu-chu-e-tiep-theo"></span>

## 16. Học tiếp

- [Data movement](data_movement.md): bulk copy, CDC.
- [Query optimization](../performance/query_optimization.md): Query Store hints cho SQL do ORM sinh.
- [Linux và container](../platform/linux_containers.md): Testcontainers, chạy SQL Server trong CI.
- [Spring Boot](../../springboot/roadmap.md): phía framework.

Một tham số đáng biết cho tác vụ nạp dữ liệu: `useBulkCopyForBatchInsert=true` (driver 9.2+) chuyển batch `INSERT` của JDBC sang giao thức bulk copy. Giới hạn theo tài liệu: chỉ áp dụng cho `INSERT ... VALUES (?, ?, ...)` toàn tham số; không cho `INSERT ... SELECT`, nhiều cụm `VALUES`, có `OPTION`; driver không quản lý `IDENTITY_INSERT`. Nguồn: [Bulk copy for batch insert](https://learn.microsoft.com/en-us/sql/connect/jdbc/use-bulk-copy-api-batch-insert-operation?view=sql-server-ver16).
