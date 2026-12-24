---
title: "SQL Server Security"
topic: sqlserver
level: intermediate
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "SQL Server 2022 (16.x) self-managed; Ledger và UNMASK theo cột từ 2022; số đo lab L15 trên 2022-CU28-GDR1 (16.0.4335.5)"
source_count: 4
---

# SQL Server Security

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Backup](backup_recovery.md), [HA/DR](ha_dr.md) · Học tiếp: [Linux và container](../platform/linux_containers.md).

**Bài này dành cho ai:** người thiết kế quyền truy cập, multi-tenant và mã hóa cho một hệ dùng SQL Server.

**Học xong bạn làm được:**

1. Ứng với mỗi mối đe dọa, chọn đúng lớp bảo vệ, và biết lớp nào **không** chặn được nó.
2. Dựng Row-Level Security đúng cách: có cả FILTER và BLOCK, context không đổi được.
3. Giải thích vì sao Dynamic Data Masking không phải biện pháp bảo mật, bằng một câu `WHERE`.

Bài chịu trách nhiệm I12 trong [ma trận roadmap](../roadmap.md). Hành vi ghi "lab L15" đã chạy bằng `docs/sqlserver/labs/run_lab.py` trên **SQL Server 2022 CU28** (kết quả ở `artifacts/runs/t02-lab-2026-12-24-r5`).

<span id="sql-server-security"></span>

<span id="1-mo-hinh-phong-thu-nhieu-lop"></span>

## 1. Phòng thủ nhiều lớp: bạn đang phòng ai?

```text
Mạng          : ai tới được cổng 1433?            → firewall, network policy
Kênh truyền   : dữ liệu trên đường có bị đọc?     → TLS
Xác thực      : ai được đăng nhập?                → Windows/Entra ID/SQL login
Phân quyền    : đăng nhập rồi được làm gì?        → role, GRANT/DENY
Dòng          : thấy được dòng nào?               → Row-Level Security
Cột           : thấy giá trị thật hay bị che?     → Dynamic Data Masking (không phải bảo mật thật)
Mã hóa        : lấy được file có đọc được không?  → TDE, Always Encrypted
Toàn vẹn      : có bằng chứng lịch sử không bị sửa? → Ledger
Bằng chứng    : ai đã làm gì, khi nào?            → SQL Server Audit
```

| Mối đe dọa | Lớp đúng | Lớp **không** chặn được |
|---|---|---|
| Kẻ lấy được file `.mdf`/`.bak` | TDE, backup encryption | — |
| Kẻ nghe lén trên mạng | TLS (có xác minh certificate) | `trustServerCertificate=true` |
| DBA tò mò dữ liệu cá nhân | Always Encrypted | TDE (DBA đọc bình thường) |
| SQL injection | Tham số hóa + quyền tối thiểu | DDM |
| Tenant A xem dữ liệu tenant B | RLS + kiểm soát ở ứng dụng | — |
| Sửa lịch sử giao dịch | Ledger | Temporal table, audit lưu cùng máy |

<span id="2-authentication"></span>

## 2. Xác thực

### 2.1 Các phương thức

| Phương thức | Khi nào |
|---|---|
| Windows / Kerberos | Mặc định tốt nhất trong môi trường AD; không có mật khẩu trong ứng dụng |
| Microsoft Entra ID | Cloud/hybrid; on-prem cần Azure Arc (2022) |
| SQL login | Ứng dụng ngoài AD, container, Linux không join domain |
| Contained database user | Xác thực trong database; đi theo database khi failover hoặc restore |

<span id="22-xu-ly-orphaned-user"></span>

### 2.2 Orphaned user

User trong database nối với login qua **SID**, không qua tên. Restore hoặc failover sang server có login cùng tên nhưng khác SID thì user thành "mồ côi" và đăng nhập lỗi.

```sql
SELECT dp.name AS DbUser FROM sys.database_principals dp
LEFT JOIN sys.server_principals sp ON dp.sid = sp.sid
WHERE dp.type IN ('S','U','G') AND dp.principal_id > 4 AND sp.sid IS NULL;
ALTER USER app_sales WITH LOGIN = app_sales;     -- nối lại
-- Phòng gốc: tạo login trên mọi instance với CÙNG SID (và hash mật khẩu)
CREATE LOGIN app_sales WITH PASSWORD = 0x0200... HASHED, SID = 0x1A2B...;
```

<span id="23-cung-hoa-authentication"></span>

