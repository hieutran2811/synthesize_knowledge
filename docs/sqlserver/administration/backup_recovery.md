---
title: "SQL Server Backup & Recovery"
topic: sqlserver
level: intermediate
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "SQL Server 2022 (16.x) self-managed; backup tới S3-compatible từ 2022; số đo lab L14 trên 2022-CU28-GDR1 (16.0.4335.5) Linux container, dữ liệu tổng hợp"
source_count: 3
---

# SQL Server Backup & Recovery

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Architecture §7](../fundamentals/architecture.md#7-transaction-log-trai-tim-cua-durability) · Học tiếp: [HA/DR](ha_dr.md).

**Bài này dành cho ai:** người chịu trách nhiệm "mất dữ liệu thì lấy lại được không, trong bao lâu", từ DBA tới trưởng nhóm phát triển.

**Học xong bạn làm được:**

1. Từ RPO và RTO của nghiệp vụ, suy ra lịch backup và chuỗi restore.
2. Khôi phục một bảng bị xóa nhầm về đúng thời điểm trước sự cố, mà không đè lên database đang chạy.
3. Biết vì sao một hệ "backup xanh suốt 3 năm" vẫn có thể không restore được, và kiểm tra trước điều đó.

Bài chịu trách nhiệm I11 trong [ma trận roadmap](../roadmap.md). Hành vi ghi "lab L14" đã chạy bằng `docs/sqlserver/labs/run_lab.py` trên **SQL Server 2022 CU28** (kết quả ở `artifacts/runs/t02-lab-2026-12-24-r5`). Nguồn chính: [Back up and restore overview](https://learn.microsoft.com/en-us/sql/relational-databases/backup-restore/back-up-and-restore-of-sql-server-databases?view=sql-server-ver16).

<span id="sql-server-backup-recovery"></span>

## 1. Backup không phải mục tiêu, restore mới là mục tiêu

Câu hỏi đúng không phải "có backup không?" mà là **"lần cuối restore thành công là khi nào, và mất bao lâu?"**. Nhiều tổ chức có job backup xanh suốt nhiều năm rồi phát hiện không restore được: mất certificate TDE, chuỗi log đứt, hoặc chưa ai từng thử.

```text
RPO (Recovery Point Objective): được phép mất tối đa bao nhiêu dữ liệu, tính theo thời gian
RTO (Recovery Time Objective) : được phép ngừng tối đa bao lâu

Ví dụ RPO 15 phút, RTO 1 giờ
  → log backup mỗi 15 phút (RPO quyết định tần suất)
  → cả chuỗi restore phải xong trong 60 phút (RTO quyết định chiến lược) – phải ĐO, không đoán
```

**Dễ nhầm:** backup nằm trên cùng hệ thống file mà kẻ tấn công chạm được thì không bảo vệ khỏi ransomware. Tối thiểu phải có một bản ở nơi khác và **không ghi đè được** (object lock, WORM).

<span id="2-recovery-model-quyet-inh-nhung-gi-co-the-lam"></span>

## 2. Recovery model quyết định những gì làm được

| Model | Log backup | Khôi phục tới thời điểm | Dùng cho |
|---|---|---|---|
| **SIMPLE** | Không | Không | Dev/test, kho dữ liệu nạp lại được từ nguồn |
| **FULL** | Bắt buộc phải có lịch | Có | Production |
| **BULK_LOGGED** | Có | Không, cho khoảng có thao tác bulk | Cửa sổ nạp lớn |

**Số đo (lab L14): "pseudo-simple".** Database vừa đặt FULL nhưng **chưa có full backup nào**:

| Thời điểm | `log_reuse_wait_desc` | Log đã dùng |
|---|---|---|
| Sau một loạt ghi, trước full backup đầu tiên | `NOTHING` | **0,6%** |
| Cùng lượng ghi đó, sau full backup đầu tiên | `LOG_BACKUP` | **77%** (của 200 MB) |

Trước full backup đầu tiên, chưa có gì để chuỗi log nối vào, nên log được tái dùng như SIMPLE. Hệ quả hai chiều: database "FULL" mới tạo **chưa có khả năng khôi phục tới thời điểm** cho tới khi có full backup; và ngay sau full backup đầu tiên, nếu chưa có job `BACKUP LOG` thì log bắt đầu phình.

```sql
-- Database FULL/BULK_LOGGED chưa có log backup trong 1 giờ
SELECT d.name, d.recovery_model_desc, d.log_reuse_wait_desc, MAX(b.backup_finish_date) AS LastLogBackup
FROM sys.databases d
LEFT JOIN msdb.dbo.backupset b ON b.database_name = d.name AND b.type = 'L'
WHERE d.recovery_model_desc <> 'SIMPLE' AND d.database_id > 4
GROUP BY d.name, d.recovery_model_desc, d.log_reuse_wait_desc
HAVING MAX(b.backup_finish_date) IS NULL OR MAX(b.backup_finish_date) < DATEADD(HOUR, -1, SYSDATETIME());
```

### 2.1 BULK_LOGGED dùng đúng cách

```sql
BACKUP LOG SalesDB TO DISK = '/backup/log/pre_etl.trn';    -- chốt điểm khôi phục trước
ALTER DATABASE SalesDB SET RECOVERY BULK_LOGGED;
-- ... nạp lớn, rebuild index lớn ...
ALTER DATABASE SalesDB SET RECOVERY FULL;
BACKUP LOG SalesDB TO DISK = '/backup/log/post_etl.trn';   -- chốt lại ngay
```

Trong khoảng BULK_LOGGED có thao tác bulk, chỉ khôi phục được tới **đầu hoặc cuối** khoảng đó, không tới một thời điểm bên trong. Hai lệnh `BACKUP LOG` bọc hai đầu là bắt buộc.

## 3. Các loại backup

### 3.1 Full

```sql
BACKUP DATABASE SalesDB TO DISK = '/backup/full/SalesDB_20260730.bak'
WITH COMPRESSION, CHECKSUM, STATS = 5, INIT;

-- Chia nhiều file để tăng tốc (mỗi file một luồng ghi)
BACKUP DATABASE SalesDB
TO DISK = '/backup1/SalesDB_1.bak', DISK = '/backup2/SalesDB_2.bak', DISK = '/backup3/SalesDB_3.bak'
WITH COMPRESSION, CHECKSUM;
```

- `CHECKSUM` kiểm checksum của từng page khi đọc, phát hiện page hỏng ngay lúc backup.
- `COMPRESSION` tiết kiệm dung lượng và thời gian ghi, tốn CPU. Lab L14: full 27,1 MB nén còn 0,9 MB, nhưng dữ liệu của lab là chuỗi lặp nên nén rất tốt; dữ liệu thật thường nén ít hơn nhiều.
- Chia file (striping): **mất một file là mất cả bộ**.
- Database có TDE: từ SQL Server 2019 CU5, khi backup có nén, `MAXTRANSFERSIZE` **tự tăng lên 128K** để dùng thuật toán nén tối ưu cho TDE; không cần đặt tay như trước ([Backup compression](https://learn.microsoft.com/en-us/sql/relational-databases/backup-restore/backup-compression-sql-server?view=sql-server-ver16)).

### 3.2 Differential

```sql
BACKUP DATABASE SalesDB TO DISK = '/backup/diff/SalesDB_1200.bak' WITH DIFFERENTIAL, COMPRESSION, CHECKSUM;
```

Differential chứa các extent đã đổi **kể từ full backup gần nhất** (đọc bitmap DCM, xem [Architecture §4.1](../fundamentals/architecture.md#41-page-8-kib-on-vi-oc-ghi-du-lieu)):

- Restore chỉ cần **full + differential mới nhất**, không cần differential trung gian.
- Differential phình dần cho tới lần full kế tiếp.

**Số đo (lab L14): `COPY_ONLY` không làm đứt chuỗi.** Thứ tự: full thường, vài log, full `COPY_ONLY`, rồi differential. Trong `msdb.dbo.backupset`, `differential_base_lsn` của bản differential **bằng `first_lsn` của bản full thường**, không phải của bản `COPY_ONLY`. Vì vậy backup tạm trước khi deploy phải luôn dùng `COPY_ONLY`; một full thường chụp "cho chắc" sẽ đổi gốc của các differential sau đó, và nếu file đó bị xóa thì các differential kia vô dụng.

### 3.3 Log

```sql
BACKUP LOG SalesDB TO DISK = '/backup/log/SalesDB_1430.trn' WITH COMPRESSION, CHECKSUM;
```

Log backup làm hai việc cùng lúc: cho phép khôi phục tới thời điểm **và** cho phép tái dùng phần log đã sao lưu. Tần suất bằng RPO.

<span id="34-tail-log-backup-buoc-bi-bo-quen-nhieu-nhat"></span>

### 3.4 Tail-log backup: bước hay bị quên nhất

```sql
-- Database còn truy cập được: chụp phần log chưa sao lưu
BACKUP LOG SalesDB TO DISK = '/backup/log/SalesDB_tail.trn' WITH NORECOVERY, CHECKSUM;
-- Data file hỏng nhưng log file còn: vẫn cứu được phần cuối
BACKUP LOG SalesDB TO DISK = '/backup/log/SalesDB_tail.trn' WITH NO_TRUNCATE, CONTINUE_AFTER_ERROR;
```

Bỏ tail-log là mất toàn bộ giao dịch từ log backup gần nhất tới lúc sự cố, một cách không cần thiết.

<span id="35-file-filegroup-backup"></span>

### 3.5 File và filegroup backup

Filegroup chỉ đọc chỉ cần backup một lần. Đây là nền của **piecemeal restore** (mục 5.4) cho database rất lớn đã tách filegroup theo vòng đời dữ liệu ([Partitioning](../performance/partitioning.md)).

### 3.6 Backup tới object storage

```sql
-- S3-compatible (SQL Server 2022): MinIO, Ceph, AWS S3
CREATE CREDENTIAL [s3://minio.corp.local:9000/mssql-backup]
    WITH IDENTITY = 'S3 Access Key', SECRET = '<access_key>:<secret_key>';
BACKUP DATABASE SalesDB TO URL = 's3://minio.corp.local:9000/mssql-backup/SalesDB_full.bak'
WITH COMPRESSION, CHECKSUM, MAXTRANSFERSIZE = 20971520;
```

Backup tới S3-compatible (mới từ 2022) cho phép dùng object storage nội bộ làm đích, và bật object lock ở phía storage để có bản **không ghi đè được**. Nguồn: [Backup to URL for S3-compatible object storage](https://learn.microsoft.com/en-us/sql/relational-databases/backup-restore/sql-server-backup-to-url-s3-compatible-object-storage?view=sql-server-ver16).

<span id="41-backup-encryption"></span>

<span id="42-iem-chet-nguoi-certificate-va-restore"></span>

## 4. Backup encryption và TDE

```sql
USE master;
CREATE MASTER KEY ENCRYPTION BY PASSWORD = '<strong>';
CREATE CERTIFICATE BackupCert WITH SUBJECT = 'Backup encryption';
-- BẮT BUỘC: backup certificate kèm private key ra nơi khác
BACKUP CERTIFICATE BackupCert TO FILE = '/secure/BackupCert.cer'
WITH PRIVATE KEY (FILE = '/secure/BackupCert.pvk', ENCRYPTION BY PASSWORD = '<strong2>');
BACKUP DATABASE SalesDB TO DISK = '/backup/full/SalesDB_enc.bak'
WITH COMPRESSION, CHECKSUM, ENCRYPTION (ALGORITHM = AES_256, SERVER CERTIFICATE = BackupCert);
```

**Dễ nhầm, và đắt nhất:** database bật TDE thì backup cũng được mã hóa. **Không có certificate thì file backup vô dụng.** Xoay certificate rồi xóa bản cũ cũng vậy: backup cũ hơn vẫn cần certificate cũ.

```sql
SELECT name, expiry_date, pvt_key_last_backup_date,
       CASE WHEN pvt_key_last_backup_date IS NULL THEN 'CHƯA BACKUP' ELSE 'OK' END AS Status
FROM sys.certificates;
```

## 5. Restore

### 5.1 Chuỗi restore đầy đủ

```sql
BACKUP LOG SalesDB TO DISK = '/backup/log/tail.trn' WITH NORECOVERY;              -- 0. tail-log nếu còn được
RESTORE DATABASE SalesDB FROM DISK = '/backup/full/SalesDB.bak' WITH NORECOVERY, REPLACE;   -- 1. full
RESTORE DATABASE SalesDB FROM DISK = '/backup/diff/SalesDB_1200.bak' WITH NORECOVERY;       -- 2. diff mới nhất
RESTORE LOG SalesDB FROM DISK = '/backup/log/SalesDB_1215.trn' WITH NORECOVERY;             -- 3. log theo thứ tự
RESTORE LOG SalesDB FROM DISK = '/backup/log/tail.trn' WITH NORECOVERY;
RESTORE DATABASE SalesDB WITH RECOVERY;                                                    -- 4. mở database
```

`NORECOVERY` giữ database ở trạng thái `RESTORING` để còn áp tiếp; `RECOVERY` hoàn tất và **không áp thêm được nữa**. Lỡ `RECOVERY` sớm là phải làm lại từ đầu, nên lúc sự cố hãy sinh script từ `msdb.dbo.backupset` rồi mới chạy, không gõ tay.

<span id="52-point-in-time-recovery"></span>

### 5.2 Khôi phục tới thời điểm (point-in-time)

**Số đo (lab L14):** bảng 80.002 dòng; ghi lại thời điểm T; 2 giây sau `DROP TABLE`; log backup. Restore sang **database mới**: full, log 1, rồi log 2 với `STOPAT = T`:

```sql
RESTORE DATABASE LabBk_R FROM DISK = '.../LabBk_full.bak' WITH NORECOVERY,
    MOVE 'LabBk' TO '.../LabBk_R.mdf', MOVE 'LabBk_log' TO '.../LabBk_R_log.ldf';
RESTORE LOG LabBk_R FROM DISK = '.../LabBk_log1.trn' WITH NORECOVERY;
RESTORE LOG LabBk_R FROM DISK = '.../LabBk_log2.trn' WITH RECOVERY, STOPAT = '2026-12-24T13:50:29.133';
```

Kết quả: bảng có lại đủ **80.002 dòng**; cả chuỗi restore mất **2,96 giây** trên dữ liệu nhỏ của lab (phần áp log xử lý khoảng 19.600 page).

**Restore ra database mới, không đè lên database đang chạy.** Sau đó chép bảng bị xóa sang. Cách này giữ nguyên các giao dịch hợp lệ xảy ra sau sự cố; restore đè lên production sẽ mất chúng.

**Dễ nhầm:** `STOPAT` dùng **giờ của server**, không phải giờ của máy bạn. Server chạy UTC (container mặc định) mà bạn đưa giờ địa phương thì restore dừng sai chỗ, lệch đúng số giờ múi giờ. Khi cần chính xác tới một transaction, dùng LSN với `STOPBEFOREMARK`.

### 5.3 Page-level restore

```sql
SELECT DB_NAME(database_id) AS DbName, file_id, page_id, event_type, error_count FROM msdb.dbo.suspect_pages;
RESTORE DATABASE SalesDB PAGE = '1:23456' FROM DISK = '/backup/full/SalesDB.bak' WITH NORECOVERY;
-- rồi áp log, chụp tail-log, áp tail-log WITH RECOVERY
```

Chỉ vài page hỏng thì restore page nhanh hơn restore cả database hàng TB rất nhiều. Restore page khi database vẫn online là tính năng của Enterprise.

### 5.4 Piecemeal restore

```sql
RESTORE DATABASE SalesDB FILEGROUP = 'PRIMARY', FILEGROUP = 'FG_Data'
FROM DISK = '/backup/full/SalesDB.bak' WITH PARTIAL, NORECOVERY;
RESTORE LOG SalesDB FROM DISK = '/backup/log/SalesDB_1430.trn' WITH RECOVERY;
-- Database online với phần nóng; truy vấn chạm FG_Archive lỗi cho tới khi restore tiếp
RESTORE DATABASE SalesDB FILEGROUP = 'FG_Archive' FROM DISK = '/backup/fg/SalesDB_FGArchive.bak' WITH RECOVERY;
```

Đây là cách hiệu quả nhất để cắt RTO của database rất lớn.

<span id="55-uoc-luong-va-theo-doi-rto"></span>

### 5.5 Đo RTO

```sql
SELECT session_id, command, percent_complete, estimated_completion_time / 60000.0 AS EstMinLeft
FROM sys.dm_exec_requests WHERE command LIKE 'RESTORE%' OR command LIKE 'BACKUP%';
```

Restore thường **chậm hơn** backup: data file phải được tạo (zero-out nếu không có IFI), log phải được áp lại. RTO công bố phải dựa trên **thời gian restore đo được** trong diễn tập.

## 6. Xác minh backup

```sql
RESTORE VERIFYONLY FROM DISK = '/backup/full/SalesDB.bak' WITH CHECKSUM;   -- lab L14: "The backup set on file 1 is valid."
RESTORE HEADERONLY  FROM DISK = '/backup/full/SalesDB.bak';
RESTORE FILELISTONLY FROM DISK = '/backup/full/SalesDB.bak';
```

**Dễ nhầm:** `VERIFYONLY` chỉ kiểm **cấu trúc và checksum của file backup**, không kiểm dữ liệu bên trong có toàn vẹn hay chuỗi restore có đủ không.

```text
1. BACKUP ... WITH CHECKSUM          → page hỏng bị phát hiện lúc backup
2. RESTORE VERIFYONLY WITH CHECKSUM  → file không hỏng trên đường lưu trữ
3. RESTORE thật sang server thử      → chuỗi backup dùng được
4. DBCC CHECKDB trên bản restore     → dữ liệu bên trong toàn vẹn
5. Kiểm tra nghiệp vụ (đếm dòng, so mẫu) → dữ liệu đúng như mong đợi
```

Chỉ bước 3–5 trả lời được câu hỏi ở mục 1.

<span id="71-ola-hallengren-chuan-thuc-te"></span>

<span id="72-alert-can-co"></span>

## 7. Lịch backup production

```text
Tham chiếu cho RPO 15 phút / RTO 1 giờ:
  Chủ nhật 23:00   : FULL (nén, checksum)
  Thứ 2–7  23:00   : DIFF
  Mỗi 15 phút      : LOG
  Trước mỗi deploy : FULL COPY_ONLY

Retention: log phải giữ đủ lâu để khôi phục tới bất kỳ điểm nào trong khoảng cam kết;
           FULL/DIFF/LOG cùng ít nhất một bản ngoài site, không ghi đè được.
```

Bộ `DatabaseBackup` của Ola Hallengren là chuẩn thực tế trong cộng đồng. Tham số dễ sai nhất là thời gian dọn file log: log chỉ giữ 3 ngày thì chỉ khôi phục được trong 3 ngày, bất kể full giữ bao lâu.

| Cảnh báo | Ngưỡng | Vì sao |
|---|---|---|
| Full backup trễ | Quá chu kỳ + vài giờ | Backup không chạy là RPO đã vỡ mà không ai biết |
| Log backup trễ | Quá 2 lần chu kỳ | Vỡ RPO, và log sắp đầy |
| Kích thước backup đổi đột ngột | ±30% so với trung bình | Dữ liệu bị xóa hàng loạt, hoặc backup không đủ |
| `suspect_pages` có dòng mới | Bất kỳ | Dữ liệu đang hỏng |
| Certificate chưa backup | `pvt_key_last_backup_date IS NULL` | Backup mã hóa không restore được |

<span id="8-dr-drill-phan-khong-the-bo"></span>

## 8. Diễn tập khôi phục

```text
Hàng tháng (tự động được):
□ Restore full + diff + log mới nhất sang server thử; DBCC CHECKDB
□ Đếm dòng các bảng chính so với production
□ ĐO thời gian restore, so với RTO đã cam kết
Hàng quý (có người):
□ Giả lập mất primary; restore từ bản ngoài site
□ Restore trên server CHƯA có certificate TDE (kiểm quy trình khóa)
□ Đổi kết nối ứng dụng, kiểm tra nghiệp vụ đầu cuối
Hàng năm:
□ Diễn tập ransomware: chỉ dùng bản không ghi đè được
```

<span id="9-compare-chien-luoc-backup"></span>

## 9. So sánh chiến lược

| Chiến lược | RPO | RTO | Độ phức tạp |
|---|---|---|---|
| Chỉ FULL hàng tuần | Tới 7 ngày | Giờ | Rất thấp |
| FULL + LOG | Phút | Giờ (nhiều log phải áp) | Thấp |
| FULL + DIFF + LOG | Phút | Ngắn hơn (ít log hơn) | Trung bình |
| + Piecemeal | Phút | Phút cho phần nóng | Cao |
| Always On + backup | Giây | Giây tới phút (failover) | Cao |

**Always On không thay thế backup.** Nó bảo vệ khỏi mất máy, không bảo vệ khỏi `DELETE` sai hay ransomware, vì những thứ đó được sao sang secondary gần như ngay lập tức ([HA/DR](ha_dr.md)).

SQL Server 2022 có snapshot backup bằng T-SQL (`ALTER DATABASE ... SET SUSPEND_FOR_SNAPSHOT_BACKUP = ON`, rồi `BACKUP ... WITH METADATA_ONLY`): đóng băng IO trong lúc hạ tầng storage chụp snapshot. Phụ thuộc storage hỗ trợ snapshot nhất quán.

<span id="10-trade-offs"></span>

## 10. Trade-off

| Quyết định | Được | Mất | Cách chọn |
|---|---|---|---|
| `COMPRESSION` | Ít dung lượng, nhanh hơn | Tốn CPU | Bật mặc định |
| `CHECKSUM` | Phát hiện hỏng sớm | Chút CPU | Luôn bật |
| Log backup mỗi 5 phút | RPO 5 phút | Nhiều file, nhiều bước restore | Theo RPO nghiệp vụ |
| Striping | Backup nhanh hơn | Mất một file là mất cả bộ | Database lớn |
| Backup encryption | Backup bị lấy cũng không đọc được | Mất khóa là mất dữ liệu | Bắt buộc khi backup ra ngoài |
| Backup trên secondary của AG | Giảm tải primary | Full phải là `COPY_ONLY`; không có differential | Khi có AG |

## 11. Tự giải thích theo Feynman

1. Database tạo hôm qua, đặt FULL, có job log backup mỗi 15 phút nhưng job full backup đầu tiên chạy vào Chủ nhật. Hôm nay là thứ Tư, ổ đĩa hỏng. Khôi phục được gì?
2. Ai đó `DROP TABLE` lúc 14:32. Viết các bước để lấy lại bảng mà không mất đơn hàng tạo sau 14:32.
3. Trước khi deploy, đồng nghiệp chụp một full backup thường (không `COPY_ONLY`) ra ổ tạm, rồi xóa sau khi deploy xong. Tối đó differential vẫn chạy. Tuần sau cần restore. Chuyện gì xảy ra?
4. `RESTORE VERIFYONLY` báo valid mỗi đêm suốt một năm. Đủ để cam kết RTO 1 giờ chưa?
5. Database TDE, server bị mất hoàn toàn. Bạn có đủ file `.bak` và `.trn`. Còn thiếu gì?

**Sai câu nào thì đọc lại:** câu 1 → §2 · câu 2 → §5.2 · câu 3 → §3.2 · câu 4 → §6 · câu 5 → §4.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi thử biến thể: ở câu 2, nếu log backup chạy mỗi 1 giờ và sự cố lúc 14:32, bạn cần thêm bước nào để không mất dữ liệu từ 14:00 tới 14:32?

??? note "Đáp án 1"

    Gần như **không có gì từ backup**. Chưa có full backup thì database ở chế độ pseudo-simple: log được tái dùng như SIMPLE (lab L14: `NOTHING`, 0,6% trước full backup đầu), và các log backup (nếu job chạy được) không có full backup nào để nối vào. Bài học: full backup ngay sau khi tạo database hoặc chuyển sang FULL, và cảnh báo khi database FULL chưa từng có full backup.

??? note "Đáp án 2"

    (1) Chụp log backup ngay (hoặc chờ job) để có log chứa thời điểm 14:32. (2) Restore full gần nhất **sang database mới** với `NORECOVERY` và `MOVE`. (3) Áp differential mới nhất, rồi các log theo thứ tự với `NORECOVERY`. (4) Log cuối áp với `STOPAT` ngay trước 14:32 (theo giờ server) và `RECOVERY`. (5) Chép bảng từ database mới về production. Production giữ nguyên các đơn hàng sau 14:32. Lab L14 làm đúng quy trình này và lấy lại đủ 80.002 dòng.

??? note "Đáp án 3"

    Full thường trở thành **gốc mới** của các differential (lab L14: `differential_base_lsn` trỏ tới bản full thường, không phải bản `COPY_ONLY`). Differential tối đó dựa trên bản full ở ổ tạm đã bị xóa, nên không restore được bằng full Chủ nhật. Chỉ còn cách full Chủ nhật cộng toàn bộ log backup từ đó. Nếu thiếu một log thì mất. Backup tạm luôn phải dùng `COPY_ONLY`.

??? note "Đáp án 4"

    Chưa. `VERIFYONLY` chỉ chứng minh file đọc được và checksum đúng. Nó không chứng minh chuỗi đủ (không thiếu log), certificate có sẵn, dữ liệu bên trong toàn vẹn, hay restore xong trong 1 giờ. Cần restore thật sang server thử, chạy CHECKDB, và **đo thời gian** trên dữ liệu có kích thước như production.

??? note "Đáp án 5"

    **Certificate TDE kèm private key** (và mật khẩu của private key), được backup ra nơi khác. Không có nó, server mới không mở được file backup. Nếu certificate đã từng được xoay vòng, cần cả các certificate cũ còn dùng cho backup trong khoảng retention.

## 12. Thử trên máy của bạn

```bash
python docs/sqlserver/labs/run_lab.py --run --output artifacts/runs/<thư-mục-mới> --only L14
```

## 13. Học tiếp

<span id="11-ghi-chu-chu-e-tiep-theo"></span>

- [HA/DR](ha_dr.md): Always On, log shipping; bổ trợ chứ không thay thế backup.
- [Security](security.md): TDE, quản lý certificate.
- [Partitioning](../performance/partitioning.md): filegroup chỉ đọc, piecemeal restore.
- [Monitoring](../performance/monitoring_troubleshooting.md): cảnh báo backup, `suspect_pages`, CHECKDB.
