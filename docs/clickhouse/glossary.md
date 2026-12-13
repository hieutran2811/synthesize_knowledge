---
title: "Glossary ClickHouse"
topic: clickhouse
level: mixed
review_status: in_review
content_updated: 2026-12-10
last_verified: null
version_scope: "Thuật ngữ nền tảng MergeTree và pipeline; chi tiết engine/settings theo release"
source_count: 0
---

# Glossary ClickHouse

Tra nghĩa rồi quay lại ví dụ tại [Fundamentals](clickhouse_fundamentals.md), [storage](clickhouse_storage_internals.md), [write](clickhouse_write_consistency.md) hoặc [query](clickhouse_query_execution.md). [Roadmap](roadmap.md) hướng dẫn thứ tự học. Glossary hỗ trợ tra cứu; bài chính vẫn phải giải thích thuật ngữ ở lần dùng đầu tiên.

## Mô hình và lưu trữ

| Thuật ngữ | Nghĩa và công việc | Dễ nhầm với |
|---|---|---|
| OLAP | Phân tích/tổng hợp nhiều bản ghi theo workload | Một bảo đảm latency cố định |
| OLTP | Giao dịch thường thao tác tập bản ghi nhỏ | Mọi query trên database hướng dòng |
| Columnar | Tổ chức dữ liệu theo cột để đọc/xử lý cột cần | Mỗi cột luôn có một file riêng |
| Storage engine | Thành phần định nghĩa cách bảng lưu/đọc/duy trì dữ liệu | Chỉ một kiểu file |
| MergeTree | Họ engine tổ chức dữ liệu thành sorted parts và có merge nền | Cây B-tree hoặc unique index |
| Partition | Nhóm dữ liệu theo biểu thức partition, ranh giới quản lý và merge | Shard hoặc part |
| Data part | Tập dữ liệu đã sort kèm metadata; thuộc một partition | Một INSERT luôn tương ứng đúng một part |
| Active part | Part hiện thuộc tập dữ liệu dùng để đọc | Mọi part còn tồn tại vật lý |
| Merge | Hợp nhất các part được chọn trong cùng partition theo quy tắc engine | SELECT FINAL |
| Granule | Vùng dòng logic hỗ trợ chọn phạm vi đọc | Chunk thực thi hay block nén |
| Mark | Thông tin vị trí để tìm dữ liệu trong stream cột | Giá trị khóa tại mốc index |
| Compressed block | Khối byte được nén/giải nén | Một granule cố định |
| Sorting key | Biểu thức ORDER BY của MergeTree quyết định thứ tự trong part | ORDER BY của SELECT |
| Primary key | Biểu thức cho sparse index, không mặc định bảo đảm unique | Unique constraint |
| Sparse primary index | Lưu khóa tại các mốc thay vì một entry cho mọi dòng | Index trỏ chính xác mỗi row |
| Pruning | Bỏ vùng không thể khớp dựa trên metadata/điều kiện | Đã lọc chính xác mọi row trong vùng còn lại |
| Skip index | Metadata phụ giúp loại vùng dữ liệu phù hợp từng loại predicate | Index luôn làm query nhanh hơn |
| Wide / Compact | Hai layout part: file cột riêng / dữ liệu cột gom trong một file | Hai mô hình query semantics |
| Codec | Cách mã hóa/nén dữ liệu; có chi phí encode/decode | LowCardinality |
| LowCardinality | Kiểu biểu diễn dùng từ điển và mã tham chiếu | Một byte cố định cho mọi value |
| Projection | Biểu diễn phụ gắn bảng để optimizer có thể chọn cách đọc khác | Bảng target MV tự do hoặc chắc luôn được chọn |
| AggregateFunction | Kiểu chứa state có hàm/tham số/argument type cụ thể | Một kết quả số cuối bất kỳ |
| SimpleAggregateFunction | Biểu diễn cho phép merge kết quả trung gian bằng phép được hỗ trợ | Mọi average/quantile đều lưu được như số đơn giản |

## Đọc và thực thi

| Thuật ngữ | Nghĩa và công việc | Dễ nhầm với |
|---|---|---|
| Predicate | Điều kiện chọn dòng, như tenant_id = 7 | Index |
| Query plan | Các bước xử lý và lựa chọn thực thi của query | Kết quả đo runtime |
| Query pipeline | Đồ thị các processor xử lý luồng dữ liệu | Một thread cho mỗi ô trong plan |
| Processor | Đơn vị công việc có input/output ports và trạng thái thực thi | Thread riêng cố định |
| Chunk / block xử lý | Nhóm dữ liệu cột dùng khi thực thi trong RAM | Granule hoặc block nén |
| Vectorized execution | Thực hiện phép toán trên mảng giá trị cột | Một lệnh CPU xử lý cả query |
| SIMD | Một instruction xử lý cùng thao tác trên nhiều phần tử | Số dòng cố định cho mọi kiểu dữ liệu |
| PREWHERE | Đọc/lọc cột điều kiện trước khi đọc thêm cột khác | Primary index |
| Aggregate state | Thông tin cần giữ/kết hợp để tính kết quả tổng hợp | Giá trị cuối luôn có thể lấy trung bình trực tiếp |
| Build / probe side | Phía dựng cấu trúc JOIN / phía đi tra cấu trúc đó | Vị trí viết SQL luôn cố định sau optimizer |
| Spill / external processing | Chuyển một phần dữ liệu tạm ra storage để giảm áp lực RAM | Mọi operator đều không thể OOM |
| Backpressure | Phía sau chưa nhận thêm khiến phía trước phải chờ/giảm tốc | Tự tăng vô hạn buffer |
| Cardinality | Số giá trị/nhóm khác nhau trong phạm vi đang xét | Tổng số dòng |