### 2.3 Cứng hóa xác thực

```sql
CREATE LOGIN app_sales WITH PASSWORD = '<sinh ngẫu nhiên, lưu ở kho bí mật>', CHECK_POLICY = ON;
ALTER LOGIN sa DISABLE;    -- không xóa được sa; tắt và đổi tên
```

<span id="3-authorization"></span>

## 3. Phân quyền

<span id="31-ba-tang-principal"></span>

### 3.1 Cấp cho role, không cấp cho user

```sql
CREATE ROLE role_app_sales;
GRANT SELECT, INSERT, UPDATE ON SCHEMA::Sales TO role_app_sales;
GRANT EXECUTE ON SCHEMA::Sales TO role_app_sales;
DENY  DELETE ON SCHEMA::Sales TO role_app_sales;     -- xóa phải qua procedure
ALTER ROLE role_app_sales ADD MEMBER app_sales;
```

Cấp thẳng cho user tạo ra mê cung không rà soát được sau vài năm.

<span id="32-thu-tu-uu-tien-deny-thang-grant"></span>

### 3.2 DENY thắng GRANT

**Số đo (lab L15):** user có `GRANT SELECT` trên bảng, thêm `DENY SELECT` trên một cột. Đọc cột đó: **lỗi 230** "The SELECT permission was denied on the column 'CreditLimit'".

Thường thì `DENY` thắng `GRANT`, với hai ngoại lệ phải nhớ:

