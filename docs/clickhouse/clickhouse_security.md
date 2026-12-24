---
title: "ClickHouse security — identity, quyền, row policy và cách ly tenant"
topic: clickhouse
level: advanced
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "Self-managed 25.8; default đối chiếu source/config v25.8.1.5101-lts; S05 access local đã chạy; TLS, LDAP, view/remote/dictionary path chưa nghiệm thu"
source_count: 18
---

# ClickHouse Security & Access Control

<span id="muc-luc"></span>
<span id="ghi-chu-keywords-tiep-theo"></span>

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [cluster](clickhouse_cluster_internals.md), [SQL/types](clickhouse_sql.md).

**Bài này dành cho ai:** người thiết kế quyền truy cập cho ClickHouse dùng chung nhiều tenant hay nhiều team, và phải trả lời: user của tenant A có đường nào đọc được dữ liệu của tenant B không?

**Học xong bạn làm được:**

1. Lần một query qua các lớp kiểm tra: kết nối → xác thực → role → quyền đối tượng → row policy → giới hạn tài nguyên.
2. Thiết kế row policy cho nhiều tenant mà không để lộ dữ liệu qua user mới, view, hay bảng tổng hợp.
3. Viết bộ **deny test**: những phép thử phải **thất bại**, để chứng minh cách ly.

Bài chịu trách nhiệm I03, I08, I12–I14 trong [ma trận roadmap](roadmap.md). Default lấy từ source và `config.xml` của **v25.8.1.5101-lts**.

Bốn thuật ngữ:

- **Authentication** (xác thực): bạn là ai?
- **Authorization** (phân quyền): bạn được làm gì với đối tượng nào?
- **Row policy**: lọc những dòng bạn được thấy.
- **Quota / constraint**: giới hạn tài nguyên và settings bạn được dùng.

Không lớp nào thay được các lớp còn lại.

## 1. Mô hình bảo mật

<span id="what-hai-co-che-access-control"></span>
<span id="why-cac-tang-phong-thu"></span>

### 1.1 Đường đi của một query

```text
1. Kết nối      network: server có lắng nghe địa chỉ này không? TLS?
2. Xác thực     user + password/cert/LDAP → danh tính
3. Role         role nào đang được bật cho phiên này?
4. Quyền        GRANT SELECT trên bảng/cột này không?
5. Row policy   thêm điều kiện lọc dòng theo user/role
6. Giới hạn     settings profile, constraint, quota
7. Ghi log      query_log, session_log
```

