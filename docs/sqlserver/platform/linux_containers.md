---
title: "SQL Server trên Linux, Docker & Kubernetes"
topic: sqlserver
level: intermediate
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "SQL Server 2022 (16.x) và 2025 (17.x) trên Linux; biến môi trường và mssql-conf đối chiếu Microsoft Learn view=sql-server-ver16; số đo trên image 2022-CU28-GDR1-ubuntu-22.04 với giới hạn container 4 CPU / 4 GB"
source_count: 3
---

# SQL Server trên Linux, Docker & Kubernetes

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Architecture](../fundamentals/architecture.md), [Security](../administration/security.md) · Học tiếp: [Data movement](../integration/data_movement.md).

**Bài này dành cho ai:** kỹ sư DevOps/backend chạy SQL Server trên Linux, trong Docker cho dev/test/CI, hoặc trong Kubernetes.

**Học xong bạn làm được:**

1. Giải thích SQL Server trên Linux giống và khác Windows ở đâu.
2. Chạy container SQL Server đúng: volume, bộ nhớ, bí mật, healthcheck.
3. Tránh bốn lỗi phổ biến khi đưa SQL Server vào Kubernetes.

Bài chịu trách nhiệm I14 và một phần I03, I10 trong [ma trận roadmap](../roadmap.md). Mọi lab của bộ bài SQL Server chạy trên chính container mô tả ở đây (`docs/sqlserver/labs/run_lab.py`).

<span id="sql-server-tren-linux-docker-kubernetes"></span>

## 1. SQL Server trên Linux hoạt động thế nào

SQL Server trên Linux **không phải bản viết lại**. Cùng một engine với Windows, chạy qua lớp **SQLPAL** (SQL Platform Abstraction Layer) ánh xạ các API Windows mà engine cần xuống system call của Linux.

```text
SQL Server engine (cùng mã nguồn với Windows)
  → SQLPAL (ánh xạ Win32/NT API → syscall Linux)
  → process mssql-server
  → Linux kernel
```

| Giống Windows | Khác trên Linux |
|---|---|
| Engine, optimizer, T-SQL, DMV, Query Store, IQP | Cấu hình qua `mssql-conf` thay vì Configuration Manager |
| Backup/restore, Always On AG, TDE | Cluster dùng **Pacemaker**, không phải WSFC |
| SQL Agent | **Tắt mặc định**, phải bật riêng (CDC cần Agent) |
| | Windows Authentication cần join AD |
| | Không có SSAS, SSRS, FILESTREAM |

Kiến thức SQL Server không phải học lại; chỉ tầng vận hành thay đổi.

<span id="21-cai-at-ubuntu"></span>
<span id="24-ket-noi-toi-ad-neu-can-windows-authentication"></span>

## 2. Cài đặt và cấu hình trên Linux

<span id="22-mssql-conf-noi-cau-hinh-moi-thu-ngoai-t-sql"></span>

### 2.2 `mssql-conf`: cấu hình ngoài T-SQL

```bash
sudo /opt/mssql/bin/mssql-conf set memory.memorylimitmb 24576       # giới hạn bộ nhớ của engine
sudo /opt/mssql/bin/mssql-conf set filelocation.defaultdatadir /data/mssql
sudo /opt/mssql/bin/mssql-conf set filelocation.defaultlogdir  /log/mssql
sudo /opt/mssql/bin/mssql-conf set network.tlscert /etc/ssl/certs/mssql.pem
sudo /opt/mssql/bin/mssql-conf set network.tlskey  /etc/ssl/private/mssql.key
sudo /opt/mssql/bin/mssql-conf set network.forceencryption 1
sudo /opt/mssql/bin/mssql-conf set sqlagent.enabled true
sudo systemctl restart mssql-server
```

