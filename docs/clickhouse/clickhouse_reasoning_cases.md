---
title: "ClickHouse — phân tích hành vi và lựa chọn giải pháp"
topic: clickhouse
level: advanced
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "Bài tập MergeTree self-managed; số liệu workload là giả định; riêng S01/S02 có output 25.8.1.5101; settings cần đối chiếu deployment"
source_count: 3
---

# ClickHouse — phân tích hành vi và lựa chọn giải pháp

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [storage](clickhouse_storage_internals.md), [write path](clickhouse_write_consistency.md), [query execution](clickhouse_query_execution.md), [engines](clickhouse_engines.md).

**Bài này dành cho ai:** người đã học các bài cơ chế và muốn luyện kỹ năng quan trọng nhất: **từ một tình huống chưa có lời giải, đi tới một quyết định kỹ thuật có thể bảo vệ được.**

**Học xong bạn làm được:**

1. Tách rõ điều đã biết, điều giả định và điều còn thiếu trong một tình huống.
2. Đặt ít nhất hai giả thuyết cho cùng một triệu chứng, và chọn phép đo phân biệt chúng.
3. So ít nhất hai phương án theo chi phí chuyển đi đâu, chọn **có điều kiện**, và nêu điều gì sẽ khiến bạn đổi ý.

Bài là phần vận dụng của [khung học](../learning_framework.md). Số liệu workload là **giả định** để tính bằng tay, không phải log hay benchmark. Riêng S01 và S02 có output thật trên 25.8.1.5101.

## Cách làm mỗi tình huống

```text
1. Yêu cầu và điều KHÔNG được vi phạm (correctness, freshness, latency, chi phí)
2. Biết / giả định / chưa biết
3. Chuỗi cơ chế: thành phần nào làm gì, tài nguyên hay trạng thái nào tăng
4. Hai giả thuyết + phép đo phân biệt
5. Hai phương án + chi phí chuyển đi + rủi ro
6. Dự đoán TRƯỚC khi thử; kết quả nào sẽ bác bỏ
7. Thử ở phạm vi nhỏ; tiêu chí đạt / dừng; cách đối soát và quay lại
8. Điều kiện khiến đổi quyết định
```

**Viết bản phân tích của bạn trước, rồi mới mở đối chiếu.** Phương án khác với đối chiếu vẫn đúng nếu bảo vệ được yêu cầu bằng bằng chứng.

## 1. Tình huống A: throughput không đổi nhưng hệ thống ngày càng khó vận hành

### Dữ kiện

- Dịch vụ ghi sự kiện vào `MergeTree`: **200 request/giây, mỗi request 100 dòng**.
- Dữ liệu phải thấy được trong **2 giây**. Không được mất dữ liệu đã nhận OK.
- Số part active **tăng liên tục**, dù số dòng mỗi giây ổn định.
- Chưa biết nút cổ chai. Chưa biết partition có liên quan không.

**Mô hình đơn giản để tính tay:** mỗi request tạo đúng một part; merge làm **giảm ròng** 7.000 part active mỗi phút. "Giảm ròng" nghĩa là merge k part thành 1 thì giảm k−1.

### Nhiệm vụ

1. Tính xu hướng part active mỗi phút. Vì sao throughput ổn định mà vẫn tích tụ công việc?
2. Đặt ít nhất hai giả thuyết ngoài mô hình đơn giản, và chọn bằng chứng phân biệt.
3. So gom batch ở client, async insert, và tăng tài nguyên merge. Khi nào mỗi cách **không** hợp?
4. Chọn một thử nghiệm nhỏ. Dự đoán tác động lên số part, freshness, latency của OK, RAM và tính đúng.
5. Nếu traffic giảm mạnh, quyết định có đổi không?

