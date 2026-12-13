---
title: "Quy chuẩn biên soạn và kiểm chứng"
topic: governance
level: mixed
review_status: in_review
content_updated: 2026-12-10
last_verified: 2026-11-02
version_scope: "Không phụ thuộc phiên bản"
source_count: 2
---

# Quy chuẩn biên soạn và kiểm chứng

## Mục tiêu

Mỗi tài liệu phải góp phần xây dựng năng lực phân tích và ra quyết định từ internals: hiểu hành vi xử lý, lý giải lựa chọn thiết kế, dự đoán khi điều kiện thay đổi, đánh giá trade-off/rủi ro và kiểm chứng giải pháp phù hợp. Giải thích dễ hiểu theo Feynman phải giữ được chuỗi nguyên nhân và điều kiện áp dụng; biết thuật ngữ chưa phải bằng chứng đạt mục tiêu.

## Khung nội dung

Mỗi chủ đề dùng [khung học từ nguyên lý đến internals](learning_framework.md) để rà phạm vi I01–I16, ghi bài giải thích chính, bằng chứng và phần còn thiếu trong roadmap. Bài chuyên sâu có thể bắt đầu từ [mẫu bài internals](internal_article_template.md). Áp dụng trước cho [ClickHouse](clickhouse/roadmap.md), rồi mở rộng dần khi rà các chủ đề khác.

Chọn các câu hỏi phù hợp với chủ đề, không buộc mọi file phải có cùng số mục:

- **What:** khái niệm là gì và ranh giới của nó ở đâu?
- **Why:** vấn đề nào khiến khái niệm này cần thiết?
- **How:** cơ chế, luồng dữ liệu hoặc vòng đời hoạt động thế nào?
- **Components:** thành phần nào tham gia và trách nhiệm của chúng?
- **When:** khi nào nên hoặc không nên dùng?
- **Compare:** khác lựa chọn thay thế ở điểm nào?
- **Trade-offs:** đánh đổi về correctness, latency, cost, complexity và operability?
- **Production:** failure mode, quan sát, bảo mật, rollback và runbook tối thiểu?

## Giải thích dễ hiểu

- Giữ thuật ngữ tiếng Anh thường dùng trong công việc và chú thích tiếng Việt ở lần xuất hiện đầu tiên khi cần.
- Với thuật ngữ nền tảng của chủ đề, lần đầu dùng trong một bài phải có giải thích ngắn bằng từ đã biết và liên kết tới mục giải thích chuẩn. Không mặc định người đọc đã biết chỉ vì thuật ngữ được dùng thường xuyên hoặc xuất hiện trong glossary.
- Không định nghĩa vòng tròn hoặc chỉ thay bằng từ đồng nghĩa: “model là mô hình” chưa giải thích được model nhận gì, làm gì và cho ra gì. Đưa một ví dụ trước khi dùng thêm các khái niệm mà người mới chưa được giới thiệu.
- Bài nhập môn phải có thứ tự xây khái niệm rõ ràng; bài chuyên sâu nêu kiến thức cần đọc trước và nhắc ngắn những từ nền tảng dùng ngay đầu bài. Glossary dùng để tra lại, không thay việc giải thích tại chỗ.
- Với cơ chế khó, thêm diễn giải đời thường hoặc ví von nhưng không thay thế mô tả kỹ thuật chính xác.
- Tách câu chứa quá nhiều khái niệm; ưu tiên sơ đồ luồng và ví dụ nhỏ có mục đích rõ ràng.
- Không lạm dụng callout hoặc ví von ở phần người đọc có thể hiểu trực tiếp.

## Phương pháp Feynman trong học tập và biên soạn

