---
title: "JDBC & Connection Pooling"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-25
last_verified: null
version_scope: "JDBC 4.3 trên JDK 21; mssql-jdbc 12.10.2, HikariCP 6.3.3, SQL Server 2022 CU28 cho số đo (lab J11); khung \"Java 11 khác gì\""
source_count: 6
---

# JDBC & Connection Pooling

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Exceptions](../core/exceptions.md) · Học tiếp: [JPA/Hibernate](jpa_hibernate.md), [Spring Data JPA](spring_data_jpa.md). Chi tiết riêng cho SQL Server: [SQL Server từ Java](../../sqlserver/integration/jdbc_java.md).

**Bài này dành cho ai:** người viết code truy cập database từ Java (trực tiếp hoặc qua Spring, Hibernate) và cần hiểu tầng bên dưới: kết nối, câu lệnh, transaction, pool, để chẩn đoán chậm, rò kết nối và timeout.

**Học xong bạn làm được:**

1. Viết truy vấn an toàn và nhanh bằng `PreparedStatement`, đóng tài nguyên đúng cách.
2. Chọn cách ghi hàng loạt và chứng minh bằng số: autocommit, transaction, batch.
3. Chọn kích thước pool kết nối, đặt timeout, và hiểu vì sao với virtual thread pool kết nối thành giới hạn thật.

Số đo lấy từ lab **J11** (`docs/java/labs/run_db_lab.py`): Java 21 (21.0.12.1, image `maven:3.9-eclipse-temurin-21`) cùng mạng với một SQL Server 2022 CU28 trong Docker, mssql-jdbc 12.10.2, HikariCP 6.3.3.

<span id="what-jdbc-la-gi"></span>

## 1. JDBC là gì

JDBC là bộ interface chuẩn của Java (`java.sql`) để nói chuyện với database: `Connection`, `PreparedStatement`, `ResultSet`. Mỗi database có một **driver** cài đặt các interface đó và nói giao thức riêng (SQL Server dùng TDS). Hibernate, Spring `JdbcTemplate` hay jOOQ đều chạy trên JDBC; hiểu JDBC là hiểu chúng đang làm gì với database.

<span id="how-jdbc-connection"></span>
<span id="jdbc-url-format"></span>
<span id="ket-noi-co-ban-khong-nen-dung-trong-production"></span>

## 2. Kết nối, câu lệnh, kết quả

```java
String url = "jdbc:sqlserver://db:1433;databaseName=Shop;encrypt=true";
try (Connection c = dataSource.getConnection();                       // từ pool, không phải DriverManager mỗi lần
     PreparedStatement ps = c.prepareStatement("SELECT id, total FROM Orders WHERE customer_id = ?")) {
    ps.setLong(1, customerId);
    try (ResultSet rs = ps.executeQuery()) {
        while (rs.next()) { use(rs.getLong("id"), rs.getBigDecimal("total")); }
    }
}
```

