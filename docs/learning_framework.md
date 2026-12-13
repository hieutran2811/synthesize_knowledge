---
title: "Khung học công nghệ từ nguyên lý đến internals"
topic: governance
level: mixed
review_status: in_review
content_updated: 2026-12-03
last_verified: null
version_scope: "Khung biên soạn của repository; không phụ thuộc phiên bản"
source_count: 0
---

# Khung học công nghệ từ nguyên lý đến internals

Mục tiêu là hình thành **năng lực suy luận và ra quyết định kỹ thuật từ cơ chế bên trong**: lần được hành vi xử lý, giải thích lựa chọn thiết kế, dự đoán khi điều kiện thay đổi, phân tích rủi ro và đề xuất giải pháp phù hợp với yêu cầu. Khả năng giải thích thuật ngữ là điều kiện đầu vào; kết quả học phải thể hiện qua một bài toán chưa được giải sẵn.

Chuỗi lập luận cần nối được: **yêu cầu/ràng buộc → lựa chọn thiết kế → cấu trúc và thuật toán → thay đổi trạng thái → hành vi quan sát được → đánh đổi/rủi ro → phương án và phép kiểm chứng**. Feynman giúp diễn đạt và phát hiện lỗ hổng trong chuỗi này; lời giải thích dễ nghe vẫn phải chịu kiểm tra bằng cơ chế và bằng chứng.

Khung này cụ thể hóa [quy chuẩn Feynman](rule.md), dùng cùng [mẫu bài chuyên sâu](internal_article_template.md). Chủ đề thí điểm là [ClickHouse](clickhouse/roadmap.md).

## 1. Bốn lớp của một lời giải thích

| Lớp | Người đọc cần làm được | Đầu ra của bài |
|---|---|---|
| Trực giác | Nói được vấn đề bằng từ quen thuộc | Một tình huống, ví dụ nhỏ, ví von có giới hạn nếu cần |
| Cơ chế | Lần theo đầu vào → xử lý → đầu ra | Thành phần, cấu trúc dữ liệu, thuật toán, trạng thái trước/sau |
| Bằng chứng | Kiểm tra được lời giải thích | Nguồn chính thức, lệnh quan sát, thí nghiệm có dự đoán |
| Vận dụng | Phân tích tình huống mới, chọn và kiểm chứng giải pháp | Giả thuyết cạnh tranh, phương án thay thế, dự đoán, rủi ro và điều kiện đổi quyết định |

Các lớp nằm trong cùng bài hoặc có liên kết rõ ràng. Không dồn toàn bộ phần dễ hiểu vào glossary rồi bắt bài chuyên sâu dùng thuật ngữ chưa giới thiệu.

Ví dụ: “ClickHouse nhanh vì columnar” mới là tên ý tưởng. Lời giải thích đầy đủ phải chỉ ra truy vấn cần cột nào, loại được vùng dữ liệu nào, giải nén phần nào, xử lý trong bộ nhớ ra sao và trường hợp nào vẫn phải đọc nhiều dữ liệu.

## 2. Ma trận bao phủ cho mỗi công nghệ

Mỗi roadmap có bảng theo các chiều bên dưới. Mỗi hàng ghi **bài giải thích chính, bằng chứng/thực hành và khoảng trống cụ thể**. Chọn chiều phù hợp; ghi lý do nếu không áp dụng, không bỏ hàng âm thầm.