Query đi qua view, dictionary, table function (`remote()`, `s3()`) hay bảng Distributed thì **mở thêm đường**, và phải xét lại bước 3–5 cho từng đường. Nguồn: [access control](https://clickhouse.com/docs/concepts/features/security/access-rights).

### 1.2 Hai cách quản lý user, và quyền lưu ở đâu

| Cách | Lưu ở đâu | Đồng bộ giữa các node? |
|---|---|---|
| File XML (`users.xml`) | File trên từng server | Không: phải phân phối file |
| SQL (`CREATE USER`, `GRANT`) | Mặc định `local_directory`: thư mục `access/` trên **từng node** | **Không**, trừ khi cấu hình `user_directories` kiểu `replicated` (lưu qua Keeper) hoặc chạy `ON CLUSTER` |

Hệ quả: `CREATE USER` trên node 1 **không** tự có ở node 2. Query Distributed từ node 1 tới node 2 có thể lỗi xác thực, hoặc tệ hơn, chạy bằng một danh tính khác ở node 2. Kiểm tra `user_directories` trong config và danh sách user trên **từng** node. Nguồn: [server configuration](https://clickhouse.com/docs/operations/server-configuration-parameters/settings).

## 2. Users

### 2.1 Default ban đầu

| Điểm | Default 25.8 (package và config gốc) |
|---|---|
| Địa chỉ lắng nghe | Chỉ `::1` và `127.0.0.1` (localhost). Mở mạng phải sửa `listen_host` |
| User `default` | Có sẵn. Image Docker **tắt truy cập mạng** của `default` nếu chưa đặt `CLICKHOUSE_PASSWORD` |
| HTTPS / native TLS | **Tắt**: `https_port` 8443, `tcp_port_secure` 9440 đều bị comment |

Nguồn: [config.xml ở tag v25.8.1.5101-lts](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/programs/server/config.xml).

### 2.2 Tách danh tính theo vai trò

```sql
CREATE USER ingest_flink IDENTIFIED WITH sha256_password BY '...' HOST IP '10.0.5.0/24';
CREATE USER bi_tenant_a  IDENTIFIED WITH sha256_password BY '...';
CREATE USER ops_readonly IDENTIFIED WITH ssl_certificate CN 'ops.internal';
```

- **Ghi** (Flink), **đọc** (BI theo tenant), **vận hành** và **admin**: mỗi loại một user riêng, quyền tối thiểu.
- `HOST IP ...` giới hạn nơi được kết nối.
- User ghi chỉ cần `INSERT` vào bảng đích. Nó không cần `ALTER`, `DROP` hay `SELECT` trên bảng khác.
- Password lấy từ secret manager. Không đặt password trong URL hay câu query, vì sẽ bị ghi vào log.
- Khi đổi password: connection pool cũ vẫn dùng phiên đã xác thực; credential dùng cho truy vấn liên node (`remote_servers`) cũng phải đổi.

Nguồn: [CREATE USER](https://clickhouse.com/docs/reference/statements/create/user).

## 3. Roles & Privileges (RBAC)

<span id="granular-privileges"></span>

```sql
CREATE ROLE tenant_reader;
GRANT SELECT(tenant_id, event_time, event_type, amount) ON analytics.events TO tenant_reader;
-- KHÔNG cấp cột payload (có PII)

GRANT tenant_reader TO bi_tenant_a;
SET DEFAULT ROLE tenant_reader TO bi_tenant_a;
```

**Quyền hiệu lực = hợp của mọi role đang bật.** Nếu `bi_tenant_a` còn có role `analyst` với `GRANT SELECT ON analytics.*`, thì việc giới hạn cột ở `tenant_reader` vô nghĩa. Kiểm tra quyền thật bằng:

```sql
SHOW GRANTS FOR bi_tenant_a;                        -- quyền trực tiếp và role
SELECT * FROM system.grants WHERE role_name = 'analyst';
-- Hoặc đăng nhập bằng user đó và thử: SELECT payload FROM analytics.events LIMIT 1 → phải lỗi
```

Các quyền "mở cửa" cần xét riêng: `WITH GRANT OPTION` (cấp tiếp cho người khác), `CREATE VIEW` / `CREATE DICTIONARY` (tạo đường đọc mới), table function `remote()`, `url()`, `s3()` (đọc hoặc ghi ra ngoài), `SYSTEM` và `ACCESS MANAGEMENT`. Nguồn: [GRANT](https://clickhouse.com/docs/reference/statements/grant), [SET ROLE](https://clickhouse.com/docs/reference/statements/set-role).

## 4. Row Policies

### 4.1 Cơ chế

```sql
CREATE ROW POLICY tenant_a ON analytics.events FOR SELECT USING tenant_id = 1 TO bi_tenant_a;
CREATE ROW POLICY tenant_b ON analytics.events FOR SELECT USING tenant_id = 2 TO bi_tenant_b;
```

Khi `bi_tenant_a` chạy `SELECT * FROM analytics.events`, server tự thêm `WHERE tenant_id = 1`. User không bỏ được điều kiện này. Nguồn: [CREATE ROW POLICY](https://clickhouse.com/docs/reference/statements/create/row-policy).

- Nhiều policy **permissive** (mặc định) áp cho cùng user thì kết hợp bằng **OR**.
- Policy **restrictive** (`AS RESTRICTIVE`) kết hợp bằng **AND** với kết quả trên.

### 4.2 Bẫy lớn nhất: user không có policy thấy mọi dòng

Default `access_control_improvements.users_without_row_policies_can_read_rows = true` ([config.xml](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/programs/server/config.xml), [AccessControl.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Access/AccessControl.cpp)). Nghĩa là: bảng có row policy cho `bi_tenant_a` và `bi_tenant_b`, nhưng một user thứ ba **không có policy nào** trên bảng đó sẽ **thấy mọi dòng của mọi tenant**.

Kịch bản thật: team BI tạo user `superset_service`, cấp role `tenant_reader`, và quên tạo row policy. Dashboard thấy dữ liệu của tất cả khách hàng.

Hai cách chặn:

1. Đặt `users_without_row_policies_can_read_rows = false` trong config. User không có policy thì **không thấy dòng nào**. An toàn hơn, nhưng mọi user (kể cả admin, ETL) cần policy rõ ràng, ví dụ `USING 1 TO admin`.
2. Tạo một policy **restrictive** cho mọi người: `CREATE ROW POLICY deny_all ON analytics.events AS RESTRICTIVE FOR SELECT USING 0 TO ALL EXCEPT bi_tenant_a, bi_tenant_b, etl`. Khó bảo trì hơn.

### 4.3 Những đường row policy không che

| Đường | Vì sao lọt |
|---|---|
| `WHERE tenant_id = 1` do client tự gửi | Client bỏ được; không phải cách ly |
| User mới không có policy | Mục 4.2 |
| **Bảng đích của MV** đã gộp nhiều tenant | Policy đặt trên bảng nguồn không áp cho bảng đích. Bảng đích cần policy riêng, và **phải giữ cột `tenant_id`** |
| Bảng tổng hợp **đã mất** cột `tenant_id` | Không còn gì để lọc; phải đổi thiết kế |
| View `SQL SECURITY DEFINER` | Đọc bảng gốc bằng quyền của **người tạo view**: xem mục 7 |
| INSERT | Row policy chỉ áp cho SELECT. Writer của tenant A vẫn insert được dòng `tenant_id = 2` nếu có quyền INSERT |
| Node khác trong cluster | Policy tạo bằng SQL lưu local (mục 1.2) |

Đừng so `tenant_id` (UInt32) với `currentUser()` (String) như một cách ánh xạ tự nhiên. Ánh xạ user → tenant phải được quản lý rõ ràng, ví dụ một policy cho mỗi user, hoặc một dictionary ánh xạ có kiểm soát.

## 5. Quotas

```sql
CREATE QUOTA bi_quota
FOR INTERVAL 1 hour MAX queries = 1000, read_rows = 10000000000, execution_time = 3600
TO bi_tenant_a, bi_tenant_b;
```

Quota đếm **tổng** tài nguyên trong một khoảng thời gian (ví dụ mỗi giờ). Vượt thì query bị từ chối tới hết khoảng. Đây khác với giới hạn **một query** (`max_memory_usage`, `max_execution_time` trong settings profile). Cả hai đều không phải bộ lập lịch công bằng: một tenant vẫn có thể chiếm CPU trong lúc còn quota. Nguồn: [CREATE QUOTA](https://clickhouse.com/docs/reference/statements/create/quota).

Quota quá chặt cho **user ghi** sẽ làm ingest lỗi, backlog tăng và phát sinh replay. Đặt quota từ số liệu sử dụng thật, và theo dõi số lần bị từ chối.

## 6. Settings Profiles & Constraints

```sql
CREATE SETTINGS PROFILE bi_profile SETTINGS
    max_memory_usage = 10000000000 MAX 20000000000,   -- mặc định 10 GB, user tự tăng tới tối đa 20 GB
    max_execution_time = 60 READONLY                  -- user không đổi được
TO bi_tenant_a, bi_tenant_b;
```

Muốn user **chỉ đọc**, cấp quyền `SELECT` mà không cấp `INSERT`/`ALTER` là đủ. Cẩn thận với setting `readonly = 1`: nó chặn **mọi** lệnh `SET` (lỗi `READONLY`), kể cả những setting mà constraint `MAX` cho phép tăng. Hai cơ chế này không cộng dồn như trực giác: ví dụ trên sẽ không còn "tự tăng tới 20 GB" nếu thêm `readonly = 1` ([SettingsConstraints.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Access/SettingsConstraints.cpp)). Nếu cần cả hai, đánh dấu setting được phép đổi bằng `CHANGEABLE_IN_READONLY`.

Constraint `MIN`, `MAX`, `READONLY` (hay `CONST`) ngăn user tự tăng giới hạn qua `SET`, qua tham số URL của HTTP, hay qua thuộc tính JDBC. [Lab S05](clickhouse_internals_lab.md#quan-sat-that-ngay-2026-12-10) trên 25.8.1.5101: user cố đổi `max_threads` bị từ chối với `SETTING_CONSTRAINT_VIOLATION`. Nguồn: [CREATE SETTINGS PROFILE](https://clickhouse.com/docs/reference/statements/create/settings-profile).

Kiểm tra bằng cách **thử vượt** từ mọi đường vào (HTTP, native, JDBC), không chỉ đọc `SHOW CREATE SETTINGS PROFILE`.

## 7. Column-level security

**Cấp quyền theo cột** (mục 3) là cách trực tiếp nhất. Thử cả `SELECT *`: phải lỗi nếu có cột không được cấp.

**View để che dữ liệu:** tạo view chỉ chứa cột an toàn hoặc cột đã che, rồi cấp view thay vì bảng gốc. Hành vi phụ thuộc **`SQL SECURITY`** của view:

| | `INVOKER` | `DEFINER` |
|---|---|---|
| Đọc bảng gốc bằng quyền của | Người **chạy** query | Người **tạo** view (`DEFINER = ...`) |
| Default 25.8 | View thường (`default_normal_view_sql_security`) | Materialized view (`default_materialized_view_sql_security`) |
| Muốn che PII | User vẫn cần quyền trên bảng gốc, nên che không có tác dụng | **Đúng cách**: user chỉ có quyền trên view, không có quyền trên bảng gốc |

Nguồn: [CREATE VIEW: SQL SECURITY](https://clickhouse.com/docs/reference/statements/create/view). Với `DEFINER`, phải kiểm chứng: thu hồi quyền bảng gốc của user, thử đọc trực tiếp (phải lỗi), thử đọc qua view (được, và đã che).

Hash PII (`sipHash64(email)`) **không** phải ẩn danh: hash email có thể bị dò ngược bằng từ điển email. Nó cũng không phải mã hóa.

## 8. Network, TLS & External Auth

<span id="in-transit"></span>
<span id="network"></span>
<span id="ldap-kerberos-ssl-cert-sso-doanh-nghiep"></span>

### 8.1 Các đường mạng cần mã hóa

```text
client ──① HTTP 8123 / HTTPS 8443 / native 9000 / native TLS 9440──→ ClickHouse
ClickHouse ──② query liên node (9000/9440)──→ ClickHouse khác
ClickHouse ──③ truyền part (interserver 9009 / 9010)──→ replica
ClickHouse ──④ Keeper client (9181, có thể TLS)──→ Keeper
Keeper ──⑤ Raft (9234)──→ Keeper khác
```

Mặc định **không đường nào có TLS**. Bật HTTPS ở đường ① mà để ②–⑤ plaintext thì dữ liệu vẫn đi trần trong mạng nội bộ. Cổng 8123 trong pipeline của dự án là **HTTP, không phải HTTPS**. Nguồn: [network ports](https://clickhouse.com/docs/guides/sre/network-ports), [TLS guide](https://clickhouse.com/docs/guides/sre/configuring-ssl).

**Kiểm tra TLS phải có phép thử thất bại:** sai CA, sai hostname, cert hết hạn, cert client không hợp lệ thì **phải** bị từ chối. Tắt kiểm tra cert (`verificationMode = none`) để "cho chạy được" là hủy toàn bộ ý nghĩa của TLS.

### 8.2 Xác thực ngoài

ClickHouse hỗ trợ LDAP, Kerberos, chứng chỉ SSL client (`ssl_certificate CN ...`) và các cơ chế khác. Mỗi cơ chế có cấu hình và mô hình đe dọa riêng. Lab của topic chưa kiểm thử cơ chế nào trong số này.

## 9. Encryption

<span id="at-rest"></span>
<span id="column-level-encryption-function"></span>

| Lớp | Bảo vệ khỏi | Không bảo vệ khỏi |
|---|---|---|
| Mã hóa ổ đĩa (OS, cloud volume) | Mất hoặc trộm đĩa vật lý | Ai có quyền đọc trên server |
| Disk `encrypted` của ClickHouse | Đọc trực tiếp file part | Ai có quyền SELECT |
| Hàm `encrypt()` / `decrypt()` theo cột | Người có SELECT mà không có khóa | Khóa nằm trong câu query thì sẽ vào log (xem mục 10) |
| Mã hóa backup | Lộ file backup | Mất khóa thì mất backup |

Phải liệt kê **mọi nơi** dữ liệu nằm: part, file spill tạm, backup, log, Kafka. Mã hóa một nơi không bảo vệ nơi khác. Thử **khôi phục bằng khóa**, và thử xoay vòng khóa, trước khi dựa vào chúng. Nguồn: [storage configuration](https://clickhouse.com/docs/operations/storing-data).

## 10. Audit & Compliance

| Nguồn | Ghi gì | Giới hạn |
|---|---|---|
| `system.query_log` | Mọi query: ai, lúc nào, đọc bao nhiêu | Ghi bất đồng bộ; có TTL; user có quyền có thể xóa; **chứa nguyên văn query** |
| `system.session_log` | Đăng nhập thành công và thất bại | Phải bật trong config |
| `system.grants`, `system.row_policies`, `system.role_grants` | Trạng thái quyền hiện tại | Không có lịch sử thay đổi |

**Secret trong log:** `INSERT ... VALUES ('mật khẩu')` hay `encrypt(data, 'khóa')` được ghi **nguyên văn** vào `query_log`. Dùng `query_masking_rules` trong config (mẫu có sẵn nhưng bị comment trong `config.xml` gốc) để thay chuỗi nhạy cảm bằng `******`. Log là bằng chứng hữu ích, nhưng không phải log bất biến chống sửa. Compliance thật cần đẩy log ra hệ thống riêng. Nguồn: [query_log](https://clickhouse.com/docs/reference/system-tables/query_log), [session_log](https://clickhouse.com/docs/reference/system-tables/session_log).

## 11. Trade-offs & Best Practices

<span id="checklist-production"></span>
<span id="trade-offs"></span>

### Checklist production

- [ ] `listen_host` chỉ mở trên mạng cần thiết; firewall chặn các cổng không dùng.
- [ ] User `default` có mật khẩu mạnh hoặc bị tắt; không dùng cho ứng dụng.
- [ ] Mỗi ứng dụng một user, quyền tối thiểu, giới hạn `HOST IP`.
- [ ] `users_without_row_policies_can_read_rows = false`, hoặc có policy restrictive cho mọi người.
- [ ] Mọi bảng chứa dữ liệu tenant (kể cả bảng đích của MV) có row policy và giữ cột `tenant_id`.
- [ ] View che PII dùng `SQL SECURITY DEFINER`; user không có quyền trên bảng gốc.
- [ ] Settings profile có constraint `MAX` hoặc `READONLY` cho user BI.
- [ ] Quyền SQL được đồng bộ (`replicated` user directory, hoặc `ON CLUSTER`), và kiểm tra trên từng node.
- [ ] TLS trên mọi đường ①–⑤; có phép thử thất bại.
- [ ] `query_masking_rules` cho secret; `session_log` bật; log đẩy ra ngoài.
- [ ] **Bộ deny test** chạy định kỳ (bên dưới).

### Bộ deny test tối thiểu

| Thử | Kết quả phải là |
|---|---|
| `bi_tenant_a`: `SELECT count() FROM events WHERE tenant_id = 2` | 0 |
| `bi_tenant_a`: `SELECT payload FROM events` | `ACCESS_DENIED` |
| `bi_tenant_a`: `INSERT INTO events ...` | `ACCESS_DENIED` |
| `bi_tenant_a`: `SET max_memory_usage = 100000000000` (vượt `MAX`) | `SETTING_CONSTRAINT_VIOLATION` |
| User có `readonly = 1`: `SET max_threads = 4` | `READONLY` |
| User mới không policy: `SELECT count() FROM events` | 0 (nếu đã tắt default ở mục 4.2) |
| `bi_tenant_a` đọc bảng đích MV tổng hợp | Chỉ dòng tenant 1 |
| `bi_tenant_a` gọi `remote('other-node', analytics.events)` | `ACCESS_DENIED` |

[Lab S05](clickhouse_internals_lab.md#quan-sat-that-ngay-2026-12-10) ([05_access.sql](labs/05_access.sql)) đã chạy 4 dòng đầu trên 25.8.1.5101 và đạt (dòng thứ 4 thử với `max_threads` thay vì `max_memory_usage`). Các dòng còn lại, cùng TLS và LDAP, chưa chạy.

### Trade-offs: mô hình nhiều tenant

| | Bảng chung + row policy | Database/bảng riêng mỗi tenant | Cluster riêng mỗi tenant |
|---|---|---|---|
| Cách ly | Dựa vào cấu hình đúng | Mạnh hơn (quyền theo database) | Mạnh nhất |
| Số tenant chịu được | Rất nhiều | Hàng trăm (mỗi bảng thêm part và merge) | Ít |
| Tài nguyên | Dùng chung; tenant ồn ảnh hưởng tenant khác | Dùng chung | Tách biệt |
| Vận hành | Đơn giản: một schema | Đổi schema N lần | N cluster |
| Rủi ro chính | Quên policy (mục 4.2) | Quá nhiều part, quá nhiều bảng | Chi phí |

## 12. Feynman và tình huống mới

**Bước 1.** Đóng bài. Giải thích cho đồng nghiệp vì sao `WHERE tenant_id = 1` do ứng dụng tự thêm không thay được row policy, và vì sao row policy một mình chưa đủ.

**Bước 2.** Gạch dưới chỗ chưa nói được nguyên nhân. Đường đi query ở mục 1, role ở mục 3, policy ở mục 4, view ở mục 7.

**Bước 3.** Trả lời trước rồi mới mở đối chiếu:

1. **Dự đoán:** bảng có policy cho `bi_tenant_a` và `bi_tenant_b`. Team tạo `superset_service`, cấp `GRANT SELECT ON analytics.events`. Nó thấy gì?
2. **Bác bỏ:** "Tạo user bằng SQL trên node 1 thì cả cluster đều có user đó."
3. **Đổi điều kiện:** `bi_tenant_a` được thêm role `analyst` có `GRANT SELECT ON analytics.*`. Giới hạn cột có còn tác dụng không? Row policy thì sao?
4. **Đổi điều kiện:** dashboard đọc bảng `revenue_by_day` (bảng đích của MV) chỉ có cột `day` và `revenue`, không có `tenant_id`. Thêm row policy được không?
5. **Quyết định:** SaaS có 5.000 khách hàng, vài khách lớn yêu cầu cách ly mạnh vì hợp đồng. Chọn mô hình.

??? note "Đối chiếu sau khi tự làm"

    1. **Mọi dòng của mọi tenant.** `users_without_row_policies_can_read_rows = true` (default) nghĩa là user không có policy nào trên bảng thì không bị lọc. Sửa: đặt setting này thành `false`, hoặc thêm policy restrictive, và chạy deny test cho mọi user mới.
    2. **Sai.** Mặc định quyền SQL lưu ở `local_directory` trên từng node. Phải cấu hình `user_directories` kiểu `replicated`, hoặc tạo bằng `ON CLUSTER`, rồi kiểm tra `system.users` trên từng node.
    3. **Giới hạn cột mất tác dụng**: quyền hiệu lực là hợp của mọi role, và `analyst` cho đọc mọi cột. **Row policy vẫn còn**, vì policy gắn với user `bi_tenant_a` không phụ thuộc vào role. Nếu policy gắn **theo role** `tenant_reader`, policy vẫn áp dụng khi role đó đang bật. Nhưng phiên chạy `SET ROLE analyst` (chỉ bật `analyst`) thì policy của `tenant_reader` không còn áp dụng, và nếu user không có policy nào khác thì quay về trường hợp câu 1. Kiểm tra bằng deny test, đừng suy luận.
    4. **Không** lọc được theo tenant, vì không còn cột để lọc. Dữ liệu tổng hợp đã trộn mọi tenant. Phải đổi thiết kế: thêm `tenant_id` vào khóa GROUP BY của MV và bảng đích, rồi tạo policy. Đây là lý do cách ly phải được thiết kế **từ đầu**, ở mọi tầng tổng hợp.
    5. Mô hình lai: phần lớn khách ở **bảng chung + row policy** (5.000 bảng riêng sẽ tạo quá nhiều part và merge). Khách lớn có yêu cầu hợp đồng được đặt ở **database riêng** (cách ly bằng quyền database) hoặc **cluster riêng** nếu cần cách ly tài nguyên. Đổi lại phải vận hành hai mô hình, và pipeline phải định tuyến theo tenant. Mọi mô hình đều cần bộ deny test tự động và checklist ở mục 11.

    **Bước 4.** Viết lại đường đi identity → role → object → row/column. Sau đó thêm một query đi qua bảng Distributed tới node khác, và tìm xem có đường lọt nào.
