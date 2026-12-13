---
title: "ClickHouse security — identity, quyền, row policy và đường truy cập"
topic: clickhouse
level: advanced
review_status: in_review
content_updated: 2026-12-10
last_verified: null
version_scope: "Self-managed 25.8; S05 local row/column/write/admin/settings deny đã thử trên 25.8.1.5101; TLS/remote paths chưa nghiệm thu"
source_count: 14
---

# ClickHouse Security & Access Control

<span id="muc-luc"></span>
<span id="ghi-chu-keywords-tiep-theo"></span>


> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [cluster](clickhouse_cluster_internals.md), [SQL/types](clickhouse_sql.md).

Bài I03, I08, I12–I14 theo query của tenant A và hỏi nó có thể đọc dữ liệu tenant B bằng đường nào. **Authentication** xác nhận identity; **authorization** kiểm tra quyền; **row policy** lọc row theo identity/role; **quota/setting constraint** giới hạn tài nguyên. Không lớp nào tự thay tất cả lớp còn lại.

## 1. Mô hình bảo mật

<span id="what-hai-co-che-access-control"></span>
<span id="why-cac-tang-phong-thu"></span>

```text
Kết nối/network/TLS → xác thực user → enabled roles/grants
→ quyền trên nguồn được truy cập → row/column policy → query/resource limits → log
```