Áp dụng Feynman bằng việc **tự giải thích cho người chưa biết chủ đề, nhận diện chỗ chưa hiểu, quay lại nguồn rồi diễn đạt lại rõ hơn**. Chu trình học bằng cách giảng lại được hướng dẫn tại [Kansas State University](https://www.k-state.edu/aac/success-tools/collection/feynman_technique.html) và [Caltech CTLO](https://ctlo.caltech.edu/aboutctlo/whoweserve/undergraduates/learning-resources/learning/power-of-teaching). Các yêu cầu dưới đây là cách repository đưa chu trình đó vào tài liệu kỹ thuật.

### Chu trình học

| Bước | Người học thực hiện | Tài liệu cần hỗ trợ |
|---|---|---|
| 1. Chọn và tự giảng | Chọn một câu hỏi nhỏ; đọc lần đầu, đóng bài rồi giải thích bằng lời của mình cho người mới | Nêu mục tiêu cụ thể, có đoạn giải thích dễ hiểu trước phần kỹ thuật |
| 2. Tìm lỗ hổng | Đánh dấu thuật ngữ không giải thích được, bước nhảy logic và câu hỏi “vì sao” chưa trả lời được | Có câu hỏi chẩn đoán và tình huống thay đổi để lộ chỗ chưa hiểu |
| 3. Học lại đúng chỗ | Quay lại mục hoặc nguồn giải quyết từng chỗ vướng; sửa lời giải thích sai | Chỉ rõ phần cần đọc lại, giữ công thức/luồng xử lý để kiểm chứng |
| 4. Viết lại và vận dụng | Giảng lại từ trí nhớ, tự tạo ví dụ khác và dự đoán kết quả khi đổi một điều kiện | Có gợi ý đối chiếu cùng tiêu chí nhận biết đã giải thích đúng |

Một vòng học phải tạo ra **bản giải thích đầu tiên, danh sách chỗ vướng và bản đã sửa**. Đọc thuộc đoạn giải thích mẫu chưa hoàn thành vòng học. Người học có thể trình bày bằng lời nói, chữ viết hoặc sơ đồ; hình thức không thay thế việc kiểm tra nội dung.

### Yêu cầu khi viết bài giải thích

- Chọn một hoặc vài khái niệm trọng tâm để thực hành; không biến mọi đoạn thành cùng một mẫu câu hỏi. Roadmap hướng dẫn cách học, glossary hỗ trợ tra cứu; hai loại này không cần bài giảng dài như bài chuyên sâu.
- Đưa diễn giải bằng ngôn ngữ quen thuộc trước, rồi nối rõ sang thuật ngữ, đầu vào, thành phần, bước xử lý và đầu ra chính xác. Mỗi ký hiệu quan trọng trong ví dụ phải có nghĩa.
- Nếu dùng ví von, nêu điểm tương ứng và giới hạn: ví von giúp hình dung phần nào, phần nào vẫn phải dựa vào mô tả kỹ thuật. Không gán ý thức hoặc khả năng tự kiểm chứng cho hệ thống chỉ vì dùng hình ảnh con người.
- Có ví dụ nhỏ và ít nhất một biến thể hoặc phản ví dụ cho khái niệm trọng tâm. Người học phải dự đoán được điều thay đổi và giải thích nguyên nhân, thay vì chỉ thay số vào công thức.
- Gắn chỗ vướng thường gặp với mục cần đọc lại. Tách câu hỏi tự làm khỏi gợi ý/đáp án, ưu tiên phần đối chiếu thu gọn để người học thử trước khi xem.
- Sau khi xem đối chiếu, yêu cầu viết lại bằng lời của người học và kiểm tra thêm tình huống mới. Đáp án mẫu là mốc kiểm tra, không phải đoạn cần chép thuộc.
- Nếu dùng AI làm người hỏi hoặc góp ý, tự viết bản giải thích trước; kiểm tra góp ý bằng nguồn, phép tính hoặc kết quả thực nghiệm. Một lời giải thích trôi chảy chưa thay thế bằng chứng.

### Tiêu chí nhận biết đã hiểu

Một phần thực hành đạt yêu cầu khi người học giải thích được **khái niệm giải quyết việc gì, cơ chế đi từ đầu vào tới đầu ra, vì sao từng bước cần thiết và khi nào lời giải thích không còn áp dụng**. Người học cần chỉ ra được lỗi trong một phát biểu sai, xử lý một ví dụ khác và biết tìm nguồn kiểm chứng phần chưa chắc.

Đơn giản hóa ngôn ngữ vẫn phải giữ điều kiện áp dụng, trade-off và failure mode. Không dùng số từ, thời gian nói hoặc việc nhớ tên thuật ngữ làm bằng chứng duy nhất rằng đã hiểu. Xem cách áp dụng trong [lộ trình AI](ai/roadmap.md).

## Glossary và điều hướng

- Mỗi chủ đề có đúng một `glossary.md` cấp cao nhất.
- Mỗi file trong chủ đề liên kết tới glossary gần đầu tài liệu.
- Mỗi chủ đề có `roadmap.md` chứa learning path và mục lục có thể bấm được.
- Nội dung trùng phạm vi phải chọn một tài liệu canonical và liên kết về tài liệu đó.

## Nguồn và phiên bản

- Ưu tiên tiêu chuẩn, RFC, tài liệu dự án hoặc tài liệu nhà cung cấp chính thức.
- Khẳng định về version, default, giới hạn, deprecation hoặc hành vi production phải có nguồn.
- `content_updated` chỉ cho biết file được cập nhật.
- Chỉ điền `last_verified` và đặt `review_status: verified` sau khi đã đối chiếu nguồn cho các khẳng định quan trọng.
- Nếu chưa bắt đầu kiểm chứng, giữ `review_status: needs_review`; dùng `in_review` trong lúc đối chiếu và chưa đủ bằng chứng để đặt `verified`. Không suy diễn trạng thái từ Git hoặc ngày sửa file.
- `source_count` đếm số lần xuất hiện URL HTTP(S) trong thân bài theo script đồng bộ, không phải số nguồn độc lập, nguồn chính thức hoặc khẳng định đã được kiểm chứng.

## Definition of Done

Với cơ chế trọng tâm, giải thích ràng buộc → lựa chọn thiết kế → hành vi → chi phí chuyển đi, đặt cạnh một phương án thay thế và nêu khi nào lựa chọn khác phù hợp hơn. Tách fact từ nguồn, hệ quả suy luận và ý định thiết kế có dẫn chứng. Mỗi chủ đề có tình huống mới để người học tự dựng giả thuyết cạnh tranh, so giải pháp, dự đoán, nêu rủi ro và thiết kế phép kiểm chứng/điều kiện đổi quyết định theo [khung suy luận](learning_framework.md). Không chỉ yêu cầu nhắc lại nội dung đã đọc.

Với bài internals, phải lần được một yêu cầu qua cấu trúc dữ liệu và các trạng thái, nêu ranh giới bảo đảm, ít nhất một điểm lỗi cùng cách quan sát. Phần Feynman có dự đoán, phát biểu sai để bác bỏ và biến thể mới; đáp án tách khỏi nhiệm vụ. Roadmap ghi riêng độ bao phủ, kiểm chứng nguồn và việc đã/chưa chạy thực nghiệm. Benchmark phải có môi trường, dữ liệu, settings và điều kiện đo; không dùng số hiệu năng không nguồn làm bảo đảm chung.

Definition of Done chi tiết và quy trình đóng góp nằm tại [Hướng dẫn đóng góp](contributing.md). Với bài giải thích khái niệm, phần Feynman phải có nhiệm vụ tự giảng, cách tìm/học lại chỗ vướng và phép đối chiếu trên tình huống mới. Mọi thay đổi phải vượt qua `scripts/Test-Docs.ps1 -Strict` và build website ở chế độ strict; hai kiểm tra này xác nhận cấu trúc/build, không tự xác nhận chất lượng giải thích hoặc mức hiểu của người học.

Theo [kế hoạch bổ sung toàn dự án](MAINTENANCE_BACKLOG.md#ke-hoach-bo-sung-toan-du-an-va-review-oc-lap), mỗi topic lớn phải qua [một agent review độc lập](contributing.md#review-oc-lap-sau-moi-topic-lon), sửa các finding chặn Definition of Done và được kiểm tra lại trên bản nội dung hiện tại. Review được chấp nhận, nguồn đã đối chiếu, lab đã chạy và năng lực người học là các trục bằng chứng riêng; không dùng một trục để tự đánh dấu các trục còn lại hoàn thành.
