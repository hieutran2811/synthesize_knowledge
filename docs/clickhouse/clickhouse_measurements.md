---
title: "ClickHouse — số đo tham chiếu cho các trade-off"
topic: clickhouse
level: intermediate
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "Một node ClickHouse 25.8.1.5101 trong Docker (8 CPU, 8 GB) trên WSL2; dữ liệu tổng hợp nhỏ; lần chạy r3 ngày 2026-12-24; không phải benchmark production"
source_count: 2
---

# ClickHouse — số đo tham chiếu cho các trade-off

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc cùng: [lab](clickhouse_internals_lab.md), [performance](clickhouse_performance.md).

**Bài này dành cho ai:** người đã đọc các bài cơ chế và muốn **thấy con số thật** cho những đánh đổi mà bài viết chỉ mô tả bằng mô hình: batch to hay nhỏ, async insert, thứ tự khóa, GROUP BY, hàm đếm xấp xỉ, `FINAL`, bloom filter, JOIN.

**Học xong bạn làm được:**

1. Ước lượng **độ lớn** của từng đánh đổi: gấp 2 lần hay gấp 100 lần.
2. Phân biệt số đo **bền** (số part, số granule, byte đọc) với số đo **dễ dao động** (RAM đỉnh, mili giây trên dữ liệu đã nằm trong cache).
3. Thiết kế một phép đo không bị cache đánh lừa, và đo lại trên máy và dữ liệu của chính bạn.

## Cách đọc trang này

Mỗi thí nghiệm có bốn phần: **câu hỏi**, **dự đoán** lấy từ bài cơ chế, **kết quả**, và **diễn giải**, gồm cả chỗ số đo **bác bỏ** dự đoán. Chỗ bác bỏ được giữ nguyên. Điều chưa giải thích được ghi là **quan sát** hoặc **giả thuyết**, không ghi là cơ chế.

**Môi trường** (đầy đủ trong `artifacts/runs/t01-bench-2026-12-24-r3/result.json`):

| Mục | Giá trị |
|---|---|
| ClickHouse | 25.8.1.5101 (image `clickhouse/clickhouse-server:25.8.1.5101`) |
| Container | Giới hạn 8 CPU, 8 GB RAM; một node; không replica |
| Máy | Docker Desktop 27.5.1 trên WSL2, 20 CPU logic, khoảng 15,5 GB RAM cấp cho Docker |
| Dữ liệu | Tổng hợp bằng `numbers()`, từ 200.000 tới 30 triệu dòng |
| Lặp | Mỗi query chạy 3 lần (E3, E4b: 5 lần). Bảng ghi **trung vị**; khi đại lượng dao động thì ghi **dải** thấp nhất – cao nhất |
| Cache | Page cache của OS **nóng**. E3 và E7 xóa mark cache, uncompressed cache, query cache và query condition cache trước mỗi lần chạy. Mọi query được đo đều đặt `use_query_condition_cache = 0` |

**Bài học từ chính lần đo này.** Lần chạy đầu (r1) bỏ sót **query condition cache**: một cache bật mặc định (`use_query_condition_cache = 1`), nhớ granule nào thỏa một điều kiện lọc. Khi lặp cùng query, cache này cho phép bỏ qua granule mà không cần index, nên số đo E7 ở r1 sai, và diễn giải cũng sai theo. Reviewer độc lập phát hiện và tái lập được lỗi này. Khi tự đo, hãy tắt **mọi** cache có thể trả lời thay cho cơ chế bạn muốn đo.

**Giới hạn diễn giải:**

- Dữ liệu nhỏ và nằm trong page cache, nên chênh lệch **mili giây** nhỏ hơn nhiều so với khi đọc từ đĩa thật hay object storage. Đại lượng đáng tin nhất là **số granule, byte đọc, số part**.
- **RAM đỉnh** (`memory_usage` trong `system.query_log`) dao động mạnh giữa các lần chạy, thường lần đầu cao hơn. Hãy đọc **dải**, đừng đọc một số.
- Một máy, một lần chạy cho mỗi cấu hình (cộng lặp query). Không phải benchmark production; dùng để biết **độ lớn và chiều** của đánh đổi.

