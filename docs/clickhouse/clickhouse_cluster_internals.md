---
title: "ClickHouse cluster internals — routing, replication, Keeper và ranh giới ACK"
topic: clickhouse
level: advanced
review_status: in_review
content_updated: 2026-12-10
last_verified: null
version_scope: "ReplicatedMergeTree + Distributed self-managed 25.8; lab 25.8.1.5101 có C01; multi-shard/Cloud chưa nghiệm thu"
source_count: 10
---

# ClickHouse cluster internals — routing, replication, Keeper và ranh giới ACK

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [fundamentals](clickhouse_fundamentals.md), [write consistency](clickhouse_write_consistency.md).

Bài I03, I08–I11, I14 lần một write/read qua nhiều node. **Shard** chia dữ liệu, **replica** giữ bản sao của cùng shard, **initiator** nhận query và điều phối. **Quorum** là điều kiện đủ số thành viên xác nhận của một giao thức cụ thể, không là nhãn bảo đảm mọi query đọc mới nhất.

## 1. Ai sở hữu dữ liệu và metadata?

```text
client → initiator / Distributed
                    ├─ shard A: replica A1 ↔ A2  (parts/transfer)
                    └─ shard B: replica B1 ↔ B2
Keeper ensemble: metadata/coordination, không chở mọi row payload
```

