---
title: "ClickHouse — phân tích hành vi và lựa chọn giải pháp"
topic: clickhouse
level: advanced
review_status: in_review
content_updated: 2026-12-10
last_verified: null
version_scope: "Bài tập MergeTree self-managed; số liệu thiết kế minh họa; riêng S02 có output 25.8.1.5101; settings cần đối chiếu deployment"
source_count: 7
---

# ClickHouse — phân tích hành vi và lựa chọn giải pháp

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [Storage](clickhouse_storage_internals.md), [write](clickhouse_write_consistency.md), [query](clickhouse_query_execution.md).

Đầu ra của bài là một quyết định có thể bảo vệ bằng chuỗi **yêu cầu → cơ chế → dự đoán → bằng chứng → lựa chọn có điều kiện**. Workload/capacity và yêu cầu dưới đây là giả lập; số học dựa trên giả định đã cho, không là log/benchmark production. Riêng phản ví dụ MV/version S02 đã có output runtime 25.8.1.5101, được nêu tại tình huống C và lab liên kết.

Với mỗi tình huống, tự viết bản phân tích trước khi mở đối chiếu. Nêu điều còn thiếu thay vì tự chế dữ kiện. Một phương án khác phần đối chiếu vẫn hợp lệ nếu bảo vệ được yêu cầu và có phép kiểm chứng phân biệt.

## 1. Tình huống A: throughput chưa giảm nhưng hệ thống ngày càng khó vận hành

### Dữ kiện được cung cấp

Một dịch vụ ghi sự kiện vào MergeTree, nhận khoảng 200 request/giây, mỗi request 100 dòng. Dữ liệu phải xuất hiện trong vòng 2 giây; không được làm mất dữ liệu đã xác nhận. Active parts tăng liên tục dù số dòng/giây ổn định. Chưa biết bottleneck chính và chưa biết tác động của partitioning.

Trong **mô hình đơn giản để tính bằng tay**, mỗi request tạo đúng một part. Bỏ qua TTL, mutation, drop partition và các nguồn khác làm thay đổi part. Các merge làm giảm ròng 7.000 active parts/phút. “Giảm ròng” nghĩa là merge k part thành một làm giảm k−1 part; không phải số tác vụ merge.

### Bài toán bạn phải giải

1. Tính xu hướng active parts/phút theo giả định. Vì sao throughput ổn định vẫn có thể tích lũy công việc?
2. Đặt ít nhất hai giả thuyết ngoài mô hình đơn giản: ghi quá vụn, partition fan-out, I/O/CPU cạnh tranh hoặc merge bị lỗi. Chọn bằng chứng phân biệt.
3. So sánh gom batch phía client, async insert phía server và tăng tài nguyên merge. Khi nào mỗi cách không phù hợp?
4. Chọn một thử nghiệm nhỏ; dự đoán tác động lên part creation, freshness, ACK latency, RAM và tính đúng.
5. Nếu traffic giảm mạnh, quyết định có cần đổi không?

