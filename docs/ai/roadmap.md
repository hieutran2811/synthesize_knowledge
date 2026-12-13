---
title: "AI – Lộ trình từ nền tảng đến ứng dụng production"
topic: ai
level: mixed
review_status: needs_review
content_updated: 2026-12-10
last_verified: null
version_scope: "Kiến thức nền tảng; không gắn với SDK hoặc model cụ thể"
source_count: 0
---

# AI – Lộ trình từ nền tảng đến ứng dụng production

> Thuật ngữ: [Glossary AI](glossary.md) · Bắt đầu: [Tổng quan AI](ai_knowledge.md).

> **Trạng thái rà soát 2026-12-10:** dấu ✅ trong mục lục chỉ cho biết đã có nội dung; chưa xác nhận đạt Definition of Done. Ma trận I01–I16 chưa được lập cho chủ đề này; cần rà từng cơ chế, bằng chứng và bài Feynman theo [khung chung](../learning_framework.md). Xem [kết quả audit](../MAINTENANCE_BACKLOG.md#ra-soat-rule-ngay-2026-12-10).

Nếu chưa biết **model** là gì, bắt đầu bằng [ví dụ model đóng gói](ai_knowledge.md): model là cách tính dự đoán từ đầu vào; training tìm các giá trị cho cách tính, inference dùng chúng để tính cho trường hợp mới. Sau đó đọc nhóm khái niệm nền tảng ở đầu [glossary](glossary.md) trước khi theo các nhánh dưới đây.

Chủ đề này dành cho kỹ sư muốn hiểu cách AI học từ dữ liệu và xây ứng dụng có thể đo chất lượng, kiểm soát chi phí, vận hành và khôi phục khi có lỗi. Phạm vi gồm machine learning, deep learning và ứng dụng LLM; computer vision, speech và reinforcement learning được giới thiệu ở mức định hướng.

## Kiến thức đầu vào

- Biết lập trình, đọc JSON, gọi HTTP API và sử dụng Git.
- Với ML/deep learning: ôn vector, ma trận, đạo hàm và xác suất cơ bản; Python giúp thực hành thuận tiện.
- Với ứng dụng LLM: hiểu authentication, database, timeout và logging. Có thể bắt đầu bằng nhánh ứng dụng rồi quay lại toán sau.

## Learning path theo mục tiêu

| Mục tiêu | Thứ tự đọc | Kết quả cần đạt |
|---|---|---|
| Hiểu AI từ đầu | [Tổng quan](ai_knowledge.md) → [ML](fundamentals/machine_learning.md) → [Deep learning](fundamentals/deep_learning.md) → [LLM](llm/llm_fundamentals.md) | Phân biệt training/inference, chọn metric và nhận ra data leakage |
| Backend tích hợp AI | [Tổng quan](ai_knowledge.md) → [LLM](llm/llm_fundamentals.md) → [Prompting](llm/prompting.md) → [RAG](applications/rag.md) → [Production](production/evaluation_operations.md) | Xây API trả lời có nguồn và biết từ chối khi thiếu dữ liệu |
| Xây agent | Nhánh backend → [Agent và tool calling](applications/agents.md) → bài thực hành bên dưới | Kiểm soát quyền, vòng lặp, retry và tác dụng phụ |
| ML Engineer | [ML](fundamentals/machine_learning.md) → [Deep learning](fundamentals/deep_learning.md) → [LLM và fine-tuning](llm/llm_fundamentals.md) → [Production](production/evaluation_operations.md) | So sánh baseline, version dữ liệu/model và thiết kế rollback |

## Bản đồ nội dung

| Nhóm | Câu hỏi chính | Bài đọc |
|---|---|---|
| Tổng quan | Khi nào bài toán cần AI? | [AI – Tổng hợp kiến thức](ai_knowledge.md) |
| ML | Model học gì, kiểm chứng ra sao? | [Machine learning](fundamentals/machine_learning.md) |
| Deep learning | Neural network cập nhật trọng số thế nào? | [Deep learning và Transformer](fundamentals/deep_learning.md) |
| LLM | Token, context, inference và fine-tuning khác nhau thế nào? | [LLM fundamentals](llm/llm_fundamentals.md) |
| Prompting | Làm sao mô tả nhiệm vụ và kiểm tra đầu ra? | [Prompting và context](llm/prompting.md) |
| RAG | Tra cứu dữ liệu riêng và dẫn nguồn thế nào? | [RAG](applications/rag.md) |
| Agent | Ai quyết định bước tiếp theo và ai cấp quyền thực thi? | [Agent và tool calling](applications/agents.md) |
| Production | Chất lượng, độ trễ, chi phí và sự cố được đo ra sao? | [Đánh giá và vận hành](production/evaluation_operations.md) |

## Các mốc hiểu cơ chế trước khi làm bài thực hành

Đọc từng bài theo chuỗi: **vấn đề → khái niệm → thành phần → bước xử lý → ví dụ → đánh đổi → lỗi và cách kiểm tra**. Glossary giúp tra thuật ngữ; phần giải thích cơ chế nằm ở bài chuyên sâu tương ứng.

### Học theo phương pháp Feynman

Áp dụng chu trình trong [quy chuẩn Feynman của dự án](../rule.md) cho từng mốc bên dưới:

1. Chọn một câu hỏi nhỏ như “model học gì?” hoặc “RAG đưa tài liệu vào câu trả lời thế nào?”. Đọc phần tương ứng một lần rồi đóng bài.
2. Giảng lại cho một người biết lập trình nhưng chưa học AI. Nếu dùng một thuật ngữ như gradient hoặc embedding, giải thích nó đang làm công việc gì trong ví dụ.
3. Ghi nguyên câu chưa giải thích được; quay lại mục được chỉ trong phần Feynman cuối bài hoặc nguồn gốc để sửa. Không chỉ ghi “chưa hiểu toàn bài”.
4. Viết lại lời giảng, làm biến thể rồi mới mở phần đối chiếu. Nếu vẫn sai, lặp ở chỗ vướng đó trước khi chuyển mốc.

Mỗi bài chuyên sâu có diễn giải cho người mới, câu hỏi tìm lỗ hổng và phần đối chiếu thu gọn. Khi đọc trực tiếp Markdown, dừng trước phần `Đối chiếu sau khi tự làm`; khi xem website, phần này mặc định đóng.

Mẫu ghi chép cho một vòng học:

```text
Khái niệm/câu hỏi đã chọn:
Bản giải thích lần 1 bằng lời của tôi:
Chỗ tôi phải dùng thuật ngữ nhưng chưa giải thích được:
Câu hỏi "vì sao" hoặc bước chưa nối được:
Mục/nguồn đã đọc lại và điều cần sửa:
Bản giải thích lần 2:
Ví dụ mới hoặc điều kiện đã thay đổi:
Dự đoán của tôi → kết quả đối chiếu → phần còn chưa chắc:
```

Ví dụ ghi nhận lỗ hổng tốt: “Tôi nói chat nhớ thông tin nhưng chưa chỉ ra thông tin nằm ở context, DB hay weight”. Từ đó đọc lại **Context, memory và trọng số** trong [LLM](llm/llm_fundamentals.md), sửa lời giải thích, rồi thử trường hợp request sau không gửi lại lịch sử. Tự đặt thêm một trường hợp khác với ví dụ đã đọc để tránh chỉ nhớ đáp án.

### Mốc kiểm tra

| Mốc | Việc cần tự giải thích/làm được | Bài có diễn giải và ví dụ |
|---|---|---|
| Dữ liệu trở thành dự đoán | Phân biệt sample/feature/label; chỉ ra fit và transform; tính precision/recall | [Machine learning](fundamentals/machine_learning.md) |
| Mạng neural thực sự học | Tính forward, loss, chain rule và một bước SGD; giải thích vì sao cần activation | [Deep learning](fundamentals/deep_learning.md) |
| Token kết hợp context | Tạo Q/K/V từ X, tính attention nhỏ, chỉ ra vị trí causal mask | [Deep learning](fundamentals/deep_learning.md) |
| Model sinh câu | Theo dấu ID → embedding → block → logit → token; phân biệt cache và memory | [LLM fundamentals](llm/llm_fundamentals.md) |
| Điều khiển đầu ra | Giải thích few-shot thay context ra sao và vì sao schema đúng chưa đủ | [Prompting](llm/prompting.md) |
| Tìm tri thức ngoài weight | Theo dấu một file qua ingest và một query qua retrieval/rerank/context | [RAG](applications/rag.md) |
| Agent thực thi hành động | Phân biệt đề xuất tool và thực thi; xử lý timeout khi chưa rõ side effect | [Agent](applications/agents.md) |
| Biết hệ thống đã tốt hơn | Tách lỗi nguồn/retrieval/generation, tính metric, đọc trace và chọn rollback | [AI Production](production/evaluation_operations.md) |

Nếu chưa giải thích được một bước bằng đầu vào, phép xử lý và đầu ra cụ thể, quay lại ví dụ của bài đó trước khi chọn thêm framework. Các bài dùng ví dụ số/giả mã để làm rõ nguyên lý; bài thực hành bên dưới mới là nơi ghép thành ứng dụng.

## Bài thực hành: trợ lý tra cứu kho Synthesize Knowledge

**Tình huống:** người đọc hỏi “Khi nào dùng WebSocket thay SSE?” hoặc “RAG khác fine-tuning thế nào?”. Hệ thống trả lời từ tài liệu người dùng được phép đọc, kèm đường dẫn nguồn.

1. **Baseline tìm kiếm:** dùng truy vấn từ khóa trên một tập Markdown nhỏ; lưu câu hỏi, đoạn tìm được và đánh giá thủ công. Chưa cần gọi model.
2. **Bộ đánh giá:** soạn câu hỏi có đáp án, câu thiếu dữ kiện, câu ngoài phạm vi và câu gài chỉ dẫn trong tài liệu. Giữ riêng tập dùng chỉnh sửa và tập kiểm thử cuối.
3. **RAG:** giữ heading khi chia đoạn, gắn `document_id`, `path`, `section`, `content_hash` và quyền truy cập; sinh câu trả lời từ đoạn đã tìm được.
4. **So sánh:** giữ nguyên bộ câu hỏi khi thử keyword, dense hoặc hybrid retrieval. Ghi riêng lỗi tìm kiếm và lỗi sinh câu trả lời.
5. **Vận hành:** thêm deadline, giới hạn token, log đã che dữ liệu nhạy cảm và cấu hình rollback. Thử xóa tài liệu rồi kiểm tra index/cache đã mất nội dung đó.
6. **Mở rộng agent nếu cần:** thêm tool tra cứu trạng thái ingest khi cần luồng nhiều bước. Tool ghi dữ liệu là một phạm vi riêng, có kiểm tra quyền ở backend.

### Tiêu chí hoàn thành

- Giảng lại kiến trúc từ trí nhớ, chỉ rõ dữ liệu đi đâu và mỗi thành phần chịu trách nhiệm gì. Lưu một bản giải thích trước/sau khi sửa cùng các chỗ vướng đã được đối chiếu.
- Giải thích và thử ít nhất một thay đổi như xóa tài liệu, đổi quyền hoặc không đưa đoạn đúng vào context; so dự đoán với hành vi thực tế.
- Mỗi câu trả lời có dẫn nguồn tới đúng tài liệu/đoạn; câu không có bằng chứng nêu rõ thiếu thông tin.
- Kiểm thử với hai người dùng có quyền khác nhau, xác nhận không trả đoạn hoặc cache của người kia.
- Có báo cáo chất lượng trên tập giữ riêng, p50/p95 latency, tỷ lệ timeout và chi phí mỗi câu thành công.
- Có thể quay lại cấu hình model, prompt và index trước đó; các ngưỡng chấp nhận do người làm bài đặt **trước** khi xem kết quả.

## Liên hệ với chủ đề hiện có

- [System Design](../system_design/roadmap.md): capacity, cache, queue và reliability.
- [Elasticsearch](../elasticsearch/roadmap.md), [PostgreSQL](../postgresql/roadmap.md): kiến thức lưu trữ và truy vấn nền tảng.
- [Security](../security/roadmap.md): identity, authorization, quản lý secret và bảo vệ dữ liệu.
- [Spring Boot](../springboot/roadmap.md): triển khai API và tích hợp backend Java.

<!-- AUTO-GENERATED-DOC-INDEX:START -->

## Tài liệu trong chủ đề

- [AI – Tổng hợp kiến thức](ai_knowledge.md)
- [AI Agent – Tool calling, workflow và kiểm soát thực thi](applications/agents.md)
- [RAG – Tìm kiếm tri thức và trả lời có nguồn](applications/rag.md)
- [Deep Learning – Neural network, backpropagation và Transformer](fundamentals/deep_learning.md)
- [Machine Learning – Dữ liệu, huấn luyện và đánh giá](fundamentals/machine_learning.md)
- [Glossary AI](glossary.md)
- [LLM Fundamentals – Token, context, inference và fine-tuning](llm/llm_fundamentals.md)
- [Prompting – Hợp đồng đầu ra và quản lý context](llm/prompting.md)
- [AI Production – Đánh giá chất lượng, chi phí và vận hành](production/evaluation_operations.md)

<!-- AUTO-GENERATED-DOC-INDEX:END -->