Đây là sơ đồ trách nhiệm, không phải cam kết thứ tự từng hàm nội bộ. Query qua view, dictionary, table function, Distributed hoặc remote replica mở thêm đường quyền/identity phải rà. Nguồn: [access control](https://clickhouse.com/docs/concepts/features/security/access-rights).

SQL access entities và XML configuration có cách lưu/quản lý riêng. SQL-driven RBAC không mặc nhiên replicate qua Keeper trên mọi deployment: local access storage, replicated access storage nếu cấu hình và DDL fan-out là các cơ chế khác. Kiểm tra `user_directories`, access config và từng node; không suy `access_management=1` nghĩa quyền đã sync toàn cluster. Nguồn: [server configuration](https://clickhouse.com/docs/operations/server-configuration-parameters/settings).

## 2. Users

Chọn identity riêng cho ingest, reader, vận hành và admin; chốt cách xác thực, network source, expiry/rotation và quyền tối thiểu. Không giả định mọi package/container có user default không mật khẩu hoặc cùng quyền: kiểm tra config/image/Cloud policy thực tế. Nguồn: [CREATE USER](https://clickhouse.com/docs/reference/statements/create/user).

Hash password, certificate, LDAP/Kerberos hoặc external authenticator bảo vệ những đường khác nhau; không tuyên bố một kiểu “tốt nhất” trong mọi mô hình đe dọa. Password hash không mã hóa traffic. Credentials từ secret manager/config phù hợp; không đặt chúng trong URL/query/report để log ra ngoài. Khi rotate, kiểm tra session/connection pool cũ và remote-node credentials, không chỉ user ở initiator.

## 3. Roles & Privileges (RBAC)

<span id="granular-privileges"></span>

Role nhóm quyền; user có thể được cấp role nhưng role đó còn cần được enable theo contract phiên/session/default role. Grant rộng ở một role khác có thể vô hiệu ý định “chỉ cấp vài cột”. Least privilege phải xét **hợp quyền hiệu lực**, không chỉ câu GRANT vừa nhìn. Nguồn: [GRANT](https://clickhouse.com/docs/reference/statements/grant), [SET ROLE](https://clickhouse.com/docs/reference/statements/set-role).

```sql
CREATE ROLE t01_reader;
GRANT SELECT(tenant_id, id, amount) ON knowledge_clickhouse_security.events TO t01_reader;
-- Đối tượng/user lab được tạo và kiểm tra trong 05_access.sql.
```

`WITH GRANT OPTION`, ALTER policy, CREATE VIEW/DICTIONARY, table functions và SYSTEM/introspection mở quyền thêm cần xét riêng. Không mặc định ingest JDBC cần UPDATE/DELETE/DDL/admin nếu protocol chỉ INSERT versioned rows.

## 4. Row Policies

Policy lọc row của bảng theo user/enabled role. Permissive conditions được kết hợp theo OR, restrictive theo AND trong công thức của engine; phạm vi users không có policy, kết hợp nhiều roles và defaults đổi theo build/config nên phải kiểm tra trực tiếp. Không áp một restrictive condition rồi mặc định mọi trường hợp không có permissive đều deny. Nguồn: [CREATE ROW POLICY](https://clickhouse.com/docs/reference/statements/create/row-policy).

```sql
CREATE ROW POLICY t01_a_policy ON knowledge_clickhouse_security.events
FOR SELECT USING tenant_id = 1 TO t01_a;
CREATE ROW POLICY t01_b_policy ON knowledge_clickhouse_security.events
FOR SELECT USING tenant_id = 2 TO t01_b;
```

Hai user của lab có policy tường minh, không dựa default cho user không matched. `tenant_id` UInt32 không so trực tiếp với `currentUser()` String như một phép map tenant tự nhiên; cần mapping identity đã kiểm chứng. User tự gửi `WHERE tenant_id=1` không là row isolation nếu nó có thể bỏ WHERE.

Row policy bảo vệ đường SELECT theo semantics; không mặc nhiên là constraint ngăn writer insert tenant khác. Rà API/ingest ownership và các đường base table, view, local replica, Distributed, dictionary và aggregate đã materialize. Aggregated shared target làm mất tenant key thì policy trên source không khôi phục được key.

## 5. Quotas

Quota giới hạn tài nguyên tích lũy trong khoảng thời gian; keying/role/user phải phù hợp cách tính. Query limits bảo vệ một query, quota bảo vệ sử dụng theo khoảng; cả hai không tự là scheduler fairness hoặc giới hạn tuyệt đối RSS của node. Nguồn: [CREATE QUOTA](https://clickhouse.com/docs/reference/statements/create/quota).

Thiết kế theo workload và SLO, theo dõi reject/timeout/correctness. Quota quá thấp có thể làm ingest ngắt và tăng backlog/replay, nên “siết tối đa” cũng có chi phí vận hành.

## 6. Settings Profiles & Constraints

Profile đặt settings và constraints như MIN/MAX/READONLY theo hỗ trợ release; cần thử user có thể override gì qua query/URL/session/JDBC. Nguồn: [CREATE SETTINGS PROFILE](https://clickhouse.com/docs/reference/statements/create/settings-profile).

Ví dụ kiểm tra: user bị giới hạn memory/execution time thử tăng setting hoặc đổi role; ghi pass/deny và lý do thực. Chỉ đọc SHOW CREATE PROFILE chưa chứng minh constraint hiệu lực trên remote node hoặc mọi entry point.

## 7. Column-level security

Cấp cột cho reader, kiểm tra cả `SELECT *`, truy vấn biểu thức và access qua object phụ. View masking phải chốt SQL SECURITY/DEFINER/INVOKER và quyền base table; không tạo một view rồi revoke base table mà chưa chứng minh execution identity còn đọc được/không bypass được. Nguồn: [CREATE VIEW security](https://clickhouse.com/docs/reference/statements/create/view).

Không tuyên bố mọi release ClickHouse thiếu native masking: feature set thay đổi. Với baseline này, bài nghiệm thu column grants + row policies; native masking và một deployment mới cần profile/bài thử riêng. Hash PII không tự là anonymization hoặc encryption, vẫn cần đánh giá dữ liệu liên kết và quyền.

## 8. Network, TLS & External Auth

<span id="in-transit"></span>

<span id="network"></span>
<span id="ldap-kerberos-ssl-cert-sso-doanh-nghiep"></span>

HTTP 8123 là đường người dùng đã mô tả, **không tự là HTTPS**. Xác nhận TLS ở driver→proxy, proxy→server, native remote query, interserver transfer và Keeper separately; chỉ có HTTPS đầu ngoài không bảo vệ mọi hop. Nguồn: [network ports](https://clickhouse.com/docs/guides/sre/network-ports), [TLS guide](https://clickhouse.com/docs/guides/sre/configuring-ssl).

Certificate chain/hostname/expiry/client identity phải có positive và negative test: sai host/CA/cert phải fail như dự kiến. Tắt certificate verification để kết nối được sẽ phá giả thuyết đang kiểm chứng. Config LDAP/mTLS/Kerberos cần nguồn riêng và test đúng authenticator; lab SQL không chứng minh external auth production.

## 9. Encryption

<span id="at-rest"></span>
<span id="column-level-encryption-function"></span>

At-rest cần xác định data parts, temp spill, backup, logs, metadata và keys nằm đâu. OS/object-store/encrypted disk và hàm encrypt ở cột có failure domain/ownership khác. Cần key restore/rotation/access test, không chỉ thấy disk type encrypted. Nguồn: [storage configuration](https://clickhouse.com/docs/operations/storing-data).

Hàm mã hóa có mode/nonce/tag/key contract; bài không đưa một literal key/IV làm recipe production. Masking output cũng không xóa dữ liệu plaintext ở nguồn/backup. Chọn theo threat model rồi đo tác động IO/CPU, không đổi an toàn TLS lấy “mạng nội bộ tin cậy” mà bỏ yêu cầu xác thực.

## 10. Audit & Compliance

`system.query_log`, session/text logs khi bật và system grants/roles/policies cung cấp bằng chứng khác nhau. Query log có config/sampling/retention/asynchronous flush nên không tự là log đầy đủ, bất biến và chống sửa. Query text/config có thể chứa secret/PII; thiết kế masking, quyền và sink log riêng. Nguồn: [query_log](https://clickhouse.com/docs/reference/system-tables/query_log), [session_log](https://clickhouse.com/docs/reference/system-tables/session_log).

Không viết filter login failure bằng enum tự đoán: kiểm tra schema/enum và sinh một auth fail được kiểm soát để đối chiếu. Bằng chứng compliance phụ thuộc phạm vi/chuẩn/yêu cầu cụ thể, không suy đạt chuẩn từ việc có TLS/RBAC.

## 11. Trade-offs & Best Practices

<span id="checklist-production"></span>
<span id="trade-offs"></span>

[05_access.sql](labs/05_access.sql) tạo hai reader lab và dữ liệu hai tenant; [runner](labs/run_lab.py) kiểm tra row visibility, cột nhạy cảm/INSERT/admin bị deny. Mật khẩu fixture của reader chỉ dùng trong stack lab có tên riêng và không có dữ liệu thật; admin dùng biến môi trường, report không lưu secret.

Bộ deny tối thiểu còn cần mở rộng theo deployment: base view bypass, grant/role override, dictionary/table function, local/remote identity, policy combine và writer spoof tenant. Các ca chưa chạy giữ `runtime_pending`; không coi SQL parse/build thành công là security proof.

## 12. Feynman và tình huống mới

Tự giảng vì sao WHERE do client gửi không thay row policy; đọc mục 3–4 nếu vướng. Dự đoán reader được thêm role SELECT rộng; bác bỏ “SQL RBAC tự sync mọi node”; biến thể dashboard đọc aggregate target không còn tenant key.

??? note "Đối chiếu sau khi tự làm"

    User bỏ WHERE được nếu không có enforcement phía server. Hợp quyền của roles và row policies cần được xét cùng nhau; quyền local không tự sync nếu thiếu cơ chế cấu hình. Target mất tenant key có thể không đủ thông tin để lọc, cần đổi grain/storage/access design. Viết lại đường identity→object→row/column rồi thêm remote replica để tìm đường bypass.

Bài quyết định: so bảng shared + policy, bảng/database theo tenant và compute/service riêng. Nêu threat model, số tenant, quyền vận hành, tài nguyên, cost, restore và deny tests; không chọn mô hình chỉ vì “multi-tenant chuẩn”.