1. Thành viên `sysadmin` bỏ qua mọi kiểm tra quyền, nên danh sách `sysadmin` phải rất ngắn và được audit.
2. **`DENY` ở mức bảng không thắng `GRANT` ở mức cột.** Tài liệu ghi rõ đây là điểm không nhất quán được giữ lại vì tương thích ngược ([GRANT object permissions](https://learn.microsoft.com/en-us/sql/t-sql/statements/grant-object-permissions-transact-sql?view=sql-server-ver16)). `DENY SELECT ON dbo.Customers` cộng `GRANT SELECT ON dbo.Customers(Email)` thì người dùng **vẫn đọc được cột Email**. Muốn chặn, `DENY` theo đúng cột, hoặc thu hồi `GRANT` theo cột.

**Số đo (lab L15, lần chạy r10):** `DENY SELECT ON dbo.Customers` cho user, rồi `GRANT SELECT ON dbo.Customers(Name)`. `SELECT Name FROM dbo.Customers` **trả đủ 3 dòng**; `SELECT CreditLimit FROM dbo.Customers` bị **lỗi 230**. Ngoại lệ đúng như tài liệu: GRANT mức cột thắng DENY mức bảng, nhưng chỉ cho đúng cột được GRANT. Chú ý: nếu query nhắc tới cột khác (kể cả trong `WHERE`), nó vẫn lỗi 230 ở cột đó.

### 3.3 Ownership chaining và `EXECUTE AS`

```sql
CREATE OR ALTER PROCEDURE Sales.usp_CancelOrder @OrderID BIGINT AS
BEGIN
    SET NOCOUNT ON;
    UPDATE Sales.Orders SET Status = 'CANCELLED' WHERE OrderID = @OrderID AND Status = 'PENDING';
    IF @@ROWCOUNT = 0 THROW 50040, 'Order not cancellable', 1;
END
GO
GRANT EXECUTE ON Sales.usp_CancelOrder TO role_app_sales;   -- không cần GRANT UPDATE trên bảng
```

Procedure và bảng cùng owner thì quyền trên bảng không bị kiểm lại (ownership chaining). Ứng dụng chỉ gọi được những thao tác đã định nghĩa, kể cả khi có lỗ SQL injection. Khi phải mượn quyền (`EXECUTE AS OWNER`), dùng `ORIGINAL_LOGIN()` để audit vẫn ghi được người gọi thật.

### 3.4 Rà soát quyền

```sql
SELECT dp.name AS Principal, p.class_desc, OBJECT_NAME(p.major_id) AS ObjectName, p.permission_name, p.state_desc
FROM sys.database_permissions p JOIN sys.database_principals dp ON p.grantee_principal_id = dp.principal_id
WHERE dp.principal_id > 4 ORDER BY Principal;
```

## 4. TLS cho kênh truyền

| Cấu hình | Kết quả |
|---|---|
| Server không bắt buộc, client không yêu cầu | Chỉ gói đăng nhập được mã hóa |
| Client `encrypt=true;trustServerCertificate=true` | Mã hóa, nhưng **không xác minh server**: vẫn bị chặn giữa đường |
| Client `encrypt=true;trustServerCertificate=false` + certificate hợp lệ | Mã hóa **và** xác minh: mức đúng cho production |

```bash
# Linux: cấu hình certificate qua mssql-conf
sudo /opt/mssql/bin/mssql-conf set network.tlscert /etc/ssl/certs/mssql.pem
sudo /opt/mssql/bin/mssql-conf set network.tlskey  /etc/ssl/private/mssql.key
sudo /opt/mssql/bin/mssql-conf set network.forceencryption 1
```

`SELECT encrypt_option FROM sys.dm_exec_connections` cho biết kết nối nào đang mã hóa.

## 5. Row-Level Security (RLS)

```sql
CREATE FUNCTION Security.fn_TenantAccess (@TenantID INT)
RETURNS TABLE WITH SCHEMABINDING AS
RETURN SELECT 1 AS ok WHERE @TenantID = CAST(SESSION_CONTEXT(N'TenantID') AS INT);
GO
CREATE SECURITY POLICY Security.TenantIsolation
ADD FILTER PREDICATE Security.fn_TenantAccess(TenantID) ON Sales.Orders,
ADD BLOCK  PREDICATE Security.fn_TenantAccess(TenantID) ON Sales.Orders AFTER INSERT,
ADD BLOCK  PREDICATE Security.fn_TenantAccess(TenantID) ON Sales.Orders AFTER UPDATE
WITH (STATE = ON);
-- Ứng dụng đặt tenant ngay sau khi lấy kết nối
EXEC sys.sp_set_session_context @key = N'TenantID', @value = 42, @read_only = 1;
```

<span id="51-filter-vs-block"></span>

### 5.1 FILTER và BLOCK

**Số đo (lab L15):** bảng có 2 dòng tenant 1 và 1 dòng tenant 2. Người dùng đặt context `TenantID = 1`.

| Cấu hình policy | Hành động | Kết quả |
|---|---|---|
| Chỉ FILTER | `SELECT COUNT(*)` | 2 (chỉ tenant 1) |
| Chỉ FILTER | `INSERT` một dòng `TenantID = 2` | **Thành công, không báo gì**; dòng biến mất khỏi tầm nhìn của người chèn |
| FILTER + BLOCK `AFTER INSERT` | `INSERT` một dòng `TenantID = 2` | **Lỗi 33504** (vi phạm block predicate) |

Chỉ có FILTER là một lỗ hổng: người dùng ghi được vào dữ liệu của tenant khác mà không ai biết ([Row-level security](https://learn.microsoft.com/en-us/sql/relational-databases/security/row-level-security?view=sql-server-ver16)). **Luôn cặp FILTER với BLOCK.**

<span id="52-hieu-nang-va-gioi-han-cua-rls"></span>

### 5.2 Ba điều lab cho thấy về RLS

| Điều | Số đo (lab L15) | Hệ quả |
|---|---|---|
| RLS áp cả với `sysadmin` | `sa` (sysadmin) chỉ thấy 2 dòng của tenant đang đặt trong context, không thấy cả bảng | Đúng như mong muốn; muốn quản trị thấy tất cả thì predicate phải tự cho phép (ví dụ `IS_MEMBER(...)`) |
| `read_only` chặn đổi context | Đặt lần hai: **lỗi 15664** "The key has been set as read_only" | Một lỗ SQL injection không đổi được tenant |
| Context **sống qua `REVERT`** | Context đặt trong `EXECUTE AS USER` vẫn còn sau `REVERT` | Context thuộc **session**, không thuộc danh tính đang mượn. Nếu pool/driver không reset kết nối khi trả về pool (ví dụ HikariCP với DataSource của mssql-jdbc mặc định), kết nối dùng lại vẫn mang context cũ ([JDBC §10](../integration/jdbc_java.md#10-multi-tenant-voi-rls-va-session-context)) |

Giới hạn khác: predicate được thêm vào mọi truy vấn, nên cần index có `TenantID` đứng đầu và hàm predicate phải rất nhẹ. Có kênh phụ suy luận được sự tồn tại của dòng bị ẩn (ví dụ lỗi trùng khóa unique). RLS là lớp phòng thủ thứ hai, không thay kiểm soát ở ứng dụng.

## 6. Dynamic Data Masking (DDM)

```sql
CREATE TABLE Sales.Customers (
    CustomerID INT PRIMARY KEY,
    Email NVARCHAR(200) MASKED WITH (FUNCTION = 'email()'),
    CreditLimit INT MASKED WITH (FUNCTION = 'default()'));
GRANT UNMASK ON Sales.Customers(Email) TO role_support;    -- 2022: UNMASK theo từng cột
```

**Số đo (lab L15):** ba khách có `CreditLimit` 1.000, 50.000, 90.000. Người dùng chỉ có `SELECT`, không có `UNMASK`:

| Câu lệnh | Kết quả |
|---|---|
| `SELECT CreditLimit` | `0, 0, 0` (đã che) |
| `SELECT COUNT(*) WHERE CreditLimit > 40000` | **2** |
| `SELECT Id WHERE CreditLimit BETWEEN 89999 AND 90001` | **Id 3**: lộ chính xác giá trị |

DDM chỉ che ở **tầng trả kết quả** ([Dynamic data masking](https://learn.microsoft.com/en-us/sql/relational-databases/security/dynamic-data-masking?view=sql-server-ver16)); điều kiện `WHERE` vẫn so trên giá trị thật. Ai có `SELECT` đều dò ra được bằng tìm kiếm nhị phân. DDM giảm **phơi nhiễm tình cờ** (nhân viên hỗ trợ không vô tình thấy dữ liệu trên màn hình), không chống người có ý đồ. Dữ liệu thật sự nhạy cảm cần Always Encrypted.

<span id="7-tde-ma-hoa-du-lieu-tai-cho-nghi"></span>

<span id="71-extensible-key-management-ekm"></span>

## 7. TDE: mã hóa dữ liệu khi lưu

```sql
USE master;
CREATE MASTER KEY ENCRYPTION BY PASSWORD = '<strong>';
CREATE CERTIFICATE TDE_SalesDB WITH SUBJECT = 'TDE for SalesDB';
BACKUP CERTIFICATE TDE_SalesDB TO FILE = '/secure/TDE_SalesDB.cer'
WITH PRIVATE KEY (FILE = '/secure/TDE_SalesDB.pvk', ENCRYPTION BY PASSWORD = '<strong2>');   -- làm NGAY
USE SalesDB;
CREATE DATABASE ENCRYPTION KEY WITH ALGORITHM = AES_256 ENCRYPTION BY SERVER CERTIFICATE TDE_SalesDB;
ALTER DATABASE SalesDB SET ENCRYPTION ON;
```

| Bảo vệ | Không bảo vệ |
|---|---|
| Data file, log file, backup bị chép đi | Dữ liệu trên đường truyền (cần TLS) |
| Ổ đĩa bị tháo mang đi | Người có quyền `SELECT`, kể cả DBA |

**Dễ nhầm:**

- Bật TDE trên **bất kỳ** database nào cũng mã hóa **tempdb** của cả instance.
- Với Always On, **mọi replica cần cùng certificate**.
- Mất certificate là mất dữ liệu ([Backup §4](backup_recovery.md#4-backup-encryption-va-tde)).

<span id="8-always-encrypted-ma-hoa-ma-server-khong-thay-plaintext"></span>

## 8. Always Encrypted: server không thấy plaintext

```text
Column Master Key: nằm NGOÀI SQL Server (kho certificate, Key Vault, HSM)
  └── mã hóa Column Encryption Key → mã hóa dữ liệu cột
Driver phía client mã hóa và giải mã; SQL Server chỉ thấy ciphertext.
```

| | DETERMINISTIC | RANDOMIZED |
|---|---|---|
| Cùng giá trị → cùng ciphertext | Có | Không |
| So sánh bằng, JOIN, GROUP BY | Được | Không |
| `LIKE`, so sánh khoảng, tính toán | Không | Không |
| Rủi ro suy luận từ tần suất giá trị | Có | Không |

Giới hạn phải tính trước: truy vấn phải tham số hóa; không `LIKE`, không so sánh khoảng (trừ khi dùng secure enclave); đổi khóa phải ghi lại toàn bộ cột. TDE phòng kẻ lấy file; Always Encrypted phòng cả người vận hành database. Nhiều hệ dùng cả hai.

<span id="9-ledger-table-sql-server-2022"></span>

## 9. Ledger (SQL Server 2022)

```sql
CREATE TABLE Finance.Balance (AccountID INT PRIMARY KEY, Amount DECIMAL(19,4) NOT NULL) WITH (LEDGER = ON);
CREATE TABLE Finance.Journal (EntryID BIGINT IDENTITY PRIMARY KEY, Amount DECIMAL(19,4) NOT NULL)
    WITH (LEDGER = ON (APPEND_ONLY = ON));
```

| | Temporal table | Audit | Ledger |
|---|---|---|---|
| Trả lời | Dữ liệu lúc đó trông thế nào | Ai làm gì, khi nào | Lịch sử có bị sửa không |
| Người quyền cao sửa được? | Có | Có (nếu lưu cùng máy) | **Không phát hiện được thì không**: digest lưu ngoài sẽ lộ ra |

Nguồn: [Ledger overview](https://learn.microsoft.com/en-us/sql/relational-databases/security/ledger/ledger-overview?view=sql-server-ver16).

## 10. SQL Server Audit

```sql
CREATE SERVER AUDIT SalesAudit TO FILE (FILEPATH = '/var/opt/mssql/audit/', MAXSIZE = 256MB, MAX_ROLLOVER_FILES = 40)
WITH (QUEUE_DELAY = 1000, ON_FAILURE = CONTINUE);
ALTER SERVER AUDIT SalesAudit WITH (STATE = ON);
CREATE SERVER AUDIT SPECIFICATION SrvSpec FOR SERVER AUDIT SalesAudit
ADD (FAILED_LOGIN_GROUP), ADD (SERVER_ROLE_MEMBER_CHANGE_GROUP), ADD (AUDIT_CHANGE_GROUP) WITH (STATE = ON);
```

| Quyết định | Đánh đổi |
|---|---|
| `ON_FAILURE = SHUTDOWN` | Không hành động nào thoát audit, nhưng đĩa audit đầy là instance dừng |
| Audit `SELECT` trên bảng nóng | Khối lượng khổng lồ; chỉ cho bảng nhạy cảm |

**Audit phải được chuyển ra khỏi server** (SIEM). Audit nằm trên máy bị xâm nhập là audit kẻ tấn công xóa được. `AUDIT_CHANGE_GROUP` để phát hiện ai đã cố tắt audit.

<span id="11-cung-hoa-be-mat-tan-cong"></span>

## 11. Thu hẹp bề mặt tấn công

```sql
EXEC sp_configure 'show advanced options', 1; RECONFIGURE;
EXEC sp_configure 'xp_cmdshell', 0; RECONFIGURE;
EXEC sp_configure 'Ole Automation Procedures', 0; RECONFIGURE;
EXEC sp_configure 'Ad Hoc Distributed Queries', 0; RECONFIGURE;
```

`xp_cmdshell` là mục tiêu số một khi kẻ tấn công có `sysadmin`: nó chạy lệnh hệ điều hành. Linked server kèm credential lưu sẵn là bề mặt hay bị quên; kiểm kê định kỳ qua `sys.servers` và `sys.linked_logins`.

<span id="12-trade-offs"></span>

## 12. Trade-off

| Biện pháp | Được | Mất | Khi nào |
|---|---|---|---|
| Windows/Entra ID | Không mật khẩu trong ứng dụng, MFA | Cần AD/Entra | Mặc định nếu môi trường cho phép |
| Chỉ cho gọi procedure | Quyền tối thiểu thật | Nhiều procedure phải viết | Đường đi nghiệp vụ quan trọng |
| RLS (FILTER + BLOCK) | Cách ly ở engine | Thêm điều kiện vào mọi truy vấn, cần index | Multi-tenant |
| DDM | Nhanh, không sửa ứng dụng | Dò được bằng `WHERE` | Giảm phơi nhiễm tình cờ |
| TDE | Bảo vệ file và backup | Mã hóa cả tempdb; mất certificate là mất dữ liệu | Production |
| Always Encrypted | DBA không đọc được | Mất `LIKE`, khoảng, tổng hợp; khóa phức tạp | Vài cột nhạy cảm nhất |
| Ledger | Bằng chứng chống sửa lịch sử | Chi phí ghi, digest lưu ngoài | Dữ liệu cần chứng minh với bên thứ ba |

<span id="13-checklist-bao-mat"></span>

## 13. Checklist

```text
□ sa tắt; ứng dụng không chạy bằng sysadmin hay db_owner
□ Quyền cấp cho role; rà soát sysadmin mỗi quý
□ Login trên mọi replica cùng SID; không có orphaned user
□ TLS bắt buộc; client trustServerCertificate=false
□ TDE bật; certificate đã backup ra nơi khác, mật khẩu ở kho bí mật
□ RLS có cả FILTER và BLOCK; session context đặt với @read_only = 1
□ DDM không được coi là biện pháp bảo mật chính
□ xp_cmdshell, OLE Automation, Ad Hoc Distributed Queries tắt
□ Audit sự kiện quyền hạn và bảng nhạy cảm; log chuyển ra SIEM
```

## 14. Tự giải thích theo Feynman

1. Hệ multi-tenant dùng RLS chỉ có FILTER. Một lỗi ở ứng dụng gán nhầm `TenantID` khi chèn. Chuyện gì xảy ra, và ai phát hiện?
2. Đội bảo mật nói "cột lương đã được che bằng DDM, an toàn rồi". Chứng minh sai bằng một truy vấn.
3. Đã bật TDE. Một DBA nghỉ việc mang theo bản dump bảng khách hàng chạy bằng `SELECT`. TDE có ngăn được không?
4. Sau khi restore database sang server mới, ứng dụng báo đăng nhập lỗi, dù login cùng tên đã tồn tại. Vì sao?
5. Vì sao `sp_set_session_context` phải có `@read_only = 1`, và cái giá của nó với connection pool là gì?

**Sai câu nào thì đọc lại:** câu 1 → §5.1 · câu 2 → §6 · câu 3 → §7 · câu 4 → §2.2 · câu 5 → §5.2.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi thử biến thể: nếu bảng có `DENY SELECT` mức bảng cho một role nhưng ai đó cấp `GRANT SELECT` cho một cột, role đó đọc được cột đó không (xem §3.2)?

??? note "Đáp án 1"

    Dòng được chèn với `TenantID` sai **thành công mà không báo lỗi**, rồi biến mất khỏi tầm nhìn của tenant đã chèn (lab L15). Tenant bị gán nhầm thấy một đơn hàng lạ; tenant đúng thấy đơn của mình "mất". Rất khó phát hiện. Thêm `BLOCK PREDICATE ... AFTER INSERT` (và `AFTER UPDATE`) thì lệnh chèn sai bị từ chối ngay (lỗi 33504).

??? note "Đáp án 2"

    `SELECT COUNT(*) FROM HR.Employees WHERE Salary > 50000000;` rồi thu hẹp dần khoảng (`BETWEEN`) như tìm kiếm nhị phân. DDM chỉ che giá trị trả về; điều kiện `WHERE` vẫn chạy trên giá trị thật (lab L15: `BETWEEN 89999 AND 90001` trả đúng khách hàng có hạn mức 90.000).

??? note "Đáp án 3"

    **Không.** TDE mã hóa dữ liệu khi **lưu trên đĩa** (data file, log, backup). Người có quyền `SELECT` đọc dữ liệu đã giải mã như bình thường. Phòng trường hợp này cần quyền tối thiểu, audit truy cập bảng nhạy cảm, và Always Encrypted cho các cột quan trọng nhất.

??? note "Đáp án 4"

    User trong database nối với login bằng **SID**, không bằng tên. Login cùng tên trên server mới có SID khác, nên user thành orphaned. Sửa nhanh: `ALTER USER ... WITH LOGIN = ...`. Phòng gốc: tạo login trên mọi server với cùng SID, hoặc dùng contained database user.

??? note "Đáp án 5"

    Không có `@read_only = 1`, một lỗ SQL injection có thể chạy `sp_set_session_context` để đổi `TenantID` và đọc dữ liệu tenant khác qua RLS. Có `@read_only = 1` thì đổi lại báo lỗi 15664 (lab L15). Cái giá: context thuộc **session** và còn nguyên khi kết nối quay về pool, nên kết nối đó không thể dùng cho tenant khác. Phải bỏ kết nối khỏi pool sau mỗi lần dùng, hoặc pool riêng theo tenant, hoặc chấp nhận không dùng `read_only` và đặt lại context ở một chỗ bắt buộc.

## 15. Thử trên máy của bạn

```bash
python docs/sqlserver/labs/run_lab.py --run --output artifacts/runs/<thư-mục-mới> --only L15
```

<span id="14-ghi-chu-chu-e-tiep-theo"></span>

## 16. Học tiếp

- [Linux và container](../platform/linux_containers.md): bí mật và TLS trong container.
- [JDBC](../integration/jdbc_java.md): TLS, session context, Always Encrypted từ Java.
- [Backup](backup_recovery.md): certificate và backup encryption.
- [Security (chủ đề chung)](../../security/roadmap.md).
