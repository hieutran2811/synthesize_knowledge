---
title: "Bài tập thiết kế pipeline — suy luận, chẩn đoán và bảo vệ quyết định"
topic: data_pipeline
level: advanced
review_status: in_review
content_updated: 2026-12-03
last_verified: null
version_scope: "Tình huống giả lập cho SQL Server 2022 → Flink → ClickHouse JDBC/HTTP; p95 ≤ 10 giây; không phải benchmark production"
source_count: 5
---

# Bài tập thiết kế pipeline — suy luận, chẩn đoán và bảo vệ quyết định

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [runtime](flink_runtime_recovery.md), [sink/storage](sink_protocol_storage.md), [schema/state](schema_state_evolution.md).

Mỗi tình huống yêu cầu một bản phân tích: quan sát/giả định → cơ chế → giả thuyết cạnh tranh → phương án → dự đoán/rủi ro → phép kiểm chứng → điều kiện đổi quyết định. Số liệu đều giả lập; phần tính toán đúng trên giả định không chứng minh stack thật đạt kết quả đó.

## 1. p95 12 giây dù không có lỗi

### Dữ kiện

Pipeline có mục tiêu p95 ≤ 10 giây. Probe quan sát một nhóm event theo timeline: chờ capture có lúc 4 giây, Debezium/Kafka 1 giây, Flink 1 giây, sink buffer 4 giây, request+query 2 giây. Các con số này là đoạn của **cùng các timeline được mô tả**, không phải p95 độc lập đem cộng. Throughput ổn định, không exception; chỉ có vài metric trung bình.

### Nhiệm vụ

Tách thời gian chờ và thời gian thực hiện. So: giảm capture wait, giảm tuổi batch, tăng writer parallelism. Dự đoán overhead/RAM/part rate và cách bảo vệ correctness. Nếu chưa có histogram/cohort hoàn chỉnh, có được công bố p95 chính xác không?

