---
title: "Nhập môn pipeline — từ một giao dịch đến một câu trả lời phân tích"
topic: data_pipeline
level: beginner
review_status: in_review
content_updated: 2026-12-03
last_verified: null
version_scope: "SQL Server 2022 → CDC/Debezium → Kafka → Flink → ClickHouse JDBC/HTTP 8123; mục tiêu p95 ≤ 10 giây"
source_count: 4
---

# Nhập môn pipeline — từ một giao dịch đến một câu trả lời phân tích

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md). Chỉ cần biết bảng, khóa chính và phép cộng; chưa cần biết Kafka/Flink.

Sau bài, bạn phải tự giải thích được dữ liệu đã thay đổi ở đâu, tại sao có nhiều bản biểu diễn và vì sao “đã gửi thành công” chưa đủ để báo cáo đúng. Các con số và dòng dữ liệu đều là ví dụ giả lập.

## 1. Bài toán trước khi có công nghệ

Cửa hàng có bảng Orders, mỗi order có ID, nhóm khách hàng và amount. SQL Server nhận các thao tác hằng ngày. Báo cáo muốn tổng amount **hiện tại** theo nhóm, phản ánh thay đổi với p95 không quá 10 giây sau commit. Đây là giả định học tập về latest state, không tự áp đặt lên mọi báo cáo thực tế.

```text
Lúc đầu:   order 7, nhóm A, amount 100 → báo cáo A=100
Sau sửa:   order 7, nhóm A, amount 120 → báo cáo A=120
Đổi nhóm:  order 7, nhóm B, amount 120 → báo cáo B=120, A không còn 100/120
Sau xóa:   order 7 không còn hiệu lực → báo cáo không tính order này
```

Nếu mỗi lần nhận một dòng lại cộng thêm amount, bạn đang tính tổng các lần thay đổi, khác tổng trạng thái hiện tại. Công nghệ không tự chọn giúp hai nghĩa này.

## 2. Ba cách đưa dữ liệu sang báo cáo

| Cách | Làm gì | Lợi ích có điều kiện | Giá phải trả |
|---|---|---|---|
| Quét định kỳ | Đọc bảng nguồn rồi dựng kết quả | Dễ hình dung, có thể tạo snapshot đối soát | Đọc lại nhiều; chọn đúng thời điểm/cut, delete và tải nguồn |
| Ứng dụng ghi hai nơi | Ghi SQL Server và gửi thêm sang hệ khác | Chủ động tạo business event | Một bên thành công, bên kia thất bại; cần giao thức như outbox nếu phù hợp |
| CDC | Theo thay đổi được nguồn ghi nhận | Tránh quét toàn bảng mỗi lượt; có thể theo update/delete | Snapshot, log/capture, ordering, retention và recovery |

Đây là so sánh trách nhiệm và suy luận chi phí, không khẳng định CDC luôn tốt hơn. Với luồng đã chọn, cần học cách bảo vệ giao thức CDC trước khi tuning.

## 3. Ai làm công việc gì?

| Thành phần | Giải thích bằng công việc | Nhận → trả |
|---|---|---|
| SQL Server OLTP | Nơi giao dịch nghiệp vụ được xác nhận | Transaction → trạng thái bảng và log |
| SQL Server CDC | Đưa thay đổi từ log thành dữ liệu có thể đọc | Log → change tables và vị trí capture |
| Debezium | Đọc CDC theo giao thức connector, mô tả thay đổi | Change data → event có key/operation/source metadata |
| Kafka | Giữ và phân phối các record để đọc/replay | Record → vị trí trong partition log |
| Flink | Biến đổi, giữ state, join hoặc tính kết quả liên tục | Record/changelog → thay đổi đầu ra |
| JDBC/HTTP | Chuyển batch từ code Flink tới ClickHouse | Hàng và SQL/batch → request/response hoặc lỗi |
| ClickHouse | Lưu biểu diễn phục vụ truy vấn phân tích | Dữ liệu cột/parts → câu trả lời SQL |

