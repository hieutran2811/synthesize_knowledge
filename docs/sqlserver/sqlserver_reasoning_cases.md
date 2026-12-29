---
title: "SQL Server — tình huống suy luận và ra quyết định"
topic: sqlserver
level: advanced
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "SQL Server 2022 (16.x) self-managed; số liệu trong tình huống là giả định để luyện suy luận, các cơ chế dẫn chiếu bài đã có số đo lab"
source_count: 2
---

# SQL Server: tình huống suy luận và ra quyết định

> Thuật ngữ: [Glossary](glossary.md) · Đọc sau khi xong mốc 8 của [roadmap](roadmap.md#2-uong-hoc).

**Bài này dành cho ai:** người đã đọc các bài nền, muốn luyện bước khó nhất: từ một triệu chứng, dựng nhiều giả thuyết cạnh tranh, chọn phép thử để bác bỏ, rồi ra quyết định có điều kiện.

**Cách dùng:** với mỗi tình huống, **tự viết** ra giấy trước khi mở đáp án: (1) ít nhất ba giả thuyết; (2) với mỗi giả thuyết, một phép đo cho kết quả khác nhau giữa các giả thuyết; (3) quyết định, rủi ro, tiêu chí dừng; (4) điều kiện nào sẽ khiến bạn đổi quyết định. Rồi so với đáp án và ghi lại chỗ lệch.

Bài chịu trách nhiệm phần "vận dụng" của I06, I08, I11, I13, I15 trong [ma trận roadmap](roadmap.md#3-ma-tran-i01i16). Số liệu trong đề là giả định; cơ chế trỏ về các mục đã có lab.

## Tình huống A: UPDATE chậm sau deploy

**Bối cảnh.** API cập nhật trạng thái đơn hàng chạy ổn định 20 ms (p95) suốt tháng. Sau bản deploy chiều thứ Năm, p95 thành 2 giây, chỉ ở giờ cao điểm. Câu lệnh chính:

```sql
UPDATE Sales.Orders SET Status = @status, UpdatedAt = SYSUTCDATETIME() WHERE OrderCode = @code;
```

Bản deploy thay đổi: chuyển từ JdbcTemplate sang Spring Data JPA; thêm một job đối soát chạy mỗi phút; nâng driver JDBC. Cột `OrderCode` là `VARCHAR(20)` có index; database dùng `SQL_Latin1_General_CP1_CI_AS`.

**Việc của bạn:** liệt kê giả thuyết, phép phân biệt, quyết định.

??? note "Đáp án A: giả thuyết và phép phân biệt"

    | Giả thuyết | Dự đoán nếu đúng | Phép phân biệt |
    |---|---|---|
    | H1. Chuyển kiểu ngầm: JPA gửi `@code` dạng `NVARCHAR`, với SQL collation mất seek ([Indexing §7.4](fundamentals/indexing.md#74-warning-trong-plan-va-cach-xu-ly)) | Mỗi `UPDATE` quét index (lab L6: 3 → 1.387 page), CPU tăng, lock giữ lâu hơn | Plan trong Query Store có `CONVERT_IMPLICIT`; `logical_reads` mỗi lần thực thi tăng vọt so với trước deploy |
    | H2. Blocking do job đối soát giữ lock lâu ([Transactions §5](fundamentals/transactions.md#5-blocking-tim-root-blocker-roi-moi-sua)) | Wait `LCK_M_U`/`LCK_M_X` cao; chậm theo nhịp mỗi phút | `sys.dm_exec_requests.blocking_session_id` trỏ về session của job; blocked process report |
    | H3. Lock escalation: job đối soát cập nhật nhiều dòng trong một câu ([Transactions §3.3](fundamentals/transactions.md#33-lock-escalation)) | Lock mức OBJECT; mọi `UPDATE` khác chờ | `sys.dm_tran_locks` thấy `OBJECT X`; `index_lock_promotion_count` tăng |
    | H4. Plan đổi / parameter sniffing ([Query optimization §3](performance/query_optimization.md#3-parameter-sniffing-van-e-so-mot)) | Query Store có plan mới với thời gian lệch | Hai plan cho cùng `query_id`, `ParameterCompiledValue` khác |
    | H5. Commit dày hơn: JPA flush từng dòng ([Architecture §7.1](fundamentals/architecture.md#71-write-ahead-logging)) | Wait `WRITELOG` cao | Số commit mỗi giây (counter Transactions/sec) tăng so với trước |

    Phép đo đầu tiên nên là **wait của chính request chậm** (`sys.query_store_wait_stats` theo `query_id`): `LCK_*` nghiêng về H2/H3; CPU nghiêng về H1/H4; `WRITELOG` về H5. Rồi mới mở plan.

??? note "Đáp án A: quyết định, rủi ro, điều kiện đổi"

    - **Nếu H1:** đặt `sendStringParametersAsUnicode=false` và đánh dấu `@Nationalized` cho mọi cột `NVARCHAR` ([JDBC §3](integration/jdbc_java.md#3-kieu-tham-so-co-index-ma-van-scan)). Chỉ thêm `@JdbcTypeCode(SqlTypes.VARCHAR)` hay `setObject(..., Types.VARCHAR)` **không** đủ: lab L17 cho thấy driver vẫn gửi `nvarchar`. Rủi ro: cột `NVARCHAR` nào bị sót sẽ mất ký tự tiếng Việt thành `?` mà không báo lỗi (lab L17); cần test ghi rồi đọc lại trước khi deploy. Tiêu chí đạt: plan seek, `logical_reads` về mức trước deploy, p95 ≤ 20 ms trong giờ cao điểm.
    - **Nếu H2/H3:** chia lô job đối soát dưới ngưỡng escalation, rút transaction ngắn; cân nhắc RCSI nếu job chỉ đọc. Rủi ro: RCSI đổi ngữ nghĩa đọc của cả database.
    - **Tiêu chí dừng điều tra:** một giả thuyết giải thích được **cả** việc chỉ chậm giờ cao điểm **và** thời điểm bắt đầu. H1 giải thích thời điểm (deploy) nhưng nếu không có blocking thì chậm phải xảy ra cả giờ thấp điểm; nếu chỉ giờ cao điểm thì H1 thường đi kèm H2 (scan giữ lock lâu hơn nên va nhau nhiều hơn khi tải cao).
    - **Điều kiện đổi quyết định:** nếu database dùng Windows collation (vẫn seek được) thì bỏ H1 sớm; nếu không có blocking và không có `WRITELOG`, chuyển trọng tâm sang plan (H4).

## Tình huống B: log đầy lúc 2 giờ sáng

**Bối cảnh.** Database `Ledger` 80 GB, recovery model FULL, log backup mỗi 15 phút vẫn chạy thành công. Lúc 02:10, ứng dụng báo lỗi 9002 (log đầy); file log 200 GB, ổ đầy. Database bật CDC cho 12 bảng; có AG với một secondary đồng bộ ở cùng site; job rebuild index chạy 01:00–03:00.

??? note "Đáp án B: giả thuyết và phép phân biệt"

    `log_reuse_wait_desc` ([Architecture §7.2](fundamentals/architecture.md#72-vlf-va-ly-do-log-khong-uoc-tai-dung)) là phép phân biệt chính, vì mỗi giả thuyết cho một giá trị khác nhau:

    | Giả thuyết | `log_reuse_wait_desc` dự đoán | Bằng chứng thêm |
    |---|---|---|
    | H1. CDC capture job (hoặc SQL Agent) dừng ([Data movement §4.2](integration/data_movement.md#42-co-che-va-van-hanh)) | `REPLICATION` | `sys.dm_cdc_log_scan_sessions` không có phiên mới; job capture không chạy |
    | H2. Secondary AG không nhận kịp hoặc bị suspend ([HA/DR §9](administration/ha_dr.md#9-va-loi-voi-ag-gan-nhu-khong-downtime)) | `AVAILABILITY_REPLICA` | `log_send_queue_size` lớn |
    | H3. Transaction dài: rebuild index, offline **hay online đều vậy** (cả thao tác là một transaction ghi log đầy đủ) | `ACTIVE_TRANSACTION` | `sys.dm_tran_database_transactions` có transaction mở từ 01:00, log đã dùng lớn |
    | H4. Log backup thất bại hoặc chậm hơn tốc độ sinh log | `LOG_BACKUP` | Lịch sử `msdb.dbo.backupset` |

    Đề nói log backup thành công, nên H4 kém khả năng nhưng chưa loại hẳn: rebuild sinh log nhanh hơn chu kỳ 15 phút có thể làm log phình **giữa** hai lần backup.

??? note "Đáp án B: quyết định, rủi ro, điều kiện đổi"

    - **Giảm thiệt hại trước:** thêm chỗ cho log (file log thứ hai trên ổ khác) để database nhận ghi lại; **không** shrink hay chuyển SIMPLE vội (chuyển SIMPLE làm đứt chuỗi log, mất khả năng khôi phục tới thời điểm, và với H1/H2 thì cũng không giải phóng được log).
    - **Theo giả thuyết:** H1 → khởi động lại capture/Agent, theo dõi log được tái dùng (lab L12: 93,9% → 5,1% sau khi capture chạy lại); H2 → xem mạng/đĩa secondary; H3 → chuyển sang rebuild `RESUMABLE` (không cần một transaction lớn nên log được truncate thường xuyên; resumable đi kèm `ONLINE = ON` nên chỉ có trên Enterprise/Developer, xem [Indexing §9.1](fundamentals/indexing.md#91-fragmentation-va-tai-sao-no-bi-noi-qua)), hoặc rebuild từng partition; cân nhắc ADR (log được truncate mạnh kể cả khi có transaction dài). **Không** đổi sang `ONLINE` với hy vọng chữa log: rebuild online cũng ghi log đầy đủ và giữ log tới khi xong; nó chỉ giảm thời gian khóa bảng. Nguồn: [Guidelines for online index operations](https://learn.microsoft.com/en-us/sql/relational-databases/indexes/guidelines-for-online-index-operations?view=sql-server-ver16), [ADR](https://learn.microsoft.com/en-us/sql/relational-databases/accelerated-database-recovery-concepts?view=sql-server-ver16).
    - **Rủi ro:** với H1, consumer của CDC có thể đã chậm; kiểm LSN của consumer so với `fn_cdc_get_min_lsn` để không mất thay đổi (lỗi 313).
    - **Điều kiện đổi:** nếu `log_reuse_wait_desc` đổi giá trị khi bạn xử lý (ví dụ từ `ACTIVE_TRANSACTION` sang `REPLICATION`), có **hai** nguyên nhân chồng nhau; xử lý tiếp nguyên nhân mới.
    - **Phòng ngừa:** cảnh báo khi `log_reuse_wait_desc` khác `NOTHING` quá 30 phút, khi job capture dừng, và khi tốc độ sinh log trong cửa sổ rebuild vượt dung lượng còn trống.

## Tình huống C: báo cáo ở hệ đích lệch số với SQL Server

**Bối cảnh.** Pipeline SQL Server → CDC → Debezium → Kafka → xử lý luồng → hệ phân tích. Sáng thứ Hai, tổng doanh thu tháng ở hệ phân tích thấp hơn SQL Server 0,3%. Thứ Sáu tuần trước Kafka sự cố 4 ngày; sau đó Debezium chạy lại và không báo lỗi. Mục tiêu độ trễ p95 từ commit tới truy vấn đúng là 10 giây.

??? note "Đáp án C: giả thuyết và phép phân biệt"

    | Giả thuyết | Dự đoán nếu đúng | Phép phân biệt |
    |---|---|---|
    | H1. Mất thay đổi vì retention của CDC (mặc định 3 ngày) ngắn hơn thời gian ngừng ([Data movement §4.2](integration/data_movement.md#42-co-che-va-van-hanh)) | Thiếu đúng các thay đổi trong khoảng đầu thời gian ngừng | So LSN offset của connector lúc ngừng với `sys.fn_cdc_get_min_lsn` hiện tại; log của connector khi khởi động lại; lệch tập trung theo ngày |
    | H2. Độ trễ bình thường (capture poll 5 giây cộng các chặng sau) | Lệch nhỏ, tự hết sau vài chục giây | Đối soát lại sau vài phút: lệch giảm về 0 |
    | H3. Trùng hoặc mất do xử lý ở đích không idempotent (at-least-once) | Lệch cả hai chiều (thừa và thiếu), rải rác | Đếm theo khóa: có khóa xuất hiện hai lần ở đích |
    | H4. Sửa hoặc xóa không được áp đúng (thiếu xử lý `__$operation` 1/3/4) | Lệch ở các đơn bị sửa hoặc xóa | Đối soát theo khóa các đơn có `UPDATE`/`DELETE` trong change table |

    **Vì sao H1 vẫn hợp lý dù connector không báo lỗi?** Đọc change table từ một LSN đã bị cleanup thì lỗi ([Data movement, đáp án 4](integration/data_movement.md#11-tu-giai-thich-theo-feynman)). Connector chạy lại "êm" chỉ có thể vì nó **không** đọc tiếp từ offset cũ: offset bị xóa hoặc connector đổi tên nên nó chụp snapshot mới (chỉ có trạng thái hiện tại, không có các thay đổi ở giữa), hoặc cấu hình/phiên bản connector cho phép bắt đầu lại từ LSN nhỏ nhất còn lại. Việc đầu tiên là đọc log khởi động của connector để biết nó đã làm gì. Hành vi cụ thể phụ thuộc phiên bản và cấu hình Debezium; lab của topic này chưa kiểm.

    Phép đo quyết định là **đối soát theo khóa và theo khoảng thời gian**, không phải so tổng: tổng chỉ cho biết có lệch, không cho biết lệch kiểu gì.

??? note "Đáp án C: quyết định, rủi ro, điều kiện đổi"

    - **Nếu H1:** dữ liệu trong khoảng đã bị cleanup không lấy lại được từ CDC. Phải snapshot lại (toàn bộ hoặc theo khoảng) từ SQL Server và đối soát. Rủi ro: snapshot tải nặng nguồn; chạy ngoài giờ, theo lô.
    - **Phòng ngừa:** retention CDC lớn hơn thời gian ngừng tối đa có thể xảy ra của tầng sau (đánh đổi: change table lớn hơn); cảnh báo khi độ trễ của connector tiến gần retention; quy trình nạp lại đã diễn tập.
    - **Ngân sách độ trễ:** CDC với default đã chiếm khoảng 5 giây (lab L12); nếu đối soát cho thấy H2 thường xuyên vượt 10 giây, cân nhắc giảm `pollinginterval` của capture, đổi lại capture quét log dày hơn.
    - **Điều kiện đổi:** nếu lệch có cả thừa lẫn thiếu, H1 không giải thích được phần thừa: chuyển trọng tâm sang H3/H4 ở tầng đích ([pipeline](../data_pipeline/pipeline_contracts.md)).

## Tự đánh giá

| Tiêu chí | Đạt khi |
|---|---|
| Giả thuyết | Ít nhất ba, mỗi cái dẫn tới một **dự đoán khác nhau** đo được |
| Phép đo | Chọn phép đo phân biệt được giả thuyết, không phải phép đo chỉ xác nhận một cái |
| Quyết định | Có rủi ro, tiêu chí đạt, và điều kiện khiến bạn đổi hướng |
| Dẫn chứng | Mỗi lập luận trỏ về một cơ chế trong bộ bài (và số đo lab nếu có) |
