---
title: "AI – Tổng hợp kiến thức"
topic: ai
level: beginner
review_status: needs_review
content_updated: 2026-11-02
last_verified: null
version_scope: "Khái niệm nền tảng; không phụ thuộc model hoặc framework"
source_count: 2
---

# AI – Tổng hợp kiến thức

> Thuật ngữ: [Glossary AI](glossary.md) · Lộ trình: [roadmap.md](roadmap.md).

## Bắt đầu từ model: phần nào thực sự tạo ra dự đoán?

**Model (mô hình học máy)** là một cách tính hoặc tập quy tắc dùng thông tin đầu vào để tạo ra dự đoán. Nó có một dạng xử lý và các giá trị được chọn hoặc học để thực hiện việc đó. Trước khi học, các giá trị có thể chưa phù hợp; sau khi học vẫn cần kiểm tra dự đoán trên dữ liệu mới.

### Một model có thể nhỏ đến mức nào?

Giả sử muốn ước lượng thời gian đóng gói từ số sản phẩm. Chọn cách tính đơn giản:

```text
thời gian dự đoán = a × số sản phẩm + b
```

`a` và `b` là hai giá trị có thể điều chỉnh. Nếu đang dùng `a=2`, `b=5`, ta có một model cụ thể:

```text
Đầu vào: 3 sản phẩm
Cách tính: 2 × 3 + 5
Đầu ra: dự đoán 11 phút
```

Trong ví dụ này, `2` cho biết thời gian tăng thêm cho mỗi sản phẩm và `5` là phần thời gian nền khi số sản phẩm bằng 0. Hai giá trị đó được gọi là **parameter (tham số)**; hệ số nhân `2` là **weight (trọng số)**, phần cộng `5` là **bias (độ dịch)**. Cả dạng phép tính và bộ giá trị đang dùng mới mô tả model; chỉ hai con số rời khỏi cách tính chưa đủ cho biết phải xử lý đầu vào thế nào.

Đây là ví dụ tự dựng để giải thích khái niệm, không phải công thức đóng gói thực tế. Các model khác có thể là cây nhiều điều kiện hoặc mạng tính toán lớn; model không nhất thiết là một công thức một dòng.

### Dữ liệu, cách học và kết quả học khác nhau thế nào?

Giả sử có bảng quan sát minh họa:

| Số sản phẩm | Thời gian đóng gói đo được (phút) |
|---|---|
| 1 | 7 |
| 3 | 11 |
| 5 | 15 |

| Thuật ngữ | Vai trò trong ví dụ |
|---|---|
| Dataset (tập dữ liệu) | Cả bảng quan sát |
| Sample/example (mẫu) | Một hàng, chẳng hạn 3 sản phẩm và 11 phút |
| Feature (đặc trưng đầu vào) | Số sản phẩm đã biết trước khi dự đoán |
| Label/target (nhãn/giá trị đích) | Thời gian thực tế dùng làm đáp án lúc học hoặc kiểm tra |
| Learning algorithm (thuật toán học) | Quy trình tìm `a,b` để dự đoán khớp các quan sát theo mục tiêu đã chọn |
| Training (huấn luyện) | Chạy quy trình học trên dữ liệu để chọn/cập nhật `a,b` |
| Model | Dạng `a × số sản phẩm + b` cùng các giá trị cụ thể đang dùng |
| Inference (chạy dự đoán) | Giữ các giá trị hiện có, đưa số sản phẩm mới vào để tính |
| Prediction (dự đoán) | Kết quả model trả ra, chẳng hạn 11 phút; có thể khác thời gian thật |