??? note "Đối chiếu sau khi tự làm"

    Timeline minh họa cộng thành 12 giây. Hai vùng chờ capture/batch là giả thuyết có thể điều chỉnh; tăng parallelism không tự giảm mọi thời gian chờ. Kiểm tra effective capture settings và batch age thực tế; flush interval không phải trần tuổi batch khi task bị chặn. Tham khảo [SQL Server capture operations](https://learn.microsoft.com/en-us/sql/relational-databases/track-changes/administer-and-monitor-change-data-capture-sql-server?view=sql-server-ver16), [Flink JDBC](https://nightlies.apache.org/flink/flink-docs-stable/docs/connectors/datastream/jdbc/).

    Giảm chờ batch có thể giúp tải thấp nhưng tăng số request/part và công việc merge; giảm polling wait có thể tăng công việc nguồn. Dự đoán latency giảm không đồng nghĩa throughput bền vững giữ nguyên. Thử một biến trên workload đại diện, theo dõi event freshness, part/query pressure và error/replay; đặt điều kiện dừng khi overload hoặc mất correctness.

    Chưa đủ dữ liệu để suy ra p95 từ một timeline hay metric trung bình. Giữ cohort theo commit, event chưa tới và sai số probe; đo phân bố end-to-end. Không chọn cấu hình “nhanh” chỉ vì ACK trả trước khi dữ liệu query-visible.

### Biến thể chưa có lời giải mẫu

Tải giảm 100 lần nhưng payload/query không đổi, p95 lại tăng. Chọn hai giả thuyết và phép đo phân biệt; nêu điều kiện khiến giảm batch size không còn là phương án phù hợp.

## 2. Correctness qua restart và aggregate

### Dữ kiện

Source gửi create 100 rồi update 120, một order khác 80. Flink latest state đúng là tổng 200. Sink versioned state có thể giữ cả row vật lý do replay nhưng query latest vẫn 200. Một incremental MV cộng raw amount lại ra 300 hoặc cao hơn sau restart.

### Nhiệm vụ

Đừng chỉ đề xuất “bật dedup”. Vẽ side effects và checkpoint cut, so: query latest rồi tổng hợp; output group snapshot có version; output delta có identity. Mỗi cách cần thêm giao thức gì? Trình bày cách sửa target đã sai.

??? note "Đối chiếu sau khi tự làm"

    Latest convergence và aggregate side effect là hai hợp đồng. [Incremental MV](https://clickhouse.com/docs/concepts/features/materialized-views/incremental-materialized-view) xử lý insert theo trigger, không tự đảo đóng góp cũ khi source merge. [Flink fault tolerance](https://nightlies.apache.org/flink/flink-docs-stable/docs/learn-flink/fault_tolerance/) không bao mọi external write nếu sink chưa transactional/idempotent tương ứng.

    Query latest chuyển chi phí sang đọc; group snapshot cần version/order của **group output**, không lấy bừa version của member; delta cần chống nhân tác động khi replay, xử lý ordering/đổi nhóm. Chọn phương án theo tải đọc/ghi, freshness và complexity có thể vận hành. Bắt đầu bằng một đối chứng semantics đúng rồi benchmark tối ưu.

    Nếu target đã lệch, ngăn tạo thêm sai lệch theo kế hoạch, đối soát/rebuild/correction từ nguồn có thẩm quyền và cutover. Rollback JAR hoặc MV DDL không tự trừ dữ liệu đã cộng sai. Giữ bằng chứng trước/sau để không chỉ có tổng trùng nhau do hai lỗi bù nhau.

### Biến thể chưa có lời giải mẫu

Order chuyển A → B, dimension đồng thời đổi và HTTP response bị mất. Thiết kế semantics lịch sử/current, output identity/version và phép kiểm tra nhóm A/B trước/sau recovery.

## 3. TTL giúp giảm state nhưng làm sai sau replay

### Dữ kiện

Job giữ latest/delete state với TTL 1 giờ; Kafka cho phép replay 2 ngày. Một entity bị delete, state marker bị thu hồi, rồi event cũ được đọc lại khi backfill. Đích current-state chưa có một hàng rào riêng được xác nhận.

### Nhiệm vụ

Vẽ state trước/sau TTL và stale replay. So kéo dài state, giữ fence ở đích, giới hạn replay bằng rebuild và đổi topology raw/current. Ước lượng công việc tăng, đặt giả định về lịch sử/capacity và chọn phép thử bác bỏ.

??? note "Đối chiếu sau khi tự làm"

    Khi mất state, code có thể xem event cũ như lần đầu và phát lại row sống. TTL làm giảm tập thông tin còn nhớ, vì thế là một quyết định correctness theo replay/late horizon. Nguồn cơ chế state/TTL: [Flink working with state](https://nightlies.apache.org/flink/flink-docs-stable/docs/dev/datastream/fault-tolerance/state/).

    Kéo dài state tăng memory/storage/checkpoint/restore; fence đích cần stable order/query/cleanup horizon; rebuild thay live replay cần thêm capacity và cutover; raw/current tách biệt tăng lineage/retention cost. Không có lựa chọn miễn phí, và không biết rate/cardinality thì chưa tính được capacity thật.

    Thử delete → TTL/cleanup theo cơ chế thật → stale replay → recreate mới, đồng thời kiểm tra hai hướng “không hồi sinh cũ” và “vẫn cho phép tạo lại hợp lệ”. Codec/source history và delete marker phải còn đúng sau rescale/restore.

### Biến thể chưa có lời giải mẫu

Yêu cầu xóa PII trong 24 giờ xung đột nhu cầu giữ history để replay 7 ngày. Thiết kế cách tách metadata fence tối thiểu với payload, retention/archive/backup và quyền truy cập; nêu điều cần xác nhận trước khi khẳng định đáp ứng yêu cầu.

## 4. Catch-up nhanh hơn đầu vào vẫn có thể không đủ

### Dữ kiện

Outage 30 phút, tốc độ vào 4.000 event/s; sau phục hồi tổng tốc độ xử lý bền vững 5.000/s với live traffic giữ nguyên. Giả sử cùng đơn vị event và không đổi fan-out. Đừng nhầm 5.000/s thành tốc độ giảm backlog.

### Nhiệm vụ

Tính backlog và catch-up theo μ−λ. Sau đó chọn thông tin retention/oldest unread, state/merge, workload query và source history cần biết. Có được dự đoán đạt p95 ≤ 10 giây trong thời gian catch-up chỉ từ throughput không?

??? note "Đối chiếu sau khi tự làm"

    B≈4.000×1.800=7,2 triệu event; tốc độ giảm backlog 1.000/s, cần khoảng 7.200 giây = 2 giờ trên giả định. Rate thực tế có thể đổi theo burst/skew/checkpoint/merge. p95 freshness của event trong backlog có thể vượt 10 giây; đo recovery riêng không tự cho phép loại chúng khỏi cửa sổ SLO chưa có thỏa thuận.

    Cần kiểm tra oldest unread còn giữ ở mỗi tầng và năng lực khi query analytics vẫn chạy. Scale writer không hữu ích nếu đích đang giới hạn I/O hoặc key owner nóng. Định nghĩa RTO/catch-up và điều kiện chặn backfill để không phá live freshness/retention.

### Biến thể chưa có lời giải mẫu

Backfill làm mỗi record đầu vào phát 5 row, còn metric capacity dùng row đích/s. Chuẩn hóa lại đơn vị, mô hình capacity và lựa chọn throttle trước khi dùng công thức cũ.

## 5. Tình huống transaction và cutover

Chưa có lời giải mẫu: một SQL transaction đổi Orders và OrderLines qua hai topic. Reader đòi kết quả analytics không nhìn thấy tổng ở trạng thái nửa giao dịch. Bạn có thể chờ đủ transaction metadata, xuất group snapshot hoặc dùng publication fence; hãy so hai phương án, failure/missing-event timeout, state, latency và atomic scope ở ClickHouse. Nêu dữ kiện nào khiến chưa thể cam kết yêu cầu cùng p95 10 giây.

## 6. Mẫu quyết định và tiêu chí tự review

```text
Yêu cầu bắt buộc / điều được đánh đổi:
Quan sát / giả định / dữ kiện còn thiếu:
Chuỗi state và side effect tạo triệu chứng:
Giả thuyết A, B; bằng chứng phân biệt:
Phương án A, B; công việc/rủi ro chuyển tới đâu:
Lựa chọn có điều kiện và lý do:
Dự đoán trước thử / bằng chứng bác bỏ:
Phạm vi thử, correctness, p95, capacity và tiêu chí dừng:
Khôi phục/đối soát dữ liệu đã sai:
Điều kiện đổi quyết định:
```

Một bài làm đạt khi người học tự dùng cơ chế để xử lý biến thể mới, giữ invariant và biết sửa khi bằng chứng trái dự đoán. Nhớ tên cấu hình hoặc chép đối chiếu chưa đủ. [Lab](validation_lab.md) cung cấp phép thử; [khung chung](../learning_framework.md) hướng dẫn vòng Feynman và review.