## Ghi, phân tán và tính đúng

| Thuật ngữ | Nghĩa và công việc | Dễ nhầm với |
|---|---|---|
| ACK | Phản hồi xác nhận một mốc xử lý cụ thể | Đã fsync, mọi replica đã có và mọi query đều thấy |
| Async insert | Gom dữ liệu ghi ở buffer server trước flush theo chế độ | Replication bất đồng bộ |
| Idempotency | Lặp một yêu cầu mà không nhân đôi tác dụng theo hợp đồng | Có retry là tự an toàn |
| Insert deduplication | Chống lần ghi lặp theo engine/settings và cửa sổ hữu hạn | Unique business ID vĩnh viễn |
| ReplacingMergeTree | Hợp nhất version theo toàn bộ sorting key và quy tắc engine | Từ chối duplicate lúc INSERT |
| FINAL | Áp dụng bước hợp nhất theo engine khi đọc | OPTIMIZE TABLE ... FINAL |
| Mutation | Công việc biến đổi dữ liệu, như ALTER UPDATE/DELETE cổ điển | Mọi API update của mọi release cùng implementation |
| TTL | Chính sách theo tuổi dữ liệu được thi hành qua tác vụ phù hợp | Deadline tức thì tại từng row |
| Incremental MV | Phép biến đổi trên block mới insert, ghi sang target | Tự tính lại toàn source sau mỗi merge |
| Shard | Một phần dữ liệu phân chia trong cluster | Bản sao cùng tập dữ liệu |
| Replica | Bản sao dữ liệu của một shard theo mô hình replication | Một shard khác |
| Initiator | Node nhận query phân tán và phối hợp/gộp kết quả | Write leader duy nhất |
| Keeper | Dịch vụ phối hợp metadata/log cho các công việc được hỗ trợ | Kho lưu toàn bộ dữ liệu cột |
| Quorum | Số thành viên xác nhận cần đạt cho một thao tác/giao thức | Bảo đảm mọi lần đọc đều linearizable |
| Eventual | Hội tụ/hiển thị sau khi các điều kiện xử lý nền phù hợp hoàn tất | Deadline cố định cho mọi tình huống |
| Invariant | Điều phải giữ đúng trong phạm vi đã nêu | Lời khuyên tuning hoặc heuristic |
| Tombstone | Dấu xóa còn giữ để tránh version cũ quay lại hiệu lực | Byte dữ liệu đã bị erase khỏi mọi backup |
| Retraction | Bỏ đóng góp cũ trước khi thêm đóng góp mới nếu hợp đồng yêu cầu | Chỉ lọc delete row trước chọn latest |
| Fence / cutover | Ranh giới tiến độ và chuyển ownership/read route được chứng minh | Một timestamp tự gán khi ingest |
| RPO / RTO | Mức mất dữ liệu cho phép / thời gian khôi phục đủ đúng | Có replica hoặc backup file là đã đạt |
| Authentication / authorization | Xác nhận identity / kiểm tra được phép làm gì | Client tự thêm WHERE tenant là đủ cách ly |
| Row policy | Điều kiện row server áp dụng cho user/role theo hợp đồng | Constraint bảo vệ mọi writer và mọi object khác |
| SQL SECURITY | Quy tắc identity/quyền thực thi của object như view | Grant view tự động chứng minh không có đường bypass |
| Quota / constraint | Giới hạn sử dụng theo khoảng / ràng buộc setting | Tự cách ly mọi tài nguyên toàn node |
| Runtime pending | Còn thiếu môi trường/dữ kiện để nghiệm thu phép thử cụ thể | Nội dung sai có thể sửa ngay được phép bỏ qua |

Nguồn chính cho định nghĩa kỹ thuật được gắn cạnh cơ chế trong [storage](clickhouse_storage_internals.md), [write](clickhouse_write_consistency.md) và [query](clickhouse_query_execution.md). Khi semantics của release khác nhau, ưu tiên phạm vi engine/settings cụ thể thay vì mở rộng một định nghĩa ngắn thành bảo đảm chung.

