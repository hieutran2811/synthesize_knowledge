---
title: "ClickHouse Query Execution Internals & Troubleshooting"
topic: clickhouse
level: intermediate
review_status: in_review
content_updated: 2026-12-10
last_verified: null
version_scope: "MergeTree và query pipeline; optimizer, JOIN defaults và tên processor thay đổi theo release"
source_count: 14
---

# ClickHouse Query Execution Internals & Troubleshooting

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [Storage internals](clickhouse_storage_internals.md).

Bài này giải thích I05–I06, I10, I13 và điểm vào I16: vì sao query có thể trả ít dòng nhưng vẫn tốn nhiều công việc. Dữ liệu minh họa dùng schema trong [lab](clickhouse_internals_lab.md).

[Source walkthrough](clickhouse_source_walkthrough.md) cố định đường MergeTree theo v25.8.1.5101-lts. Các link master trong bài này chỉ là điểm tìm interface, không chứng minh binary của người dùng; đọc source và output runtime là hai loại bằng chứng khác nhau. Skip index/projection/JOIN experiments nằm ở [performance](clickhouse_performance.md) và lab 04.

## 1. Query pipeline & Vectorized Execution

### Từ câu SQL đến các công việc thật

**Plan** mô tả các bước xử lý; **pipeline** nối các bộ phận thực thi các bước đó. Có thể hình dung một dây chuyền: lấy dữ liệu → lọc → cộng từng nhóm → gộp các tổng cục bộ → xuất kết quả. Giới hạn ví von: pipeline có nhánh, có chỗ phải chờ toàn bộ đầu vào và mức song song có thể thay đổi.

```sql
SELECT tenant_id, sum(amount) AS total
FROM knowledge_clickhouse_lab.events_by_tenant
WHERE tenant_id = 7
GROUP BY tenant_id;
```

Lần query này theo trách nhiệm:

| Giai đoạn | Đầu vào → đầu ra | Câu hỏi cần kiểm tra |
|---|---|---|
| Parse/analyze | SQL → biểu thức có ý nghĩa tên/kiểu | Đang tham chiếu đúng bảng/cột và đúng kiểu chưa? |
| Plan/optimize | Biểu thức → các bước đọc, lọc, aggregate | Điều kiện nào đẩy xuống được, có đọc thừa cột không? |
| Chọn vùng đọc | Active parts + predicate → ranges ứng viên | Index bỏ được bao nhiêu granule? |
| Read/filter | Byte nén → cột và các dòng sống sót | Đọc nhiều vì pruning kém hay vì cột lớn? |
| Aggregate | Các dòng → state theo khóa nhóm | Có bao nhiêu state, state mỗi nhóm lớn cỡ nào? |
| Merge/output | State cục bộ → kết quả cuối | Có phải gộp, sort hoặc truyền nhiều dữ liệu không? |