??? note "Đối chiếu: từ tốc độ vào tới công việc tồn đọng"

    **Lần cơ chế.** Mỗi giây nhận 20.000 dòng. Theo giả định, part mới là `200 × 60 = 12.000/phút`; giảm ròng do merge là 7.000/phút, nên active parts tăng khoảng `12.000 − 7.000 = 5.000/phút`. Số dòng vào ổn định không làm hiệu số này tự về 0. Đây là mô hình cục bộ, không ngoại suy vô hạn: ngưỡng delay/reject insert, tài nguyên và khả năng chọn merge sẽ làm tốc độ thay đổi.

    **Kiểm tra giả định.** Đo số part mới theo thời gian và partition, không suy từ request count. Một insert có thể sinh nhiều part; async flush lại có thể gom nhiều request. So phân bố kích thước part, partition, merge progress/lỗi và tài nguyên khi có/không có query nặng. `system.parts` là snapshot; delta active parts một mình không tách được số part sinh với số part bị loại. Cần thêm lịch sử part/merge hoặc đo ở thí nghiệm có kiểm soát. Nguồn cơ chế: [parts](https://clickhouse.com/docs/concepts/core-concepts/parts), [merges](https://clickhouse.com/docs/concepts/core-concepts/merges), [system.parts](https://clickhouse.com/docs/reference/system-tables/parts).

    | Phương án | Vì sao có thể giúp | Chi phí/rủi ro và điều kiện |
    |---|---|---|
    | Gom batch ở client | Giảm số đợt tạo part nếu block/partition phù hợp | Thêm chờ/RAM; phải xử lý crash buffer, retry và backpressure; cần giới hạn cả tuổi lẫn byte batch |
    | Async insert có chờ flush | Chuyển gom batch sang server | Phải kiểm tra buffer theo node/shape/settings và mốc ACK; freshness/ACK latency có thể đổi |
    | Tăng năng lực merge | Có thể tăng tốc xử lý công việc nền khi thiếu tài nguyên đó | Không giải quyết thiết kế sinh quá nhiều part; thêm thread có thể làm tranh chấp I/O/query nặng hơn |

    **Lựa chọn tạm thời.** Nếu bằng chứng xác nhận nhiều part nhỏ vì request vụn và client có thể thay đổi, thử gom batch với ngưỡng số dòng/byte **và thời gian tối đa**, trong phạm vi một luồng ghi có thể đối soát. Ví dụ 2.000 dòng/batch, tại đúng tốc độ giả định trên thì cần khoảng 0,1 giây để gom; dưới giả định một batch → một part, sẽ có khoảng 600 part mới/phút. Không coi đây là mức đo thực tế hoặc suy ra merge luôn tiếp tục giảm 7.000/phút: khả năng merge cũng thay đổi theo part size và số part sẵn có.

    Nếu không thể gom ở client, thử async insert và kiểm tra rõ `wait_for_async_insert=1`, độ trễ flush và retry trên release đang chạy. Không chọn ACK sớm ở buffer rồi coi hợp đồng bền vững vẫn tự giữ nguyên; “không mất dữ liệu đã xác nhận” còn phải xác định mô hình lỗi, filesystem/fsync, replication và nguồn có thể replay. Tham khảo [async inserts](https://clickhouse.com/docs/concepts/features/operations/insert/asyncinserts) và [ranh giới ACK](clickhouse_write_consistency.md).

    **Dự đoán và bác bỏ.** Kỳ vọng số part sinh giảm, active-part trend bớt tăng trong cửa sổ quan sát đủ dài, trong khi tổng dòng/tổng kiểm tra dữ liệu giữ đúng. ACK/freshness có thể tăng do chờ gom. Nếu part vẫn nhiều, kiểm tra partition fan-out hoặc buffer không gom chung trước khi tăng batch tiếp. Nếu phần chậm nằm ở I/O vốn bão hòa, “thêm thread chắc sẽ nhanh” là giả thuyết cần bác bỏ.

    **Đạt/dừng.** Đo p95/p99 freshness theo timestamp phát sinh và khả dụng thực tế, không chỉ ACK. Đặt ngân sách ACK/RAM/CPU và tiêu chí xu hướng part theo môi trường trước khi thử; dừng khi vi phạm yêu cầu dữ liệu hoặc freshness 2 giây. Khi quay lại cách ghi cũ, drain/replay buffer và đối soát ID/tổng dữ liệu; rollback setting không tự cứu dữ liệu đã mất hoặc ghi trùng.

    **Đổi điều kiện.** Khi traffic thấp, ngưỡng chỉ theo số dòng sẽ làm chờ lâu: cần giới hạn tuổi batch. Khi dữ liệu chạm nhiều partition, cùng batch lớn vẫn có thể sinh nhiều part. Khi tốc độ sinh đã thấp mà merge vẫn lỗi, chuyển sang nguyên nhân lỗi/tài nguyên thay vì tiếp tục gom lớn.

## 2. Tình huống B: chọn layout cho hai nhóm truy vấn

### Dữ kiện được cung cấp

90% request dashboard xem một tenant trong một ngày. 10% request điều tra xem tất cả tenant trong khoảng thời gian ngắn. Tenant có độ lớn lệch nhau; không có số đo latency/read bytes. Dữ liệu chỉ append trong phạm vi bài; retention theo tháng. Cần giữ nguyên kết quả, đáp ứng ngân sách đọc/ghi/lưu trữ do người triển khai xác định.

Hai ứng viên là `(tenant_id, event_time, event_id)` và `(event_time, tenant_id, event_id)`. Không mặc định 90% số request cũng là 90% chi phí hoặc ưu tiên nghiệp vụ.

### Bài toán bạn phải giải

1. Vẽ thứ tự vài dòng để dự đoán mỗi layout có thể bỏ vùng nào cho hai loại filter.
2. So một layout dùng chung với việc duy trì thêm một biểu diễn đọc; chi phí chuyển tới ingestion/storage/migration ở đâu?
3. Xác định cách chọn mẫu khi có tenant rất lớn; một truy vấn trung bình có che p99 không?
4. Nêu dữ kiện nào khiến bạn đổi lựa chọn dù tỷ lệ request vẫn 90/10.

??? note "Đối chiếu: tối ưu theo công việc và ràng buộc"

    Sparse primary index chọn vùng ứng viên trên dữ liệu đã sort, không định vị duy nhất một row. Layout tenant có cơ hội gom dữ liệu một tenant; layout time có cơ hội gom cửa sổ thời gian xuyên tenant. Đây là dự đoán dựa trên [primary index](https://clickhouse.com/docs/concepts/core-concepts/primary-indexes), không bảo đảm layout nào thắng trên mọi phân bố. Cột không đứng đầu vẫn có thể hỗ trợ pruning tùy điều kiện/dữ liệu.

    Dùng [lab hai layout](clickhouse_internals_lab.md) làm điểm khởi đầu, rồi bổ sung filter thời gian và phân bố lệch. So EXPLAIN, rows/bytes đọc, latency dưới concurrency đại diện, ingest latency, storage và công việc merge; kiểm tra kết quả bằng nhau. Chạy cả tenant nhỏ/lớn và các cửa sổ hẹp/rộng với cùng chính sách cache. Không kết luận từ một query sau cache warm-up.

    | Phương án | Lợi ích có điều kiện | Đánh đổi |
    |---|---|---|
    | Một layout tenant | Hợp nếu phần công việc quan trọng tận dụng tenant prefix | Truy vấn xuyên tenant có thể đọc nhiều; tenant lớn có đặc tính khác tenant trung bình |
    | Một layout time | Hợp nếu điều tra theo thời gian là ràng buộc chi phối | Dashboard theo tenant có thể xét nhiều ứng viên hơn |
    | Thêm biểu diễn đọc riêng | Có thể phục vụ hai access pattern | Thêm ghi/storage/backfill và vận hành; phải kiểm tra cơ chế đồng bộ, độ tươi và planner/routing thực tế |

    Chưa đủ dữ kiện để chốt một layout. Có thể ưu tiên **thử** tenant-first nếu nhóm dashboard là mục tiêu chính, đồng thời dùng nhóm điều tra làm tiêu chí bảo vệ. Đây là quyết định về thứ tự thí nghiệm, chưa phải quyết định migration production.

    Một mô hình sơ bộ là tổng công việc `Σ(tần suất nhóm × bytes đọc trung bình nhóm)`, kèm các ràng buộc p99, correctness và freshness riêng. Nó chưa bao gồm đầy đủ CPU/concurrency và không cho phép lấy trung bình tốt để bù cho nhóm điều tra vi phạm deadline bắt buộc.

    Trước migration, chạy biểu diễn mới song song trên mẫu và kiểm tra dữ liệu/freshness. Kế hoạch cutover phải xử lý dữ liệu đến trong lúc backfill và đường quay lại bảng cũ; việc tắt một route không tự sửa dữ liệu bị thiếu. Xem xét phương án thêm layout khi cả hai pattern đều quan trọng và một layout không đạt các giới hạn đã đo; không mặc định thêm projection/MV sẽ miễn phí hoặc chắc được chọn trên mọi release.

### Biến thể không có lời giải mẫu

Giữ tỷ lệ 90/10 nhưng 10% query điều tra tiêu thụ phần lớn byte đọc và có deadline xử lý sự cố. Viết lại ưu tiên, mẫu benchmark và lựa chọn tạm thời. Nêu bằng chứng nào đủ để bảo vệ phương án chỉ dùng một layout; nếu chưa đủ, phải giữ quyết định mở.

## 3. Tình huống C: số liệu cần “trạng thái mới nhất”

### Dữ kiện được cung cấp

Hệ thống cần tổng amount của **trạng thái mới nhất của mỗi id**, không phải tổng mọi lần thay đổi. Nguồn ghi vào `ReplacingMergeTree(version)` với sorting key `id`. Một incremental MV cộng amount của block mới sang target; mọi version minh họa cùng partition, version không trùng và chưa xét delete.

```text
(id=7, version=1, amount=100)
(id=7, version=2, amount=120)
(id=8, version=1, amount=80)
```

### Bài toán bạn phải giải

1. Tính đáp án nghiệp vụ, tổng các version và tổng MV có thể nhận. Chỉ ra thời điểm phát sinh sai lệch.
2. Background replacement ở source có sửa target không? Tắt FINAL có sửa được tổng không?
3. So đọc trạng thái mới nhất lúc query, dùng luồng delta có hợp đồng đúng, hoặc xây lại snapshot tổng hợp từ nguồn nhất quán.
4. Đổi điều kiện thành version đến không đúng thứ tự, retry, delete hoặc version bằng nhau: phương án nào cần bổ sung hợp đồng?

??? note "Đối chiếu: đặt semantics trước tối ưu"

    Đáp án nghiệp vụ là `120 + 80 = 200`. Tổng các payload là `100 + 120 + 80 = 300`. Incremental MV xử lý dữ liệu mới insert, không tự chạy lại toàn bộ source sau mỗi merge; replacement ở source không phát sinh thao tác trừ 100 khỏi target. Nguồn: [incremental MV](https://clickhouse.com/docs/concepts/features/materialized-views/incremental-materialized-view), [ReplacingMergeTree](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/replacingmergetree). Đây là lỗi giữa hợp đồng state và event, không chỉ là vấn đề chờ merge lâu.

    | Phương án | Vì sao có thể đúng | Rủi ro và công việc chuyển đi |
    |---|---|---|
    | Tính tổng từ latest state lúc query | Chọn đúng một version mỗi id trước khi cộng | Thêm chi phí đọc/hợp nhất; phải quy định partition, filter, ties, delete và snapshot/độ tươi |
    | Phát delta đã xác định đúng | Chỉ cộng thay đổi, ví dụ 100 rồi +20 rồi +80 | Cần biết state trước, xử lý ordering/retry/idempotency và đổi nhóm; event trùng hoặc thiếu delta làm lệch tổng |
    | Xây snapshot tổng hợp từ nguồn đã xác định latest | Đưa phần chọn state/tổng hợp sang chu kỳ xây snapshot | Thêm độ trễ, lịch rebuild và chi phí; cần nhất quán cutover, dữ liệu đến muộn và phát hiện snapshot lỗi |

    Nếu yêu cầu hiện tại là đúng theo latest và workload đọc còn chịu được, bắt đầu bằng đường query có semantics đúng để làm **đối chứng**, đo chi phí rồi mới chọn tối ưu. Không mặc định chạy FINAL trên target sẽ sửa được: target cộng các version đã mất thông tin để nhận biết đóng góp cũ thuộc version nào. Không dùng `sum(argMax(...))` một cách máy móc; phải xác định nhóm latest theo id trước khi tổng hợp và giữ các field cùng một version khi cần.

    Nếu chọn delta, phải mô tả đầu vào là state hay change event, định danh sự kiện, phạm vi ordering và xử lý replay. Nếu chọn snapshot, phải nêu thời điểm dữ liệu và hợp đồng freshness. Nếu dữ liệu đã cộng sai, dừng việc tạo thêm sai lệch khi cần rồi lập kế hoạch đối soát/rebuild từ nguồn có thẩm quyền; rollback cấu hình MV không tự trừ phần đã ghi sai.

    Phép thử tối thiểu: version đến xuôi/ngược, replay cùng event, sửa amount và đổi nhóm nếu có, delete nếu hỗ trợ, kiểm tra cả trước/sau merge. Kết quả phải khớp mô hình latest theo hợp đồng. Khi version bằng nhau mà payload khác, yêu cầu chưa đầy đủ; cần tie-break/nguồn version đáng tin trước khi tuyên bố giải pháp đúng.

### Thử cơ chế với SQL nhỏ

[Script MV và versions](labs/02_mv_versions.sql) tạo database riêng `knowledge_clickhouse_decision_lab` trong container lab. Đã chạy trên 25.8.1.5101: tổng 300 và latest 200; sau merge source còn200 nhưng target vẫn300. [Output S02](clickhouse_internals_lab.md#quan-sat-that-ngay-2026-12-10) kiểm chứng phản ví dụ này; các số capacity/tải minh họa ở case khác vẫn không là benchmark.

```powershell
./.venv/Scripts/python.exe docs/clickhouse/labs/run_lab.py --run --only 02_mv_versions.sql --output artifacts/runs/t01-decision-new
```

Dùng container, version/digest và cách lưu output theo [lab cơ sở](clickhouse_internals_lab.md). Database phải chưa tồn tại; script không xóa ngầm. Nó dùng `OPTIMIZE ... FINAL` trên ba dòng để tạo trạng thái quan sát sau merge, không phải khuyến nghị chạy định kỳ trong production. Nếu lỗi sau `STOP MERGES`, bật lại bằng `SYSTEM START MERGES knowledge_clickhouse_decision_lab.states`. Khi chạy lại/thu dọn, chỉ xóa database lab này trong container lab sau khi đã lưu bằng chứng.

Xem cleanup theo project và named volumes tại [lab](clickhouse_internals_lab.md); không có reset ngầm.

### Biến thể không có lời giải mẫu

Một id đổi từ nhóm A sang B, và nguồn có thể gửi lại event cũ sau event mới. Thiết kế cả đối chứng đúng dữ liệu lẫn đường tối ưu. Nêu cách xử lý đóng góp cũ của nhóm A, ordering/replay và tiêu chí phát hiện sai lệch; không chỉ thêm một setting dedup.

## 4. Cách đánh giá bản phân tích của mình

Với mỗi bài toán, tự kiểm tra:

- Tôi có tách quan sát, giả định và yêu cầu bắt buộc không?
- Tôi có lần được cơ chế gây hành vi thay vì chỉ gọi tên triệu chứng không?
- Tôi có so một phương án thay thế và chỉ ra công việc/rủi ro chuyển đi đâu không?
- Tôi có dự đoán trước thử và bằng chứng phân biệt các nguyên nhân không?
- Tôi có tiêu chí đạt/dừng, đối soát/khôi phục và điều kiện đổi quyết định không?
- Khi một ràng buộc đổi, tôi có tự phân tích lại mà không chép đáp án không?

Thử giải thích quyết định cho người chưa biết ClickHouse: từ nào không giải thích được thì quay lại bài cơ chế; bước suy luận nào chưa có bằng chứng thì giữ là giả thuyết. Lưu bản đầu, chỗ vướng và bản đã sửa theo [khung chung](../learning_framework.md).