- URL có dạng `jdbc:<driver>://host:port;tham-số`; tham số của từng driver khác nhau ([mssql-jdbc connection properties](https://learn.microsoft.com/en-us/sql/connect/jdbc/setting-the-connection-properties?view=sql-server-ver16)).
- `DriverManager.getConnection` mở một kết nối TCP mới, xác thực, có thể bắt tay TLS: hàng chục mili giây. Chỉ dùng cho script; ứng dụng dùng `DataSource` có pool (§6).
- **Luôn đóng** `ResultSet`, `PreparedStatement`, `Connection` bằng `try-with-resources` ([Exceptions §5](../core/exceptions.md#5-try-with-resources-va-suppressed-exception)). Với pool, `close()` trả kết nối về pool; quên đóng là rò kết nối.

<span id="how-resultset-navigation"></span>

Driver có thể đọc kết quả theo từng phần chứ không nạp hết vào RAM; cách làm khác nhau giữa các driver (với SQL Server, mặc định đọc theo luồng; xem [SQL Server từ Java §5](../../sqlserver/integration/jdbc_java.md#5-oc-ket-qua-va-async_network_io)). Đọc hàng triệu dòng thì xử lý trong vòng `while (rs.next())`, đừng gom vào một `List`.

<span id="how-statement-vs-preparedstatement"></span>
<span id="statement-sql-injection-vulnerability"></span>
<span id="preparedstatement-chuan-an-toan-hieu-qua"></span>
<span id="tai-sao-preparedstatement-an-toan-hon"></span>

## 3. `PreparedStatement`: an toàn và có plan dùng lại

```java
// SAI: nối chuỗi. id = "1 OR 1=1" là đọc cả bảng; id = "1; DROP TABLE Orders" tệ hơn.
stmt.executeQuery("SELECT * FROM Orders WHERE id = " + id);

// ĐÚNG: giá trị đi riêng với câu SQL, database không bao giờ coi nó là code
PreparedStatement ps = c.prepareStatement("SELECT * FROM Orders WHERE id = ?");
ps.setLong(1, id);
```

Hai lợi ích, cùng một cơ chế: giá trị không thể thành câu lệnh (chống SQL injection), và câu SQL có tham số giống nhau qua mọi lần gọi nên database dùng lại được plan đã biên dịch.

**Kiểu tham số quan trọng hơn bạn nghĩ.** Mặc định mssql-jdbc gửi mọi `String` dạng `nvarchar(4000)`. Lab J12 xác nhận cả khi đi qua Hibernate: `String` thường và cả `@JdbcTypeCode(VARCHAR)` đều đến server dạng `nvarchar(4000)`. Trên cột `VARCHAR` có index với SQL collation, điều đó làm mất seek. Chi tiết và cách sửa ở [JPA/Hibernate §7](jpa_hibernate.md#7-kieu-tham-so-chuoi-hibernate-thuc-su-gui-gi) và [SQL Server từ Java §3](../../sqlserver/integration/jdbc_java.md#3-kieu-tham-so-co-index-ma-van-scan).

<span id="how-transaction-management"></span>

## 4. Transaction và autocommit

Mặc định `Connection` ở chế độ **autocommit**: mỗi câu lệnh là một transaction, commit ngay ([`Connection`](https://docs.oracle.com/en/java/javase/21/docs/api/java.sql/java/sql/Connection.html)). Mỗi commit bắt database chờ ghi log xuống đĩa ([SQL Server: một UPDATE đi tới đĩa](../../sqlserver/sqlserver_knowledge.md)).

```java
c.setAutoCommit(false);
try {
    debit(c, from, amount);
    credit(c, to, amount);
    c.commit();
} catch (SQLException e) {
    c.rollback();
    throw e;
}
```

Transaction vừa để **đúng** (hai thao tác cùng thành công hoặc cùng không), vừa để **nhanh** (ít lần chờ ghi log, xem §5). Trong ứng dụng Spring, `@Transactional` làm đúng các bước trên.

<span id="how-batch-operations"></span>

## 5. Ghi hàng loạt: bốn cách, bốn tốc độ

**Lab J11** (run `t11-dblab-2026-12-25-r3`), chèn 10.000 dòng vào một bảng ba cột, hai lần đo:

| Cách | Lần 1 | Lần 2 | Vì sao |
|---|---|---|---|
| Autocommit, `executeUpdate` từng dòng | 6.653 ms | 7.425 ms | 10.000 lượt đi về mạng **và** 10.000 lần commit |
| Một transaction, `executeUpdate` từng dòng | 1.201 ms | 1.076 ms | Vẫn 10.000 lượt đi về, nhưng một lần commit |
| Một transaction, `addBatch` + `executeBatch` mỗi 1.000 dòng | **68 ms** | **58 ms** | Gửi theo lô, ít lượt đi về |
| Như trên, thêm `useBulkCopyForBatchInsert=true` | 137 ms | 57 ms | Driver chuyển batch INSERT thành bulk copy |

Từ autocommit tới batch: nhanh khoảng **100 lần**, với cùng câu SQL. Hai bước quan trọng nhất là gom vào một transaction (khoảng 5,5–7 lần) và dùng batch (thêm khoảng 18 lần).

```java
c.setAutoCommit(false);
try (PreparedStatement ps = c.prepareStatement("INSERT INTO Events(Id, Tenant, Payload) VALUES (?, ?, ?)")) {
    for (int i = 0; i < rows.size(); i++) {
        bind(ps, rows.get(i));
        ps.addBatch();
        if ((i + 1) % 1000 == 0) ps.executeBatch();     // gửi từng lô, giữ bộ nhớ của driver có giới hạn
    }
    ps.executeBatch();
}
c.commit();
```

Chế độ bulk copy của mssql-jdbc có điều kiện áp dụng (kiểu cột, câu INSERT đơn giản) và hành vi khác INSERT thường ([Microsoft Learn: bulk copy for batch insert](https://learn.microsoft.com/en-us/sql/connect/jdbc/use-bulk-copy-api-batch-insert-operation?view=sql-server-ver16)); trong lab nó không nhanh hơn batch thường một cách ổn định (137 rồi 57 ms). Bật khi đã đo trên dữ liệu thật.

**Dễ nhầm:** mảng kết quả của `executeBatch` có thể chứa `Statement.SUCCESS_NO_INFO` thay vì số dòng ([`Statement`](https://docs.oracle.com/en/java/javase/21/docs/api/java.sql/java/sql/Statement.html)); đừng dựa vào nó để đếm dòng đã chèn.

<span id="how-connection-pooling"></span>
<span id="why-tai-sao-can-connection-pool"></span>
<span id="how-hikaricp-industry-standard-pool"></span>
<span id="hikaricp-lifecycle"></span>

## 6. Connection pool (HikariCP)

Pool giữ sẵn một số kết nối mở; `getConnection()` mượn một cái, `close()` trả lại. HikariCP là pool mặc định của Spring Boot ([HikariCP](https://github.com/brettwooldridge/HikariCP)).

| Cấu hình | Ý nghĩa | Ghi chú |
|---|---|---|
| `maximumPoolSize` | Số kết nối tối đa | Giới hạn số truy vấn chạy đồng thời của instance này |
| `connectionTimeout` | Chờ mượn kết nối tối đa bao lâu, rồi ném lỗi | Thời gian ngắn giúp từ chối nhanh thay vì treo |
| `maxLifetime` | Thay kết nối sau thời gian này | Đặt ngắn hơn timeout của firewall/load balancer |
| `leakDetectionThreshold` | Cảnh báo khi một kết nối bị giữ quá lâu | Bật trong môi trường thử để bắt rò |

<span id="hikaricp-pool-sizing-formula"></span>

### 6.1 Chọn kích thước pool

Trang wiki của HikariCP đưa công thức khởi điểm `connections = (core_count * 2) + effective_spindle_count`, với `core_count` là số nhân **của máy database** ([About Pool Sizing](https://github.com/brettwooldridge/HikariCP/wiki/About-Pool-Sizing)). Ý chính: pool **nhỏ** thường nhanh hơn pool lớn, vì database chỉ thực sự chạy song song được bằng số nhân của nó; thêm kết nối chỉ thêm tranh chấp. Nhớ nhân với số instance ứng dụng: 10 pod × 20 kết nối là 200 kết nối tới một database.

### 6.2 Virtual thread: pool kết nối thành giới hạn thật

Với pool platform thread, số thread giới hạn số truy vấn đồng thời. Với [virtual thread](../modern/virtual_threads.md), giới hạn đó biến mất, và pool kết nối là chỗ duy nhất còn lại.

**Lab J11,** HikariCP 10 kết nối, 100 virtual thread, mỗi thread chạy một truy vấn 200 ms (`WAITFOR DELAY`):

| `connectionTimeout` | Thành công | Timeout lấy kết nối | Chờ lâu nhất | Tổng thời gian |
|---|---|---|---|---|
| 30.000 ms | 100 | 0 | 2.032 ms | 2.238 ms |
| 500 ms | 24 | **76** | 498 ms | 699 ms |

Với timeout dài, 100 truy vấn chạy thành 10 đợt (100 / 10 × 200 ms ≈ 2 s) và người cuối chờ 2 giây. Với timeout ngắn, phần lớn request bị từ chối nhanh. Cả hai đều đúng, tùy ý đồ: tăng `maximumPoolSize` để "chữa" chỉ chuyển nghẽn sang database. Quyết định đúng là chọn pool theo khả năng database, đặt timeout theo SLA, và trả lỗi rõ ràng (HTTP 503) khi quá tải.

<span id="how-datasource-exception-hierarchy"></span>

## 7. Lỗi: `SQLException` và cách phân loại

`SQLException` mang `getSQLState()` (mã chuẩn), `getErrorCode()` (mã riêng của database, ví dụ SQL Server 1205 là deadlock, 1222 là lock timeout) và chuỗi lỗi qua `getNextException()`.

JDBC 4 định nghĩa các lớp con để phân loại (`SQLTransientException` cho lỗi thử lại được, `SQLNonTransientException` cho lỗi phải sửa), nhưng **driver không bắt buộc dùng chúng**. mssql-jdbc 12.10.2 ném `com.microsoft.sqlserver.jdbc.SQLServerException`, khai báo `public final class SQLServerException extends java.sql.SQLException` (kiểm bằng `javap` trên jar của lab): một deadlock không bao giờ đến dưới dạng `SQLTransientException`, nên code `catch (SQLTransientException e) { retry(); }` **không bao giờ thử lại** trên SQL Server.

Phân loại theo `getErrorCode()` hoặc `getSQLState()` của từng database, hoặc dùng bộ dịch lỗi của Spring (cây `DataAccessException`, ví dụ `CannotAcquireLockException`, `PessimisticLockingFailureException`), vốn tra mã lỗi theo từng database. Chỉ thử lại lỗi tạm thời, và chỉ khi cả đơn vị công việc lặp lại được ([SQL Server Transactions §7.4](../../sqlserver/fundamentals/transactions.md#74-retry-chi-an-toan-khi-ca-on-vi-cong-viec-lap-lai-uoc)).

<span id="how-jdbctemplate-spring"></span>
<span id="components-so-sanh-jdbc-apis"></span>
<span id="when-khi-nao-dung-jdbc-truc-tiep"></span>

## 8. JDBC thuần, `JdbcTemplate`, hay ORM

| | JDBC thuần | Spring `JdbcTemplate` / `JdbcClient` | JPA/Hibernate |
|---|---|---|---|
| Code mẫu lặp lại | Nhiều | Ít | Ít nhất |
| Kiểm soát SQL | Hoàn toàn | Hoàn toàn | Gián tiếp (cần đọc SQL sinh ra) |
| Hợp với | Thư viện, công cụ | Báo cáo, nạp dữ liệu, truy vấn phức tạp | CRUD theo mô hình domain |

Nhiều hệ thống dùng cả hai: ORM cho nghiệp vụ, JDBC/`JdbcTemplate` cho báo cáo và ghi hàng loạt (lab J11 cho thấy batch JDBC nhanh hơn ghi từng entity rất nhiều).

<span id="trade-offs"></span>
<span id="real-world-usage-production"></span>
<span id="1-multi-tenant-voi-schema-per-tenant"></span>
<span id="2-readwrite-splitting"></span>
<span id="3-monitoring-hikaricp-voi-actuator"></span>

## 9. Trong production

- **Theo dõi pool:** số kết nối đang dùng, số request đang chờ, thời gian chờ mượn kết nối (HikariCP xuất các metric này qua Micrometer; Spring Boot Actuator hiển thị). Thời gian chờ tăng là dấu hiệu pool hoặc database là nút thắt.
- **Tách đọc và ghi:** một `DataSource` riêng cho replica chỉ đọc, chọn theo `@Transactional(readOnly = true)`; nhớ replica có thể trễ.
- **Multi-tenant:** schema hoặc database riêng cho từng tenant nghĩa là pool riêng cho từng tenant: số kết nối nhân lên rất nhanh. Cách dùng chung pool với cột tenant và Row-Level Security ở [SQL Server từ Java §10](../../sqlserver/integration/jdbc_java.md#10-multi-tenant-voi-rls-va-session-context).

| Hiện tượng | Nguyên nhân hay gặp | Bước đầu |
|---|---|---|
| `Connection is not available, request timed out` | Pool cạn: truy vấn chậm, rò kết nối, hoặc quá nhiều request đồng thời (lab J11) | Metric pool; `leakDetectionThreshold` |
| Ghi hàng loạt rất chậm | Autocommit từng dòng (lab J11: khoảng 100 lần chậm hơn batch) | Transaction + batch |
| Kết nối bị cắt sau thời gian im lặng | Firewall đóng kết nối nhàn rỗi | `maxLifetime` ngắn hơn timeout của hạ tầng |
| Truy vấn theo khóa chuỗi chậm bất thường | Tham số gửi dạng nvarchar | [JPA/Hibernate §7](jpa_hibernate.md#7-kieu-tham-so-chuoi-hibernate-thuc-su-gui-gi) |

!!! note "Java 11 khác gì"
    API JDBC giống nhau (JDBC 4.3 có từ Java 9). Khác biệt nằm ở mô hình thread: trên Java 11 không có virtual thread, nên số thread của pool ứng dụng vẫn là giới hạn tự nhiên phía trước pool kết nối; bật virtual thread trên Java 21 bỏ giới hạn đó (§6.2).

## 10. Tự giải thích theo Feynman

1. Vì sao chèn 10.000 dòng bằng autocommit chậm hơn batch khoảng 100 lần, dù cùng câu SQL? Tách hai nguyên nhân.
2. Đồng nghiệp đề xuất tăng `maximumPoolSize` từ 10 lên 200 vì "hay bị timeout lấy kết nối". Bạn hỏi lại những gì?
3. Sau khi bật virtual thread, timeout lấy kết nối tăng vọt. Giải thích bằng lab J11.
4. `PreparedStatement` chống SQL injection bằng cơ chế nào?
5. Một method mở kết nối từ pool, ném exception trước khi tới `c.close()`. Hậu quả sau vài nghìn lần?

**Sai câu nào thì đọc lại:** câu 1 → §4, §5 · câu 2 → §6.1 · câu 3 → §6.2 · câu 4 → §3 · câu 5 → §2, §6.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (số CPU, phiên bản JDK, cấu hình) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

??? note "Đáp án 1"

    (1) **Commit:** autocommit nghĩa là 10.000 transaction, mỗi lần database chờ ghi log; gom vào một transaction đưa lab từ khoảng 6,7–7,4 s xuống khoảng 1,1–1,2 s. (2) **Lượt đi về mạng:** vẫn 10.000 lần gửi câu lệnh; batch gửi theo lô, đưa xuống khoảng 60 ms.

??? note "Đáp án 2"

    Truy vấn nào đang giữ kết nối lâu, và vì sao (metric thời gian giữ, truy vấn chậm)? Có rò kết nối không (`leakDetectionThreshold`)? Database có bao nhiêu nhân và đang chịu tải thế nào? Có bao nhiêu instance ứng dụng (200 × số pod)? Pool lớn hơn thường chỉ chuyển hàng đợi sang database và làm mọi truy vấn chậm hơn.

??? note "Đáp án 3"

    Trước đó số thread giới hạn số request đồng thời. Virtual thread bỏ giới hạn này, nên hàng trăm request cùng xin kết nối từ pool 10. Lab J11: 100 truy vấn 200 ms qua 10 kết nối thì người cuối phải chờ khoảng 2 s; với `connectionTimeout` 500 ms, 76 trên 100 bị timeout. Pool đang làm đúng việc giới hạn; cần chọn timeout theo SLA và từ chối có chủ đích.

??? note "Đáp án 4"

    Câu SQL và giá trị tham số được gửi **riêng**: câu SQL có dấu `?` được biên dịch thành plan, giá trị chỉ được dùng như dữ liệu, không bao giờ được phân tích như một phần của câu lệnh.

??? note "Đáp án 5"

    Kết nối không bao giờ được trả về pool (rò). Sau khi rò đủ `maximumPoolSize` kết nối, mọi `getConnection()` chờ tới `connectionTimeout` rồi lỗi: ứng dụng như bị treo. Dùng `try-with-resources`; bật `leakDetectionThreshold` để log stack của chỗ mượn mà không trả.

## 11. Thử trên máy của bạn

```bash
python docs/java/labs/run_db_lab.py --run --output artifacts/runs/<thư-mục-mới> --docker-data D:/
```

## 12. Học tiếp

- [JPA/Hibernate](jpa_hibernate.md): N+1, batch insert qua ORM, kiểu tham số chuỗi.
- [SQL Server từ Java](../../sqlserver/integration/jdbc_java.md): cấu hình riêng cho SQL Server.

<span id="ghi-chu-chu-e-tiep-theo"></span>
