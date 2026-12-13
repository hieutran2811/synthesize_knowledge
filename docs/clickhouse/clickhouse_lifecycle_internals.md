---
title: "ClickHouse lifecycle — MV, mutation, TTL và trạng thái đã xóa"
topic: clickhouse
level: advanced
review_status: in_review
content_updated: 2026-12-10
last_verified: null
version_scope: "MergeTree/ReplicatedMergeTree baseline 25.8; S02/S03 trên 25.8.1.5101; lightweight delete/cleanup và background deadlines chưa nghiệm thu"
source_count: 10
---

# ClickHouse lifecycle — MV, mutation, TTL và trạng thái đã xóa

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [engines](clickhouse_engines.md), [functions/state](clickhouse_functions.md).

Bài I07–I08, I11, I15 theo dữ liệu sau lần INSERT đầu tiên. **Mutation** là yêu cầu thay đổi dữ liệu cũ được engine thực hiện theo giao thức riêng. **Tombstone** là dấu “entity đã xóa” còn giữ để chặn bản cũ quay lại. **Retraction** là bỏ đóng góp trước đó, không chỉ bỏ một row khỏi kết quả đọc.

Ví dụ chung: order 7 tạo 100, sửa 120, đổi nhóm A→B, xóa rồi một bản cũ bị replay. Cần chốt mỗi sản phẩm là audit, latest hay aggregate trước khi chọn lifecycle.

## 1. Theo block qua một incremental MV

```text
INSERT block B → query của MV chạy trên B → state/delta/result → target INSERT
                       nguồn tạo part riêng
merge/mutation/TTL ở nguồn → không tự chạy lại B dưới dạng undo tại target
```