ReplicatedMergeTree replicate dữ liệu ở cấp bảng; Distributed route/query/queue theo cấu hình; database engine Replicated replicate metadata DDL theo giao thức riêng. Ba chức năng không tự thay nhau. Nguồn: [replicated tables](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/replication), [Distributed](https://clickhouse.com/docs/reference/engines/table-engines/special/distributed), [Replicated database](https://clickhouse.com/docs/reference/engines/database-engines/replicated).

Control plane quyết định topology/phối hợp công việc; data plane đọc/ghi/truyền part. Một lỗi control plane có thể chặn thay đổi mới dù một số dữ liệu vẫn đọc local được. Đừng vẽ toàn cluster có một write leader duy nhất cho mọi INSERT; replication này là asynchronous multi-master trong phạm vi hợp đồng engine.

## 2. Theo một INSERT đến replica

Mô hình giải thích cho local replicated table:

1. Replica nhận dữ liệu, thực hiện chuyển đổi/partition/sort và chuẩn bị part.
2. Phối hợp metadata/log của bảng với Keeper, công bố trạng thái theo giao thức.
3. Replica khác xử lý công việc và fetch part/tạo kết quả tương ứng; chúng không bắt buộc đã bắt kịp khi caller nhận ACK chế độ thông thường.
4. Query được route tới replica đủ điều kiện; lựa chọn này quyết định có thể đọc bản mới hay còn lag.

Các interleaving/cancel/commit chi tiết phụ thuộc code path; sơ đồ không là transaction bắt buộc theo đúng một thứ tự fsync trên mọi release. [Replication reference](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/replication) mô tả đường dữ liệu và [source trace](clickhouse_source_walkthrough.md) tách rõ local MergeTree khác replicated path.

Keeper chọn/điều phối các tác vụ, không biến merge thành SQL write leader. Mất session/không đủ điều kiện phối hợp có thể khiến bảng readonly hoặc chặn ghi; không chữa bằng xóa metadata Keeper khi chưa có kế hoạch restore.

## 3. Keeper và hai loại quorum

Keeper có log/snapshot/session và đồng thuận của ensemble; một tập ba voter cần majority để tiếp tục các thay đổi được giao thức bảo vệ. Quorum của Keeper **khác** `insert_quorum` trên data replicas. Một shard có hai replicas không tự trở thành ba chỉ vì Keeper có ba node.

Nguồn: [Keeper configuration](https://clickhouse.com/docs/guides/sre/keeper/clickhouse-keeper), [session settings](https://clickhouse.com/docs/reference/settings/session-settings). Tham số đồng thuận, timeout, session và read consistency phải pin theo build; `ruok` phản hồi chỉ là một health signal, không chứng minh đủ leader/majority và mọi bảng writable.

Lab thực tế đã gặp TOO_FEW_LIVE_REPLICAS khi hai voter còn lại có leader/follower nhưng data replica đang nối lại session. Vì vậy kiểm tra hai lớp: ensemble đủ điều kiện, rồi bảng trên từng replica có `active_replicas` đủ, `is_readonly=0`, `is_session_expired=0` theo [system.replicas](https://clickhouse.com/docs/reference/system-tables/replicas); cuối cùng mới thử write/read có đối soát. Leader xuất hiện là tín hiệu tiến triển, chưa phải mốc kết thúc recovery của ứng dụng. [Output và ca Keeper](clickhouse_internals_lab.md#quan-sat-that-ngay-2026-12-10) ghi cả thử sai và sửa harness.

So lựa chọn: thêm replica có thể tăng khả năng đọc/khôi phục nhưng thêm lưu trữ/transfer/merge; nâng số replica cần ACK tăng điều kiện durability theo mô hình lỗi đã chọn nhưng giảm write availability khi thiếu replica. Không gán “exactly-once” cho quorum: tác dụng retry vẫn là bài toán khác.

## 4. Distributed insert có thêm hàng đợi

Nếu ghi background qua Distributed, initiator có thể lưu dữ liệu để gửi về shard sau. ACK lúc đó nói về tầng initiator theo settings, không tự nói local MergeTree đích đã query-visible. `distributed_foreground_insert` yêu cầu đường gửi foreground theo hợp đồng setting; không coi hai setting tên cũ/mới có cùng default mà chưa kiểm tra build.

```text
ACK tầng initiator → queue còn chờ → gửi tới shard → target ACK → replica khác bắt kịp
```

Distributed fsync settings bảo vệ dữ liệu/directory của queue trên initiator; fsync của underlying MergeTree là phạm vi khác. Local disk tồn tại qua process restart chưa chứng minh an toàn khi mất máy/đĩa hoặc power loss. Nguồn: [Distributed settings](https://clickhouse.com/docs/reference/engines/table-engines/special/distributed).

Với `internal_replication=true`, routing có thể ghi một replica cho mỗi shard rồi dựa replicated table, thay vì cố ghi mọi replica. Cần DDL engine đúng tại đích; bật cờ routing không tự tạo replication. Sharding key skew gây hot shard; thêm shard không tự dời lịch sử đã có sang nơi mới.

## 5. Đọc phân tán: đủ dữ liệu và mới tới đâu?

Initiator gửi phần query, remote read/filter/aggregate, rồi gộp kết quả/state. Filter pushdown, shard pruning, local/global JOIN và network transfer quyết định công việc. `GLOBAL IN/JOIN` có thể broadcast dữ liệu nên phải xét RAM/network, không là công tắc “kết quả luôn đúng” cho mọi topology. Xem [query execution](clickhouse_query_execution.md).

Nếu bật skip unavailable shards, query có thể trả một phần dữ liệu theo điều kiện setting. Một kết quả SQL thành công chưa chứng minh đủ mọi shard hoặc đủ freshness. Read-after-write cần chốt routing, replica lag, quorum/read settings, cache và reconciliation; không suy `insert_quorum=2` làm mọi SELECT tùy ý linearizable.

Phép thử phân biệt: cùng identity/query, đọc local A1 và A2 rồi đọc Distributed; lưu source position/version và thời gian. Nếu A1 mới, A2 cũ thì giả thuyết replica lag mạnh hơn giả thuyết parser chưa ghi. Nếu cả hai mới nhưng dashboard cũ, kiểm tra route/query/cache.

## 6. Distributed DDL không đồng thời tuyệt đối

`ON CLUSTER` phân phối tác vụ qua queue; node có thể thực hiện ở thời điểm khác nhau hoặc lỗi riêng. Timeout caller không chứng minh mọi node đã rollback hoặc tác vụ đã hủy. DDL table, grants và database metadata cần kiểm tra phạm vi áp dụng riêng. Nguồn: [distributed DDL](https://clickhouse.com/docs/reference/statements/distributed-ddl).

Upgrade/schema rollout phải chấp nhận giai đoạn không đồng nhất: expand column trước producer mới, kiểm tra mỗi node, rồi contract sau cutover. Không đổi đồng thời engine/key/type ở mọi tầng rồi mất đường đối soát.

Trong lab dùng chung Keeper/DDL queue, phải kiểm tra cả topology được XML merge từ image. Alias `localhost:9000` kế thừa trên hai process từng khiến DDL worker tranh ephemeral identity; project/volumes mới dùng `remote_servers replace` và topology check đã chạy đạt. Persistent host entry trong Keeper cũ không tự biến mất khi đổi XML: DDL worker còn đọc children của `replicas_dir` rồi lọc local. Guard `system.clusters` không thay việc kiểm tra metadata cũ. [Lab](clickhouse_internals_lab.md#quan-sat-that-ngay-2026-12-10) nối log với source đã pin; không tùy tiện xóa Keeper metadata hoặc chỉ tăng timeout.

## 7. SharedMergeTree Cloud là mô hình khác

SharedMergeTree phối hợp shared storage/metadata thay vì buộc các compute replicas truyền toàn bộ dữ liệu qua nhau như sơ đồ ReplicatedMergeTree. Tách compute/storage giúp thay đổi cách scale và ownership; cache, coordination, control plane và chi phí network/object IO trở thành phần cần quan sát. Nguồn: [SharedMergeTree](https://clickhouse.com/docs/products/cloud/features/infrastructure/shared-merge-tree).

Không copy config Keeper/disks nội bộ self-managed vào Cloud rồi suy tenant có quyền điều khiển cùng tài nguyên. API/feature/default và trách nhiệm backup/access/upgrade phải theo sản phẩm/plan; lab này chỉ nghiệm thu self-managed. Không dùng các mô tả tốc độ marketing làm benchmark của dữ liệu người dùng.

## 8. Failure matrix và lab

| Điểm lỗi | Điều cần dự đoán | Quan sát / phục hồi |
|---|---|---|
| A2 ngừng fetch | A1 có thể nhận ghi, A2 đọc cũ; quorum write có thể chờ/lỗi tùy cấu hình | replica queue, versions local; START FETCHES/SYNC rồi đối soát |
| Một Keeper voter dừng | Ensemble 3 voter có thể tiếp tục nếu phần còn lại đủ điều kiện | Keeper trạng thái/log + write/read mới; không chỉ ping |
| Mất majority Keeper | Write mới cần coordination có thể lỗi/chờ; local read theo điều kiện | Lưu lỗi/session/readonly; khôi phục majority, chờ session và đối soát |
| Initiator chết sau ACK queue | Có thể chưa tới shard; cần biết queue durability và node recovery | distribution_queue/disk/log, đối soát target trước retry |
| Caller timeout sau target ghi | Caller không biết side effect có xảy ra | identity/order/token, raw/latest và mọi MV |
| Restore cũ nhưng replay mới | History/version/fence có thể lệch | Build riêng, chốt cut, reconcile rồi đổi routing |

[Compose](labs/compose.yaml) có hai data replicas của một shard và ba Keeper voter để thử nhóm ca đầu. Nó **không** có hai data shards, object storage, mất đĩa vật lý hoặc Cloud; những ca đó vẫn cần môi trường tương ứng. [Lab](clickhouse_internals_lab.md) ghi output C01 đã đạt và trạng thái từng ca Keeper, cùng các ca C04–C07 chưa chạy; không suy một ca đạt cho cả ma trận.

## 9. Feynman và quyết định

Tự giảng vì sao “3 Keeper + 2 data replicas” không có nghĩa 5 bản sao của mỗi row. Đọc mục 1–4 khi vướng. Dự đoán một replica ngừng fetch; bác bỏ “ON CLUSTER làm mọi node đổi schema cùng một thời điểm”; biến thể cho phép query bỏ qua shard lỗi nhưng báo cáo tài chính đòi đủ dữ liệu.

??? note "Đối chiếu sau khi tự làm"

    Keeper giữ metadata/coordination, không phải ba bản payload thay thế replica. A2 có thể cũ trong khi A1 mới; distributed DDL thực hiện qua queue. Bỏ shard lỗi đánh đổi completeness lấy availability, không phù hợp nếu completeness là yêu cầu bắt buộc. Viết lại hợp đồng ACK/read, rồi tự đề xuất hai phương án routing/quorum với phép thử bác bỏ và điều kiện đổi quyết định.