**`memory.memorylimitmb` mặc định là 80% bộ nhớ vật lý**, để tránh OOM. Nguồn: [mssql-conf](https://learn.microsoft.com/en-us/sql/linux/sql-server-linux-configure-mssql-conf?view=sql-server-ver16). Trong container, "bộ nhớ vật lý" là giới hạn của container.

**Số đo (lab L0):** container giới hạn 4 GB (`--memory 4g`), SQL Server báo `physical_memory_kb` tương ứng **3.277 MB**, tức 80% của 4.096 MB. Trong khi `max server memory` vẫn là 2.147.483.647 MB (không giới hạn): trên Linux, giới hạn thật nằm ở `memorylimitmb`.

<span id="23-cung-hoa-os-cho-sql-server"></span>

### 2.3 Điều chỉnh hệ điều hành

```bash
echo madvise | sudo tee /sys/kernel/mm/transparent_hugepage/enabled   # THP: madvise, không always
sudo sysctl -w vm.swappiness=1                                          # Microsoft khuyến nghị 1
# /etc/security/limits.d/99-mssql.conf: nofile và memlock cho user mssql
# Data volume: XFS hoặc ext4, mount noatime; log trên đĩa nhanh nhất
```

Các giá trị kernel nên lấy theo [Performance best practices for SQL Server on Linux](https://learn.microsoft.com/en-us/sql/linux/sql-server-linux-performance-best-practices?view=sql-server-ver16) (ví dụ `vm.swappiness = 1`). Swappiness đặc biệt quan trọng: OS đẩy buffer pool ra swap thì hiệu năng sụt mạnh, và trong SQL Server chỉ thấy `PAGEIOLATCH` cao, rất khó đoán ra nguyên nhân ở tầng OS.

### 2.4 Instant File Initialization trên Linux

**Dễ nhầm (lab L0, L3):** trên Linux, `sys.dm_server_services.instant_file_initialization_enabled` trả `N`, trong khi error log lúc khởi động ghi `Database Instant File Initialization: enabled`. Trên Linux, tin error log (`EXEC sp_readerrorlog 0, 1, N'Instant File Initialization'`), không tin cột DMV đó.

## 3. Docker

<span id="31-chay-nhanh-cho-moi-truong-dev"></span>

### 3.1 Chạy cho môi trường dev

```bash
docker run -d --name mssql-dev \
  --env-file ./mssql.env \
  -p 127.0.0.1:1433:1433 \
  -v mssql-data:/var/opt/mssql \
  --memory 4g --cpus 2 \
  mcr.microsoft.com/mssql/server:2022-CU28-GDR1-ubuntu-22.04
# mssql.env (không commit): ACCEPT_EULA=Y, MSSQL_PID=Developer, MSSQL_SA_PASSWORD=..., MSSQL_AGENT_ENABLED=true
```

| Điểm hay sai | Hệ quả |
|---|---|
| Không có volume | Mất toàn bộ database khi xóa container |
| Không giới hạn bộ nhớ | Container chiếm RAM của host, hoặc bị OOM-kill |
| Mật khẩu viết thẳng trong lệnh | Nằm trong shell history và `docker inspect` |
| Mở cổng ra mọi interface | Ai trong mạng cũng thử đăng nhập được; dev chỉ cần `127.0.0.1` |
| Tag `latest` | Mỗi lần pull có thể ra phiên bản khác; ghim tag CU |

Biến môi trường chính thức của image ([danh sách](https://learn.microsoft.com/en-us/sql/linux/sql-server-linux-configure-environment-variables?view=sql-server-ver16)):

| Biến | Ý nghĩa |
|---|---|
| `ACCEPT_EULA` | Bắt buộc `Y` |
| `MSSQL_SA_PASSWORD` | Mật khẩu `sa` |
| `MSSQL_PID` | `Developer`, `Express`, `Standard`, `Enterprise`, hoặc product key |
| `MSSQL_COLLATION` | Collation của instance, đặt lúc khởi tạo |
| `MSSQL_MEMORY_LIMIT_MB` | Ghi đè `memorylimitmb` |
| `MSSQL_AGENT_ENABLED` | Bật SQL Agent |
| `MSSQL_ENABLE_HADR` | Bật Always On |
| `MSSQL_TCP_PORT` | Đổi cổng |

**Dễ nhầm:** image **không có** biến kiểu `MSSQL_SA_PASSWORD_FILE` (đọc mật khẩu từ file). Viết biến đó trong compose thì mật khẩu không được đặt. Truyền mật khẩu qua `--env-file` không commit, qua secret của orchestrator ánh xạ thành biến môi trường, hoặc một entrypoint nhỏ đọc file rồi `export MSSQL_SA_PASSWORD` trước khi chạy `/opt/mssql/bin/sqlservr`.

<span id="32-docker-compose-cho-moi-truong-phat-trien"></span>

### 3.2 docker-compose cho dev

```yaml
services:
  mssql:
    image: mcr.microsoft.com/mssql/server:2022-CU28-GDR1-ubuntu-22.04
    env_file: ./mssql.env              # không commit file này
    ports: ["127.0.0.1:1433:1433"]
    volumes:
      - mssql-data:/var/opt/mssql/data
      - mssql-log:/var/opt/mssql/log
      - mssql-backup:/var/opt/mssql/backup
    deploy:
      resources:
        limits: { memory: 4G, cpus: "2.0" }
    healthcheck:
      test: ["CMD-SHELL", "/opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -P \"$$MSSQL_SA_PASSWORD\" -C -Q 'SELECT 1' || exit 1"]
      interval: 10s
      retries: 12
      start_period: 60s
volumes: { mssql-data: {}, mssql-log: {}, mssql-backup: {} }
```

- Tách volume data, log, backup ngay từ dev giúp phát hiện sớm giả định sai về đường dẫn.
- `start_period` đủ dài: lần khởi động đầu tạo `master`, `msdb`, `tempdb` mất một lúc; healthcheck quá sớm làm container bị restart liên tục.
- `-C` của `sqlcmd` (bộ `mssql-tools18`, có sẵn trong image server) là tin certificate tự sinh: bản 18 mặc định bắt buộc mã hóa.

### 3.4 Testcontainers cho integration test Java

```java
@Container
static final MSSQLServerContainer<?> MSSQL =
    new MSSQLServerContainer<>("mcr.microsoft.com/mssql/server:2022-CU28-GDR1-ubuntu-22.04").acceptLicense();
```

Test chạy trên **cùng engine với production** thay vì H2. Nhiều lỗi chỉ hiện trên SQL Server thật: collation, `IDENTITY`, `MERGE`, `ROWVERSION`, chuyển kiểu ngầm ([JDBC](../integration/jdbc_java.md)).

<span id="33-khoi-tao-schema-tu-ong"></span>

## 4. Kubernetes

### 4.1 StatefulSet cơ bản

```yaml
apiVersion: apps/v1
kind: StatefulSet
metadata: { name: mssql }
spec:
  serviceName: mssql                # headless service: DNS ổn định cho từng pod
  replicas: 1
  selector: { matchLabels: { app: mssql } }
  template:
    metadata: { labels: { app: mssql } }
    spec:
      terminationGracePeriodSeconds: 120
      securityContext: { fsGroup: 10001 }
      containers:
        - name: mssql
          image: mcr.microsoft.com/mssql/server:2022-CU28-GDR1-ubuntu-22.04
          env:
            - { name: ACCEPT_EULA, value: "Y" }
            - { name: MSSQL_PID, value: "Developer" }
            - name: MSSQL_SA_PASSWORD
              valueFrom: { secretKeyRef: { name: mssql-secret, key: MSSQL_SA_PASSWORD } }
          resources:
            requests: { memory: "8Gi", cpu: "4" }
            limits:   { memory: "8Gi", cpu: "4" }     # requests == limits → QoS Guaranteed
          securityContext: { runAsUser: 10001, allowPrivilegeEscalation: false, capabilities: { drop: ["ALL"] } }
          volumeMounts:
            - { name: data, mountPath: /var/opt/mssql/data }
            - { name: log,  mountPath: /var/opt/mssql/log }
          readinessProbe:
            exec: { command: ["/bin/sh","-c","/opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -P \"$MSSQL_SA_PASSWORD\" -C -Q 'SELECT 1'"] }
            initialDelaySeconds: 45
            periodSeconds: 10
          livenessProbe:
            tcpSocket: { port: 1433 }
            initialDelaySeconds: 120
            periodSeconds: 30
            failureThreshold: 5
  volumeClaimTemplates:
    - metadata: { name: data }
      spec: { accessModes: ["ReadWriteOnce"], storageClassName: fast-nvme, resources: { requests: { storage: 200Gi } } }
    - metadata: { name: log }
      spec: { accessModes: ["ReadWriteOnce"], storageClassName: fast-nvme, resources: { requests: { storage: 50Gi } } }
```

<span id="42-bon-ieu-de-sai-nhat-khi-chay-tren-k8s"></span>

### 4.2 Bốn lỗi dễ mắc nhất

| Lỗi | Hệ quả | Cách đúng |
|---|---|---|
| Đặt `MSSQL_MEMORY_LIMIT_MB` sát giới hạn container | Engine dùng hết hạn mức, kernel OOM-kill pod | Để mặc định 80%, hoặc đặt thấp hơn giới hạn container một khoảng rõ ràng |
| `livenessProbe` quá gấp | Pod bị restart giữa lúc recovery database dài | `initialDelaySeconds` lớn; TCP cho liveness, `sqlcmd` cho readiness |
| Storage class chậm cho log | `WRITELOG` cao, ghi chậm | Log trên storage độ trễ thấp nhất |
| Dùng `Deployment` | Danh tính pod và volume không ổn định | `StatefulSet` + `volumeClaimTemplates` |

**Phép tính bằng tay về bộ nhớ:** container giới hạn 8 GiB. Mặc định engine được 80%, tức khoảng 6,5 GiB; phần còn lại cho thread stack, thư viện, các thành phần ngoài engine. Nếu đặt `MSSQL_MEMORY_LIMIT_MB=8192`, engine tin nó có đủ 8 GiB; khi chạm gần trần, kernel kill cả process thay vì engine tự nhường bộ nhớ.

### 4.3 HA trong Kubernetes

| Mức | Cơ chế | Thời gian phục hồi (kinh nghiệm) |
|---|---|---|
| Pod tự tái tạo | StatefulSet + PVC, Kubernetes tạo lại pod | Vài chục giây tới vài phút: phát hiện node chết, gắn lại volume, khởi động, recovery |
| AG `CLUSTER_TYPE = NONE` | Mỗi pod một replica, failover bằng script | Giây, nếu tự động hóa tốt |
| Operator / AG + Pacemaker | Failover tự động | Giây; phức tạp, đánh giá kỹ độ chín của operator |

Bật ADR ([Architecture §7.4](../fundamentals/architecture.md#74-accelerated-database-recovery-adr)) làm phần recovery sau restart ổn định hơn.

### 4.4 Backup trong Kubernetes

```yaml
apiVersion: batch/v1
kind: CronJob
metadata: { name: mssql-backup-log }
spec:
  schedule: "*/15 * * * *"
  concurrencyPolicy: Forbid
  jobTemplate:
    spec:
      template:
        spec:
          restartPolicy: OnFailure
          containers:
            - name: backup
              image: mcr.microsoft.com/mssql/server:2022-CU28-GDR1-ubuntu-22.04   # có sẵn sqlcmd
              env:
                - name: SA_PW
                  valueFrom: { secretKeyRef: { name: mssql-secret, key: MSSQL_SA_PASSWORD } }
              command: ["/bin/bash","-c"]
              args:
                - /opt/mssql-tools18/bin/sqlcmd -S mssql-0.mssql -U sa -P "$SA_PW" -C -b -Q "BACKUP LOG [SalesDB] TO URL = 's3://minio.default.svc:9000/mssql-backup/SalesDB_$(date -u +%Y%m%d_%H%M%S).trn' WITH COMPRESSION, CHECKSUM;"
```

Backup tới object storage tương thích S3 (từ 2022) là mô hình tự nhiên trong Kubernetes: không cần volume cho backup, và object storage bật được object lock ([Backup §3.6](../administration/backup_recovery.md#36-backup-toi-object-storage)). Thực tế nên dùng login riêng có quyền backup, không dùng `sa`.

### 4.5 Bảo mật trong cluster

- NetworkPolicy chỉ cho pod ứng dụng tới cổng 1433 (và 5022 giữa các replica AG).
- Bí mật lấy từ External Secrets Operator hoặc Vault, không viết trong manifest.
- TLS certificate quản lý bằng cert-manager, cấu hình qua `mssql-conf`.
- Chạy không phải root (image chạy user `mssql`, UID 10001), bỏ mọi capability.

<span id="5-giam-sat-trong-moi-truong-container"></span>

## 5. Giám sát trong container

```sql
CREATE LOGIN exporter WITH PASSWORD = '<...>';
GRANT VIEW SERVER STATE TO exporter;
GRANT VIEW SERVER PERFORMANCE STATE TO exporter;   -- quyền chi tiết mới từ 2022
```

| Metric container | Vì sao quan trọng |
|---|---|
| Bộ nhớ working set so với giới hạn | Cảnh báo trước khi bị OOM-kill |
| Số lần pod restart | Restart âm thầm là dấu hiệu probe hoặc bộ nhớ cấu hình sai |
| PVC đã dùng | Volume data hoặc log đầy là database dừng |
| Độ trễ đọc ghi của volume | Storage class có thể chậm hơn nhiều so với kỳ vọng |

## 6. Azure Arc-enabled SQL Server

Arc cho phép quản lý instance on-premises từ Azure: kiểm kê, đánh giá cấu hình, Defender for SQL, và Entra ID authentication cho instance on-prem (2022). Giá trị chính là **kiểm kê toàn bộ** instance trong tổ chức, thường nhiều hơn số đội DBA nắm được.

<span id="7-compare-cac-cach-chay-sql-server"></span>

## 7. So sánh các cách chạy

| | Windows | Linux VM/bare-metal | Docker | Kubernetes |
|---|---|---|---|---|
| Hiệu năng engine | Chuẩn | Tương đương | Tương đương nếu storage tốt | Phụ thuộc storage class |
| Windows Authentication | Có sẵn | Cần join AD | Khó | Khó |
| Always On | WSFC | Pacemaker / `CLUSTER_TYPE=NONE` | Không thực tế | AG `NONE` hoặc pod tự tái tạo |
| Vá lỗi | CU | Package manager | Đổi tag image | Rolling image |
| Phù hợp | Hệ enterprise có AD | Production Linux-first | Dev, test, CI | Nội bộ, microservice; production khi đội đủ chín |

<span id="8-trade-offs"></span>

## 8. Trade-off

| Quyết định | Được | Mất | Khi nào |
|---|---|---|---|
| Linux thay Windows | Chi phí OS, hợp hạ tầng Linux | Mất SSAS/SSRS; Windows Auth phải cấu hình | Đội Linux-first, không cần bộ BI |
| Container | Tái lập được, CI dễ | Thêm một tầng phải hiểu (storage, bộ nhớ, probe) | Dev/test luôn; production khi đội đủ chín |
| StatefulSet tự tái tạo | Tự phục hồi, khai báo bằng code | Phục hồi chậm hơn AG | Chấp nhận được vài phút |
| `requests == limits` | QoS Guaranteed, không bị evict | Giữ tài nguyên kể cả khi rảnh | Luôn cho pod database |

<span id="9-checklist-trien-khai"></span>

## 9. Checklist

```text
Linux host
□ memory.memorylimitmb để mặc định 80% hoặc đặt rõ, chừa RAM cho OS
□ THP = madvise, vm.swappiness thấp; data/log/backup trên volume riêng
□ TLS qua mssql-conf; SQL Agent bật nếu cần job hoặc CDC

Container
□ Tag image ghim theo CU, không dùng latest
□ Volume riêng cho data / log / backup
□ Mật khẩu qua env-file không commit hoặc secret; không có biến *_FILE
□ Cổng chỉ mở cho nơi cần; healthcheck có start_period

Kubernetes
□ StatefulSet + headless service; requests == limits
□ liveness TCP, readiness sqlcmd, initialDelay đủ dài
□ NetworkPolicy cho 1433/5022; CronJob backup ra object storage ngoài cluster
```

## 10. Tự giải thích theo Feynman

1. Container giới hạn 4 GB, `max server memory` để mặc định (không giới hạn). Vì sao SQL Server không ăn hết 4 GB rồi bị OOM-kill?
2. Compose dùng `MSSQL_SA_PASSWORD_FILE: /run/secrets/sa`. Container chạy nhưng không đăng nhập được. Vì sao?
3. Pod SQL Server trên Kubernetes bị restart mỗi lần tải cao, log không có lỗi SQL. Nêu nguyên nhân có thể và cách kiểm.
4. Bật CDC trong container dev nhưng change table luôn rỗng. Vì sao?
5. DMV báo Instant File Initialization tắt trên Linux. Có nên lo không?

**Sai câu nào thì đọc lại:** câu 1 → §2.2 · câu 2 → §3.1 · câu 3 → §4.2 · câu 4 → §1 và [Data movement §4](../integration/data_movement.md#4-change-data-capture-cdc-oi-the-nao) · câu 5 → §2.4.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi thử biến thể: ở câu 1, nếu bạn đặt `MSSQL_MEMORY_LIMIT_MB` bằng đúng giới hạn container, chuyện gì xảy ra khi tải cao?

??? note "Đáp án 1"

    Trên Linux, giới hạn thật của engine là `memory.memorylimitmb`, mặc định **80% bộ nhớ vật lý**, và trong container "bộ nhớ vật lý" là giới hạn của container (lab L0: 3.277 MB trên 4.096 MB). `max server memory` vẫn áp dụng bên trong giới hạn đó. Phần 20% còn lại dành cho các thành phần ngoài engine.

??? note "Đáp án 2"

    Image SQL Server **không có** biến `MSSQL_SA_PASSWORD_FILE`; chỉ có `MSSQL_SA_PASSWORD` (theo danh sách biến môi trường chính thức). Biến kia bị bỏ qua, nên `sa` không có mật khẩu bạn nghĩ. Truyền mật khẩu bằng `env_file` không commit, bằng secret ánh xạ thành `MSSQL_SA_PASSWORD`, hoặc một entrypoint đọc file rồi export biến trước khi khởi động.

??? note "Đáp án 3"

    Thường là **OOM-kill**: engine được phép dùng gần bằng giới hạn container (ví dụ đặt `MSSQL_MEMORY_LIMIT_MB` sát limit), khi tải cao chạm trần thì kernel kill process; SQL Server không kịp ghi lỗi. Kiểm: `kubectl describe pod` (lý do `OOMKilled`), metric working set so với limit. Khả năng khác: `livenessProbe` quá gấp làm pod bị restart lúc engine bận. Sửa: để `memorylimitmb` mặc định 80% hoặc thấp hơn rõ, và probe liveness bằng TCP với ngưỡng rộng.

??? note "Đáp án 4"

    CDC chạy bằng **SQL Server Agent**, và Agent mặc định **tắt** trên Linux/container. Capture job không chạy nên change table không bao giờ có dữ liệu. Bật bằng `MSSQL_AGENT_ENABLED=true` (lab của bộ bài làm đúng như vậy để chạy CDC).

??? note "Đáp án 5"

    Không nhất thiết. Trên Linux, cột `instant_file_initialization_enabled` của `sys.dm_server_services` trả `N` dù IFI đang hoạt động; error log lúc khởi động ghi `Database Instant File Initialization: enabled` (lab L0, L3). Kiểm bằng `sp_readerrorlog`.

<span id="10-ghi-chu-chu-e-tiep-theo"></span>

## 11. Học tiếp

- [Data movement](../integration/data_movement.md): CDC cần SQL Agent.
- [JDBC](../integration/jdbc_java.md): kết nối từ ứng dụng trong cùng cluster.
- [HA/DR](../administration/ha_dr.md): AG chi tiết, Pacemaker.
- [Docker](../../docker/roadmap.md), [Kubernetes](../../kubernetes/roadmap.md).