**Chạy lại:**

```powershell
./.venv/Scripts/python.exe docs/clickhouse/labs/run_bench.py --run --output artifacts/runs/<thư-mục-mới>
# Chỉ một số thí nghiệm:
./.venv/Scripts/python.exe docs/clickhouse/labs/run_bench.py --run --only E3,E7 --output artifacts/runs/<thư-mục-mới>
```

Runner ([run_bench.py](labs/run_bench.py)) tạo một container **mới**, không publish cổng, và không ghi đè thư mục kết quả có sẵn. Mật khẩu truyền qua một env-file tạm (xóa ngay sau khi container khởi động) và bị che khi lưu kết quả; nó vẫn nằm trong cấu hình container (`docker inspect`). Runner không tự xóa container: dọn dẹp bằng `docker rm -f <tên container in ra cuối lần chạy>`.

## E0. Thực hành ở Fundamentals chạy thật

**Câu hỏi:** các dự đoán ở [Fundamentals mục 11](clickhouse_fundamentals.md#11-thu-tren-may-cua-ban-tuy-chon) có đúng không?

| Dự đoán | Kết quả |
|---|---|
| Hai INSERT tạo `202612_1_1_0` (3 dòng) và `202612_2_2_0` (2 dòng), dạng Compact, level 0 | **Đúng** |
| `OPTIMIZE ... FINAL` tạo `202612_1_2_1` (5 dòng); hai part cũ thành inactive | **Đúng** |
| Một `INSERT ... SELECT` 10 triệu dòng tạo khoảng 10 part | **9 part**, mỗi part 1.104.376–1.111.953 dòng |
| `EXPLAIN` lọc tenant 7 chọn vài granule trên hơn 1.200 | **10/1222 granule** |
| Default: `index_granularity` 8192, `min_bytes_for_wide_part` 10 MiB, `parts_to_delay/throw_insert` 1000/3000, `old_parts_lifetime` 480 | **Đúng** (đọc từ `system.merge_tree_settings`) |

Mỗi part của INSERT lớn có hơi hơn 1.048.449 dòng: server gom các block đọc (65.409 dòng mỗi block) cho tới khi **vượt** ngưỡng `min_insert_block_size_rows`. Ví dụ 17 × 65.409 = 1.111.953.

## E1. Kích thước batch

**Câu hỏi:** cùng 200.000 dòng, ghi theo batch 100, 1.000, 10.000 và 200.000 dòng thì khác nhau thế nào?

**Dự đoán** ([storage mục 5.3](clickhouse_storage_internals.md#53-vi-sao-nhieu-insert-nho-la-co-hai)): mỗi INSERT tạo một part; batch nhỏ thì nhiều part và chậm hơn.

| Batch | Số INSERT | Part được tạo | Thời gian tổng | Dòng/giây |
|---|---|---|---|---|
| 100 | 2.000 | **2.000** | 6,59 s | 30.331 |
| 1.000 | 200 | 200 | 0,72 s | 278.552 |
| 10.000 | 20 | 20 | 0,23 s | 869.565 |
| 200.000 | 1 | 1 | 0,18 s | 1.086.957 |

**Diễn giải:**

- **Số part tạo ra đúng bằng số INSERT**, như mô hình.
- Batch 100 dòng chậm hơn khoảng **36 lần** so với một batch. Mỗi INSERT chỉ mất 1–2 ms phía server (p50 1 ms), nên chi phí nằm ở **số lần** ghi: tạo thư mục part, commit, round-trip.
- Dữ liệu nhỏ nên merge theo kịp: ngay sau đó chỉ còn 5 part active với batch 100 dòng, 2 part với batch 1.000 và 10.000 dòng, và 1 part với một batch duy nhất. Với tải thật, merge có thể không theo kịp, như ở [tình huống A](clickhouse_reasoning_cases.md#1-tinh-huong-a-throughput-khong-oi-nhung-he-thong-ngay-cang-kho-van-hanh). Thí nghiệm này không mô phỏng điều đó.

## E2. Async insert

**Câu hỏi:** mỗi INSERT 10 dòng. So ghi đồng bộ, async `wait = 1`, async `wait = 0` với 8 client song song (mỗi client 100 INSERT), và async `wait = 1` với **một** client gửi tuần tự.

**Dự đoán** ([write path mục 4](clickhouse_write_consistency.md#4-async-insert-server-gom-batch-ho)): async insert giảm số part; `wait = 1` làm mỗi INSERT chờ flush; `wait = 0` trả ngay; một client tuần tự không có gì để gom.

| Chế độ | INSERT | Part được tạo | Độ trễ mỗi INSERT (p50 / p95) | Thời gian tổng |
|---|---|---|---|---|
| Đồng bộ, 8 client | 800 | **800** | 2 / 3 ms | 0,61 s |
| Async `wait = 1`, 8 client | 800 | **100** | **170 / 170 ms** | 17,1 s |
| Async `wait = 0`, 8 client | 800 | **3** | 0 / 0 ms | 0,34 s |
| Async `wait = 1`, **1 client tuần tự** | 100 | **100** | 59 / 60 ms | 6,2 s |

Mọi trường hợp đều đủ số dòng (sau khi flush với `wait = 0`).

**Diễn giải:**

- Với 8 client đồng thời, `wait = 1` gom 8 INSERT thành 1 part, đổi lại mỗi INSERT chờ khoảng **170 ms**.
- **Một client gửi tuần tự với `wait = 1` không được gom gì:** 100 INSERT vẫn tạo **100 part**, lại chậm thêm khoảng 59 ms mỗi lần. Async insert chỉ có ích khi có **nhiều INSERT đồng thời** tới cùng một node.
- `wait = 0` gom gần hết thành 3 part và trả OK ngay. Nhưng OK đó chỉ có nghĩa là dữ liệu đã vào buffer RAM ([write path mục 2](clickhouse_write_consistency.md#2-sau-moc-cua-mot-lan-ghi)).
- Độ trễ chờ khác nhau (170 ms so với 59 ms) phù hợp với timeout gom **thích ứng** (50–200 ms), nhưng runner không đo trực tiếp timeout đó.

## E3. Thứ tự khóa: tenant trước hay thời gian trước

**Câu hỏi:** 20 triệu dòng, 1.000 tenant, 30 ngày. So `ORDER BY (tenant_id, ts)` với `ORDER BY (ts, tenant_id)` trên hai loại query.

**Dự đoán** ([storage mục 4](clickhouse_storage_internals.md#4-sorting-key-va-primary-key)): mỗi khóa thắng ở query lọc theo cột đứng đầu; cột thứ hai vẫn loại được một phần nhờ generic exclusion search.

| Khóa | Query | Granule đọc (trên 2.443) | Byte đọc |
|---|---|---|---|
| Tenant trước | 1 tenant, 1 ngày | **1** | 0,1 MB |
| Tenant trước | Mọi tenant, 1 giờ | **1.772** (73%) | 74,4 MB |
| Thời gian trước | 1 tenant, 1 ngày | **82** | 8,1 MB |
| Thời gian trước | Mọi tenant, 1 giờ | **4** | 0,3 MB |

| Khóa | Kích thước nén của bảng |
|---|---|
| Tenant trước | 164 MB |
| Thời gian trước | **108 MB** (nhỏ hơn 35%) |

Số granule giống hệt nhau qua cả 5 lần chạy. Hai bảng trả cùng kết quả. Thời gian nằm trong khoảng 2–8 ms (dữ liệu trong page cache), nên không dùng để so.

**Diễn giải:**

- Mỗi khóa thắng ở query của nó với **chênh lệch rất lớn**: 1 so với 82 granule, và 4 so với 1.772 granule.
- Với tenant đứng trước, query theo giờ vẫn **loại được 27%** granule: đó là tác dụng của generic exclusion search khi cột đứng trước chỉ có 1.000 giá trị.
- **Thứ tự khóa đổi cả dung lượng.** Cột `payload` của dữ liệu thử tăng dần theo thời gian, nên sort theo thời gian làm các giá trị gần nhau giống nhau hơn và nén tốt hơn. Con số 35% là tính chất của **dữ liệu thử này**; điều nên mang theo là: chọn khóa phải xét cả nén ([performance mục 1.2](clickhouse_performance.md#12-quy-trinh-chon-key)).

## E4. GROUP BY: số nhóm và spill

**Câu hỏi:** 30 triệu dòng đầu vào từ `numbers_mt`. GROUP BY ra 1.000, 1 triệu và 10 triệu nhóm; đổi số luồng; ép spill ra đĩa.

**Dự đoán** ([query mục 2.4](clickhouse_query_execution.md#24-mo-hinh-ram-va-spill)): RAM tăng theo số nhóm; spill giảm RAM nhưng chậm hơn.

| Trường hợp | Thời gian (trung vị) | RAM đỉnh (thấp nhất – trung vị – cao nhất) | Spill |
|---|---|---|---|
| 1.000 nhóm, 8 luồng | 13 ms | 2,2 MB | Không |
| 1 triệu nhóm, 8 luồng | 261 ms | 346 – 346 – 595 MB | Không |
| 10 triệu nhóm, 8 luồng | 701 ms | 1.353 – 1.353 – 2.408 MB | Không |
| 10 triệu nhóm, 2 luồng | 662 ms | 674 – 1.211 – 1.342 MB | Không |
| 10 triệu nhóm, 8 luồng, **ép spill** (ngưỡng 100 MB) | **1.739 ms** | **2.773 – 3.088 – 3.199 MB** | 254–363 phần, khoảng 252 MB ra đĩa |

**Diễn giải:**

- **RAM tăng theo số nhóm**, đúng mô hình: từ 2 MB lên khoảng 1,35 GB khi số nhóm tăng 10.000 lần. Kết quả GROUP BY vẫn chỉ là "một bảng", nhưng công việc bên trong khác hẳn.
- **Số luồng:** ở đây 8 luồng và 2 luồng có thời gian gần nhau, và RAM chồng lấn nhau trong dải dao động. `numbers_mt` chia các block cho các luồng **xen kẽ** nhau ([ReadFromSystemNumbersStep.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Processors/QueryPlan/ReadFromSystemNumbersStep.cpp)), nên thí nghiệm này **không** phù hợp để kiểm mô hình RAM theo luồng. Phép kiểm đúng nằm ở E4b.
- **Spill không giảm RAM đỉnh trong cấu hình này (quan sát, chưa giải thích được).** Query chậm hơn khoảng **2,5 lần** và ghi khoảng 252 MB ra đĩa, nhưng RAM đỉnh lại **cao hơn** không spill (2,8–3,2 GB so với 1,35 GB). Hai giả thuyết chưa kiểm chứng: (1) giai đoạn gộp các phần đã spill vẫn phải dựng đủ 10 triệu nhóm của kết quả; (2) ngưỡng 100 MB được kiểm tra theo từng luồng, nên phần giữ trong RAM vẫn lớn trước khi đổ ra. Bài học thực tế: **đừng mặc định bật spill là RAM sẽ giảm**. Hãy đo trên query thật, và cân nhắc giảm số nhóm trước.

## E4b. Mô hình RAM theo số luồng, đo trên MergeTree

**Câu hỏi:** cùng 30 triệu dòng và 10 triệu khóa, lưu ở hai bảng: một bảng **sort theo khóa** (mỗi luồng đọc các vùng khóa riêng), một bảng có khóa **rải ngẫu nhiên** (mỗi luồng thấy nhiều khóa). GROUP BY với 8 và 2 luồng, lặp 5 lần.

**Dự đoán** (ghi trong runner trước khi chạy): bảng sort có RAM thấp và ít phụ thuộc số luồng; bảng rải có RAM cao hơn và tăng theo số luồng, nhưng dưới 4 lần khi đi từ 2 lên 8 luồng.

| Bảng | Luồng | Thời gian (trung vị) | RAM đỉnh (thấp nhất – trung vị – cao nhất) |
|---|---|---|---|
| Sort theo khóa | 8 | 282 ms | 678 – 687 – 687 MB |
| Sort theo khóa | 2 | 492 ms | 675 MB (cả 5 lần) |
| Khóa rải | 8 | 762 ms | 1.352 – 1.352 – 2.416 MB |
| Khóa rải | 2 | 900 ms | 675 – 675 – 1.212 MB |

**Diễn giải:**

- **Đúng dự đoán:** khi dữ liệu sort theo khóa, RAM **không đổi** theo số luồng (khoảng 680 MB), và thêm luồng thì nhanh hơn (282 so với 492 ms). Khi khóa rải, 8 luồng tốn khoảng **gấp đôi** 2 luồng (trung vị 1.352 so với 675 MB), tức tăng theo số luồng nhưng còn xa mới tới gấp 4.
- **Chưa khớp hoàn toàn:** với 2 luồng, bảng khóa rải tốn RAM **bằng** bảng sort (675 MB), trong khi mô hình "tổng số khóa mà mỗi luồng thấy" dự đoán cao hơn khoảng 1,5 lần. Mô hình đúng về chiều nhưng thô về độ lớn; RAM đỉnh còn phụ thuộc cách hash table chia ngăn và gộp ([query mục 2.3](clickhouse_query_execution.md#23-two-level-chia-256-ngan-e-gop-song-song)).
- Bài học thực tế: nếu GROUP BY tốn nhiều RAM khi thêm luồng, xem dữ liệu có được **sort theo khóa GROUP BY** không. Sort đúng làm RAM ít phụ thuộc số luồng.

## E5. Đếm phân biệt: chính xác hay xấp xỉ

**Câu hỏi:** 20 triệu dòng, đúng 5.000.000 giá trị phân biệt.

**Dự đoán** ([functions mục 4.1](clickhouse_functions.md#41-em-phan-biet)): hàm xấp xỉ dùng RAM nhỏ, cố định; `uniqExact` chính xác nhưng RAM tỉ lệ với số giá trị.

| Hàm | Kết quả | Sai số | RAM đỉnh (thấp nhất – trung vị – cao nhất) | Thời gian |
|---|---|---|---|---|
| `uniq` | 5.020.491 | +0,41% | 2,2 – 2,7 – 3,7 MB | 18 ms |
| `uniqCombined` | 5.018.874 | +0,38% | 0,4 – 0,5 – 0,6 MB | 30 ms |
| `uniqHLL12` | 5.069.774 | +1,40% | 0,1 MB | 25 ms |
| `uniqExact` | 5.000.000 | 0 | **280 – 373 – 518 MB** | **154 ms** |

**Diễn giải:** `uniqExact` tốn RAM gấp **hơn 100 lần** `uniq` (trung vị 373 so với 2,7 MB) và chậm gấp khoảng **8 lần**, để bỏ đi sai số dưới 0,5%. Đó là cho **một** nhóm. Với GROUP BY theo ngày trên 365 ngày, chênh lệch RAM nhân lên tương ứng. Dashboard dùng `uniq` hoặc `uniqCombined`; đối soát hay tính tiền dùng `uniqExact`.

## E6. Đọc trạng thái mới nhất: thường, FINAL, argMax

**Câu hỏi:** `ReplacingMergeTree(version)`, 2 triệu id. Mỗi id có version 1 và 2; id chẵn thêm version 3. Merge bị dừng nên có 5 part. Tổng `amount` của bản mới nhất phải là **102.000.000**.

**Dự đoán** ([engines mục 3.2](clickhouse_engines.md#32-ba-cach-oc-latest)): đọc thường cho tổng sai; `FINAL` và `argMax` cho tổng đúng.

| Lúc đo | Cách đọc | Kết quả | Thời gian | RAM đỉnh (thấp nhất – trung vị – cao nhất) |
|---|---|---|---|---|
| Trước merge (5 part) | Thường | 251.000.000 **(sai)** | 2 ms | 0,1 MB |
| Trước merge | `FINAL` | 102.000.000 | **38 ms** | **76 MB** |
| Trước merge | `argMax` + GROUP BY | 102.000.000 | 106 ms | 434 – 451 – 636 MB |
| Sau merge (1 part) | Thường | 102.000.000 | 2 ms | 0,1 MB |
| Sau merge | `FINAL` | 102.000.000 | **2 ms** | 0,1 MB |
| Sau merge | `argMax` + GROUP BY | 102.000.000 | 42 ms | 149 – 149 – 351 MB |

**Diễn giải:**

- Đọc thường **sai gấp 2,5 lần** trước merge: cộng mọi version. Đây là lý do mọi query cần "mới nhất" phải hòa giải lúc đọc.
- **Trong thí nghiệm này**, `FINAL` nhanh hơn khoảng **2,8 lần** và tốn RAM ít hơn khoảng **6 lần** (trung vị) so với `argMax`. Một cách giải thích từ cơ chế: `FINAL` trộn các luồng **đã sort sẵn** theo khóa, giống bước merge; còn `argMax` phải dựng hash table cho 2 triệu nhóm. Sau khi merge xong, `FINAL` gần như không tốn thêm gì.
- Đây là **một** bộ dữ liệu tổng hợp (khóa đơn giản, ít version, 5 part, một node). Với khóa rộng, nhiều version, nhiều partition hay bản ClickHouse khác, kết quả có thể khác. Đừng lấy "FINAL luôn chậm" hay "FINAL luôn nhanh" làm quy tắc: **đo cả hai** trên bảng của bạn.

## E7. Bloom filter: giá trị hiếm và giá trị phổ biến

**Câu hỏi:** 20 triệu dòng, sort theo thời gian. Bloom filter trên `trace_id` (mỗi giá trị chỉ xuất hiện 1 lần) và trên `tag` (10 giá trị, có mặt ở mọi granule). Query condition cache **tắt**.

**Dự đoán** ([performance mục 2](clickhouse_performance.md#2-skip-indexes-secondary-indexes)): bloom chỉ có ích với giá trị hiếm.

| Query | Index | Granule đọc (trên 2.443) | Byte đọc | Thời gian (trung vị) |
|---|---|---|---|---|
| `trace_id = <một giá trị>` | Bật | **67** | **13,2 MB** | **10 ms** |
| `trace_id = <một giá trị>` | Tắt | 2.442 | 479,8 MB | 32 ms |
| `tag = 'svc3'` | Bật | 2.442 | 240,0 MB | 20 ms |
| `tag = 'svc3'` | Tắt | 2.442 | 240,0 MB | 20 ms |

Số granule giống hệt nhau qua cả 3 lần chạy.

| Index | Kích thước |
|---|---|
| `idx_trace` (bloom trên giá trị duy nhất) | 20,1 MB (khoảng 5,7% của 352 MB dữ liệu) |
| `idx_tag` | 151 byte |

**Diễn giải:**

- Giá trị hiếm: byte đọc giảm khoảng **36 lần**, và thời gian giảm khoảng **3 lần** ngay cả khi dữ liệu đã nằm trong page cache. Khi phải đọc thật từ đĩa hay object storage, chênh lệch thời gian sẽ gần với chênh lệch byte hơn.
- Giá trị phổ biến: **không giảm gì**, đúng như dự đoán. Index này vô ích cho loại query đó.
- 67 granule thay vì 1 là do **false positive** của bloom filter, và do các granule gần nhau được gom thành khoảng đọc liền.
- Cái giá: index 20 MB, và CPU lúc ghi.

## E8. NULL và field lạ khi nạp

**Câu hỏi:** `null` ghi vào cột không `Nullable` thì ra gì, khi `input_format_null_as_default` bằng 1 và bằng 0? Field bị đổi tên thì sao?

**Dự đoán** (mô tả của setting): setting bằng 0 thì INSERT báo lỗi.

| Định dạng, kiểu | Setting = 1 | Setting = 0 |
|---|---|---|
| JSON, `Int32` | 0 | **0 (không lỗi)** |
| JSON, `Float64` | 0 | **NaN (không lỗi)** |
| JSON, `Decimal(18,2)` | 0 | Lỗi |
| JSON, `String` | chuỗi rỗng | Lỗi |
| JSON, `DateTime` | 1970-01-01 00:00:00 | Lỗi |
| JSON, `Nullable(Int32)` | NULL | NULL |
| CSV `\N`, `Int32` | 0 | Lỗi |
| CSV `\N`, `String` | chuỗi rỗng | chuỗi `\N` |

| Field `amount` bị đổi tên thành `total_amount` | Kết quả |
|---|---|
| Mặc định (`input_format_skip_unknown_fields = 1`) | INSERT **thành công**, `amount = 0` |
| `input_format_skip_unknown_fields = 0` | Lỗi `Unknown field found while parsing JSONEachRow format: total_amount` |

**Diễn giải:**

- **Bác bỏ một phần dự đoán:** với **JSON và cột số nguyên hay số thực**, tắt setting không chặn được `null`. Nguyên nhân trong code: khi setting bằng 0, `JSONUtils::readField` gọi thẳng bộ đọc của kiểu, và bộ đọc **số** từ JSON tự nhận chữ `null` rồi trả về 0 hoặc NaN ([SerializationNumber.cpp](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/DataTypes/Serializations/SerializationNumber.cpp), `deserializeTextJSONImpl`). Reviewer độc lập đã đọc source và tái lập kết quả này. Bài [ingestion mục 6.1](clickhouse_ingestion_formats.md#61-cac-default-lang-le-thay-oi-du-lieu) và [SQL mục 1.2](clickhouse_sql.md#12-nullable-use-sparingly) đã được sửa theo.
- Với CSV, `\N` vào cột String khi setting bằng 0 không lỗi, mà lưu nguyên chuỗi hai ký tự `\N`. Đây cũng là một cách dữ liệu bị đổi nghĩa lặng lẽ.
- Field đổi tên được phát hiện đáng tin bằng `input_format_skip_unknown_fields = 0`.

## E9. JOIN: build side và thuật toán

**Câu hỏi:** bảng nhỏ 10.000 dòng JOIN bảng lớn 5 triệu dòng; bảng lớn JOIN chính nó.

**Dự đoán** ([query mục 4](clickhouse_query_execution.md#4-join)): RAM theo phía build; planner 25.8 có thể tự đổi phía; grace hash đổi RAM lấy thời gian.

| Trường hợp | Thời gian | RAM đỉnh | Kết quả |
|---|---|---|---|
| `small JOIN big`, không cho đổi phía (`swap = false`): **big làm build** | 263 ms | **670–673 MB** | 10.000 |
| `small JOIN big`, `swap = auto`: planner cho **small làm build** | **13 ms** | **4,4–4,6 MB** | 10.000 |
| `big JOIN big`, hash | 268 ms | 673–674 MB | 5.000.000 |
| `big JOIN big`, grace hash, `max_bytes_in_join` = 100 MB | 614 ms | 226–235 MB | 5.000.000 |

**Diễn giải:**

- **Chọn đúng build side** tạo chênh lệch lớn nhất trong cả trang: nhanh hơn khoảng **20 lần**, RAM ít hơn khoảng **150 lần**. Với `swap = auto` (default 25.8), planner tự làm đúng trong trường hợp này. Trên bản cũ hơn, hoặc với loại JOIN không được hỗ trợ đổi phía, phải tự đặt bảng nhỏ bên phải.
- Grace hash giảm RAM khoảng **3 lần** và chậm hơn khoảng **2,3 lần**. RAM thực tế (khoảng 230 MB) vẫn **vượt** giới hạn 100 MB đặt cho hash table, vì còn các buffer khác. Đừng coi `max_bytes_in_join` là trần RAM của cả query.

## Tóm tắt: độ lớn của từng đánh đổi

| Đánh đổi | Chênh lệch đo được | Thí nghiệm |
|---|---|---|
| Build side đúng và sai | khoảng 150× RAM, 20× thời gian | E9 |
| Thứ tự khóa khớp và không khớp query | 82× đến 440× granule | E3 |
| `uniqExact` và `uniq` | hơn 100× RAM, khoảng 8× thời gian, đổi lấy sai số dưới 0,5% | E5 |
| Batch 100 và 200.000 dòng | 2.000× số part, khoảng 36× thời gian | E1 |
| Bloom với giá trị hiếm | khoảng 36× byte đọc, khoảng 3× thời gian; giá trị phổ biến: không đổi | E7 |
| `argMax` và `FINAL` (trước merge, bộ dữ liệu này) | `argMax` tốn khoảng 6× RAM, 2,8× thời gian | E6 |
| Async `wait = 1` và đồng bộ (8 client) | 8× ít part hơn, +170 ms mỗi INSERT; 1 client tuần tự: không bớt part nào | E2 |
| Thêm luồng khi khóa rải và khi dữ liệu sort theo khóa | khoảng 2× RAM so với không đổi | E4b |
| Spill ép buộc | khoảng 2,5× chậm hơn; RAM đỉnh **không** giảm | E4 |

## Tự giải thích theo Feynman

**Bước 1.** Chọn hai dòng trong bảng tóm tắt. Giải thích cơ chế nào tạo ra chênh lệch đó, dựa vào bài cơ chế tương ứng.

**Bước 2.** Trả lời trước rồi mới mở đối chiếu:

1. **Dự đoán:** chạy lại E7 nhưng **bật** lại query condition cache, và lặp query không dùng index 3 lần. Số granule đọc ở lần 2 và lần 3 sẽ thế nào? Kết luận nào về bloom filter sẽ sai?
2. **Bác bỏ:** "E4b cho thấy thêm luồng luôn làm GROUP BY tốn gấp đôi RAM."
3. **Đổi điều kiện:** E6 với 50 version cho mỗi id thay vì 2–3. `FINAL` và `argMax` thay đổi thế nào?

??? note "Đối chiếu sau khi tự làm"

    1. Lần 1 đọc khoảng 2.442 granule. Từ lần 2, query condition cache đã nhớ những granule không thỏa điều kiện, nên chỉ còn đọc vài granule, kể cả **không** có index. Khi đó trông như "không index cũng nhanh ngang có index", và người đo sẽ kết luận sai rằng bloom filter vô ích. Đây chính là lỗi của lần đo r1, được reviewer phát hiện. Quy tắc: khi đo một cơ chế, tắt mọi cache có thể trả lời thay cho nó.
    2. **Sai.** RAM chỉ tăng theo số luồng khi **mỗi luồng thấy nhiều khóa**, như với bảng khóa rải (khoảng 2× từ 2 lên 8 luồng). Với bảng sort theo khóa, RAM không đổi. Ngay cả với khóa rải, mức tăng (2×) cũng thấp hơn tỉ lệ số luồng (4×), và mô hình đơn giản chưa giải thích hết độ lớn.
    3. Đọc thường sai nặng hơn (cộng 50 version). `FINAL` phải trộn nhiều dòng hơn cho mỗi khóa, nên chi phí tăng gần theo tổng số dòng. `argMax` cũng tăng theo số dòng, nhưng RAM của nó chủ yếu theo **số id** (số nhóm), không theo số version. Merge nền làm cả hai nhẹ đi. Đây là dự đoán từ cơ chế: hãy đo, đừng suy luận thay cho số đo.

## Nguồn và bước tiếp

Kết quả thô: `artifacts/runs/t01-bench-2026-12-24-r3/result.json` (query ID, số liệu từng lần chạy, output `EXPLAIN`). Các lần chạy trước được giữ làm lịch sử:

- `r1`: E7 bị query condition cache làm sai; E4 diễn giải sai về cách `numbers_mt` chia dữ liệu.
- `r2`: thất bại khi khởi động (lỗi của runner trên Windows, file env tạm không xóa được).
- `smoke1..3`: chạy thử có lỗi script.

Chưa đo ở đây: nhiều node (replication, Keeper), cache lạnh và storage chậm, tải đồng thời nhiều query, dữ liệu thật có phân bố lệch, nguyên nhân RAM đỉnh khi spill. Những phần đó vẫn được ghi "còn chờ" trong [roadmap](roadmap.md#5-phan-runtime-con-cho).