[Microsoft CDC](https://learn.microsoft.com/en-us/sql/relational-databases/track-changes/about-change-data-capture-sql-server?view=sql-server-ver16) mô tả log → change table; [Debezium SQL Server](https://debezium.io/documentation/reference/stable/connectors/sqlserver.html) mô tả connector. JDBC là giao diện lập trình; HTTP 8123 là giao thức/endpoint đang dùng. Chúng không tự tạo transaction xuyên các thành phần.

## 4. Trạng thái, thay đổi và record khác nhau

**Trạng thái** là giá trị đang hiệu lực: order 7 có amount 120. **Thay đổi** là một chuyển tiếp: 100 → 120. **Record** là lần biểu diễn/chuyển một thông điệp qua transport: cùng thay đổi có thể xuất hiện lại khi retry.

```text
Một entity: order 7
Hai thay đổi nghiệp vụ: tạo 100, sửa thành 120
Ba record transport: tạo 100, sửa 120, phát lại sửa 120
Latest đúng: 120
Tổng payload sai cho mục tiêu latest: 100+120+120=340
```

**Replay** là đọc/xử lý lại dữ liệu. **Idempotent** nghĩa là lặp không nhân thêm tác dụng logic theo hợp đồng đã chọn. Không cần code chỉ chạy một lần để có kết quả đúng, nhưng phải thiết kế cách nhận diện và giải quyết lặp.

## 5. Theo một update qua từng trạng thái

| Mốc | SQL Server | Kafka | Flink | ClickHouse/query |
|---|---|---|---|---|
| T0 | Đang sửa trong transaction | Chưa có event | Chưa thấy | State cũ |
| T1 | Commit thành công | Chưa chắc có | Chưa thấy | Có thể vẫn cũ |
| T2 | Capture đã có thay đổi | Connector có thể chưa gửi | Chưa thấy | Cũ |
| T3 | Nguồn không đổi thêm | Record được giữ theo hợp đồng broker | Có thể chưa đọc | Cũ |
| T4 | — | Record còn để replay | State đã tính, sink có thể còn buffer | Cũ |
| T5 | — | — | Đã gửi JDBC, response có thể chưa rõ | Có thể đã ghi |
| T6 | — | — | Biết kết quả gửi theo driver | Query đúng nếu version/delete/đường đọc phù hợp |

Các mốc không có thời gian cố định và có thể chồng pipeline giữa nhiều event. Một số triển khai trả ACK ở thời điểm khác; cần [hợp đồng sink](clickhouse_sink.md). Từ T1 đến T6 là đoạn mục tiêu 10 giây, không chỉ riêng T5.

## 6. Vì sao mỗi trạm phải lưu tiến độ?

Mất điện sau khi giao hồ sơ nhưng trước khi cập nhật sổ có thể dẫn tới giao lại. Trong pipeline, source offsets và checkpoints giúp resume, nhưng external side effects có thể đã xảy ra trước crash.

```text
Flink checkpoint C hoàn tất
→ đọc update U → gửi ClickHouse thành công
→ chết trước checkpoint C+1
→ khôi phục C → đọc U lại
```

Đích không tự trở về C. [Flink fault tolerance](https://nightlies.apache.org/flink/flink-docs-stable/docs/learn-flink/fault_tolerance/) tách managed state với yêu cầu sink. Muốn hiểu sâu, phải trả lời được “dữ liệu và tiến độ nào được giữ/đọc lại?” tại từng mốc, thay vì chỉ ghi nhãn exactly-once.

## 7. Đọc ba loại câu trả lời trên cùng dữ liệu

Với create 100 → update 120 → delete, có thể giữ:

- **Audit:** lịch sử ba thay đổi có identity, thời gian/order và operation.
- **Current state:** entity đã bị xóa nên không hiện như row đang sống.
- **Aggregate:** tổng current state phải bỏ đóng góp entity; aggregate theo sự kiện nghiệp vụ có quy tắc riêng.

Một query đọc row vật lý có thể thấy nhiều version trước khi được giải quyết theo engine/query. Background merge không phải lịch nghiệp vụ chắc chắn trong 10 giây. [ReplacingMergeTree](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/replacingmergetree) và [query latest](clickhouse_sink.md) giúp phân biệt storage với đáp án logic.

## 8. Thế nào là đã hiểu và áp dụng được?

| Mức | Bằng chứng |
|---|---|
| Kể tên được | Nêu thành phần và thuật ngữ |
| Giải thích được | Vẽ cùng event qua các mốc, chỉ state và thông tin giữ lại |
| Dự đoán được | Đặt crash/duplicate/late update rồi dự đoán đúng dữ liệu và tiến độ |
| Quyết định được | So phương án theo correctness, độ trễ, chi phí và recovery; chọn phép thử bác bỏ |

Ví dụ “batch lớn nhanh hơn” mới là giả thuyết. Lập luận đầy đủ cần nêu overhead được giảm, tuổi buffer/RAM/retry tăng ở đâu, tải thấp có làm chờ lâu không và cách đo p95 end-to-end.

## 9. Vòng Feynman đầu tiên

Đóng bài, dùng order 7 giải thích cho một người chỉ biết bảng tính. Ghi đúng câu bạn chưa giải thích được; quay lại mục tương ứng. Sau đó dự đoán:

1. SQL Server COMMIT xong mà dashboard cũ có nhất thiết là mất dữ liệu không?
2. Bác bỏ “gửi lại cùng update phải được tính như một giao dịch mới”.
3. Nếu HTTP timeout nhưng server đã ghi, retry có rủi ro gì?
4. Đổi mục tiêu sang audit lịch sử: chỉ giữ row mới nhất còn đủ không?

??? note "Đối chiếu sau khi tự làm"

    1. Chưa kết luận; event có thể đang ở capture, Kafka, state hoặc sink/query. Cần trace từng mốc.
    2. Record lặp do retry không mặc nhiên là thay đổi nghiệp vụ mới. Phải giữ identity/version hoặc hợp đồng chống tác dụng lặp.
    3. Timeout không chứng minh rollback; retry có thể nhân row hoặc aggregate nếu thiết kế không bảo vệ.
    4. Latest state làm mất lịch sử đã bị thay thế/xóa. Cần sản phẩm audit hoặc nguồn lịch sử còn đủ.

    Viết lại lời giải thích đã sửa. Tạo biến thể order đổi từ A sang B rồi delete; dự đoán từng tổng trước khi đọc bài tiếp.

Bước tiếp: [hợp đồng xuyên tầng](pipeline_contracts.md), rồi [source order và snapshot](source_order_snapshot.md).