`a=2,b=5` khớp ba hàng minh họa, nhưng bảng này chưa kiểm chứng khả năng dự đoán trong thực tế. Cần dữ liệu giữ riêng để xem model có dùng được cho đơn chưa thấy không. Cách liên hệ model, dữ liệu, training và inference được giới thiệu trong [Google: Supervised Learning](https://developers.google.com/machine-learning/intro-to-ml/supervised).

Ví dụ đưa vào 4 sản phẩm, model hiện tại dự đoán `2 × 4 + 5 = 13` phút. Đây là tính cho một đầu vào mới; chưa có thời gian đo thật để khẳng định dự đoán đúng. Thêm một hàng vào bảng dữ liệu cũng chưa tự đổi hai hệ số: ứng dụng cần chạy lại bước học/cập nhật nếu muốn model thay đổi từ quan sát đó.

### Model nằm ở đâu khi chạy phần mềm?

Một chương trình đọc đầu vào, nạp cấu hình và các giá trị cần cho model rồi thực hiện phép tính. **Model artifact** là các file/trạng thái được lưu để nạp lại model; **runtime** là phần mềm thực hiện việc chạy. Tùy hệ thống, cần thêm dữ liệu xử lý đầu vào và cấu hình tương thích; chỉ có một file mang tên model chưa cho biết toàn bộ ứng dụng hoạt động ra sao.

Ứng dụng AI còn nhận yêu cầu, kiểm tra quyền, chuẩn bị dữ liệu và quyết định cách dùng kết quả. Trong ví dụ đóng gói, model dự đoán số phút; ứng dụng mới quyết định có hiển thị dự đoán cho khách hay chuyển một đơn bất thường sang xử lý thủ công.

Đọc tiếp theo thứ tự: model và dữ liệu ở phần này → nhiệm vụ AI bên dưới → [Machine learning](fundamentals/machine_learning.md) để hiểu cách học/đánh giá → [Deep learning](fundamentals/deep_learning.md) để hiểu model dạng mạng neural.

## 1. AI giải quyết bài toán gì?

Artificial intelligence (trí tuệ nhân tạo) là lĩnh vực xây dựng hệ thống thực hiện những nhiệm vụ như nhận dạng, dự đoán, lập kế hoạch và tạo nội dung. Một hệ thống AI có thể dùng quy tắc, tìm kiếm, tối ưu hoặc model học từ dữ liệu.

**Machine learning (ML, học máy)** xây model từ ví dụ thay vì viết hết các quy tắc. **Deep learning (học sâu)** là nhánh ML dùng **neural network (mạng nơ-ron)**: mạng các đơn vị tính toán nối với nhau thành nhiều tầng. **Generative AI (AI tạo sinh)** tạo nội dung như văn bản, ảnh hoặc âm thanh; **LLM (Large Language Model, mô hình ngôn ngữ lớn)** là một nhóm model ngôn ngữ trong lĩnh vực này.

```text
AI
├── Quy tắc, tìm kiếm, lập kế hoạch, tối ưu
└── Machine learning
    ├── Linear models, trees, clustering, ...
    └── Deep learning
        ├── Model nhận dạng, dự đoán
        └── Model sinh: ngôn ngữ, ảnh, âm thanh, ...
```

Sơ đồ chỉ để định hướng; model ngôn ngữ và model sinh cũng có các phương pháp ngoài deep learning. Một sản phẩm thường kết hợp nhiều kỹ thuật: quy tắc xác thực, ML xếp hạng và LLM diễn đạt kết quả.

### Model, thuật toán và ứng dụng AI khác nhau ở đâu?

**Thuật toán học** là quy trình tìm model từ dữ liệu. **Model** là phần tính dự đoán, như phép tính với `a=2,b=5` đã đi qua ở đầu bài. **Ứng dụng AI** ghép phần này với dữ liệu, API, giao diện, quyền truy cập và quy tắc nghiệp vụ.

Ví dụ hệ thống phân tuyến ticket hỗ trợ: thuật toán học tạo **classifier (model phân loại)**; classifier nhận các thông tin đầu vào và cho **score (điểm số)** từng nhóm. Ứng dụng kiểm tra đầu vào, gọi classifier, chọn nhóm rồi chuyển ticket. Model không tự giữ transaction, đăng nhập người dùng hoặc biết nhóm hỗ trợ nào còn hoạt động nếu không có hệ thống xung quanh.

Hai hệ thống dùng cùng model có thể có chất lượng khác nhau vì một bên đưa đủ tài liệu đúng, bên kia đưa nguồn cũ hoặc thiếu context. Khi sửa lỗi, cần chỉ ra thành phần gây lỗi thay vì gọi chung là “AI không hiểu”.

### Giải thích cho người mới

Hãy hình dung công việc phân loại thư: có thể viết sẵn các điều kiện, hoặc dùng nhiều thư đã gán nhãn để tìm một cách phân loại phù hợp. Với ML, “học” là quá trình tìm các giá trị/quy tắc trong model từ ví dụ; khi gặp thư mới, model dùng phần đã học để dự đoán. Ứng dụng xung quanh vẫn phải đọc thư, kiểm tra quyền và chuyển kết quả đến đúng nơi.

Ví dụ này giúp phân biệt **cách học, model và hệ thống sử dụng model**. Nó không có nghĩa model hiểu trách nhiệm như nhân viên hay mỗi ví dụ cũ được lưu thành một quy tắc riêng. Phần kỹ thuật bên dưới xác định cụ thể dữ liệu, tham số và bước xử lý.

## 2. Các loại nhiệm vụ

| Nhiệm vụ | Ví dụ trong backend | Đầu ra và cách kiểm chứng |
|---|---|---|
| Phân loại | Gán nhóm ticket hỗ trợ | Nhãn; precision/recall theo nhóm |
| Hồi quy | Dự báo thời gian giao hàng | Con số; sai số theo khu vực/thời gian |
| Tìm kiếm/xếp hạng | Tìm bài kỹ thuật liên quan | Danh sách; mức liên quan trong top-k |
| Sinh nội dung | Tóm tắt tài liệu, soạn câu trả lời | Văn bản; độ đúng, đủ và có căn cứ |

Reinforcement learning (học tăng cường) học chính sách hành động thông qua reward và tương tác. Hướng này có thêm bài toán khám phá và ảnh hưởng của chuỗi hành động; tài liệu chưa đi sâu vào thuật toán RL.

### Phân loại, hồi quy, tìm kiếm và sinh nội dung cần cơ chế nào?

- **Phân loại:** chọn trong các nhãn đã định. Ticket vào billing/technical; backend cần xử lý cả trường hợp không đủ dữ kiện hoặc nhãn mới chưa có trong model.
- **Hồi quy:** ước lượng con số như thời gian giao. Đầu ra không tự tạo thành cam kết SLA; phải đo sai số và trường hợp nằm ngoài dữ liệu đã học.
- **Tìm kiếm:** xếp hạng đối tượng có sẵn theo query. Kết quả là tài liệu/đoạn nguồn, chưa phải câu trả lời tổng hợp.
- **Sinh nội dung:** tạo chuỗi mới theo điều kiện đầu vào. Có thể diễn giải và kết hợp dữ liệu nhưng cần kiểm tra độ đúng, đủ và nguồn hỗ trợ.

Sản phẩm có thể nối các bước: tìm tài liệu liên quan → chọn đoạn → sinh trả lời → kiểm tra nguồn. Nhiệm vụ nào cần nhãn, metric và failure mode của nhiệm vụ đó; không dùng một điểm “độ chính xác AI” cho mọi khâu.

## 3. Training và inference

**Training** tìm tham số để giảm hàm mất mát trên dữ liệu huấn luyện. **Inference** dùng model đã có để xử lý đầu vào mới. Với ứng dụng LLM, gửi prompt thường là inference; lịch sử chat không tự động trở thành một lần cập nhật trọng số.

```text
Training:  dữ liệu → chuẩn bị → tối ưu tham số → model artifact
Inference: yêu cầu → tiền xử lý → model artifact → hậu xử lý → kết quả
```

Một phiên bản ứng dụng AI còn gồm **preprocessing (tiền xử lý)** để chuẩn bị đầu vào và code điều phối. Với LLM, còn có **tokenizer (bộ mã hóa văn bản thành các đơn vị số)**, **prompt (yêu cầu/hướng dẫn cùng dữ liệu đưa vào)**, tài liệu tra cứu và **decoding (cách chọn phần văn bản sinh tiếp)**. Đổi một thành phần có thể đổi hành vi dù model giữ nguyên.

### Ví dụ xuyên suốt: phân nhóm ticket

```text
Giai đoạn chuẩn bị:
Ticket cũ + nhóm do người xử lý xác nhận
  → tách train/validation/test theo kịch bản triển khai
  → tạo biểu diễn → học classifier → đo trên tập giữ riêng

Lúc phục vụ:
Ticket mới → cùng cách tạo biểu diễn → classifier score
           → threshold/quy tắc phân tuyến → nhóm hoặc xử lý thủ công

Sau khi có kết quả thật:
Nhóm xử lý xác nhận → nối với dự đoán đã lưu → theo dõi chất lượng
```

“Cùng cách tạo biểu diễn” nghĩa là dùng đúng preprocessing hoặc encoder tương thích với model. Viết câu hỏi vào chatbot không giống quá trình huấn luyện classifier trên nhãn; một bên thay đầu vào inference, một bên cập nhật tham số.

Nếu dùng LLM cho cùng nhiệm vụ, ứng dụng có thể gửi định nghĩa nhãn và ticket trong prompt rồi kiểm tra JSON đầu ra. Nếu có nhiều ví dụ gán nhãn tốt và cần điều chỉnh hành vi, có thể nghiên cứu fine-tuning sau khi đã có baseline/eval. Cách nào phù hợp phải đo bằng cùng dữ liệu đại diện và chi phí vận hành.

## 4. Chọn cách giải theo yêu cầu

| Yêu cầu | Phương án khởi đầu | Điều cần đánh đổi |
|---|---|---|
| Kiểm tra định dạng mã đơn hàng | Quy tắc/regex | Dễ kiểm chứng; cần cập nhật khi định dạng đổi |
| Dự đoán từ bảng dữ liệu có nhãn | ML baseline đơn giản | Cần dữ liệu đại diện và theo dõi drift |
| Trích xuất ý chính từ văn bản | LLM + kiểm tra đầu ra | Linh hoạt; có thể bỏ sót hoặc thêm thông tin |
| Hỏi tài liệu riêng thay đổi thường xuyên | Search hoặc RAG | Cần quản lý index, nguồn và quyền truy cập |
| Chuỗi tác vụ không biết trước mọi bước | Agent có tool giới hạn | Tăng chi phí, độ trễ và khó điều tra lỗi |

Bảng là hướng khởi đầu để thử nghiệm. Tìm bài theo mã lỗi chính xác có thể chỉ cần keyword search; thêm LLM hữu ích khi người dùng cần tổng hợp hoặc diễn giải.

Một quy trình chọn giải pháp thực tế:

1. Xác định quyết định sản phẩm: đầu vào là gì, ai dùng kết quả, sai gây hậu quả gì?
2. Làm baseline đơn giản và thu bộ case đại diện, kể cả trường hợp phải từ chối.
3. Xác định điểm nghẽn: thiếu dữ liệu, biểu diễn chưa phù hợp, model chưa đủ hay workflow sai?
4. Thử một thay đổi có giả thuyết; so chất lượng, latency, cost và khả năng điều tra lỗi.
5. Release có kiểm soát, theo dõi dữ liệu thật và giữ đường rollback.

Không nên giao toàn bộ kiểm tra ràng buộc cứng cho model sinh khi code có thể kiểm tra trực tiếp, như tổng tiền phải khớp hóa đơn hoặc user phải có quyền đọc. Kết hợp model với phép kiểm xác định giúp tách phần dự đoán khỏi phần hệ thống phải bảo đảm.

## 5. Chất lượng model và chất lượng sản phẩm

Model đạt điểm cao vẫn có thể khiến sản phẩm kém đi nếu trả lời chậm hoặc khiến người dùng mất thời gian sửa. Đặt mục tiêu sản phẩm trước: “giảm thời gian tìm tài liệu, vẫn truy được nguồn” cụ thể hơn “thêm chatbot”. Cách bắt đầu từ hệ thống đơn giản, metric và hạ tầng được thảo luận trong [Rules of Machine Learning](https://developers.google.com/machine-learning/guides/rules-of-ml).

Với trợ lý tài liệu, cần đo: tìm được đoạn cần thiết không, dẫn nguồn có xác minh được không, hệ thống xử lý thiếu dữ liệu thế nào, latency và chi phí có phù hợp không. Tách lỗi tìm kiếm khỏi lỗi sinh câu trả lời để biết sửa ở đâu.

## 6. Những nhầm lẫn cần tránh

| Nhầm lẫn | Cách hiểu phù hợp |
|---|---|
| AI đồng nghĩa chatbot | Chatbot là một giao diện; AI có nhiều nhiệm vụ khác |
| Văn phong tự tin chứng tỏ câu trả lời đúng | Cần bằng chứng hoặc phép kiểm độc lập |
| RAG bảo đảm không bịa | Retriever có thể lấy sai; generator có thể diễn giải sai |
| Fine-tuning là cách đồng bộ dữ liệu mới | Phân biệt cập nhật kiến thức và điều chỉnh hành vi; xem [LLM](llm/llm_fundamentals.md) |
| Thêm agent luôn tăng chất lượng | So với workflow đơn giản trên cùng tập đánh giá |

## 7. Thực hành Feynman: AI học gì, ứng dụng làm gì?

**Tự giảng khi đã đóng bài:** bắt đầu bằng `thời gian = 2 × số sản phẩm + 5`, chỉ rõ đầu vào, cách tính, tham số và dự đoán. Sau đó dùng việc phân nhóm ticket để giải thích model nhận gì, quá trình học thay đổi gì và phần nào do ứng dụng làm. Tự chọn một ví dụ khác để diễn đạt lại.

**Tìm và sửa chỗ vướng:**

| Nếu lời giải thích của bạn dừng ở… | Câu hỏi cần trả lời | Đọc lại |
|---|---|---|
| “AI học từ dữ liệu” | Kết quả của việc học được dùng thế nào khi có input mới? | Mục 3: Training và inference |
| “Model xử lý ticket” | Ai xác thực user, kiểm tra kết quả và chuyển ticket? | Mục 1: Model, thuật toán và ứng dụng AI |

**Đổi tình huống:** giữ nguyên LLM nhưng cập nhật kho tài liệu mà ứng dụng tìm kiếm trước khi trả lời. Giải thích vì sao câu trả lời có thể thay đổi dù model chưa được fine-tune, và liệu chỉ cập nhật kho đã bảo đảm trả lời đúng chưa.

Nếu chưa học LLM, thử biến thể nền tảng trước: giữ `a=2,b=5`, đổi số sản phẩm từ 3 thành 4; rồi giữ 4 sản phẩm và đổi `a` thành 3. Lần nào chỉ đổi đầu vào, lần nào đổi model, và dự đoán tương ứng là bao nhiêu?

??? note "Đối chiếu sau khi tự làm"

    Với 4 sản phẩm và `a=2,b=5`, dự đoán là 13 phút: đầu vào đổi, model giữ nguyên. Với 4 sản phẩm và `a=3,b=5`, dự đoán là 17 phút: giá trị trong model đã đổi. Bảng dữ liệu, quá trình tìm các hệ số và phép tính dự đoán là những phần khác nhau.

    Training tạo/thay đổi phần tham số hoặc cấu trúc được học; inference dùng model đó với đầu vào mới. Quyền truy cập và workflow vẫn do hệ thống xung quanh kiểm soát.

    Trong tình huống mới, dữ liệu truy xuất có thể làm context thay đổi, dẫn tới đầu ra khác mà weight giữ nguyên. Retriever phải lấy đúng đoạn và generator phải dùng đúng; cập nhật nguồn chưa bảo đảm toàn bộ đường đi thành công.

    Nếu bạn chưa chỉ ra được thông tin đi từ kho tới model bằng bước nào, đọc tiếp bài [RAG](applications/rag.md), rồi giảng lại chuỗi đó bằng lời của mình.

**Viết lại:** sửa bản giải thích đầu tiên, ghi rõ chỗ từng nhầm giữa model và ứng dụng. Kiểm tra thêm trường hợp kho đã đổi nhưng cache vẫn trả kết quả cũ.

### Câu hỏi mở rộng

1. Với tính năng gợi ý nhóm ticket, dữ liệu và metric nào cần có trước khi chọn model?
2. Vì sao câu trả lời đúng nhưng nguồn không tồn tại vẫn là lỗi sản phẩm?
3. Khi tài liệu đổi mỗi ngày, thành phần nào cần cập nhật trong RAG?

Đọc tiếp [Machine learning](fundamentals/machine_learning.md) hoặc [LLM](llm/llm_fundamentals.md).