| ID | Chiều cần khảo sát | Câu hỏi để phát hiện phần bị bỏ sót |
|---|---|---|
| I01 | Bài toán và ranh giới | Workload nào phù hợp? Yêu cầu nào công nghệ không bảo đảm? |
| I02 | Mô hình và thuật ngữ | Đối tượng, đơn vị công việc và đơn vị dữ liệu là gì? Những khái niệm nào dễ nhầm? |
| I03 | Kiến trúc và trách nhiệm | Ai nhận yêu cầu, ai xử lý, ai sở hữu trạng thái? Control plane và data plane ở đâu? |
| I04 | Cấu trúc dữ liệu và biểu diễn | Dữ liệu trong RAM, trên đĩa hoặc trên mạng được tổ chức thế nào? Index/cache lưu gì? |
| I05 | Đường đi của một yêu cầu | Theo một yêu cầu đọc/ghi hoặc tương tác từ đầu đến cuối; mỗi bước nhận gì và trả gì? |
| I06 | Thuật toán và quyết định | Tìm kiếm, lập kế hoạch, lập lịch, gom nhóm hoặc chọn đường đi theo điều kiện nào? |
| I07 | Vòng đời và công việc nền | Khởi tạo, cập nhật, thu hồi, compact/merge, GC, TTL hoặc refresh xảy ra khi nào? |
| I08 | Đồng thời và tính đúng | Ai nhìn thấy thay đổi khi nào? Phạm vi atomicity, isolation, ordering, uniqueness là gì? |
| I09 | Phân tán và giao tiếp | Phân vùng, sao chép, leader/quorum, retry, timeout và lỗi mạng tác động thế nào? |
| I10 | Tài nguyên và hiệu năng | CPU, RAM, I/O, mạng tăng theo đại lượng nào? Bottleneck và backpressure ở đâu? |
| I11 | Lỗi và khôi phục | Crash giữa từng bước để lại trạng thái gì? Restart, replay, backup/restore xử lý ra sao? |
| I12 | Bảo mật và cách ly | Danh tính được kiểm tra ở đâu? Ranh giới tenant, quyền, secrets và dữ liệu nhạy cảm? |
| I13 | Quan sát và chẩn đoán | Dùng metric/log/trace/plan nào phân biệt ít nhất hai nguyên nhân cùng triệu chứng? |
| I14 | Phiên bản và triển khai | Default/thuật toán nào thay đổi theo version, edition, Cloud hoặc self-hosted? Upgrade cần kiểm tra gì? |
| I15 | Tích hợp và đánh đổi | Điểm giao với hệ thống khác có hợp đồng gì? Chi phí được chuyển sang bước nào? |
| I16 | Thực nghiệm và đọc mã nguồn | Có tái lập được cơ chế bằng ví dụ nhỏ? Symbol/module nào thực hiện nó ở tag/commit đã chọn? |

Đây là bản đồ rà soát, không phải yêu cầu mỗi bài có 16 mục. Một bài chỉ cần giải thích một cơ chế đủ sâu; roadmap chịu trách nhiệm kết nối toàn bộ phạm vi.

### Điều chỉnh theo loại công nghệ

| Nhóm | Các đường đi ưu tiên |
|---|---|
| Database/cache/search | Ghi → biểu diễn/index → đọc → cập nhật/thu hồi → sao chép/khôi phục |
| Messaging/streaming | Publish → lưu log → replicate → fetch → xử lý → ack/commit → replay |
| Runtime/ngôn ngữ/framework | Source/config → compile/bootstrap → dispatch → thực thi → memory/concurrency → shutdown |
| Frontend | Event → state → dependency/change detection → render → browser paint; thêm HTTP và lỗi tương tác |
| Container/orchestrator | Desired state → reconcile → schedule → runtime/network/storage → health/recovery |
| Observability/security | Tín hiệu/yêu cầu → thu thập/xác thực → xử lý/quyết định → lưu/thực thi → điều tra/khôi phục |
| AI | Dữ liệu/context → biểu diễn → tính toán/tool → đánh giá → đầu ra; tách training và inference |

Ví dụ một framework không có dữ liệu bền vững: I04 vẫn cần bàn về cấu trúc trong RAM, còn disk recovery ở I11 có thể ghi “không áp dụng; khởi tạo lại từ cấu hình”.

## 3. Trạng thái bao phủ và kiểm chứng là hai việc khác nhau

Trong ma trận dùng một trong bốn trạng thái:

- **Thiếu:** chưa có bài chịu trách nhiệm giải thích chiều này.
- **Một phần:** có bài nhưng ghi rõ cơ chế, tình huống hoặc bằng chứng còn thiếu.
- **Có bài + phép kiểm tra:** đã có lời giải thích và nhiệm vụ kiểm tra; ghi riêng phép kiểm tra đã chạy hay chưa.
- **Không áp dụng:** kèm lý do phù hợp với phạm vi công nghệ.

Metadata `review_status` vẫn tuân theo [hướng dẫn đóng góp](contributing.md). Có bài và có SQL chưa đồng nghĩa đã chạy SQL; có nguồn và build thành công chưa tự động thành `verified`. Kết quả thực nghiệm phải ghi môi trường, phiên bản, settings, đầu vào và kết quả thực tế.

Khi chưa có môi trường, ghi “chưa chạy” và mô tả kết quả dự kiến theo cơ chế. Không tạo log hoặc số đo giả để lấp ô bằng chứng.

## 4. Hợp đồng của một bài internals

Với cơ chế trọng tâm, người biên soạn phải trả lời:

1. **Tình huống:** điều gì cần giải quyết, người đọc cần biết gì trước?
2. **Mô hình:** các vật thể và đơn vị là gì; ví dụ có tối đa vài đối tượng để lần bằng tay?
3. **Luồng:** từng bước thay đổi trạng thái nào; dữ liệu tạm và bền vững ở đâu?
4. **Thuật toán:** đầu vào, điều kiện lựa chọn, công việc lặp lại, chi phí và giới hạn?
5. **Tính đúng:** invariant nào phải giữ; kết quả nào chỉ eventual hoặc best effort?
6. **Điểm lỗi:** dừng trước/sau một bước thì người gọi biết gì, retry có nhân đôi tác dụng không?
7. **Quan sát:** dùng gì chứng minh cơ chế; kết quả nào sẽ bác bỏ giả thuyết?
8. **Vận dụng:** đổi một điều kiện thì dự đoán thay đổi ra sao; đánh đổi nào phải chấp nhận?
9. **Lý do thiết kế:** lựa chọn hiện tại phục vụ workload/ràng buộc nào; một lựa chọn thay thế sẽ chuyển chi phí sang đâu?
10. **Quyết định:** trước tình huống chưa giải sẵn, cần thu thêm gì, so phương án nào, chọn có điều kiện và kiểm chứng ra sao?

Invariant là điều phải luôn đúng trong phạm vi đã nêu, chẳng hạn “part MergeTree không chứa dữ liệu từ hai partition”. Viết rõ phạm vi giúp phân biệt bảo đảm của hệ thống với lời khuyên thiết kế.

Không ghi độ phức tạp giả chính xác. Có thể dùng mô hình chi phí đơn giản, ví dụ “nhiều group hơn làm tăng số aggregate state cần giữ”, kèm giả định và đại lượng có thể đo.

## 5. Vòng Feynman phải có hành động của người học

1. Đọc một cơ chế nhỏ rồi đóng tài liệu; giải thích bằng lời của mình cho người biết lập trình nhưng chưa biết công nghệ.
2. Gạch chân từ chưa giải thích được và bước chưa nối được nguyên nhân với kết quả.
3. Quay lại đúng mục/nguồn hoặc chạy phép kiểm tra để sửa chỗ vướng.
4. Viết bản giải thích mới, dự đoán một trường hợp khác rồi mới mở đối chiếu.

Mỗi bài có ít nhất một câu hỏi **dự đoán**, một phát biểu sai để **bác bỏ** và một tình huống **thay đổi điều kiện**. Đáp án đặt sau nhiệm vụ, ưu tiên phần đối chiếu thu gọn bằng cú pháp `??? note` đã bật trên website để người đọc thử trước.

Mẫu ghi bằng chứng hiểu:

```text
Câu hỏi/cơ chế:
Lời giải thích lần đầu:
Thuật ngữ hoặc bước tôi chưa giải thích được:
Mục/nguồn/thí nghiệm giải quyết chỗ vướng:
Lời giải thích đã sửa:
Biến thể mới và dự đoán trước khi chạy:
Kết quả thực tế hoặc đối chiếu; điều còn chưa chắc:
```

## 6. Quy trình mở rộng một chủ đề

1. Rà bài hiện có theo I01–I16; xác định trang chính cho từng cơ chế, không chỉ đếm file.
2. Chọn một đường đi xuyên suốt với dữ liệu ví dụ dùng chung.
3. Sửa khẳng định sai/mơ hồ trên đường đi đó trước khi thêm tuning hoặc tính năng nâng cao.
4. Viết bài theo bốn lớp; nối glossary, nguồn và lab vào đúng chỗ người đọc cần.
5. Chạy lab khi có môi trường; cập nhật ma trận bằng bằng chứng quan sát được.
6. Kiểm tra liên kết và build, sau đó review khả năng tự giải thích và phần còn thiếu.

Đối với bài đọc mã nguồn: chọn release tag hoặc commit tương ứng môi trường; theo một symbol từ input tới output; ghi giả thuyết rồi kiểm tra bằng test/log/plan. Link `master` chỉ là điểm tìm kiếm, không chứng minh hành vi của mọi bản phát hành.

## 7. Điều kiện qua mốc

| Mốc | Bằng chứng cần có |
|---|---|
| Hiểu mô hình | Phân biệt được các đơn vị, tự dựng ví dụ và nêu giới hạn ví von |
| Hiểu internals | Lần được trạng thái qua luồng bình thường/điểm lỗi và giải thích vì sao thiết kế hợp với ràng buộc |
| Kiểm tra được | Chọn phép đo/phép thử có thể bác bỏ lời giải thích; tách dự kiến và thực tế |
| Vận dụng được | Xử lý bài toán mới: so phương án, dự đoán tác động, bảo vệ tính đúng, chọn phép thử và điều kiện đổi quyết định |

Tác giả dùng [mẫu bài](internal_article_template.md) làm điểm bắt đầu. Người review dùng ma trận để phát hiện phần bỏ sót; không đánh dấu hoàn tất chỉ vì đủ tiêu đề.