??? note "Đối chiếu tình huống A"

    **1. Tính tay.** Part mới = 200 × 60 = **12.000/phút**. Merge giảm ròng 7.000/phút. Part active tăng khoảng **5.000/phút**. Throughput dòng ổn định không làm hiệu số này về 0. Nếu mọi part dồn vào **một** partition, chỉ sau khoảng **12 giây** là chạm 1.000 part, và INSERT bắt đầu bị làm chậm (`parts_to_delay_insert`). Sau khoảng 36 giây thì chạm 3.000, và INSERT bị từ chối ([storage mục 5.3](clickhouse_storage_internals.md#53-vi-sao-nhieu-insert-nho-la-co-hai)). Dữ kiện lại nói part "tăng liên tục" mà chưa thấy lỗi. Hai điều này mâu thuẫn, nên gợi ý rằng dữ liệu đang rải trên nhiều partition, hoặc mô hình "một request một part" không đúng. Đó chính là lý do phải đo trước khi chọn giải pháp. Nhưng rải nhiều partition **chỉ trì hoãn** sự cố: còn giới hạn tổng `max_parts_in_total` = 100.000 part active **toàn bảng** ([MergeTreeSettings.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Storages/MergeTree/MergeTreeSettings.cpp)). Với +5.000 part/phút, khoảng **20 phút** là chạm, và INSERT bị từ chối dù partition nào cũng dưới 1.000. Mô hình này cục bộ: khi INSERT bị làm chậm, tốc độ tạo part cũng đổi theo.

    **2. Giả thuyết và bằng chứng.**

    | Giả thuyết | Bằng chứng ủng hộ | Bằng chứng bác bỏ |
    |---|---|---|
    | Ghi vụn: mỗi request một part nhỏ | `system.part_log`: nhiều `NewPart` khoảng 100 dòng | Part mới đã lớn |
    | Partition fan-out: mỗi request chạm nhiều partition | `system.parts` group theo `partition_id`: nhiều partition đang nhận ghi | Chỉ một partition nhận ghi |
    | Merge thiếu tài nguyên: I/O bão hòa | `system.merges` chạy chậm; I/O đĩa ở mức trần; query nặng cạnh tranh | Đĩa rảnh mà merge vẫn ít |
    | Merge lỗi | `system.part_log` có `MergeParts` kèm lỗi; log lỗi | Không có lỗi |

    `system.parts` chỉ là ảnh chụp: nhìn số part tăng thì không biết do tạo nhiều hay merge ít. `system.part_log` mới cho thấy cả hai dòng chảy.

    **3. So phương án.**

    | Phương án | Có ích khi | Không hợp khi |
    |---|---|---|
    | Gom batch ở client | Client sửa được; có chỗ giữ buffer an toàn | Client là nhiều thiết bị nhỏ; không giữ được buffer khi crash |
    | Async insert (`wait=1`) | Không sửa được client | Nhiều node nhận ghi (mỗi node một buffer); cần dedup khi retry (mặc định tắt) |
    | Tăng tài nguyên merge | Merge thật sự thiếu CPU hay I/O | Nguyên nhân là ghi vụn: merge nhanh hơn vẫn đuổi theo tốc độ tạo part |

    **4. Thử nghiệm.** Nếu bằng chứng xác nhận ghi vụn và client sửa được: gom batch với ngưỡng **2.000 dòng hoặc 0,5 giây**. Ở 20.000 dòng/s, đủ 2.000 dòng mất 0,1 s, nên khoảng **600 part/phút** thay vì 12.000. Dự đoán: part mới giảm khoảng 20 lần; độ trễ thêm khoảng 0,1 s (còn trong 2 giây); RAM buffer khoảng 2.000 dòng; tổng dòng và tổng tiền giữ nguyên. Bác bỏ: nếu part mới **không** giảm tương ứng thì có partition fan-out hoặc batch không được gom như tưởng.

    Phạm vi thử: một luồng ghi, so với luồng chưa đổi. Dừng khi freshness vượt 2 giây hoặc đối soát lệch. Quay lại: chuyển về ghi cũ, rồi đối soát theo ID cho khoảng thời gian thử.

    "Không mất dữ liệu đã OK" còn đòi xét mô hình lỗi: mặc định không fsync ([write path mục 3.3](clickhouse_write_consistency.md#33-ok-chua-co-nghia-la-ben-khi-mat-ien)), buffer client mất khi crash. Cần nguồn replay được, hoặc `insert_quorum`. Nhưng `insert_quorum` chỉ có ở bảng replicated, nên phương án đó đòi chuyển sang `ReplicatedMergeTree` với ít nhất hai replica.

    **5. Traffic giảm.** Ngưỡng 2.000 dòng sẽ chờ lâu khi tải thấp, nên ngưỡng **tuổi** 0,5 s mới giữ freshness. Quyết định không đổi về hướng, chỉ cần chắc chắn có ngưỡng tuổi.

## 2. Tình huống B: chọn layout cho hai nhóm truy vấn

### Dữ kiện

- **90%** request dashboard: một tenant, một ngày.
- **10%** request điều tra: mọi tenant, một khoảng thời gian ngắn.
- Tenant lệch nhau về kích thước. Chưa có số đo latency hay byte đọc.
- Chỉ append; retention theo tháng.
- Ứng viên: `(tenant_id, event_time, event_id)` hoặc `(event_time, tenant_id, event_id)`.

90% request không có nghĩa là 90% chi phí, hay 90% tầm quan trọng.

### Nhiệm vụ

1. Vẽ vài dòng để dự đoán mỗi layout bỏ được vùng nào cho từng loại filter.
2. So một layout dùng chung với thêm một biểu diễn đọc (projection hay bảng phụ). Chi phí chuyển sang đâu?
3. Chọn mẫu đo thế nào khi có tenant rất lớn? Trung bình có che mất p99 không?
4. Dữ kiện nào khiến bạn đổi lựa chọn dù tỉ lệ vẫn 90/10?

??? note "Đối chiếu tình huống B"

    **1. Cơ chế.** Tenant đứng đầu: dữ liệu một tenant nằm liền nhau, nên dashboard đọc rất ít granule (tìm nhị phân). Query điều tra theo thời gian dùng generic exclusion search: với số tenant vừa phải, nó vẫn loại được một phần, vì trong đoạn của mỗi tenant thì thời gian vẫn tăng dần ([storage mục 4](clickhouse_storage_internals.md#4-sorting-key-va-primary-key)). Time đứng đầu thì ngược lại. [Lab S01](clickhouse_internals_lab.md#quan-sat-that-ngay-2026-12-10): lọc một tenant chọn 17/256 granule với tenant đứng đầu, 256/256 với time đứng đầu.

    **2. So phương án.**

    | Phương án | Hợp khi | Trả giá |
    |---|---|---|
    | Chỉ tenant-first | Dashboard là mục tiêu chính và query điều tra chấp nhận được | Điều tra đọc nhiều hơn; tenant lớn có thể chậm |
    | Chỉ time-first | Điều tra có deadline nghiêm ngặt | Dashboard (90%) chậm đi |
    | Tenant-first + projection theo time | Cả hai cùng quan trọng | Gấp khoảng 2 lần ghi và lưu; vướng lightweight DELETE ([performance mục 5](clickhouse_performance.md#5-projections-alternative-sort-orders)); phải kiểm tra planner có chọn projection không |

    **3. Đo đạc.** Mẫu phải gồm tenant nhỏ, trung bình **và** lớn nhất; cửa sổ thời gian hẹp và rộng; cache nóng và lạnh. Báo cáo p50 **và** p99 theo từng nhóm. Mô hình tổng chi phí `Σ(tần suất × byte đọc)` giúp so, nhưng không được lấy trung bình tốt của dashboard để bù cho việc điều tra vi phạm deadline.

    **Quyết định tạm thời:** thử tenant-first trước, vì nhóm chính được lợi rõ, với điều kiện đo nhóm điều tra theo deadline của nó. Đây là quyết định về **thứ tự thí nghiệm**, chưa phải quyết định migration.

    **4. Đổi quyết định khi:** query điều tra có deadline xử lý sự cố mà tenant-first không đạt; một tenant chiếm phần lớn dữ liệu (tenant-first không giúp tenant đó); hoặc bảng cần lightweight DELETE thường xuyên (projection gặp khó, nên cân nhắc bảng phụ thay vì projection).

### Biến thể không có lời giải mẫu

Giữ tỉ lệ 90/10, nhưng 10% query điều tra chiếm **phần lớn byte đọc** và có deadline xử lý sự cố. Viết lại ưu tiên, mẫu benchmark và lựa chọn tạm thời. Bằng chứng nào đủ để bảo vệ phương án chỉ một layout? Nếu chưa đủ, giữ quyết định mở.

## 3. Tình huống C: số liệu cần "trạng thái mới nhất"

### Dữ kiện

Hệ thống cần tổng `amount` của **trạng thái mới nhất của mỗi id**, không phải tổng mọi lần thay đổi. Nguồn ghi vào `ReplacingMergeTree(version)`, `ORDER BY id`. Một incremental MV cộng `amount` của mỗi block mới sang bảng đích. Mọi version cùng partition, version không trùng, chưa xét delete.

```text
(id=7, version=1, amount=100)
(id=7, version=2, amount=120)
(id=8, version=1, amount=80)
```

### Nhiệm vụ

1. Tính đáp án nghiệp vụ, tổng mọi version, và tổng mà MV nhận được. Sai lệch phát sinh lúc nào?
2. Merge nền ở nguồn có sửa bảng đích không? Đọc bảng đích bằng `FINAL` có sửa được không?
3. So ba hướng: đọc latest lúc query, luồng delta, dựng lại snapshot tổng hợp.
4. Version đến sai thứ tự, retry, delete, hay version bằng nhau: phương án nào cần bổ sung hợp đồng?

??? note "Đối chiếu tình huống C"

    **1.** Đáp án nghiệp vụ: `120 + 80 = 200`. Tổng mọi version: `100 + 120 + 80 = 300`. MV nhận đúng **300**, vì nó chạy trên từng block insert. Sai lệch phát sinh **ngay lúc insert v2**, không phải do merge chậm.

    **2. Không, cả hai.** Merge ở nguồn không gửi gì sang bảng đích. Bảng đích chỉ có các con số 100, 120 và 80 đã cộng; nó không còn biết con số nào thuộc version nào, nên `FINAL` ở bảng đích không có thông tin để sửa. [Lab S02](clickhouse_internals_lab.md#quan-sat-that-ngay-2026-12-10) trên 25.8.1.5101: trước merge, nguồn 300 và latest 200; sau merge, nguồn 200 nhưng bảng đích vẫn 300. Nguồn: [incremental MV](https://clickhouse.com/docs/concepts/features/materialized-views/incremental-materialized-view), [ReplacingMergeTree](https://clickhouse.com/docs/reference/engines/table-engines/mergetree-family/replacingmergetree).

    **3. So phương án.**

    | Phương án | Vì sao đúng | Chi phí và rủi ro |
    |---|---|---|
    | Đọc latest lúc query: `SELECT sum(amount) FROM src FINAL` | Chọn đúng một version mỗi id trước khi cộng | Tốn công đọc và hòa giải mỗi lần query |
    | Delta: +100, rồi +20 (từ 100 lên 120), rồi +80 | Chỉ cộng thay đổi | Pipeline phải biết giá trị cũ; replay hay thiếu delta làm lệch tổng; đổi nhóm cần hai delta |
    | Snapshot định kỳ (refreshable MV từ `FINAL`) | Tính lại toàn bộ mỗi chu kỳ | Trễ bằng chu kỳ; tốn công tính lại; cần xử lý dữ liệu đến muộn |

    **Bắt đầu bằng phương án đọc lúc query**, dùng làm **đối chứng đúng**. Đo chi phí của nó, rồi mới chọn tối ưu (delta hay snapshot) và so kết quả với đối chứng. Nếu bảng đích đã cộng sai: dừng MV sai, dựng lại từ nguồn có thẩm quyền, đối soát. Xóa hay sửa MV **không** tự trừ phần đã cộng sai.

    **4.** Sai thứ tự và retry: phương án đọc lúc query và snapshot vẫn đúng (version quyết định); delta thì cần chống trùng và biết thứ tự. Delete: cần `is_deleted` và lọc sau khi chọn latest. Version bằng nhau mà payload khác: **yêu cầu chưa đầy đủ**, vì không phương án nào đúng nếu nguồn không cho biết bản nào mới hơn. Phải sửa nguồn version trước ([engines mục 3.1](clickhouse_engines.md#31-quy-tac-chinh-xac)).

    **Phép thử tối thiểu:** version đến xuôi và ngược; replay cùng event; sửa amount; đổi nhóm; delete; kiểm tra cả trước và sau merge. Mọi trường hợp phải khớp đối chứng.

### Tự chạy phản ví dụ

[Script MV và versions](labs/02_mv_versions.sql) tạo database riêng `knowledge_clickhouse_decision_lab` trong container lab:

```powershell
./.venv/Scripts/python.exe docs/clickhouse/labs/run_lab.py --run --only 02_mv_versions.sql --output artifacts/runs/t01-decision-new
```

Database phải chưa tồn tại; script không tự xóa. Script dùng `OPTIMIZE ... FINAL` trên ba dòng để tạo trạng thái sau merge. Đây là thao tác để học, không phải khuyến nghị cho production. Nếu script lỗi sau `STOP MERGES`, bật lại bằng `SYSTEM START MERGES knowledge_clickhouse_decision_lab.states`. Môi trường, cách lưu output và thu dọn nằm ở [lab](clickhouse_internals_lab.md).

### Biến thể không có lời giải mẫu

Một id đổi từ nhóm A sang nhóm B, và nguồn có thể gửi lại event cũ **sau** event mới. Thiết kế cả đối chứng đúng lẫn đường tối ưu. Nêu cách rút đóng góp cũ khỏi nhóm A, cách xử lý thứ tự và replay, và tiêu chí phát hiện sai lệch. Thêm một setting dedup không phải là lời giải.

## 4. Tình huống D: có nên dùng ClickHouse không?

### Dữ kiện

Một công ty SaaS (2.000 khách) đang chạy báo cáo trên **PostgreSQL**:

- Bảng `events` 800 triệu dòng, tăng 3 triệu dòng mỗi ngày. Báo cáo theo tháng mất 40–90 giây.
- Bảng `orders` 20 triệu dòng, trạng thái đổi thường xuyên; app vừa ghi vừa đọc từng đơn.
- Đội có 3 kỹ sư backend, chưa ai vận hành ClickHouse.
- Yêu cầu mới: dashboard theo khách, dưới 2 giây; dữ liệu trễ tối đa 1 phút.
- Đề xuất của một thành viên: "Chuyển toàn bộ sang ClickHouse."

### Nhiệm vụ

1. Bảng nào hợp với ClickHouse, bảng nào không? Lý do theo cơ chế.
2. Đặt ít nhất hai phương án, kể cả phương án không dùng ClickHouse.
3. Chi phí vận hành của mỗi phương án là gì, với một đội 3 người?
4. Thử nghiệm nào giúp quyết định trong 2 tuần?
5. Điều kiện nào khiến bạn chọn khác?

??? note "Đối chiếu tình huống D"

    **1. Phân loại.** `events`: append, đọc tổng hợp nhiều dòng ít cột, đúng loại workload ClickHouse mạnh ([fundamentals mục 3](clickhouse_fundamentals.md#3-khi-nao-nen-va-khong-nen-chon-clickhouse)). `orders`: sửa từng dòng liên tục, app đọc từng đơn theo id, cần transaction, nên **giữ ở PostgreSQL**. Chuyển toàn bộ là sai, vì `orders` thuộc loại workload ClickHouse yếu (UPDATE là việc nền; lookup một dòng không rẻ).

    **2. Phương án.**

    | Phương án | Được | Mất |
    |---|---|---|
    | P1. Tối ưu PostgreSQL: partition theo tháng, bảng tổng hợp tính sẵn (materialized view), index | Không thêm hệ thống; đội đã quen | Bảng tổng hợp phải tự làm mới; truy vấn ad-hoc mới vẫn chậm; khó đạt dưới 2 giây khi dữ liệu tiếp tục tăng |
    | P2. Extension columnar hoặc time-series cho PostgreSQL | Vẫn là PostgreSQL | Phụ thuộc extension; giới hạn khác nhau; cần đánh giá riêng |
    | P3. ClickHouse cho `events` (và bản sao `orders` qua CDC để JOIN), PostgreSQL giữ nguồn sự thật | Dashboard nhanh; tăng trưởng tốt | Thêm một hệ thống; pipeline CDC; đội phải học (merge, ACK, dedup, Keeper nếu replicated) |
    | P4. ClickHouse Cloud | Bớt gánh nặng vận hành (Keeper, backup, nâng cấp) | Chi phí dịch vụ; phụ thuộc nhà cung cấp |

    **3. Vận hành cho đội 3 người.** Self-managed ClickHouse có replica cần Keeper (3 node), backup, giám sát too many parts và replica lag, nâng cấp: đó là gánh nặng thật. Một node đơn thì đơn giản hơn, nhưng không có HA, và mặc định không fsync ([write path mục 3.3](clickhouse_write_consistency.md#33-ok-chua-co-nghia-la-ben-khi-mat-ien)). Nếu báo cáo chấp nhận dựng lại từ PostgreSQL khi mất node, thì một node cộng backup là điểm khởi đầu hợp lý.

    **4. Thử trong 2 tuần.** Nạp `events` của 3 tháng vào một node ClickHouse bằng batch (không cần CDC ở bước này). Chạy **đúng** 10 query báo cáo chậm nhất, so latency và **kết quả** với PostgreSQL. Song song, thử P1 trên PostgreSQL với cùng 10 query. Tiêu chí: p95 dưới 2 giây với cả tenant lớn nhất; kết quả khớp. Ghi lại công sức bỏ ra cho mỗi phương án.

    **5. Đổi quyết định khi:** P1 đạt dưới 2 giây với dữ liệu tăng trưởng dự kiến trong 2 năm (khi đó đừng thêm hệ thống); yêu cầu độ trễ dữ liệu xuống dưới vài giây (pipeline CDC phức tạp hơn); hoặc dữ liệu đa số là update chứ không phải append.

## 5. Cách đánh giá bản phân tích của mình

| Tiêu chí | Chưa đạt | Đạt |
|---|---|---|
| Tách dữ kiện | Trộn giả định với quan sát | Ghi rõ biết / giả định / chưa biết |
| Cơ chế | Gọi tên triệu chứng ("nhiều part") | Lần được chuỗi: request → part → merge → ngưỡng |
| Giả thuyết | Một nguyên nhân | Hai nguyên nhân, cộng phép đo phân biệt |
| Phương án | Một phương án | Hai phương án, cộng chi phí chuyển đi và rủi ro |
| Dự đoán | Thử rồi mới giải thích | Dự đoán trước, nêu kết quả nào bác bỏ |
| An toàn | Không có điểm dừng | Tiêu chí dừng, đối soát và đường quay lại |
| Linh hoạt | Đổi ràng buộc thì chép lại đáp án | Phân tích lại từ chuỗi cơ chế |

Thử giải thích quyết định cho người chưa biết ClickHouse. Từ nào bạn không giải thích được thì quay lại bài cơ chế. Bước suy luận nào chưa có bằng chứng thì giữ ở dạng giả thuyết. Lưu bản đầu, chỗ vướng và bản đã sửa theo [khung chung](../learning_framework.md).