Dùng [EXPLAIN](https://clickhouse.com/docs/reference/statements/explain) để kiểm tra plan/pipeline; đừng dự đoán tên processor cố định từ câu SQL.

### Vectorized không có nghĩa một lệnh CPU xử lý cả query

ClickHouse thường xử lý các mảng giá trị cùng cột thay vì gọi toàn bộ đường biểu thức riêng cho từng dòng. Điều đó giảm một số overhead và tạo cơ hội dùng SIMD — một lệnh thực hiện cùng phép toán trên nhiều phần tử. Bề rộng SIMD phụ thuộc kiểu dữ liệu, instruction set và implementation; không phải một lệnh luôn xử lý 256/512 dòng.

Các cột trong RAM có biểu diễn riêng. Ví dụ cột số có vùng giá trị liên tiếp; chuỗi cần thêm cách xác định ranh giới giá trị. Xem [architecture](https://clickhouse.com/docs/resources/develop-contribute/introduction/architecture) và interface [IColumn](https://github.com/ClickHouse/ClickHouse/blob/master/src/Columns/IColumn.h). Chunk/block xử lý trong RAM không phải granule hay compressed block trên đĩa.

### Processor, trạng thái và backpressure

Processor là một đơn vị công việc nối bằng input/output ports. Trong [IProcessor](https://github.com/ClickHouse/ClickHouse/blob/master/src/Processors/IProcessor.h), các trạng thái như `NeedData`, `PortFull`, `Ready`, `Finished` giúp bộ thực thi biết nên chờ, chạy hay dừng. Nếu phía sau chưa nhận thêm dữ liệu, phía trước không thể cứ đẩy vô hạn; đó là một cơ chế backpressure.

Không đồng nhất processor, thread và stream. Một processor không nhất thiết sở hữu một thread riêng; `max_threads` là giới hạn cho song song xử lý query trong phạm vi setting, không phải lời hứa đúng N lane tại mọi bước. Query ít công việc, nút gộp cuối và giới hạn tài nguyên có thể làm mức song song thấp hơn. Nguồn: [query concurrency and sizing](https://clickhouse.com/resources/engineering/high-concurrency-sizing-user-analytics).

## 2. PREWHERE

Nếu cần lọc theo tenant trước khi đọc payload lớn, đọc cột lọc trước có thể tiết kiệm công việc. `PREWHERE` hỗ trợ trì hoãn đọc các cột khác sau bước lọc; optimizer cũng có thể chuyển điều kiện WHERE phù hợp sang PREWHERE.

```sql
SELECT sum(length(payload))
FROM knowledge_clickhouse_lab.events_by_time
PREWHERE tenant_id = 7;
```

Phân biệt:

- Primary index/skip index cố bỏ vùng không có khả năng khớp.
- PREWHERE áp dụng lọc sớm trên dữ liệu ứng viên trước khi đọc các cột khác.
- Dòng sống sót rải khắp nhiều block nén có thể làm tiết kiệm ít hơn kỳ vọng.

`FINAL` có tương tác với thời điểm lọc; không tự di chuyển predicate mà chưa xét semantics replacement. Xem [PREWHERE reference](https://clickhouse.com/docs/reference/statements/select/prewhere). [Lab](clickhouse_internals_lab.md) chỉ so PREWHERE trên MergeTree cơ bản.

## 3. EXPLAIN

```sql
EXPLAIN indexes = 1
SELECT sum(amount)
FROM knowledge_clickhouse_lab.events_by_tenant
WHERE tenant_id = 7;

EXPLAIN PIPELINE
SELECT tenant_id, sum(amount)
FROM knowledge_clickhouse_lab.events_by_tenant
GROUP BY tenant_id
SETTINGS max_threads = 2;
```

Đọc theo câu hỏi: có bước đọc nào, filter nằm đâu, parts/granules được chọn bao nhiêu, có điểm resize/gộp hay sort không? Output là mô tả kế hoạch, không phải số đo latency thực tế. Tên và số processor tùy phiên bản/settings/dữ liệu. Cú pháp và các lựa chọn AST/PLAN/PIPELINE/ESTIMATE ở [EXPLAIN reference](https://clickhouse.com/docs/reference/statements/explain).

## 4. JOIN algorithms

JOIN nối các dòng theo điều kiện. Hiểu cơ chế trước khi chọn setting:

| Nhóm thuật toán | Cách làm để hình dung | Tài nguyên và điều kiện |
|---|---|---|
| Hash/parallel hash | Dựng cấu trúc tra cứu từ build side, tra từ probe side | RAM cho hash table và overhead; duplicate key có thể nở kết quả |
| Grace hash | Chia dữ liệu để xử lý từng vùng, có thể spill | Đổi RAM lấy I/O tạm |
| Full sorting merge | Duyệt hai nguồn đã sắp xếp phù hợp; sort nếu cần | Có thể giảm bước sort khi order phù hợp |
| Partial merge | Dùng cách sort/merge với giới hạn bộ nhớ khác | Đổi thời gian và I/O lấy giảm áp lực RAM |
| Direct | Tra cấu trúc key-value phù hợp | Phụ thuộc engine/layout và JOIN semantics được hỗ trợ |

Build side là phía dùng để dựng cấu trúc hỗ trợ JOIN; probe side đi qua để tra cấu trúc đó. Không áp dụng máy móc “bảng viết bên phải luôn là build side và phải nhỏ”: optimizer có thể đổi phía hoặc reorder JOIN tùy release. Xác nhận plan và semantics, sau đó benchmark. Không thay `ALL` bằng `ANY` chỉ để nhanh nếu nghiệp vụ cần mọi dòng khớp. Nguồn: [minimize and optimize JOINs](https://clickhouse.com/docs/concepts/best-practices/minimize-optimize-joins).

## 5. Distributed query: GLOBAL IN / GLOBAL JOIN

Trong mô hình Distributed truyền thống, cần biết subquery nhìn dữ liệu ở đâu. Điều kiện IN trên bảng local của mỗi shard có thể đúng nếu dữ liệu đã colocate — các dòng liên quan nằm cùng shard. Nếu không, local lookup có thể thiếu ứng viên. Truy vấn lồng trên Distributed lại có thể bị từ chối hoặc tạo thêm fan-out tùy settings.

`GLOBAL IN/JOIN` xây kết quả phụ ở node khởi tạo rồi gửi tới các node xử lý. Nó giải quyết một kiểu phân phối công việc, không tự sửa mọi vấn đề về correctness, duplicate hoặc RAM/mạng. Nguồn về cách IN phân tán: [IN operators](https://clickhouse.com/docs/sql-reference/operators/in); topology ở [Distributed](https://clickhouse.com/docs/reference/engines/table-engines/special/distributed).

Ví dụ bằng tay: VIP user 7 nằm ở shard B, event của user 7 ở shard A. Nếu shard A chỉ kiểm tra danh sách VIP local của A thì có thể bỏ event cần lấy. Tự vẽ lại khi cả VIP và event đều shard theo user: khi đó kết luận có thể khác.

## 6. External aggregation & memory

Với `GROUP BY`, **aggregate state** là thông tin tạm cần giữ cho từng nhóm. `sum` giữ tổng; `avg` phải giữ đủ thông tin để kết hợp đúng các nhóm dữ liệu. Nếu một lane có tổng 100 trên 100 dòng, lane khác có tổng 90 trên 1 dòng, trung bình hai giá trị trung bình là sai. Kết quả đúng là `(100+90)/(100+1)`.

Mô hình chi phí để suy nghĩ:

```text
RAM aggregate ≈ số nhóm × kích thước state
                + cấu trúc tra cứu + buffer và state song song
```

Nhiều group, aggregate state lớn hoặc nhiều query cùng chạy có thể tăng RAM dù kết quả cuối nhỏ. Spill (external aggregation/sort) chuyển một phần dữ liệu tạm ra storage để giảm áp lực RAM; nó thêm I/O và không bảo đảm mọi cấu trúc trong query đều có thể spill. Các setting cụ thể tiếp tục ở [performance](clickhouse_performance.md); cần đo theo version và workload, không dùng một bộ số RAM mẫu cho mọi máy.

## 7. Query cache

Phân biệt cache byte/metadata hỗ trợ đọc với cache **kết quả query**. Cache kết quả có hợp đồng freshness riêng; trước khi dùng cho dashboard phải xác định chấp nhận dữ liệu cũ bao lâu và cách kiểm tra kết quả đang lấy từ đâu. Không bật cache rồi dùng latency cải thiện để kết luận sorting key đã tốt hơn.

Bài này chưa triển khai lab kiểm tra invalidation/TTL của query cache; phạm vi đó được ghi là còn thiếu trong [roadmap](roadmap.md).

## 8. Troubleshooting & Anti-patterns

| Triệu chứng | Giả thuyết 1 | Giả thuyết 2 | Phép phân biệt |
|---|---|---|---|
| Query ít kết quả nhưng chậm | Đọc quá nhiều ứng viên | JOIN/aggregate/sort tốn CPU/RAM | EXPLAIN + read rows/bytes + state/plan |
| RAM cao | Nhiều group/state lớn | Nhiều lane/query đồng thời | Giữ dữ liệu, đổi một biến song song và quan sát |
| CPU thấp nhưng chậm | Chờ I/O/mạng | Chờ bước sau hoặc tài nguyên khác | Log/profile cùng topology và pipeline |
| Đổi sort key không thấy nhanh hơn | Predicate không tận dụng key | Dữ liệu nhỏ/cache che khác biệt | So granules/read bytes trước latency |

Tránh chữa bằng cách tăng mọi thread/pool hoặc tắt FINAL trước khi biết nguyên nhân và yêu cầu đúng dữ liệu. `SELECT *`, số lượng part và phía build JOIN là điều cần khảo sát, không phải danh sách lỗi có một đáp án cho mọi hệ thống.

## 9. System tables chẩn đoán

```sql
SELECT query_id, query_duration_ms, read_rows, read_bytes,
       result_rows, memory_usage
FROM system.query_log
WHERE type = 'QueryFinish'
  AND startsWith(query_id, 'ch-internals-')
ORDER BY event_time_microseconds DESC;
```

`system.query_log` ghi bất đồng bộ và phụ thuộc cấu hình logging/quyền. `read_bytes` không đồng nghĩa số byte vật lý đọc từ ổ đĩa: cách đếm, cache và nguồn đọc cần được xét. Với cluster, biết đang đọc log của node nào. Trường dữ liệu và lưu ý ở [query_log reference](https://clickhouse.com/docs/reference/system-tables/query_log).

## 10. Trade-offs

Đánh đổi nên được diễn đạt bằng công việc chuyển đi đâu: giảm đọc nhờ layout có thể tăng chi phí ghi; pre-aggregate chuyển việc sang ingestion; thêm lane có thể giảm latency một query nhưng tăng tranh chấp; spill giảm áp lực RAM bằng I/O; broadcast đổi tính cục bộ lấy mạng và RAM nhiều node.

## 11. Bài tập Feynman

Đóng bài, giải thích query mẫu qua từng bước bằng lời của bạn, rồi:

1. Dự đoán: tăng `max_threads` từ 2 lên 8 có chắc query nhanh gấp bốn không?
2. Bác bỏ: “Query chỉ trả một dòng nên chắc chỉ đọc và giữ một dòng”.
3. Biến thể: tăng số tenant từ 16 lên hàng triệu nhưng giữ tổng số event. Công việc GROUP BY thay đổi gì?
4. Dự đoán: lọc 1% dòng nhưng rải trên mọi block payload, PREWHERE có chắc giảm 99% I/O không?

Chỗ vướng: mô hình processor → mục 1; pruning/PREWHERE → mục 2–3; aggregate state → mục 6; số đo → mục 9.

??? note "Đối chiếu sau khi tự làm"

    1. Không. Còn phần không song song, số công việc thực tế và bottleneck I/O/RAM/concurrency.
    2. Kết quả có thể đến từ đọc nhiều dòng, dựng state lớn rồi gộp thành một dòng.
    3. Có thể tăng số state và overhead tra cứu; kết quả cần đo cùng aggregate và song song.
    4. Không. Layout và block nén có thể khiến phần lớn vùng payload vẫn cần đọc/giải nén.

    Viết lại lời giải thích đã sửa rồi tự đổi aggregate `sum` sang một phép cần state lớn hơn. Nêu số đo nào bạn cần trước khi kết luận.


## Ghi chú – Keywords tiếp theo

[Lab](clickhouse_internals_lab.md) nối EXPLAIN với phép thử. Các interface để tìm kiếm tiếp gồm [QueryPlan](https://github.com/ClickHouse/ClickHouse/blob/master/src/Processors/QueryPlan/QueryPlan.h), [IProcessor](https://github.com/ClickHouse/ClickHouse/blob/master/src/Processors/IProcessor.h) và [MergeTreeDataSelectExecutor](https://github.com/ClickHouse/ClickHouse/blob/master/src/Storages/MergeTree/MergeTreeDataSelectExecutor.cpp). Các link `master` chỉ là điểm tìm kiếm. T01 đã có [walkthrough đọc source theo tag cố định](clickhouse_source_walkthrough.md); phần chưa có bằng chứng là runtime trace trên binary đã pin và binary của người dùng. Không dùng source-reading thay runtime output.
