---
title: "Glossary ETL, CDC và stateful streaming"
topic: data_pipeline
level: mixed
review_status: in_review
content_updated: 2026-12-03
last_verified: null
version_scope: "Thuật ngữ xuyên SQL Server 2022, Debezium, Kafka, Flink và ClickHouse JDBC/HTTP"
source_count: 0
---

# Glossary ETL, CDC và stateful streaming

[Roadmap](roadmap.md) chỉ thứ tự học; định nghĩa này hỗ trợ tra lại. Các bài giải thích cơ chế, nguồn và giới hạn tại chỗ sử dụng.

| Thuật ngữ | Công việc/ý nghĩa | Phân biệt |
|---|---|---|
| OLTP | Hệ xử lý giao dịch nguồn, ở đây SQL Server | ClickHouse analytics là biểu diễn đích |
| CDC | Thu thay đổi đã ghi nhận tại nguồn | Không đồng nhất polling bảng hiện tại |
| Transaction log | Nhật ký phục vụ tính bền vững/khôi phục SQL Server | Không phải bảng CDC hoặc Kafka log |
| Capture instance / change table | Metadata và bảng lưu thay đổi của SQL Server CDC | Không phải Debezium offset |
| LSN | Địa chỉ/vị trí trong lịch sử log của nguồn | Không phải timestamp hoặc Kafka offset |
| Commit LSN / change LSN / serial | Metadata thứ tự của event SQL Server Debezium | Một timestamp có thể trùng nhiều event |
| Snapshot | Đọc trạng thái cơ sở theo giao thức nguồn | Không tự là lịch sử mọi thay đổi trước đó |
| Envelope | Vỏ event: operation, before/after, source metadata | Sau SMT có thể không còn nguyên vỏ |
| Entity key | Định danh thực thể cùng namespace nguồn | Event identity nhận diện một thay đổi |
| Source order | Quan hệ thứ tự các thay đổi trong phạm vi đã nêu | Thứ tự đến đích có thể khác |
| Query mode / command ID | Profile đọc SQL Server CDC và metadata có thể tham gia comparator trong direct mode | Không bỏ command ID chỉ vì ví dụ function cũ không có |
| Tombstone Kafka | Record có key và value null cho semantics compaction | Không tự là delete marker ClickHouse |
| Schema history | Thông tin connector cần để diễn giải event theo schema nguồn | Schema Registry không thay được nó |
| Topic / partition / offset | Luồng log / phần log / vị trí trong phần log | Offset hai partition không so thứ tự toàn cục |
| Retention / compaction | Chính sách thu hồi / giữ giá trị theo key | Không phải backup đầy đủ và không chờ mọi consumer |
| Changelog | Dòng thay đổi của một bảng logic | Không mặc định là append-only business facts |
| RowKind | Loại thay đổi Flink: insert, update-before/after, delete | Không được bỏ loại chưa hỗ trợ mà vẫn coi dữ liệu đúng |
| Keyed state | Trạng thái Flink gắn với key | Không phải state nằm trong Kafka broker |
| Checkpoint | Điểm khôi phục nhất quán theo giao thức Flink | Không phải mỗi batch đã commit toàn bộ ở database ngoài |
| Barrier | Mốc giao thức phân tách tiến độ checkpoint trên stream | Không phải watermark event time |
| Key group | Đơn vị phân bố keyed state tới subtasks và khi rescale theo runtime | Không phải mỗi task giữ mọi key |
| Operator chain / mailbox | Cách runtime tổ chức công việc operator và điều khiển task | Blocking JDBC không tự trở thành async |
| Savepoint | Mốc state phục vụ thao tác quản lý/đổi job có điều kiện | Không sao lưu đích ClickHouse |
| Event time / processing time | Thời gian nghiệp vụ/sự kiện / thời gian xử lý ở runtime | Source order không tự bằng hai loại thời gian này |
| Watermark | Ước lượng tiến độ event time để xử lý thời gian | Không chứng minh mọi event cũ đều đã đến |
| Retraction | Thu hồi đóng góp cũ khi bảng logic thay đổi | Không chỉ thêm after image vào tổng |
| Idempotency | Lặp tác vụ không làm thay đổi kết quả logic thêm | Không đồng nghĩa chỉ thực thi một lần |
| At-least-once | Có thể phát/xử lý/ghi lại khi phục hồi trong phạm vi hợp đồng | Cần kiểm tra không mất và tác động của duplicate |
| Exactly-once state | State được quản lý phản ánh event một lần theo giao thức | Side effect HTTP/JDBC cần hợp đồng riêng |
| XA / 2PC | Giao thức phối hợp transaction của thành phần có hỗ trợ | Dùng JDBC không tự có XA |
| ACK | Xác nhận một mốc đã chọn | TCP/HTTP/driver/server ACK không nên đánh đồng |
| Flush | Đẩy buffer sang tầng tiếp theo | Chưa chắc đồng nghĩa checkpoint hoàn tất hoặc fsync |
| Checkpoint cut | Điểm cắt nhất quán của source progress/state trong giao thức Flink | Không chụp database đích ngoài giao thức cùng lúc |
| Cohort / nearest-rank percentile | Tập event theo phạm vi commit / một quy tắc lấy phân vị đã khai báo | Không bỏ event pending và không nhầm p95 với max |
| Schema evolution | Thay đổi schema cần giữ nghĩa/khả năng đọc và restore | Schema Registry pass không chứng minh serializer/JDBC/DDL đều đúng |
| Read/write amplification | Công việc đọc/ghi nhiều hơn phần dữ liệu logic cần thiết | Tăng throughput tức thời không chứng minh ít công việc nền |
| Backpressure | Tầng sau chậm làm tầng trước chậm/chờ | Có thể đẩy rủi ro lên retention ở nguồn |
| Latest-state table | Mỗi entity một trạng thái hiệu lực sau khi giải quyết version/delete | Bảng raw có nhiều dòng vật lý |
| Replay / backfill | Xử lý lại lịch sử / bổ sung dữ liệu nền | Cần hợp đồng hòa với live và chống version cũ thắng |
| Epoch | Phạm vi lịch sử/đợt build dùng để phân biệt namespace recovery | Epoch lớn không tự làm dữ liệu cũ đúng hơn |
| RPO / RTO | Mức mất dữ liệu chấp nhận / thời gian khôi phục mục tiêu | Throughput bình thường không chứng minh recovery đạt |
| Freshness | Tuổi dữ liệu từ mốc nguồn/nghiệp vụ tới khả dụng theo hợp đồng query | Consumer lag bằng 0 chưa đủ |
| DLQ / quarantine | Nơi cách ly record lỗi kèm metadata để sửa/replay | Không phải bỏ lỗi rồi tuyên bố pipeline đủ dữ liệu |

Xem [contracts](pipeline_contracts.md) để nối các định nghĩa thành một luồng trạng thái thay vì học thuộc riêng lẻ.