## 8. Giải thích vì sao thiết kế như vậy

Mỗi cơ chế trọng tâm cần được đặt cạnh ít nhất một phương án thay thế có ý nghĩa. Không chỉ liệt kê ưu/nhược chung chung:

| Bước lập luận | Câu hỏi cần trả lời |
|---|---|
| Ràng buộc | Cần tối ưu công việc gì, bảo đảm điều gì và chịu giới hạn tài nguyên nào? |
| Lựa chọn | Chọn cấu trúc, thuật toán hoặc thời điểm xử lý nào? |
| Hệ quả trực tiếp | Vì lựa chọn đó, bước nào biến mất, phát sinh hoặc bị trì hoãn? |
| Chi phí chuyển đi | Đỡ công việc ở đường đọc nhưng tăng ghi/nền, đỡ RAM nhưng thêm I/O, hoặc tăng freshness lag? |
| Điểm không còn phù hợp | Workload, quy mô hoặc yêu cầu đúng dữ liệu nào làm phương án khác đáng cân nhắc hơn? |

Tách ba loại phát biểu: **cơ chế được nguồn mô tả**, **hệ quả do tác giả suy ra với giả định cụ thể**, và **ý định thiết kế được người xây hệ thống công bố**. Không gọi một suy luận hợp lý là ý định lịch sử của tác giả nếu chưa có nguồn. Phân tích lựa chọn kỹ thuật không đòi kể chuyện thay người thiết kế.

## 9. Từ triệu chứng đến quyết định có căn cứ

Với mỗi chủ đề, có ít nhất một tình huống đòi người học tự phân tích. Đầu bài chỉ đưa bối cảnh/dữ kiện; giữ phần lập luận mẫu trong đối chiếu thu gọn. Bài tập phải cho phép nhiều phương án nếu nêu đúng điều kiện và bằng chứng.

1. **Chốt mục tiêu:** correctness, freshness, latency, throughput, chi phí và ràng buộc triển khai; xác định tiêu chí không được đánh đổi.
2. **Tách biết/chưa biết:** đâu là quan sát, giả định và dữ liệu còn thiếu; không tự bổ sung số đo như thể đã thu được.
3. **Dựng mô hình nhân quả:** thành phần nào làm công việc gì, tài nguyên/trạng thái nào tăng hoặc bị chặn?
4. **Đặt giả thuyết cạnh tranh:** ít nhất hai nguyên nhân có thể tạo cùng triệu chứng; chọn bằng chứng phân biệt, không chỉ thu thêm mọi metric.
5. **So các phương án:** gồm ít nhất một phương án thay thế khả thi; nêu lợi ích, chi phí chuyển đi, rủi ro tính đúng, vận hành và migration nếu có.
6. **Dự đoán trước khi thử:** biến nào đổi, đại lượng nào dự kiến tăng/giảm/giữ nguyên, vì sao và điều gì sẽ bác bỏ nhận định?
7. **Chọn có điều kiện:** thử trong phạm vi nhỏ, đặt tiêu chí đạt/dừng, theo dõi tác dụng phụ và đường khôi phục phù hợp; dữ liệu đã ghi sai có thể cần đối soát chứ không chỉ rollback cấu hình.
8. **Cập nhật quyết định:** kết quả nào giữ nguyên, thay đổi hoặc loại bỏ phương án; biết nói chưa đủ bằng chứng.

Mẫu kết luận người học cần tự viết:

```text
Yêu cầu và điều không được vi phạm:
Quan sát thực tế / giả định / dữ kiện còn thiếu:
Chuỗi cơ chế gây hành vi:
Giả thuyết A, B và phép phân biệt:
Phương án A, B; lợi ích, chi phí và rủi ro:
Lựa chọn tạm thời vì:
Dự đoán trước thử và bằng chứng có thể bác bỏ:
Phạm vi thử, tiêu chí đạt/dừng và cách khôi phục/đối soát:
Điều kiện khiến tôi đổi quyết định:
```

Đánh giá từng năng lực theo mức: **chưa chứng minh → làm được với gợi ý → tự làm trên ví dụ đã học → tự làm trên tình huống mới và biết sửa khi bị bác bỏ**. Không lấy điểm trung bình để che việc vi phạm một yêu cầu bắt buộc về tính đúng. Người review nêu lỗ hổng lập luận cụ thể thay vì chỉ nhận xét “chưa sâu”.

Ví dụ áp dụng và nhiệm vụ chuyển giao nằm tại [phân tích và lựa chọn giải pháp ClickHouse](clickhouse/clickhouse_reasoning_cases.md).
