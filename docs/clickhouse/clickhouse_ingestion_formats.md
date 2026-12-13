---
title: "ClickHouse ingestion — batch, format, ACK và dữ liệu sai"
topic: clickhouse
level: intermediate
review_status: in_review
content_updated: 2026-12-10
last_verified: null
version_scope: "Insert/format tham chiếu 25.8 self-managed; JDBC artifact và production settings chưa xác nhận"
source_count: 10
---

# ClickHouse Data Ingestion & Formats

<span id="muc-luc"></span>
<span id="ghi-chu-keywords-tiep-theo"></span>


> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [write consistency](clickhouse_write_consistency.md), [types](clickhouse_sql.md).

Bài I05, I08, I10–I11, I15 theo một batch từ ứng dụng tới query-visible. **Batch** là nhóm row phía gửi; **block** là đơn vị xử lý cột; **part** là dữ liệu storage đã sort. Một batch không mặc nhiên là một block/part hay transaction xuyên mọi đích.

## 1. Write path & vì sao batch quan trọng

<span id="how-moi-insert-tao-mot-part"></span>
<span id="why-too-many-parts-la-anti-pattern-1"></span>

```text
Flink buffer → JDBC parameter binding/serialization → HTTP request
→ parse format/convert/check → block → partition/sort → part → response
```

