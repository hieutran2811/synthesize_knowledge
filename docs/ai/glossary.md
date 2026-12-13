---
title: "Glossary AI"
topic: ai
level: mixed
review_status: needs_review
content_updated: 2026-11-02
last_verified: null
version_scope: "Thuật ngữ chung của ML, deep learning và ứng dụng LLM"
source_count: 1
---

# Glossary AI

Thuật ngữ được giải thích theo phạm vi của chủ đề này. Xem [roadmap](roadmap.md) để chọn lộ trình và [tổng quan](ai_knowledge.md) để liên hệ các khái niệm.

Khi học theo [phương pháp Feynman](../rule.md), hãy thử tự giải thích thuật ngữ trước khi tra bảng. Sau khi tra, quay về bài có cơ chế/ví dụ, rồi đặt một tình huống khác; nhớ được một dòng định nghĩa chưa đủ để kiểm tra mức hiểu.

## Các khái niệm nền tảng

**Model (mô hình học máy)** là cách tính/quy tắc cùng các giá trị đang dùng để tạo dự đoán từ đầu vào. Ví dụ tự dựng `thời gian = 2 × số sản phẩm + 5`: nhận 3 sản phẩm, trả dự đoán 11 phút. Đọc [bài giải thích model từ đầu](ai_knowledge.md) để hiểu dữ liệu, cách học và phần mềm chạy nó liên hệ ra sao.

| Thuật ngữ | Giải thích bằng ví dụ trên |
|---|---|
| Input/output | Đầu vào/đầu ra: nhận số sản phẩm, trả số phút dự đoán |
| Algorithm | Thuật toán: quy trình các bước để giải quyết một việc; thuật toán học dùng dữ liệu để tìm cách dự đoán |
| Dataset | Tập dữ liệu: nhiều quan sát, ví dụ bảng số sản phẩm và thời gian đo được |
| Sample/example | Mẫu: một quan sát trong dataset, ví dụ một lần đóng gói 3 sản phẩm mất 11 phút |
| Feature | Đặc trưng: thông tin có thể dùng làm đầu vào, ở đây là số sản phẩm |
| Label/target | Nhãn/giá trị đích: đáp án quan sát được để học hoặc đánh giá, ở đây là thời gian thật |
| Task | Nhiệm vụ: việc muốn hệ thống làm, như dự báo số phút hoặc phân loại ticket |
| Parameter | Tham số: giá trị được điều chỉnh trong model; ở đây là hệ số 2 và phần cộng 5 |
| Training | Huấn luyện: dùng dữ liệu để tìm/cập nhật các tham số hoặc phần được học của model |
| Inference | Chạy model với đầu vào để tạo dự đoán bằng phần đã học hiện có |
| Prediction | Dự đoán: đầu ra của model, như 11 phút; chưa phải xác nhận thời gian thực tế |
| Loss | Hàm mất mát: cách tính mức sai của dự đoán để dùng làm mục tiêu khi học |
| Metric | Chỉ số đánh giá: phép đo chất lượng đã chọn, ví dụ sai lệch trung bình bao nhiêu phút |
| Score | Điểm số model hoặc bước xử lý tạo ra; cần biết ý nghĩa/thang đo trước khi sử dụng |
| Threshold | Ngưỡng: mốc chuyển score thành quyết định, như cảnh báo khi score ít nhất 0.8 |

