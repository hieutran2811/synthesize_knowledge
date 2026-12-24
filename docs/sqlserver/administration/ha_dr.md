---
title: "SQL Server High Availability & Disaster Recovery"
topic: sqlserver
level: intermediate
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "SQL Server 2022 (16.x) self-managed; Always On trên Windows (WSFC) và Linux (Pacemaker, CLUSTER_TYPE EXTERNAL/NONE); chưa có lab Availability Group: các con số RTO là kinh nghiệm, không phải số đo"
source_count: 3
---

# SQL Server High Availability & Disaster Recovery

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Backup](backup_recovery.md), [Architecture §7](../fundamentals/architecture.md#7-transaction-log-trai-tim-cua-durability) · Học tiếp: [Security](security.md).

**Bài này dành cho ai:** người thiết kế hoặc vận hành hệ thống cần chạy tiếp khi mất máy, mất site.

**Học xong bạn làm được:**

1. Phân biệt HA và DR, và chọn công nghệ từ RPO/RTO cùng ngân sách.
2. Đọc hai hàng đợi của Availability Group và biết mỗi cái ảnh hưởng tới RPO hay RTO.
3. Chuẩn bị đủ những thứ AG không tự sao chép, để failover không thành sự cố thứ hai.

Bài chịu trách nhiệm I09 và một phần I11 trong [ma trận roadmap](../roadmap.md). Nguồn chính: [Always On availability groups overview](https://learn.microsoft.com/en-us/sql/database-engine/availability-groups/windows/overview-of-always-on-availability-groups-sql-server?view=sql-server-ver16). Bài **chưa có lab** dựng Availability Group; mọi con số thời gian failover là kinh nghiệm thường gặp, phải đo trên hệ của bạn.

<span id="sql-server-high-availability-disaster-recovery"></span>

## 1. HA và DR trả lời hai câu hỏi khác nhau

| | HA (High Availability) | DR (Disaster Recovery) |
|---|---|---|
| Bảo vệ khỏi | Mất một máy, vá lỗi, hỏng phần cứng đơn lẻ | Mất cả datacenter, ransomware, thảm họa |
| Phạm vi | Một site, mạng độ trễ thấp | Site khác, độ trễ cao hơn |
| Mục tiêu điển hình | RPO 0, RTO giây | RPO giây tới phút, RTO phút tới giờ |
| Cơ chế | AG đồng bộ, FCI | AG bất đồng bộ, log shipping, backup ngoài site |

**Sao chép đồng bộ không phải backup.** Một câu `DELETE` sai được sao sang secondary trong vài mili giây. [Backup](backup_recovery.md) và bài này là hai lớp bảo vệ khác nhau, cần cả hai.

Ba câu hỏi phải trả lời **trước** khi chọn công nghệ:

1. RPO và RTO thật là bao nhiêu, do nghiệp vụ đưa ra bằng con số?
2. Ngân sách cho mấy bản sao dữ liệu, edition nào (Standard hay Enterprise)?
3. Có cần đọc trên secondary (báo cáo, chạy backup) không?

## 2. Always On Availability Groups

<span id="21-kien-truc"></span>

### 2.1 Dữ liệu chảy thế nào

```text
Primary: transaction ghi log record
  → gửi khối log sang secondary
  → secondary ghi log xuống đĩa ("harden") → báo lại primary
  → ĐỒNG BỘ: primary chỉ trả "OK" commit sau khi nhận báo lại   ⇒ RPO = 0
    BẤT ĐỒNG BỘ: primary trả "OK" ngay, không chờ                ⇒ RPO > 0
  → secondary "redo" log vào data file (luồng redo) – ĐỘC LẬP với commit
```

**Dễ nhầm:** ở chế độ đồng bộ, "đồng bộ" nghĩa là **log đã bền trên secondary**, không phải dữ liệu đã hiện ra trên secondary. Redo có thể chậm hơn, nên secondary đọc được vẫn trả dữ liệu cũ hơn primary. Không mất dữ liệu, nhưng không tức thời.

**Phép tính bằng tay về độ trễ ghi:** mỗi commit đồng bộ thêm một lượt khứ hồi mạng cộng thời gian secondary ghi log. Cùng datacenter (khoảng 0,5 ms) thì gần như không thấy. Hai site cách 1.000 km (khoảng 10–20 ms khứ hồi) thì một ứng dụng commit tuần tự tối đa khoảng 50–100 commit mỗi giây cho mỗi luồng. Vì vậy replica ở site xa thường để bất đồng bộ.

### 2.2 Tạo AG

```sql
-- Điều kiện: cluster sẵn sàng, Always On bật trên từng instance, database ở FULL và đã có full backup
CREATE AVAILABILITY GROUP [AG_SALES]
WITH (AUTOMATED_BACKUP_PREFERENCE = SECONDARY, DB_FAILOVER = ON,
      REQUIRED_SYNCHRONIZED_SECONDARIES_TO_COMMIT = 1, CLUSTER_TYPE = WSFC)   -- EXTERNAL cho Pacemaker, NONE cho read-scale
FOR DATABASE [SalesDB]
REPLICA ON
  N'SQL1' WITH (ENDPOINT_URL = N'TCP://sql1.corp.local:5022', AVAILABILITY_MODE = SYNCHRONOUS_COMMIT,
                FAILOVER_MODE = AUTOMATIC, SEEDING_MODE = AUTOMATIC, SECONDARY_ROLE (ALLOW_CONNECTIONS = READ_ONLY)),
  N'SQL2' WITH (ENDPOINT_URL = N'TCP://sql2.corp.local:5022', AVAILABILITY_MODE = SYNCHRONOUS_COMMIT,
                FAILOVER_MODE = AUTOMATIC, SEEDING_MODE = AUTOMATIC, SECONDARY_ROLE (ALLOW_CONNECTIONS = READ_ONLY)),
  N'SQL3' WITH (ENDPOINT_URL = N'TCP://sql3-dr.corp.local:5022', AVAILABILITY_MODE = ASYNCHRONOUS_COMMIT,
                FAILOVER_MODE = MANUAL, SEEDING_MODE = AUTOMATIC, SECONDARY_ROLE (ALLOW_CONNECTIONS = READ_ONLY));
ALTER AVAILABILITY GROUP [AG_SALES] ADD LISTENER N'sales-listener' (WITH IP ((N'10.10.1.50', N'255.255.255.0')), PORT = 1433);
```

| Tham số | Ý nghĩa thực tế |
|---|---|
| `REQUIRED_SYNCHRONIZED_SECONDARIES_TO_COMMIT = 1` | Mỗi commit phải có ít nhất 1 secondary đồng bộ xác nhận. Secondary đó chết thì **primary ngừng nhận ghi** cho tới khi có secondary đồng bộ khác: đổi availability lấy độ bền |
| `SEEDING_MODE = AUTOMATIC` | Engine tự truyền database sang secondary, không cần backup/restore tay; tốn băng thông, chậm với database nhiều TB qua WAN |
| `DB_FAILOVER = ON` | Failover khi một database mất khả năng hoạt động, không chỉ khi cả instance chết |

<span id="23-giam-sat-ag"></span>

### 2.3 Giám sát: hai hàng đợi, hai ý nghĩa

```sql
SELECT ar.replica_server_name, ars.role_desc, drs.database_name, drs.synchronization_state_desc,
       drs.log_send_queue_size / 1024.0 AS LogSendQueueMB, drs.log_send_rate / 1024.0 AS LogSendRateMBps,
       drs.redo_queue_size / 1024.0 AS RedoQueueMB, drs.redo_rate / 1024.0 AS RedoRateMBps,
       drs.secondary_lag_seconds
FROM sys.dm_hadr_database_replica_states drs
JOIN sys.availability_replicas ar ON drs.replica_id = ar.replica_id
JOIN sys.dm_hadr_availability_replica_states ars ON ar.replica_id = ars.replica_id;
```

| Chỉ số | Đo cái gì | Ảnh hưởng tới |
|---|---|---|
| `log_send_queue_size` | Log đã sinh ở primary, chưa tới secondary | **RPO**: mất bao nhiêu nếu primary chết lúc này |
| `redo_queue_size` | Log đã bền ở secondary, chưa áp vào data file | **RTO** (phải redo xong mới lên primary) và độ mới khi đọc trên secondary |

**Phép tính bằng tay:** `redo_queue_size` 6 GB, `redo_rate` 50 MB/s. Failover sang replica này phải redo khoảng 120 giây trước khi database mở. RTO thật là thời gian phát hiện sự cố cộng 2 phút đó, không phải "vài giây".

Wait `HADR_SYNC_COMMIT` ở primary cho biết thời gian commit đang chờ secondary; tăng đột biến nghĩa là mạng hoặc đĩa log của secondary có vấn đề, và ứng dụng chậm ghi theo.

<span id="24-readable-secondary-loi-ich-va-ba-cai-bay"></span>

### 2.4 Readable secondary: lợi ích và bốn cái bẫy

```text
jdbc:sqlserver://sales-listener:1433;databaseName=SalesDB;applicationIntent=ReadOnly
```

| Bẫy | Chi tiết |
|---|---|
| **Truy vấn trên secondary chạy dưới snapshot isolation** | Engine tự chuyển, hint isolation bị bỏ qua; version store nằm ở tempdb của secondary |
| **Primary cũng tốn thêm** | Khi bật đọc trên secondary, các dòng bị sửa ở **primary** cũng được gắn thông tin row version (tới 14 byte mỗi dòng), giống khi bật RCSI ([Transactions §4.3](../fundamentals/transactions.md#43-rcsi-oc-ban-a-commit-thay-vi-cho-lock)) |
| **Dữ liệu trễ theo redo** | Không tức thời, kể cả replica đồng bộ; theo dõi `secondary_lag_seconds` |
| **Truy vấn dài chặn redo** | Truy vấn trên secondary giữ lock Sch-S; primary chạy DDL thì luồng redo chờ, cả AG trễ dần |

Bẫy cuối là nguyên nhân thật của sự cố "secondary trễ hàng giờ": báo cáo chạy 2 giờ trên secondary, primary chạy `ALTER TABLE`, redo đứng chờ. Thống kê mà truy vấn trên secondary cần được tạo dạng tạm trong tempdb và mất khi failover hoặc restart, nên plan trên secondary có thể khác primary.

### 2.5 Failover

```sql
ALTER AVAILABILITY GROUP [AG_SALES] FAILOVER;                         -- có kế hoạch, không mất dữ liệu (chạy TRÊN node đích)
ALTER AVAILABILITY GROUP [AG_SALES] FORCE_FAILOVER_ALLOW_DATA_LOSS;   -- sang replica bất đồng bộ: CÓ THỂ MẤT DỮ LIỆU
```

`FORCE_FAILOVER_ALLOW_DATA_LOSS` là **quyết định nghiệp vụ**: trước khi chạy phải biết mất bao nhiêu (`log_send_queue_size`, `last_commit_time`) và ai chấp nhận.

Chuyển có kế hoạch giữa hai site:

```text
1. Đổi replica đích từ ASYNCHRONOUS sang SYNCHRONOUS_COMMIT
2. Chờ SYNCHRONIZED và redo_queue gần 0
3. FAILOVER từ node đích
4. Đổi replica cũ về ASYNCHRONOUS nếu cần; kiểm tra ứng dụng qua listener
```

<span id="26-nhung-gi-ag-khong-replicate"></span>

### 2.6 Những gì AG không sao chép

AG chỉ sao chép **nội dung database người dùng**. Danh sách gây sự cố sau failover nhiều nhất:

| Không được sao chép | Cách xử lý |
|---|---|
| Login mức instance (`master`) | Script hóa login **kèm SID**, đồng bộ mọi replica; hoặc contained AG (2022) |
| SQL Agent job | Deploy lên mọi node; job tự kiểm tra mình đang ở primary |
| Linked server, credential, cấu hình server | Quản lý bằng script/IaC |
| Certificate TDE trong `master` | Tạo cùng certificate trên mọi replica |
| `msdb` (lịch sử backup, job) | Giám sát tập trung |

```sql
-- Job chỉ chạy trên replica được chọn để backup
IF sys.fn_hadr_backup_is_preferred_replica('SalesDB') = 0 RETURN;
```

### 2.7 Contained Availability Group (SQL Server 2022)

Contained AG có `master` và `msdb` riêng ở phạm vi AG, nên login, job và metadata đi cùng AG khi failover. Nguồn: [Contained AG](https://learn.microsoft.com/en-us/sql/database-engine/availability-groups/windows/contained-availability-groups-overview?view=sql-server-ver16). Đọc kỹ giới hạn trước khi chuyển AG đang chạy sang mô hình này.

<span id="28-distributed-ag-va-read-scale-ag"></span>

### 2.8 Read-scale AG và Distributed AG

- **Read-scale AG** (`CLUSTER_TYPE = NONE`): không cần cluster manager, không tự failover; để nhân bản đọc, hoặc chạy trong Kubernetes.
- **Distributed AG**: nối hai AG (thường ở hai region, hoặc Windows với Linux), dùng cho DR đa region và chuyển đổi hệ điều hành hay phiên bản.

## 3. Failover Cluster Instance (FCI)

```text
Node A ─┐
        ├── shared storage (SAN, S2D, shared disk)
Node B ─┘
Một instance di chuyển giữa các node. Dữ liệu chỉ có một bản.
```

| Đặc điểm | Ý nghĩa |
|---|---|
| Bảo vệ mức instance | Login, job, `msdb` đi theo; không có vấn đề ở mục 2.6 |
| Không nhân bản dữ liệu | Shared storage là điểm hỏng duy nhất cho dữ liệu |
| Không có secondary để đọc | Không giảm tải đọc được |
| Thời gian chuyển | Bằng thời gian instance khởi động và recovery database; thường vài chục giây tới vài phút (kinh nghiệm) |

FCI hay được kết hợp với AG: FCI cho HA trong site, AG bất đồng bộ sang site khác cho DR.

## 4. Log Shipping

```sql
EXEC master.dbo.sp_add_log_shipping_secondary_database
    @secondary_database = N'SalesDB', @primary_server = N'SQL-PRIMARY', @primary_database = N'SalesDB',
    @restore_delay = 60,     -- TRỄ 60 phút có chủ đích
    @restore_mode = 1,       -- STANDBY: đọc được giữa các lần restore
    @disconnect_users = 1;
```

Công nghệ cũ nhưng còn hai chỗ đứng không thay được:

1. **`@restore_delay`**: secondary cố tình trễ 1 giờ. Khi ai đó `DROP TABLE` hay ransomware bắt đầu mã hóa, bạn có một bản "trước sự cố" đang chạy, không phải chờ restore. Always On **không** làm được điều này.
2. **Khác phiên bản**: restore log lên phiên bản cao hơn được, hữu ích khi chuyển đổi.

Nhược điểm: không tự failover, RPO bằng tần suất log backup.

<span id="5-cac-co-che-nhan-ban-khac"></span>

## 5. Các cơ chế khác

| Cơ chế | Mục đích | Ghi chú |
|---|---|---|
| Transactional replication | Phân phối một phần dữ liệu tới nhiều đích | Không phải HA ([Data movement](../integration/data_movement.md)) |
| Database Mirroring | HA thế hệ trước AG | Deprecated, không dùng cho hệ mới |
| Azure SQL Managed Instance | HA có sẵn | Dịch vụ quản lý |

<span id="6-compare-chon-cong-nghe-theo-yeu-cau"></span>

## 6. Chọn công nghệ theo yêu cầu

Điều kiện edition theo [Editions and supported features of SQL Server 2022](https://learn.microsoft.com/en-us/sql/sql-server/editions-and-components-of-sql-server-2022?view=sql-server-ver16); kiểm lại trên bảng đó trước khi chọn.

| | AG đồng bộ | AG bất đồng bộ | FCI | Log shipping | Chỉ backup |
|---|---|---|---|---|---|
| RPO | 0 | Giây | 0 | Phút | Phút |
| RTO (kinh nghiệm) | Giây tới phút (tự động) | Phút (thủ công) | Chục giây tới phút | Chục phút | Giờ |
| Tự failover | Có | Không | Có | Không | – |
| Đọc trên secondary | Có | Có | Không | Có (STANDBY) | Không |
| Bảo vệ khỏi lỗi logic | Không | Không | Không | **Có** (với restore delay) | **Có** |
| Edition (2022) | Enterprise (Standard: Basic AG giới hạn) | Enterprise | Standard/Enterprise | Enterprise, Standard, Web; **không có trên Express** | Mọi edition |

Kiến trúc tham chiếu cho hệ quan trọng, bốn lớp cho bốn loại sự cố:

```text
SQL1 (primary) ←đồng bộ→ SQL2 (cùng site, tự failover)       → mất máy
      └─bất đồng bộ→ SQL3 (site DR, failover thủ công)          → mất site
      └─log shipping, restore_delay 60 phút → SQL4               → lỗi logic, ransomware
      └─backup full/diff/log → tại chỗ + object storage không ghi đè được  → mất tất cả
```

## 7. Always On trên Linux và trong Kubernetes

Trên Linux, AG dùng **Pacemaker** thay WSFC (`CLUSTER_TYPE = EXTERNAL`, `FAILOVER_MODE = EXTERNAL`). Trong Kubernetes, cách phổ biến nhất là StatefulSet + PersistentVolume, để Kubernetes tái tạo pod khi node chết; thời gian phục hồi gồm phát hiện node chết, gắn lại volume, khởi động và recovery database ([Linux và container](../platform/linux_containers.md)).

<span id="8-ung-dung-phai-lam-gi-e-failover-that-su-trong-suot"></span>

## 8. Ứng dụng phải làm gì để failover trong suốt

```properties
jdbc:sqlserver://sales-listener:1433;databaseName=SalesDB;encrypt=true;multiSubnetFailover=true;loginTimeout=15
```

| Việc | Vì sao |
|---|---|
| Kết nối qua listener, `multiSubnetFailover=true` | Thử song song mọi IP của listener; không có nó, kết nối chờ timeout từng IP |
| Retry lỗi kết nối tạm thời | Lúc failover kết nối bị đứt, pool phải dựng lại |
| Transaction đang chạy lúc failover bị rollback | Ứng dụng phải xử lý như "không biết đã commit chưa" ([JDBC §7.3](../integration/jdbc_java.md#73-retry-cho-deadlock-va-lock-timeout)) |

<span id="9-bao-tri-voi-ag-patch-khong-downtime-gan-nhu"></span>

## 9. Vá lỗi với AG gần như không downtime

```text
1. AG khỏe, mọi secondary SYNCHRONIZED, redo_queue gần 0
2. Vá secondary A, restart, chờ đồng bộ lại
3. Failover sang A – downtime bằng thời gian failover
4. Vá primary cũ (giờ là secondary), chờ đồng bộ, failover về nếu cần
```

**Dễ nhầm:** trong lúc một secondary bị `SET HADR SUSPEND`, log ở primary **không được tái dùng** (`log_reuse_wait_desc = AVAILABILITY_REPLICA`). Suspend qua đêm trên hệ ghi nhiều có thể làm log đầy, đúng cơ chế như CDC dừng ([Data movement §4.2](../integration/data_movement.md#42-co-che-va-van-hanh)).

Backup trên secondary: full phải là `COPY_ONLY`, log backup bình thường, không có differential.

<span id="10-trade-offs"></span>

## 10. Trade-off

| Quyết định | Được | Mất | Khi nào |
|---|---|---|---|
| Commit đồng bộ | RPO 0 | Mỗi commit chờ một lượt mạng | Cùng site, mạng độ trễ thấp |
| Commit bất đồng bộ | Không ảnh hưởng độ trễ ghi | Có thể mất dữ liệu khi ép failover | Khác site |
| `REQUIRED_SYNCHRONIZED_... = 1` | Luôn có bản sao bền | Secondary chết thì primary ngừng nhận ghi | Độ bền quan trọng hơn availability |
| Đọc trên secondary | Giảm tải báo cáo, backup | Row version trên primary, dữ liệu trễ, có thể chặn redo | Có báo cáo nặng chấp nhận trễ |
| Log shipping có delay | Lá chắn lỗi logic | Không tự failover | Bổ sung cho AG |
| FCI | Không có vấn đề login/job | Storage dùng chung là điểm hỏng duy nhất | HA đơn giản trong site |

## 11. Runbook failover

```text
[Chuẩn bị sẵn]
□ Login (kèm SID), job, linked server, certificate TDE có trên mọi replica (hoặc contained AG)
□ Cảnh báo: sync health, log send queue, redo queue, secondary lag
□ Đã diễn tập ít nhất mỗi quý; có số đo thời gian failover thật

[Có kế hoạch]
□ SYNCHRONIZED, redo_queue gần 0 trên node đích → FAILOVER từ node đích
□ Kiểm tra role mới, ứng dụng qua listener, job chạy ở node mới; ghi thời gian downtime

[Khẩn cấp: primary mất]
□ Xác nhận primary mất thật (không phải mạng chập chờn)
□ Còn secondary đồng bộ khỏe → FAILOVER (không mất dữ liệu)
□ Chỉ còn bất đồng bộ → đo lượng sẽ mất, xin quyết định nghiệp vụ, FORCE_FAILOVER_ALLOW_DATA_LOSS,
  ghi chính xác điểm mất dữ liệu để đối soát
```

## 12. Tự giải thích theo Feynman

1. AG đồng bộ, đọc ngay trên secondary sau khi primary commit thì không thấy dòng mới. Có phải lỗi không?
2. `log_send_queue_size` = 0, `redo_queue_size` = 8 GB. Primary chết. Mất dữ liệu không? Mất thời gian không?
3. Đặt `REQUIRED_SYNCHRONIZED_SECONDARIES_TO_COMMIT = 1` với đúng một secondary đồng bộ. Secondary đó hỏng đĩa. Chuyện gì xảy ra với ứng dụng?
4. Đội muốn bỏ backup vì "đã có AG 3 replica". Phản biện bằng một kịch bản cụ thể.
5. Sau failover, ứng dụng báo "Login failed". Database vẫn khỏe. Vì sao?

**Sai câu nào thì đọc lại:** câu 1 → §2.1 · câu 2 → §2.3 · câu 3 → §2.2 · câu 4 → §1 · câu 5 → §2.6.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi thử biến thể: ở câu 2, nếu `log_send_queue_size` là 500 MB thay vì 0, khi primary chết bạn mất gì, và ai quyết định có ép failover không?

??? note "Đáp án 1"

    Không phải lỗi. Đồng bộ chỉ bảo đảm **log đã bền** trên secondary trước khi primary trả "OK". Việc áp log vào data file (redo) chạy sau, độc lập với commit. Dòng mới hiện ra trên secondary khi redo tới đó. Đọc ngay sau khi ghi thì phải đọc ở primary.

??? note "Đáp án 2"

    **Không mất dữ liệu**: log send queue bằng 0 nghĩa là mọi log đã tới secondary. **Mất thời gian**: 8 GB log phải được redo trước khi database mở trên node mới; với redo rate 50 MB/s là gần 3 phút. RTO thật dài hơn nhiều so với "vài giây".

??? note "Đáp án 3"

    Primary **ngừng nhận ghi**: commit không có secondary đồng bộ nào xác nhận nên không hoàn tất, ứng dụng thấy ghi treo hoặc lỗi cho tới khi secondary hồi phục hoặc cấu hình được đổi. Đây là lựa chọn có chủ đích: đổi availability lấy bảo đảm luôn có bản sao bền. Muốn tránh thì cần ít nhất hai secondary đồng bộ, hoặc đặt giá trị 0 và chấp nhận rủi ro.

??? note "Đáp án 4"

    Một nhân viên chạy `DELETE FROM Orders` thiếu `WHERE` lúc 10:00. Lệnh được sao sang cả 3 replica trong vài mili giây. Cả 3 bản đều không còn đơn hàng. Chỉ backup (khôi phục tới 09:59) hoặc log shipping có restore delay mới lấy lại được. Ransomware mã hóa dữ liệu qua SQL cũng vậy. AG bảo vệ khỏi mất **hạ tầng**, không bảo vệ khỏi mất **dữ liệu do thao tác**.

??? note "Đáp án 5"

    Login nằm ở `master` của từng instance, AG không sao chép. Login chưa được tạo trên node mới, hoặc được tạo với **SID khác**, nên user trong database không khớp login (orphaned user). Sửa: tạo login trên mọi replica với cùng SID (và hash mật khẩu), hoặc dùng contained database user, hoặc contained AG.

<span id="12-ghi-chu-chu-e-tiep-theo"></span>

## 13. Học tiếp

- [Backup](backup_recovery.md): backup trên secondary, và vì sao AG không thay backup.
- [Security](security.md): TDE trên nhiều replica, đồng bộ login.
- [Linux và container](../platform/linux_containers.md): Pacemaker, Kubernetes.
- [JDBC](../integration/jdbc_java.md): chuỗi kết nối, retry, định tuyến đọc.