MV incremental là phép biến đổi trên dữ liệu mới insert; query của nó không phải một query toàn bộ nguồn tự refresh sau mọi thay đổi. Với JOIN, insert ở phía kích hoạt mới tạo công việc; sửa bảng dimension không mặc nhiên sửa lịch sử đã materialize. Nguồn: [incremental MV](https://clickhouse.com/docs/concepts/features/materialized-views/incremental-materialized-view), [cascading MV](https://clickhouse.com/docs/guides/developer/cascading-materialized-views).

```text
Nguồn: v1=100; v2=120 → FINAL latest=120
MV sum nhận 100 rồi 120 → tổng đóng góp=220
Nguồn merge còn v2=120 → target vẫn 220
```

Đó là kết quả **đúng cho tổng insert payload**, sai nếu hợp đồng báo cáo là latest state. Lab [02](labs/02_mv_versions.sql) có assertions trước/sau merge. Đổi SummingMergeTree thành AggregatingMergeTree không sửa nghĩa đầu vào.

## 2. State lifecycle và backfill

State aggregate nhận block, được lưu/merge/finalize như [functions](clickhouse_functions.md). Chọn `avgState(Float64)` thì target phải chứa state tương thích, không một average số thông thường. Group key của target phải giữ grain của MV; key sai làm merge những nhóm nghiệp vụ khác nhau.

Khi dựng MV trên nguồn đã có dữ liệu, có hai đường phải hòa:

1. Dữ liệu lịch sử tại cut/fence đã chọn.
2. Dữ liệu live sau cut đó.

Không dùng một `POPULATE` không có giao thức chống overlap/gap trên nguồn đang ghi như bằng chứng backfill an toàn. Hai phương án: dừng ghi có kiểm soát rồi backfill; hoặc build target mới, ghi lịch sử/live theo một fence nguồn đủ thông tin, đối soát rồi chuyển reader. Timestamp ingest tự đặt không giải quyết ranh giới commit nguồn. Nguồn kỹ thuật backfill: [backfilling](https://clickhouse.com/docs/data-modeling/backfilling).

Nếu insert vào nguồn thành công nhưng một nhánh target thất bại, đừng giả định mọi bảng rollback cùng nhau. Cần error contract, identity và cách rebuild/đối soát target từ nguồn còn đủ. Thử retry toàn request phải xét cả nguồn và từng MV đích; [transactions](https://clickhouse.com/docs/guides/developer/transactional) nêu các điều kiện/phạm vi, không là transaction E2E với Flink.

## 3. Classic ALTER mutation

Classic `ALTER TABLE ... UPDATE/DELETE` tạo công việc thay đổi phần dữ liệu cũ phù hợp. Theo dõi trạng thái bằng `system.mutations`; lệnh được nhận khác hoàn tất mọi part/replica. Dữ liệu cũ/mới có thể tồn tại khi nền xử lý, query semantics phải đọc theo phạm vi snapshot hỗ trợ chứ không suy một mutation là transaction OLTP toàn cluster. Nguồn: [ALTER UPDATE](https://clickhouse.com/docs/reference/statements/alter/update), [ALTER DELETE](https://clickhouse.com/docs/reference/statements/alter/delete), [mutations](https://clickhouse.com/docs/reference/system-tables/mutations).

```sql
SELECT database, table, mutation_id, command, parts_to_do, is_done,
       latest_fail_reason
FROM system.mutations
WHERE database LIKE 'knowledge_clickhouse%';
```

- Update cột ảnh hưởng sorting/partition key bị hạn chế theo hợp đồng; thiết kế đổi key thường cần bảng/version mới thay vì sửa tùy ý tại chỗ.
- Mutation tạo IO/CPU/dung lượng tạm và tranh tài nguyên với query/merge/insert. Nhiều UPDATE nhỏ liên tục có thể tích lũy debt; so với versioned insert hoặc rebuild.
- `mutations_sync` thay chế độ chờ, không biến classic mutation thành transaction với upstream. Timeout lúc chờ không chứng minh công việc đã hủy.
- Hủy mutation không mặc định hoàn nguyên mọi part đã xử lý; cần nêu dữ liệu đã thay đổi và kế hoạch đối soát/rebuild.

ALTER ADD COLUMN/DEFAULT có thể bắt đầu bằng metadata mà chưa rewrite lịch sử; `MATERIALIZE COLUMN`, đổi kiểu/codec/index/projection có công việc khác. Không viết “mọi ALTER tức thời”.

## 4. Lightweight delete và physical erase

Lightweight DELETE có thể đánh dấu row không còn đọc được rồi reclaim storage sau công việc nền; classic mutation và DROP PARTITION là đường khác. “Không hiện khi SELECT” khác “byte không còn trong data part/backup/replica”. Nguồn: [lightweight delete](https://clickhouse.com/docs/concepts/features/operations/delete/lightweight-delete).

Muốn nghiệm thu yêu cầu xóa dữ liệu nhạy cảm phải định nghĩa phạm vi: query, các replica, inactive parts, backup, raw archive và thời hạn giữ. Không hứa chỉ một DELETE đã xử lý toàn bộ footprint. Feature lightweight UPDATE/patch parts và masking xuất hiện ở release khác phải có profile riêng; bài không suy chúng có cùng implementation với classic ALTER của baseline.

## 5. TTL: điều kiện đủ tuổi không phải đồng hồ xóa chính xác

TTL gắn điều kiện thời gian với xóa/move/recompress/rollup được hỗ trợ. Background work chọn dữ liệu và tạo/truyền biểu diễn thích hợp; load, part layout, settings và lỗi có thể trì hoãn. Nguồn: [TTL](https://clickhouse.com/docs/concepts/features/operations/delete/ttl).

```text
now vượt hạn → row đủ điều kiện TTL
→ nền chọn part/work → ghi/di chuyển kết quả → active state đổi → reclaim sau
```

TTL trên một cột có thể làm thay đổi giá trị theo hợp đồng riêng, không mặc định xóa row. TTL rollup cần GROUP BY/aggregate phù hợp với key. Move sang S3 disk chuyển nơi storage của part, khác query một Parquet ngoài S3; backup/chi phí/độ trễ thay đổi.

Nếu báo cáo không được trả row quá hạn ngay lúc đọc, cần điều kiện query đúng semantics thời gian ngoài chính sách reclaim. TTL không thay SLA freshness và không tự xóa target của MV. Đổi TTL có thể gây materialize/rewrite tùy lệnh/setting; phải đo backlog và free disk, không đổi trên toàn bảng mà không dự trù.

## 6. Tombstone và stale replay

```text
v1 alive=100 → v2 deleted=1 → stale v1 đến lại
Giữ v2: chọn latest rồi lọc deleted → entity vẫn biến mất
Xóa marker v2 quá sớm: v1 có thể trở thành latest còn biết → hồi sinh
```

`ReplacingMergeTree(ver,is_deleted)` có quy tắc và cleanup option riêng; tham khảo [ReplacingMergeTree](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/replacingmergetree). Điều kiện cleanup phải chặn mọi nguồn có thể mang version cũ: Kafka retention/replay, snapshot, job state/TTL, retry và backup/backfill. Chỉ thấy replica đang sync không chứng minh sẽ không có stale event trong tương lai.

Bảng live không nên trộn snapshot cũ được gán epoch mới lớn hơn mà chưa có giao thức merge; dùng build riêng/cutover và đối soát tại fence. Nguồn order canonical ở [pipeline](../data_pipeline/source_order_snapshot.md).

## 7. Lỗi, quan sát và lựa chọn

| Triệu chứng | Giả thuyết cạnh tranh | Bằng chứng phân biệt |
|---|---|---|
| Tổng target tăng sau replay | Cộng payload lặp; group key sai | Raw identities/version, target state và DDL/MV query |
| DELETE lâu chưa xong | Mutation/merge IO debt; replica/Keeper sự cố | mutations, merges, replica queue, disk, log theo ID |
| Dữ liệu quá hạn vẫn còn | Đủ tuổi chưa chạy TTL; timezone/TTL expression khác dự kiến | DDL, min/max TTL metadata hỗ trợ, now/timezone, parts/merges |
| Row xóa xuất hiện lại | Marker cleanup sớm; version/key/partition sai | Timeline source order/history, versions vật lý và query latest |

Lab [03](labs/03_lifecycle.sql) kiểm tra avg state, classic mutation và TTL materialization trên dữ liệu nhỏ; không là bằng chứng deadline background, mất điện hoặc erase toàn backup. [Lab tổng](clickhouse_internals_lab.md) ghi rõ ca nào chưa chạy.

## 8. Feynman và bài toán chuyển giao

Tự giảng vì sao merge nguồn không trừ lại target; đọc lại mục 1 nếu vướng. Dự đoán một row 100 đổi nhóm A→B với amount=120; bác bỏ “TTL xóa live row nên xóa tombstone bất kỳ lúc nào cũng an toàn”. Biến thể: Kafka replay được 30 ngày nhưng marker TTL 7 ngày.

??? note "Đối chiếu sau khi tự làm"

    Aggregate latest phải bỏ đóng góp A=100 rồi thêm B=120 hoặc dựng từ latest state. Marker 7 ngày không bảo vệ replay 30 ngày nếu thiếu fence khác. Background TTL không tạo thông tin đã quên; cần kéo dài marker/fence, chặn replay hoặc rebuild riêng. Viết lại mô hình, rồi tạo biến thể nguồn restore và đề xuất phép kiểm tra hồi sinh row.

Bài thiết kế: so delta có state ở Flink với latest-state query tại ClickHouse và target rebuild định kỳ. Đưa yêu cầu độ trễ, tài nguyên, replay/retention, khả năng retraction, rollback/đối soát và dữ kiện khiến đổi phương án. Không chọn theo một từ “real-time”.