Mỗi tầng có thể giữ buffer, timeout hoặc retry riêng. Đầu đọc chỉ thấy đúng khi engine/query xử lý version/delete và đường đọc phù hợp. Nguồn: [insert strategy](https://clickhouse.com/docs/best-practices/selecting-an-insert-strategy), [HTTP](https://clickhouse.com/docs/interfaces/http). Chi tiết unknown outcome khi mất response ở [sink protocol](../data_pipeline/sink_protocol_storage.md).

Vì sao batch? Suy luận chi phí: ít request hơn có thể giảm parse/network/setup và số part tạo mới; đổi lại row phải chờ buffer, dùng RAM và phạm vi retry lớn hơn. Chia row sang nhiều partition có thể tăng part dù batch lớn. Không áp một ngưỡng “100k row luôn tối ưu” cho mọi schema.

## 2. Batch insert

Hợp đồng batch cần nêu: max row/byte, max age, concurrency, timeout, retry identity, flush khi checkpoint/close và error propagation. Tải thấp thường chạm timer trước size; tải cao có thể chạm size/RAM. Bốn timer 3 giây nối tiếp đã có thể vượt mục tiêu end-to-end 10 giây dù mỗi timer có vẻ nhỏ.

```text
λ = tốc độ row đến; B = ngưỡng size; T = tuổi buffer tối đa
thời gian chờ điển hình phụ thuộc min(B/λ, T), phân bố arrival và scheduler
```

Đây là mô hình giải thích cho một buffer, không là công thức p95 toàn pipeline. Đo cohort từ SQL commit đến query đúng tại [operations pipeline](../data_pipeline/operations_recovery.md).

## 3. Async Insert

Server có thể gom dữ liệu trước khi flush. Với `wait_for_async_insert=1`, caller chờ xử lý/flush theo hợp đồng async insert; với 0, ACK có thể chỉ xác nhận nhận vào buffer và lỗi sau đó không trở lại caller như một insert đồng bộ thông thường. Không tắt chờ chỉ để giảm JDBC duration rồi báo đạt freshness. Nguồn: [async inserts](https://clickhouse.com/docs/optimize/asynchronous-inserts).

Nếu client và server cùng buffer, tính tổng tuổi qua cả hai tầng. Async insert không tự là durable queue, transaction với Flink checkpoint hoặc exactly-once. Flush timer/default/adaptive behavior phải lấy từ build và effective settings, không chép một giá trị cố định từ tài liệu khác.

## 4. Các cách INSERT

| Đường ghi | Điểm cần chứng minh |
|---|---|
| VALUES / INSERT SELECT | Kiểu biểu thức, block boundaries và tác dụng phụ MV |
| HTTP format stream | Status/body đầy đủ, lỗi giữa stream và timeout |
| JDBC batch | Driver version, type mapping, cách executeBatch gửi/nhận và update counts |
| Kafka engine + MV | Offset/commit/replay của consumer khác hợp đồng JDBC |
| File/S3 import | File identity, schema, cut và kế hoạch replay/backfill |

Đường người dùng là **Flink JDBC qua HTTP 8123**; không chuyển bảo đảm của connector Kafka khác sang đường này. Source code sink/driver thực tế cần pin; [pipeline sink](../data_pipeline/clickhouse_sink.md) là canonical.

## 5. Input/Output Formats

| Format | Khi cân nhắc | Chi phí/rủi ro |
|---|---|---|
| JSONEachRow | Dễ quan sát row và field names | Parse text; null/missing/number/time phải có contract |
| CSV/TSV | Trao đổi đơn giản | Escape/delimiter/header/null phụ thuộc setting |
| Native | ClickHouse-compatible column representation | Client/server/type compatibility; không tự là business schema registry |
| RowBinary | Encoding nhị phân theo row/schema | Thứ tự/width/type sai có thể làm parse hỏng |
| Parquet/Arrow | File/column interchange | Row groups, codecs và logical types/precision |

Nguồn: [formats](https://clickhouse.com/docs/interfaces/formats), [JSONEachRow](https://clickhouse.com/docs/interfaces/formats/JSONEachRow). Chọn format không thay đổi nhu cầu identity, order và kiểm tra schema nguồn.

## 6. Format settings & error tolerance

Skip lỗi parse, bỏ unknown fields hoặc thay missing bằng default là **quyết định mất/thay nghĩa dữ liệu**, không chỉ tối ưu vận hành. Lập fixture cho field thiếu, null, rỗng, overflow, timezone và UTF-8. Nếu cho phép reject row, cần count, identity, reason, DLQ và đối soát; dashboard “không còn exception” không chứng minh đủ row.

Nguồn: [format settings](https://clickhouse.com/docs/operations/settings/formats). Settings lỗi theo format/release có phạm vi khác nhau; không bật `input_format_allow_errors_*` rồi mặc định mọi format đều hỗ trợ giống nhau.

## 7. clickhouse-client & clickhouse-local

Client gửi đến server; local xử lý dữ liệu cục bộ trong phạm vi nó hỗ trợ, không mô phỏng replica/Keeper/HTTP ACK. Các lab server trong topic dùng [runner](labs/run_lab.py) và [compose](labs/compose.yaml), không lấy local query thành bằng chứng durability phân tán. Nguồn: [client](https://clickhouse.com/docs/interfaces/cli), [clickhouse-local](https://clickhouse.com/docs/operations/utilities/clickhouse-local).

```sql
SELECT version();
SELECT name, value, changed FROM system.settings
WHERE name IN ('async_insert', 'wait_for_async_insert', 'insert_deduplicate');
```

Đây là query quan sát, không thay đổi production. MergeTree-level settings nằm ở phạm vi bảng/server khác; cần lưu DDL và manifest, không chỉ session settings.

## 8. Insert deduplication

Dedup block/token có window và điều kiện về engine, settings, thứ tự/boundary/dữ liệu; không phải unique constraint vĩnh viễn trên row ID. Retry cùng business rows nhưng chia batch khác có thể không mang cùng identity ở tầng dedup. Nguồn: [deduplicating inserts on retries](https://clickhouse.com/docs/guides/developer/deduplicating-inserts-on-retries).

Một token dùng cho hai payload khác nhau có thể làm mất dữ liệu hợp lệ; dùng một token mới mỗi lần replay lại không chặn tác dụng lặp. Cần protocol ánh xạ stable batch và lifetime hoặc versioned row logic thích hợp; nếu có MV thì kiểm tra cả target. Source replacement không undo side effect đã ghi.

## 9. Schema inference & DEFAULT columns

<span id="schema-inference-tu-oan-schema-tu-file"></span>
<span id="cot-tinh-toan-luc-insert"></span>

Inference suy schema từ dữ liệu quan sát được; file hôm nay toàn số nguyên không chứng minh ngày mai không có decimal/null. Default tạo giá trị khi thiếu, MATERIALIZED tính khi ghi theo contract, ALIAS là biểu thức truy cập; thay biểu thức/schema không mặc nhiên rewrite lịch sử. Nguồn: [CREATE TABLE columns](https://clickhouse.com/docs/reference/statements/create/table).

Duy trì raw schema/change contract, expand/contract và đối soát cutover ở [production](clickhouse_production.md). Không dùng `now()` làm source commit timestamp để khiến row trông mới.

## 10. Trade-offs & Best Practices

<span id="best-practices"></span>
<span id="trade-offs"></span>

Triệu chứng “ACK nhanh nhưng query chậm cập nhật” có ít nhất ba giả thuyết: còn server buffer, replica đọc chậm, hoặc query semantics/cache sai. Trace cùng event qua buffer/ACK/query; đừng chỉ giảm batch timeout khi bottleneck là merge/replication. Nếu retry do timeout đang tăng, giảm timeout có thể tăng duplicate và tải, một vòng phản hồi làm tệ hơn.

## 11. Vòng Feynman

Tự giảng ba đơn vị batch/block/part; nếu chưa phân biệt, đọc mục 1–3. Dự đoán tải thấp so với tải cao khi chỉ có size flush. Bác bỏ “HTTP timeout chứng minh server chưa ghi”. Biến thể: `wait_for_async_insert=0` làm JDBC nhanh hơn, có đủ để kết luận p95 commit→query đúng giảm không?

??? note "Đối chiếu sau khi tự làm"

    Tải thấp có thể giữ row quá lâu nếu không có age bound. Server có thể ghi xong nhưng response mất; timeout là kết quả chưa xác định. Không chờ flush đổi mốc ACK, chưa chứng minh freshness hoặc correctness. Viết lại mô hình các tầng buffer; thêm replica lag và đặt phép đo phân biệt nó với buffer delay.