---
title: "ClickHouse lab — dự đoán, chạy SQL, fault và lưu bằng chứng"
topic: clickhouse
level: advanced
review_status: in_review
content_updated: 2026-12-24
last_verified: null
version_scope: "Lab riêng: ClickHouse 25.8.1.5101; source v25.8.1.5101-lts; S01–S06/C01 có output thật; C04–C07 và production SLO chưa nghiệm thu"
source_count: 7
---

# ClickHouse internals lab — dự đoán, quan sát và giải thích

> Thuật ngữ: [Glossary](glossary.md) · [Roadmap](roadmap.md) · Đọc trước: [storage](clickhouse_storage_internals.md), [lifecycle](clickhouse_lifecycle_internals.md), [cluster](clickhouse_cluster_internals.md), [security](clickhouse_security.md).

**Bài này dành cho ai:** người đã đọc các bài cơ chế và muốn **tự thấy** cơ chế đó trên một server thật. Mỗi fixture là một phép thử có thể **thất bại**: bạn ghi dự đoán trước, chạy, rồi so.

**Cách dùng cho người học:**

1. Chọn một fixture trong bảng dưới, đọc bài cơ chế tương ứng.
2. **Viết dự đoán ra giấy** trước khi chạy: con số nào, vì sao.
3. Chạy (mục 1), rồi so với output thật ở [mục 5](#quan-sat-that-ngay-2026-12-10).
4. Lệch dự đoán thì quay lại bài cơ chế, tìm bước suy luận sai, rồi viết lại lời giải thích.

| Fixture | Minh họa cơ chế | Bài cơ chế | Kết quả thật (25.8.1.5101) |
|---|---|---|---|
| S01 | Thứ tự `ORDER BY` quyết định pruning; `FINAL` khác đọc thường | [storage](clickhouse_storage_internals.md), [engines](clickhouse_engines.md) | 17/256 so với 256/256 granule; plain 3 dòng, FINAL 2 dòng |
| S02 | MV không trừ ngược khi nguồn merge | [lifecycle](clickhouse_lifecycle_internals.md) | Nguồn 200, MV 300 |
| S03 | Aggregate state giữ trọng số; mutation; TTL | [functions](clickhouse_functions.md), [lifecycle](clickhouse_lifecycle_internals.md) | avgMerge 20; tổng 31 rồi 11 |
| S04 | Skip index phụ thuộc phân bố; projection; JOIN nhân dòng | [performance](clickhouse_performance.md), [query](clickhouse_query_execution.md) | minmax 1/128 so với 128/128; ALL 200, ANY 100 |
| S05 | Row policy, quyền cột, constraint | [security](clickhouse_security.md) | Đúng tenant; các phép thử bị chặn đều đạt |
| S06 | Backup và restore theo thời điểm | [operations](clickhouse_operations.md) | Restore ra tổng 30, bảng live 120 |
| C01 | Replica trễ khi dừng fetch | [cluster](clickhouse_cluster_internals.md) | ch1 2 dòng, ch2 1 dòng, rồi bắt kịp |
| C02/C03 | Mất một Keeper; mất majority | [cluster](clickhouse_cluster_internals.md) | Vẫn ghi được; mất majority thì timeout, kết quả không xác định |

Số đo cho các **trade-off hiệu năng** (batch, async insert, thứ tự khóa, GROUP BY, đếm phân biệt, FINAL, bloom filter, JOIN) nằm ở trang riêng [số đo tham chiếu](clickhouse_measurements.md), chạy bằng [run_bench.py](labs/run_bench.py).

Mỗi lần chạy lưu đủ chuỗi: **dự đoán → cấu hình và dữ liệu → output và exit code → giải thích chỗ lệch → biến thể**. Assertion trong fixture chỉ kiểm tra những bất biến đã viết sẵn. Nó không chứng minh hiệu năng, và không chứng minh người học đã hiểu.

**Đã chạy ngày 2026-12-10:** S01–S06 và C01 đạt trên build `25.8.1.5101`, image RepoDigest `sha256:dd08d34f8edc09c7583741e18aead90356146397e925e01c6dd1915ecbfa141a`. Output thật, các lần lỗi và phạm vi còn thiếu nằm ở mục 5. Unit test chỉ kiểm tra logic của runner, không thay cho việc chạy server. Đây là bản dùng để học, không phải bản khuyến nghị cho production.

## 1. Phạm vi và chuẩn bị

> Từ đây tới mục 5 là **hồ sơ kỹ thuật**: lệnh chạy, cách phục hồi khi lỗi, và output thật. Văn phong ngắn và dùng nhiều tên kỹ thuật, vì mục đích là để tái lập và để reviewer kiểm tra. Người học chỉ cần bảng ở đầu bài và mục 6; khi cần chạy thì làm theo lệnh ở mục 1 và mục 4.

[Compose](labs/compose.yaml) tạo **2 data replicas của 1 shard + 3 Keeper voter** trên một máy lab. Ports chỉ publish HTTP của ch1 tại `127.0.0.1:18123`; đây là mapping lab, khác endpoint 8123 của pipeline người dùng. Native client chạy bên trong container. Không có multi-shard, TLS, Cloud/object storage hoặc nguồn SQL Server/Flink thật.

Ảnh yêu cầu là `clickhouse/clickhouse-server:25.8.1.5101`, release/source commit được nêu tại [source walkthrough](clickhouse_source_walkthrough.md). [Runner](labs/run_lab.py) ghi image ID/RepoDigests thực và SELECT version; nếu version không khớp thì fail. Cấu hình [server](labs/config/server.xml) và [Keeper](labs/config/keeper.xml) dùng riêng cho lab, không là cấu hình hardening/HA nhiều máy của production.

Yêu cầu: Docker Engine/Compose đang hoạt động, có quyền tạo container/volume/network, đủ RAM/disk cho 5 container và dữ liệu fixture. Ghi CPU/RAM/limits/Docker version/OS vào hồ sơ lần chạy; không có một mức RAM cố định đảm bảo mọi máy. Docker image [hướng dẫn chính thức](https://clickhouse.com/docs/install/docker) là nguồn biến môi trường/entrypoint.

```powershell
# Chỉ kiểm tra daemon, chưa tạo container hay chạy SQL. Thư mục output phải mới.
./.venv/Scripts/python.exe docs/clickhouse/labs/run_lab.py --output artifacts/runs/t01-preflight-new

# Khi preflight đạt và chạy trên máy lab riêng:
$env:CH_LAB_PASSWORD = [guid]::NewGuid().ToString('N')
./.venv/Scripts/python.exe docs/clickhouse/labs/run_lab.py --run --output artifacts/runs/t01-sql-new
```

Dùng Python tương ứng virtualenv của hệ điều hành nếu đường dẫn khác. Không in/dán biến password hoặc toàn bộ docker inspect environment vào report. Password reader trong fixture 05 là giá trị công khai chỉ cho dữ liệu lab và HOST LOCAL; không dùng làm credential thật.

Runner không reset database, overwrite evidence hay xóa volume. Các SQL tạo database mới, fail nếu tên đã tồn tại để tránh trộn lần chạy. `--only 02_mv_versions.sql` chỉ chạy một fixture chưa có database; `--cluster` thêm fixture 07 và kiểm tra lag/recovery. Dùng `--project knowledge-clickhouse-t01-r2` cho stack mới nếu cần, dừng stack cũ trước để tránh tranh host port. Không tự trỏ runner tới server URL của hệ thống người dùng.

Runner kiểm tra `system.clusters` trên cả hai node trước ghi fixture: chỉ có cluster `t01`, hai hostname ch1/ch2, đúng một identity local mỗi node. File XML dùng `<remote_servers replace="true">` để thay toàn bộ topology mặc định theo [quy tắc merge/replace config](https://clickhouse.com/docs/concepts/features/configuration/server-config/configuration-files). Thêm một cluster mới mà vẫn giữ alias `localhost:9000` của image từng khiến hai DDL worker dùng chung Keeper tranh cùng ephemeral identity; không chữa bằng tăng timeout rồi coi là đạt. Phân tích code/quan sát nằm ở mục 5.

S01/S02 tạm STOP MERGES để giữ version quan sát được. Nếu fixture lỗi hoặc runner bị dừng trước cleanup SQL, mở client trong ch1 của đúng project lab như cách ở mục 4 và chạy `SYSTEM START MERGES knowledge_clickhouse_lab.versions;` cho S01, `SYSTEM START MERGES knowledge_clickhouse_decision_lab.states;` cho S02 nếu bảng đã được tạo. Không tiếp tục đo merge trên bảng còn dừng; lưu lỗi gốc, trạng thái và lệnh phục hồi trước khi chạy lại. Runner không tự đảm bảo finally cho toàn bộ multiquery SQL khi process/server bị kill.

## 2. Các kịch bản và invariant

| ID / file | Dự đoán cần ghi trước | Assertions / phần phải diễn giải |
|---|---|---|
| S01 [01_mergetree.sql](labs/01_mergetree.sql) | Hai sort layout khác pruning; plain và FINAL khác khi chưa merge | Cùng 262144 row; versions plain tổng 60/3 row, FINAL 50/2 row; EXPLAIN/granules/pipeline là quan sát phụ thuộc manifest |
| S02 [02_mv_versions.sql](labs/02_mv_versions.sql) | Source replacement không retract target MV | Source payload 300, latest 200; sau merge source 200, target vẫn 300 |
| S03 [03_lifecycle.sql](labs/03_lifecycle.sql) | Avg state giữ trọng số; classic mutation/TTL cần lifecycle đúng | avgMerge=20; UPDATE tổng 31 rồi DELETE còn 11; materialize TTL giữ row tương lai; không chứng minh background TTL deadline |
| S04 [04_indexes_joins.sql](labs/04_indexes_joins.sql) | minmax phụ thuộc correlation; projection có thể được chọn; JOIN duplicate nở kết quả | Hai fixture mỗi value17 có 128 row; projection on/off giữ count 2048/tổng 104368; ALL tổng 200, ANY 100; không chứng minh label ANY là latest |
| S05 [05_access.sql](labs/05_access.sql) + runner | Hai reader chỉ thấy tenant của mình, không đọc secret/ghi/admin/override constraint | Positive row check; negative phải chứa ACCESS_DENIED hoặc SETTING_CONSTRAINT_VIOLATION đúng ca, không lấy mọi lỗi kết nối/syntax thành deny thành công |
| S06 [06_backup.sql](labs/06_backup.sql) | Restore theo cut backup khác bảng đã UPDATE sau backup | Restored 2 row/tổng 30, live tổng 120; cần đọc DDL và đo elapsed riêng, không suy đã đạt RTO production |
| C01 [07_cluster.sql](labs/07_cluster.sql) + runner | Dừng fetch ch2 làm local read cũ dù ch1 đã ghi; resume/sync bắt kịp | Initial ch2 1 row/tổng10; lúc lag vẫn1; hồi phục2/tổng30; không đo lost ACK, quorum hoặc fsync |

State/type contract nguồn: [aggregate combinators](https://clickhouse.com/docs/reference/functions/aggregate-functions/combinators). Native restore yêu cầu disk được [allow trong backup config](https://clickhouse.com/docs/concepts/features/backup-restore/local-disk); file server.xml đã có cấu hình này. Assertions là dự đoán cho tới khi output thật được lưu.

## 3. Đọc EXPLAIN và đo performance

S04 lưu hai layout minmax và projection; đọc parts/granules/index được dùng, không chỉ thấy DDL có index. Nếu projection không được chọn, kiểm tra cột/predicate/materialization/compatibility/plan; chưa có quan sát thì giữ trạng thái “selection chưa xác nhận”. S04 chưa tự nghiệm thu spill/JOIN algorithms theo capacity, bloom/set/text index hoặc mọi feature projection.

Để so PREWHERE, giữ cùng query/data/settings, tắt query result cache và tự chuyển PREWHERE khi cần đối chứng. Ghi query ID mới mỗi lần, logging và kết quả đúng; đọc query_log read_rows/read_bytes/memory/duration. [PREWHERE](https://clickhouse.com/docs/reference/statements/select/prewhere), [query_log](https://clickhouse.com/docs/reference/system-tables/query_log) chỉ rõ phạm vi quan sát. Cache/physical IO/latency không tỷ lệ một-một với read_bytes; không xóa cache chung của workload khác.

Chạy lặp với concurrency/cache policy đại diện, báo phân bố và invalid/missing samples, không dùng lần nhanh nhất làm bảo đảm. Thay một biến mỗi lần: predicate, key, index, threads hoặc input distribution. Giữ CPU/RAM/disk/OS/settings bên cạnh số đo.

## 4. Fault cluster và những ca còn chờ

```powershell
# Trên stack lab mới hoặc khi 07 chưa được tạo; chạy lag/recovery sau SQL fixtures.
./.venv/Scripts/python.exe docs/clickhouse/labs/run_lab.py --run --only 07_cluster.sql --cluster --output artifacts/runs/t01-cluster-new
```

Runner cố START FETCHES trong finally nếu lỗi trong vùng fault. Nếu process bị kill hoặc không kịp cleanup, phục hồi thủ công trên **ch2 của đúng project lab**:

```powershell
docker compose -p knowledge-clickhouse-t01 -f docs/clickhouse/labs/compose.yaml exec ch2 sh
```

Trong container, mở `clickhouse-client --user "$CLICKHOUSE_USER" --password "$CLICKHOUSE_PASSWORD"`, rồi chạy `SYSTEM START FETCHES knowledge_clickhouse_cluster.events; SYSTEM SYNC REPLICA knowledge_clickhouse_cluster.events;`. Lưu kết quả đối soát, không chỉ thấy lệnh trả OK.

| Ca bổ sung | Thao tác có giới hạn | Điều kiện nghiệm thu / phục hồi |
|---|---|---|
| C02 một Keeper voter dừng | `compose stop keeper1` trên project lab, thử write/read mới | Lưu leader/session/write outcome; `compose start keeper1`, chờ bắt kịp và đối soát |
| C03 mất majority Keeper | Sau C02 khôi phục xong, `compose stop keeper2 keeper3`, thử write bounded-time | Ghi lỗi/chờ/unknown outcome, không suy rollback; `compose start keeper2 keeper3`, đợi coordination rồi đối soát row trước retry |
| C04 response/ACK mất | Proxy/network fault có kiểm soát, stable batch/event identity | Caller outcome và raw/latest/MV phải đối soát; không dùng client timeout đơn lẻ làm fault proof |
| C05 Distributed queue/node loss | Cấu hình background queue + mô hình process/power/disk failure riêng | Phân biệt queue ACK, target ACK và fsync; cần môi trường thật cho failure domain đã chọn |
| C06 upgrade/restore khác build | Copy lab với from/to manifest và backup chain | Restore schema/state/permissions, replay và query đúng; không hứa binary downgrade đủ |
| C07 TLS/access paths | Thêm CA/cert/remote identities/views/dictionaries | Sai CA/host/cột/tenant/role phải bị từ chối đúng nguyên nhân; base/remote bypass được kiểm tra |

C02/C03 có [runner riêng](labs/run_keeper_faults.py), chỉ thao tác stop/start ba voter trên stack lab **đã tồn tại** sau fixture 07; không tạo lại/reset stack. Runner chờ leader/follower và cả hai data replica hết readonly/session-expired, rồi mới kiểm tra quorum write. Khi mất majority, phân biệt lỗi coordination đã kết thúc với timeout caller có outcome chưa biết; luôn cố phục hồi voter trong finally và đối soát id lỗi trên hai replica, không tự retry INSERT đó.

```powershell
# Dùng đúng project đã chạy --cluster; fixture mới cho từng lần, không ghi đè kết quả cũ.
./.venv/Scripts/python.exe docs/clickhouse/labs/run_keeper_faults.py --run --project knowledge-clickhouse-t01-r2 --fixture keeper_faults_r1 --output artifacts/runs/t01-keeper-new
```

Nếu process bị kill hoặc finally thất bại, chạy `docker compose -p <đúng-project-lab> -f docs/clickhouse/labs/compose.yaml start keeper1 keeper2 keeper3`, chờ quorum/session rồi đối soát table fixture ghi trong report trước retry. Biến `CH_LAB_PASSWORD` phải có để Compose nội suy; với exec/start/stop của runner Keeper, placeholder chỉ phục vụ nội suy, không đổi credential container. Không dùng placeholder này với `up`.

C04–C07 chưa tự động hóa/chưa chạy. Multi-shard, mất thiết bị, Cloud, nguồn SQL Server/Flink và production p95 là các môi trường/phạm vi nghiệm thu riêng. Chỉ nhóm được nêu trong `executed_sql` và event kết quả thật mới có bằng chứng.

## 5. Output và cách diễn giải

Mỗi thư mục output chứa `result.json`: requested source/tag/image, actual version/image digests nếu có, từng lệnh dưới label, stdout/stderr/exit code đã che admin secret, status và giới hạn. `runtime_pending`/`preflight_only` không là pass SQL. `failed` cần đọc event lỗi và phục hồi lab. `passed_selected_lab_checks` chỉ nói các phép chọn đã vượt invariant, không tự chấp nhận cả topic hoặc suy user đã hiểu.

Bổ sung thủ công prediction, machine/limits, effective DDL/settings, interpretation/biến thể và những ca chưa chạy vào hồ sơ. Diff SQL/config sau một lần chạy phải có hash/run mới; không reuse output cũ để chứng minh script mới.

### Quan sát thật ngày 2026-12-10

Hồ sơ trong repository: `artifacts/runs/t01-runtime-2026-12-10-planning/predictions.json` ghi dự đoán trước lần chạy đầu; `t01-runtime-2026-12-10-r1/result.json` và `diagnostics.json` giữ lần lỗi DDL; `t01-runtime-2026-12-10-r2/result.json` giữ lần sửa topology đạt cả 7 SQL fixtures và C01. Máy lab: Docker Desktop 4.38.0/Engine 27.5.1/Compose 2.32.4, Linux trên WSL2, 20 CPU và khoảng 16 GB RAM chia sẻ; 5 container cùng host không là HA nhiều máy.

| Phép thử | Quan sát | Giải thích và giới hạn |
|---|---|---|
| S01 key/pruning | Tenant-first chọn 17/256 granule; time-first 256/256; cùng tenant sum 835464 | Layout tạo locality cho predicate tenant; không suy latency giảm cùng tỷ lệ |
| S01 replacement | Plain 3 row/tổng60; FINAL 2 row/tổng50 | Latest query khác đọc mọi version trước merge |
| S02 MV/version | Trước merge source 300/latest200; sau merge source200 nhưng MV300 | Replacement source không tự retract target |
| S03 lifecycle | avgMerge20; mutation tổng31 rồi11; forced TTL giữ row tương lai | Không là deadline background TTL hay erase mọi bản backup |
| S04 minmax | Correlated chọn 1/128 granule; shuffled 128/128, cùng 128 row value17 | Cùng dữ liệu nhưng correlation làm khác khả năng loại vùng |
| S04 projection/JOIN | `by_tenant` được chọn, 1/2 granule; on/off cùng count2048/sum104368; ALL200/ANY100 | Quan sát optimizer trên fixture này; ANY không có nghĩa latest |
| S05 access | Hai reader đúng tenant; secret/INSERT/admin bị ACCESS_DENIED, override max_threads bị SETTING_CONSTRAINT_VIOLATION | Native local path đã thử; TLS/view/remote/dictionary paths chưa được suy đạt |
| S06 backup | Restored 2 row/tổng30, live đã đổi thành120 | Đúng cut native backup nhỏ; chưa đo RTO/backup chain production |
| C01 lag | Khi STOP FETCHES, ch1 có2 row nhưng ch2 có1; sau START/SYNC ch2 có2/tổng30 | ACK ch1 và freshness ch2 là hai mốc khác nhau |

Lần r1 dùng cấu hình XML merge kế thừa cluster `default/localhost:9000`; DDL worker báo ephemeral node `/clickhouse/task_queue/replicas/localhost:9000/active` do bên khác sở hữu, fixture 07 timeout. Trong [DDLWorker.cpp trên tag đã pin](https://github.com/ClickHouse/ClickHouse/blob/v25.8.1.5101-lts/src/Interpreters/DDLWorker.cpp), `initializeReplication` gom **mọi configured host ID** rồi tạo replica directories. Sau đó `markReplicasActive` đọc children trong Keeper `replicas_dir`, lọc host/port local rồi tạo ephemeral `active`. Hai process có thể cùng coi alias localhost là local và tranh identity.

R2 dùng **project/volumes mới**, cấu hình replace topology và kiểm tra effective config trên cả node; toàn bộ fixture chạy xong. Điều này không chứng minh chỉ đổi XML sẽ sửa ensemble cũ: persistent host entry còn trong Keeper có thể vẫn được `markReplicasActive` đọc dù không còn trong config. Guard `system.clusters` chỉ xác nhận topology hiệu lực, không audit/xóa Keeper metadata. Với hệ cũ cần điều tra queue/host ownership và kế hoạch phục hồi; không tùy tiện xóa metadata Keeper. Không khẳng định mọi DDL timeout cùng nguyên nhân.

Hai lần thử Keeper chưa đạt được giữ nguyên tại `t01-keeper-faults-2026-12-10-r1` và `r2`: r1 ghi quá sớm khi data session chưa phục hồi nên TOO_FEW_LIVE_REPLICAS; r2 đã qua C02 nhưng C03 có stderr KEEPER_EXCEPTION trong khi caller timeout 50 giây. R1 chỉ ghi nhận Compose start đủ voter trả thành công, chưa có probe xác nhận voter/data-session health; r2 đã có các probe này sau start. Runner được sửa để chờ cả hai lớp readiness và tiếp tục đối soát riêng outcome timeout, thay vì suy rollback hoặc gộp mọi lỗi thành pass.

Lần `t01-keeper-faults-2026-12-10-r3/result.json` đạt C02/C03 theo scope: thiếu một voter vẫn ghi quorum2 và replica2 có 2 row/tổng30; mất majority không có ACK thành công trong 50 giây (`timeout_unknown`, stderr KEEPER_EXCEPTION). Sau phục hồi đủ voter và data session, write mới thành công, ba known writes có tổng70; id2 của write lỗi có count0 trên cả hai replica, không retry. Count0 chỉ là quan sát lần này, không là hợp đồng rollback cho mọi timeout. C03 không là ca proxy làm mất ACK sau ghi C04.

Sau khi thêm bounded timeout/guard cho runner, đã chạy lại cả 7 fixtures/C01 trên stack mới `knowledge-clickhouse-t01-runtime3`, kết quả `t01-runtime-2026-12-10-r3/result.json` đạt cùng invariant và quan sát EXPLAIN trên. Hash chính xác mọi SQL/Python/XML/Compose trước lần cuối và log dừng stack r2 được lưu tại `artifacts/worklogs/T01_clickhouse/final_sql_execution.json`. Keeper r3 chạy trên stack r2, có hash runner riêng trong result; không gộp hai project thành một lần chạy.

Không có số đo pipeline p95, debugger call trace, benchmark concurrency/spill, multi-shard, power/disk loss, TLS hoặc upgrade trong các output SQL trên. Báo cáo từng lần giữ nguyên trạng thái ban đầu; kết quả sửa sau không biến lần thất bại trước thành pass.

## 6. Tự giảng và bài chuyển giao

**Bước 1.** Chọn một fixture bạn chưa chạy. Viết dự đoán cho từng con số trong cột "Kết quả thật" ở đầu bài, kèm lý do theo cơ chế, trước khi đọc mục 5.

**Bước 2.** Trả lời trước rồi mới mở đối chiếu:

1. **Dự đoán:** S04 tạo cùng giá trị `value = 17` trong 128 dòng, ở hai bảng có phân bố khác nhau. Vì sao minmax chọn 1/128 granule ở bảng này và 128/128 ở bảng kia?
2. **Bác bỏ:** "Phép thử deny trả exit code khác 0, nên quyền đã bị chặn đúng."
3. **Đổi điều kiện:** S04 thêm projection **sau** khi đã có dữ liệu, nhưng không chạy `MATERIALIZE PROJECTION`. Planner có chọn projection cho dữ liệu cũ không?
4. **Thiết kế:** tự tạo một fixture mới chứng minh `input_format_null_as_default` biến NULL thành 0 ([SQL mục 1.2](clickhouse_sql.md#12-nullable-use-sparingly)). Viết dự đoán và assertion.

??? note "Đối chiếu sau khi tự làm"

    1. Bảng tương quan: giá trị 17 nằm gọn trong một granule, nên min/max của các granule khác không chứa 17, và bị loại. Bảng xáo trộn: mọi granule đều có min nhỏ và max lớn, nên không loại được granule nào ([performance mục 2.2](clickhouse_performance.md#22-phan-bo-du-lieu-quyet-inh-tat-ca)).
    2. **Sai.** Exit code khác 0 có thể do server chưa chạy, sai cú pháp, hay sai mật khẩu. Phép thử deny chỉ hợp lệ khi lỗi đúng **loại** (`ACCESS_DENIED`, `SETTING_CONSTRAINT_VIOLATION`). Runner của lab kiểm tra đúng mã lỗi vì lý do này.
    3. **Không** cho các part cũ: projection chỉ tồn tại trong part ghi **sau** khi thêm, nên query chạm part cũ có thể không dùng được projection. Kiểm chứng bằng `EXPLAIN` trên cả dữ liệu cũ lẫn mới, rồi `MATERIALIZE PROJECTION` và so lại.
    4. Gợi ý: bảng `t (x Int32)` (không Nullable); `INSERT INTO t FORMAT JSONEachRow {"x": null}`; dự đoán `SELECT x FROM t` = 0. Thêm một bảng `Nullable(Int32)` để đối chứng (ra NULL), và một lần chạy với `SETTINGS input_format_null_as_default = 0` (dự đoán: lỗi). Đây là phép thử có thể thất bại: nếu ra NULL thì mô hình sai.

    **Kết quả thật (E8, 2026-12-24) bác bỏ một phần dự đoán.** Cột `Int32` trong JSON vẫn ra **0, không lỗi**, kể cả khi setting bằng 0. Cột Decimal, String và DateTime thì lỗi đúng như dự đoán. Nguyên nhân nằm trong bộ đọc số của JSON ([ingestion mục 6.1](clickhouse_ingestion_formats.md#61-cac-default-lang-le-thay-oi-du-lieu)). Đây đúng là việc lab sinh ra để làm: dự đoán dựa trên mô tả setting, số đo cho thấy mô tả đó không áp dụng cho mọi kiểu, và đọc code giải thích vì sao.

    Sau đối chiếu, viết lại lời giải thích của fixture bạn chọn, và tự tạo một biến thể làm kết quả đổi.

## 7. Thu dọn và khôi phục

Sau khi export bằng chứng, `docker compose -p knowledge-clickhouse-t01 -f docs/clickhouse/labs/compose.yaml down` chỉ dừng/xóa container/network của project, giữ named volumes. Không mặc định reset dữ liệu cho lần chạy tiếp; dùng project mới hoặc chủ động xóa đúng dữ liệu lab sau khi đã lưu kết quả. `down --volumes` phá dữ liệu lab của project đó, chỉ dùng khi chủ động kết thúc toàn bộ thử nghiệm. Không có lệnh cleanup tự động trong runner.

Hoàn thành vòng học khi tự giải được biến thể và sửa lời giải thích bằng nguồn/output; có code/assertion chưa là đã chạy lab. Tình huống vận dụng ở [design cases](clickhouse_reasoning_cases.md) và [production capstone](clickhouse_production.md).