Các định nghĩa dùng theo phạm vi học máy của [Google Machine Learning Glossary](https://developers.google.com/machine-learning/glossary); ví dụ đóng gói là dữ liệu minh họa của repository. Loss dùng để tối ưu, metric dùng để đánh giá; hai vai trò có thể dùng cùng một công thức nhưng không mặc định đồng nghĩa.

## Thuật ngữ theo chủ đề

| Thuật ngữ | Nghĩa tiếng Việt | Giải thích ngắn |
|---|---|---|
| AI | Trí tuệ nhân tạo | Lĩnh vực xây hệ thống nhận dạng, suy luận, dự đoán, lập kế hoạch hoặc tạo nội dung. |
| Agent | Tác nhân | Hệ thống dùng model chọn các bước/tool để hoàn thành nhiệm vụ trong giới hạn được cấp. |
| Attention | Cơ chế chú ý | Kết hợp các biểu diễn theo trọng số được tính từ quan hệ query/key. |
| Backpropagation | Lan truyền ngược | Tính gradient qua đồ thị bằng chain rule. |
| Baseline | Mốc so sánh | Giải pháp ban đầu để xác định thay đổi có tạo giá trị không. |
| Batch | Lô mẫu | Nhóm dữ liệu xử lý trong một bước tính toán. |
| BM25 | Hàm xếp hạng từ khóa | Chấm độ liên quan dựa trên thống kê thuật ngữ và độ dài tài liệu. |
| Calibration | Hiệu chỉnh độ tin cậy | Mức phù hợp giữa xác suất dự đoán và tần suất đúng quan sát được. |
| Causal mask | Mặt nạ nhân quả | Ngăn vị trí đang dự đoán nhìn vào token tương lai. |
| Checkpoint | Điểm lưu trạng thái | Artifact để đánh giá, phục hồi hoặc tiếp tục training. |
| Chunk | Đoạn dữ liệu | Đơn vị được chia từ tài liệu để index và truy xuất. |
| Concept drift | Trôi quan hệ mục tiêu | Quan hệ giữa đầu vào và mục tiêu thay đổi. |
| Context | Ngữ cảnh đầu vào | Thông tin model nhận trong một lần xử lý, như câu hỏi, lịch sử và đoạn tài liệu được chọn. |
| Context window | Cửa sổ ngữ cảnh | Giới hạn thông tin model có thể xử lý theo hợp đồng của model/runtime. |
| Cross-validation | Kiểm định chéo | Đánh giá qua nhiều lượt chia train/validation thích hợp với dữ liệu. |
| Data drift | Trôi dữ liệu | Phân phối đầu vào thay đổi so với mốc tham chiếu. |
| Data leakage | Rò rỉ thông tin đánh giá | Dùng thông tin khi xây model mà lúc dự đoán thực tế không có. |
| Decode | Sinh tiếp token | Giai đoạn tạo token đầu ra sau khi xử lý prompt. |
| Deep learning | Học sâu | ML dùng neural network nhiều tầng để học biểu diễn. |
| Embedding | Biểu diễn vector | Vector học được cho token, câu, tài liệu hoặc đối tượng khác. |
| Epoch | Lượt qua tập dữ liệu | Một vòng qua tập training theo cách lấy mẫu đã chọn. |
| Eval | Đánh giá | Bộ dữ liệu, tiêu chí và quy trình đo hành vi/chất lượng hệ thống. |
| Feynman technique | Học bằng cách giảng lại | Tự giải thích, tìm chỗ vướng, học lại và viết lại/vận dụng; đây là cách học của người đọc, không phải thuật toán training model. |
| Fine-tuning | Tinh chỉnh model | Huấn luyện tiếp model có sẵn cho mục tiêu hoặc dữ liệu cụ thể. |
| Generative AI | AI tạo sinh | Model/hệ thống tạo nội dung như văn bản, ảnh, âm thanh. |
| Gradient | Đạo hàm theo tham số | Thông tin về hướng thay đổi cục bộ của hàm mục tiêu. |
| Groundedness | Mức được nguồn hỗ trợ | Mức khẳng định trong đầu ra được context cung cấp hỗ trợ. |
| Hallucination | Nội dung bịa/sai căn cứ | Đầu ra có vẻ hợp lý nhưng sai hoặc không được nguồn hỗ trợ. |
| Hyperparameter | Siêu tham số | Cấu hình quá trình học/model được chọn ngoài bước học trọng số. |
| KV cache | Bộ nhớ key/value | Lưu key/value token đã xử lý để giảm tính lại khi sinh tự hồi quy. |
| Learning rate | Tốc độ học | Cỡ bước cập nhật tham số của optimizer. |
| Layer | Tầng/lớp trong mạng | Một bước biến đổi nhận các số đầu vào rồi tạo các số đưa sang bước kế tiếp. |
| LLM | Model ngôn ngữ lớn | Model ngôn ngữ quy mô lớn; nhiều model ứng dụng có khả năng sinh văn bản. |
| LLM-as-a-judge | Model làm người chấm | Dùng LLM đánh giá đầu ra theo rubric, cần kiểm tra bias và đối chiếu. |
| LoRA | Thích nghi hạng thấp | Học cập nhật trọng số qua các ma trận hạng thấp. |
| Machine learning | Học máy | Xây model từ dữ liệu để dự đoán hoặc tìm cấu trúc. |
| MLOps | Vận hành vòng đời ML | Quản lý dữ liệu, training, triển khai, theo dõi và thay đổi model. |
| Model | Mô hình học máy | Cách tính/quy tắc và bộ giá trị cụ thể để biến đầu vào thành dự đoán; xem [ví dụ từ đầu](ai_knowledge.md). |
| Model architecture | Cấu trúc model | Cách sắp xếp các phép tính/thành phần; ví dụ một công thức tuyến tính hoặc cách nối các tầng mạng neural. |
| Model artifact | Bản lưu model | File/trạng thái cùng cấu hình cần thiết để nạp lại model; không mặc định gồm toàn bộ ứng dụng. |
| Neural network | Mạng nơ-ron | Model gồm các đơn vị tính toán nối nhau thành các tầng; weight/bias là những giá trị có thể được học. |
| Optimizer | Thuật toán tối ưu | Dùng gradient/trạng thái để cập nhật tham số. |
| Overfitting | Học quá khớp | Khớp dữ liệu train nhưng tổng quát kém sang dữ liệu mới. |
| PEFT | Tinh chỉnh ít tham số | Nhóm phương pháp chỉ huấn luyện một phần nhỏ tham số. |
| Precision | Độ chính xác dự đoán dương | Tỷ lệ đúng trong các dự đoán dương của lớp được xét. |
| Prefill | Xử lý prompt ban đầu | Giai đoạn tính biểu diễn từ các token đầu vào trước decode. |
| Preprocessing | Tiền xử lý | Chuẩn bị/chuyển dữ liệu đầu vào sang dạng model sử dụng; bước học trạng thái phải fit đúng tập dữ liệu. |
| Pretraining | Tiền huấn luyện | Học model nền trước khi điều chỉnh cho nhiệm vụ/hành vi cụ thể. |
| Prompt | Đầu vào hướng dẫn | Nhiệm vụ, context, dữ liệu và ví dụ cung cấp cho model. |
| Prompt injection | Chèn chỉ dẫn ngoài ý muốn | Input/tài liệu làm model lệch khỏi hướng dẫn hoặc phạm vi tác vụ. |
| Quantization | Lượng tử hóa | Biểu diễn số với độ chính xác thấp hơn nhằm giảm tài nguyên. |
| RAG | Sinh có tăng cường truy xuất | Kết hợp dữ liệu truy xuất với model sinh. |
| Recall | Độ bao phủ | Phần mẫu dương thực sự được phát hiện trong nhiệm vụ phân loại. |
| Recall@k | Độ bao phủ top-k | Phần tài liệu liên quan có mặt trong k kết quả đầu. |
| Regularization | Điều chuẩn | Biện pháp hạn chế overfitting khi học. |
| Reinforcement learning | Học tăng cường | Học chính sách hành động thông qua reward và tương tác. |
| Reranking | Xếp hạng lại | Chấm lại candidate set để chọn kết quả liên quan hơn. |
| Retrieval | Truy xuất | Tìm các mục dữ liệu liên quan đến yêu cầu. |
| Runtime | Phần mềm chạy model/tác vụ | Nạp và thực hiện phép tính, quản lý tài nguyên hoặc gọi tool theo thiết kế ứng dụng. |
| Self-supervised learning | Học tự giám sát | Tạo tín hiệu mục tiêu từ chính dữ liệu. |
| SFT | Tinh chỉnh có giám sát | Học từ ví dụ đầu vào–đầu ra mong muốn. |
| Structured output | Đầu ra có cấu trúc | Đầu ra theo hợp đồng như schema; vẫn cần kiểm tra nội dung. |
| Temperature | Nhiệt độ lấy mẫu | Hệ số điều chỉnh phân phối token khi sampling. |
| Token | Đơn vị mã hóa | Đơn vị tokenizer ánh xạ thành ID, không nhất thiết là một từ. |
| Tokenizer | Bộ mã hóa văn bản | Chuyển văn bản thành dãy ID token phù hợp với model. |
| Tool calling | Gọi công cụ | Model đề xuất tool/args, runtime kiểm tra và thực thi. |
| Transformer | Kiến trúc dùng attention | Kết hợp attention với các thành phần biểu diễn vị trí và biến đổi khác. |
| Validation set | Tập chọn cấu hình | Dữ liệu dùng chọn model/hyperparameter/threshold, tách khỏi test cuối. |
| Train set | Tập huấn luyện | Phần dữ liệu dùng để học model và trạng thái tiền xử lý. |
| Test set | Tập kiểm thử cuối | Dữ liệu giữ riêng để đánh giá, không dùng liên tục để chọn model hoặc cấu hình. |
| Vector search | Tìm kiếm vector | Truy xuất theo độ gần trong không gian embedding. |
| Workflow | Luồng xử lý | Các bước điều phối được quy định bằng code. |

## Thuật ngữ trong cơ chế chi tiết

| Thuật ngữ | Nghĩa và vai trò | Giải thích cơ chế |
|---|---|---|
| Activation | Hàm biến đổi sau tổng có trọng số; phi tuyến giúp mạng biểu diễn quan hệ ngoài một phép affine | [Deep learning](fundamentals/deep_learning.md) |
| Autograd | Cơ chế ghi quan hệ phép tính và tự tính gradient theo đồ thị | [Deep learning](fundamentals/deep_learning.md) |
| Bias | Tham số dịch trong `Wx+b`, được học cùng weight | [Deep learning](fundamentals/deep_learning.md) |
| Causal language model | Model dự đoán token kế tiếp bằng prefix được phép nhìn | [LLM](llm/llm_fundamentals.md) |
| Chain rule | Quy tắc kết hợp đạo hàm các hàm hợp, nền tảng của backpropagation | [Deep learning](fundamentals/deep_learning.md) |
| Chat template | Quy tắc serialize role/message thành token theo format model đã học | [LLM](llm/llm_fundamentals.md) |
| Cross-attention | Q từ một nguồn, K/V từ nguồn khác | [Deep learning](fundamentals/deep_learning.md) |
| Cross-encoder | Model đọc cặp query/document cùng lượt để chấm mức liên quan | [RAG](applications/rag.md) |
| Few-shot | Đưa một số ví dụ nhiệm vụ vào context khi inference | [Prompting](llm/prompting.md) |
| Fit/transform | Fit học trạng thái phép biến đổi; transform áp trạng thái đó lên dữ liệu | [Machine learning](fundamentals/machine_learning.md) |
| Hidden layer | Tầng trung gian tạo biểu diễn, không phải nhãn trực tiếp của dataset | [Deep learning](fundamentals/deep_learning.md) |
| Idempotency key | Định danh cùng ý định thao tác để hệ thống hỗ trợ chống thực thi lặp khi retry | [Agent](applications/agents.md) |
| LM head | Phép chiếu biểu diễn model thành logits trên vocabulary | [LLM](llm/llm_fundamentals.md) |
| Logit | Điểm thô trước khi chuyển thành phân phối như softmax | [Deep learning](fundamentals/deep_learning.md) |
| Neuron | Đơn vị tính tổng có trọng số, bias và thường có activation | [Deep learning](fundamentals/deep_learning.md) |
| Observation | Kết quả tool/hệ thống trả về để agent chọn bước tiếp theo | [Agent](applications/agents.md) |
| Q/K/V | Các biểu diễn query/key/value được tạo bằng phép chiếu học được trong attention | [Deep learning](fundamentals/deep_learning.md) |
| Residual connection | Cộng đầu vào với phần biến đổi có shape tương thích | [Deep learning](fundamentals/deep_learning.md) |
| Schema validation | Kiểm tra hình dạng, kiểu và ràng buộc dữ liệu; chưa chứng minh nội dung đúng | [Prompting](llm/prompting.md) |
| Self-attention | Tính Q/K/V từ cùng một chuỗi biểu diễn | [Deep learning](fundamentals/deep_learning.md) |
| Softmax | Chuẩn hóa một tập logits thành các giá trị dương tổng bằng 1 | [Deep learning](fundamentals/deep_learning.md) |
| Tensor/shape | Mảng số nhiều chiều và kích thước của từng chiều | [Deep learning](fundamentals/deep_learning.md) |
| Training-serving skew | Khác biệt cách tạo dữ liệu giữa huấn luyện và phục vụ | [Machine learning](fundamentals/machine_learning.md) |
| Weight | Hệ số được học để quyết định đầu vào đóng góp vào phép tính ra sao | [Deep learning](fundamentals/deep_learning.md) |

## Đọc sâu theo nhóm

- Dữ liệu và metric: [Machine learning](fundamentals/machine_learning.md).
- Neural network và attention: [Deep learning](fundamentals/deep_learning.md).
- Token, context và fine-tuning: [LLM fundamentals](llm/llm_fundamentals.md).
- Truy xuất và tool: [RAG](applications/rag.md), [Agent](applications/agents.md).
- Đánh giá end-to-end: [AI Production](production/evaluation_operations.md).
