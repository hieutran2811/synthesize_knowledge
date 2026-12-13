---
title: "RAG – Tìm kiếm tri thức và trả lời có nguồn"
topic: ai
level: intermediate
review_status: needs_review
content_updated: 2026-11-02
last_verified: null
version_scope: "Kiến trúc RAG ứng dụng; không gắn với vector database cụ thể"
source_count: 3
---

# RAG – Tìm kiếm tri thức và trả lời có nguồn

> Thuật ngữ: [Glossary AI](../glossary.md) · Nền tảng: [LLM](../llm/llm_fundamentals.md).

## 1. RAG là gì?

**Model (mô hình)** là phần tính đầu ra từ đầu vào; **model sinh** tạo nội dung mới, như văn bản, bằng cách tính các phần đầu ra tiếp theo. [Bài LLM](../llm/llm_fundamentals.md) giải thích vòng tính này; [bài tổng quan](../ai_knowledge.md) giải thích model từ ví dụ một phép tính nhỏ.

**RAG** viết tắt của *Retrieval-Augmented Generation*: sinh nội dung có bổ sung dữ liệu truy xuất. **Retrieval (truy xuất)** là tìm các mục liên quan; **context** là phần thông tin thực sự được đưa vào model ở lần xử lý hiện tại. Trong ứng dụng tài liệu, RAG thường tìm đoạn liên quan rồi đưa vào context để model trả lời. [Paper RAG](https://arxiv.org/abs/2005.11401) nghiên cứu kết hợp thông tin trong các tham số model với nguồn tri thức truy xuất bên ngoài.

RAG phù hợp khi cần kiến thức riêng, cập nhật nguồn độc lập với trọng số hoặc dẫn nguồn cho người đọc. Search thông thường có thể đã đủ nếu chỉ cần tìm tài liệu. RAG thêm phần tổng hợp nhưng cũng thêm lỗi diễn giải, chi phí và độ trễ.

### Giải thích cho người mới

Hình dung trả lời một câu hỏi khi được mở sách: trước hết tìm đúng trang, chọn đoạn cần thiết, rồi dựa vào đoạn đó để diễn đạt câu trả lời và chỉ nguồn. RAG cũng có khâu tìm tài liệu và khâu sinh câu trả lời từ phần được đưa vào. Tìm sai trang, bỏ mất điều kiện hoặc diễn giải sai đều có thể làm đáp án sai.

Trong hệ thống thật, “tìm trang” là retrieval, “phần được đưa vào” là context; embedding chỉ là một cách hỗ trợ tìm. Model không mặc định đọc cả kho và không tự có quyền đọc mọi tài liệu như người giữ thư viện. Quyền, phiên bản nguồn và dữ liệu thực gửi vào model phải được ứng dụng quản lý.

## 2. Hai pipeline riêng

**Pipeline** là một luồng gồm nhiều bước xử lý nối nhau. Luồng **ingest** nạp và chuẩn bị tài liệu; luồng **query** xử lý câu hỏi/truy vấn khi người dùng hỏi. Trong sơ đồ, **index** là cấu trúc phục vụ tìm kiếm, **rerank** là chấm/xếp hạng lại các kết quả đã tìm được; vai trò từng thành phần được giải thích ở bảng ngay sau.

```text
Ingest:
Nguồn → parse → chia đoạn → metadata/quyền → embedding/index → phiên bản index

Query:
User → xác thực → phạm vi quyền → retrieve → rerank (nếu cần)
     → chọn context → generate → kiểm tra nguồn/đầu ra → trả lời
```

Ingest làm tốt chưa bảo đảm query tìm đúng. Chẩn đoán riêng: nguồn có tồn tại không, đoạn có được index không, có vào candidate set không, có được giữ trong context không, model có sử dụng đúng không?

### Thành phần nào chịu trách nhiệm gì?

| Thành phần | Input → output | Điều nó không tự bảo đảm |
|---|---|---|
| Parser | Markdown/PDF/HTML → text có cấu trúc | Bảng, ảnh scan và code đã được đọc đúng |
| Chunker | Text + heading → các đoạn có ID | Mỗi đoạn đủ ngữ cảnh để trả lời |
| Embedding model | Query/đoạn → vector | Mọi đoạn gần vector đều đúng về nghiệp vụ |
| Index/retriever | Query + phạm vi quyền → candidate set | Candidate có đáp án đầy đủ |
| Reranker | Query + candidate pairs → thứ tự mới | Lấy lại đoạn không có trong candidates |
| Context builder | Đoạn đã chọn → prompt có nguồn | Nguồn đúng hiện tại hoặc không mâu thuẫn |
| Generator | Prompt → câu trả lời | Tự xác minh từng fact với hệ thống nguồn |
| Validator | Câu trả lời + bằng chứng → chấp nhận/lỗi | Một phép kiểm đơn lẻ bao phủ mọi lỗi ngữ nghĩa |

Tách trách nhiệm giúp sửa đúng nơi: nếu parser làm mất hàng bảng chứa giới hạn, đổi LLM hoặc tăng temperature không lấy lại được dữ liệu đó.

## 3. Chunking và metadata

**Chunk** là một đoạn được tách từ tài liệu để lưu và truy xuất; **chunking** là việc chia đoạn. **Metadata** là thông tin mô tả đi kèm như nguồn, section, phiên bản và quyền truy cập; nó giúp ứng dụng biết đoạn đến từ đâu và có được phép dùng hay không.

Chia đoạn theo cấu trúc: heading, đoạn văn, bảng hoặc phần code. Nếu cắt riêng một hàng bảng khỏi header hoặc ví dụ khỏi điều kiện áp dụng, model có thể hiểu sai. Chunk nhỏ tăng độ chính xác vị trí nhưng thiếu ngữ cảnh; chunk lớn giữ ngữ cảnh nhưng tốn token và lẫn chủ đề. Chọn kích thước/overlap bằng eval thay vì một hằng số phổ quát.

Ví dụ metadata cho một đoạn trong repository:

```json
{
  "document_id": "ai-rag",
  "chunk_id": "ai-rag:retrieval:hash-example",
  "path": "ai/applications/rag.md",
  "section": "Lựa chọn retrieval",
  "content_hash": "hash-example",
  "tenant_id": "knowledge-team",
  "allowed_groups": ["engineering"],
  "embedding_revision": "embedding-config-a"
}
```

ID/hash trên chỉ minh họa, không phải giá trị hash thực. Quyền phải lấy từ hệ thống nguồn, không lấy từ nội dung tự khai của tài liệu.

### Ingest một file Markdown qua các bước nào?

Ví dụ `websocket_reliability.md` có heading “Reconnection” và đoạn mô tả retry:

1. Parser đọc UTF-8, giữ cây heading, paragraph và code block.
2. Chunker gom đoạn theo giới hạn; khi cần tách, giữ đường heading để biết phần đang nói về cơ chế nào.
3. Mỗi chunk có ID ổn định theo chính sách của ứng dụng, liên kết nguồn và content hash để nhận biết thay đổi.
4. Embedding model mã hóa nội dung đã chọn, có thể kèm tiêu đề theo format đã thống nhất, thành vector.
5. Lưu vector, nội dung hoặc tham chiếu tới nội dung, metadata và quyền trong index/storage tương ứng.
6. Kiểm tra số chunk, lỗi parse và dữ liệu mẫu trước khi đưa revision mới vào truy vấn.

Embedding không cập nhật weight của LLM trả lời; nó tạo một biểu diễn tìm kiếm cho dữ liệu nguồn. Khi file đổi, cập nhật những chunk liên quan và loại bản cũ; nếu giữ cả hai mà không quản lý revision, retrieval có thể trộn nội dung mâu thuẫn.

## 4. Lựa chọn retrieval

| Cách | Điểm mạnh | Hạn chế cần đo |
|---|---|---|
| Keyword/BM25 | Tên API, mã lỗi, thuật ngữ chính xác | Có thể bỏ sót cách diễn đạt khác |
| Dense retrieval | Tìm theo biểu diễn ngữ nghĩa | Có thể nhầm identifier gần giống hoặc nội dung gần nghĩa nhưng sai điều kiện |
| Hybrid | Kết hợp tín hiệu keyword và dense | Cần chọn cách hợp nhất và đánh giá |
| Rerank | Chấm lại cặp query–đoạn trong candidate set | Thêm latency/compute; không cứu đoạn đã bị bỏ khỏi candidates |

Mô hình retrieve rồi rerank, với retriever hiệu quả và cross-encoder chấm lại, được mô tả trong [Sentence Transformers](https://www.sbert.net/examples/sentence_transformer/applications/retrieve_rerank/README.html).

Điểm similarity không phải xác suất câu trả lời đúng. Threshold phải được kiểm tra theo corpus, query và embedding model. Tăng top-k có thể kéo thêm nhiễu; rerank và chọn context cần cùng ngân sách token.

### 4.1. Keyword search tìm gì?

Một inverted index ánh xạ term sang những document/chunk chứa term đó. Query lấy các posting list liên quan rồi xếp hạng; BM25 là cách chấm dựa trên tần suất term, mức hiếm trong corpus và độ dài tài liệu. Nó hữu ích với `ECONNRESET` hay tên method chính xác, nhưng hai cách diễn đạt không chung term có thể khó khớp. Cơ chế search chi tiết thuộc chủ đề [Elasticsearch](../../elasticsearch/roadmap.md).

### 4.2. Dense retrieval so sánh gì?

Query encoder và document encoder tạo vector trong không gian được huấn luyện để điểm liên quan cao hơn điểm không liên quan. Chúng có thể là cùng model hoặc cặp model tương thích, với format đầu vào riêng. Các trục vector thường không mang ý nghĩa từ điển đơn giản như “chiều 1 là networking”.

Cosine similarity đo hướng gần nhau:

```text
cosine(q,d) = dot(q,d) / (norm(q)*norm(d))
```

Ví dụ giả lập `q=[1,0]`, `d1=[0.8,0.6]`, `d2=[0,1]`: cosine với d1 bằng 0.8, với d2 bằng 0. Vector zero không dùng công thức này được vì mẫu số bằng 0. Ví dụ chỉ mô tả phép tính, không phải embedding thật hay threshold khuyến nghị. Xem [Sentence Transformers: Semantic Search](https://www.sbert.net/examples/sentence_transformer/applications/semantic-search/README.html).

Tìm chính xác có thể so query với mọi vector nhưng tốn việc khi corpus lớn. Approximate nearest neighbor (ANN) dùng cấu trúc index để giảm số phép so và chấp nhận có thể bỏ lỡ một số láng giềng thật. Tốc độ/retrieval recall là đánh đổi cần benchmark trên filter và dữ liệu thực, không chỉ số vector tổng.

### 4.3. Hybrid và rerank thay đổi kết quả thế nào?

Giả sử keyword cho thứ tự `[A,B,C]`, dense cho `[B,D,A]`. Hybrid hợp nhất hai danh sách bằng một quy tắc đã chọn; không cộng thẳng hai score có thang đo khác nhau nếu chưa có cách chuẩn hóa hoặc hiệu chỉnh hợp lệ. Có thể dùng thứ hạng làm tín hiệu hợp nhất thay cho score thô.

Bi-encoder mã hóa query và document độc lập, nên có thể tính trước document vector. Cross-encoder đọc **cả query lẫn document cùng lúc**, nhờ đó đánh giá tương tác chi tiết hơn nhưng thường phải chạy lại cho từng cặp. Đó là lý do có tầng retrieval rẻ hơn để thu hẹp candidates trước rerank; không chạy cross-encoder trên toàn kho cho mọi query mà không tính chi phí.

### 4.4. Theo dấu một query hoàn chỉnh

Với câu hỏi “Client mất mạng thì kết nối WebSocket lại thế nào?”:

```text
Session → lấy quyền engineering
Query → embedding + truy vấn keyword
Retriever → candidates được phép: A(reconnect), B(heartbeat), C(handshake)
Rerank → ưu tiên A, giữ B nếu cần giải thích cách phát hiện mất kết nối
Context builder → gắn [S1], [S2], heading và path; giới hạn token
Generator → trả lời từ S1/S2
Validator → ID nguồn hợp lệ? khẳng định có căn cứ? quyền còn hiệu lực?
Response → nội dung và đường dẫn nguồn lấy từ mapping backend
```

Top-k retriever, số đoạn sau rerank và số đoạn thực sự vừa context là ba giới hạn khác nhau. Nếu đoạn đúng đứng hạng 8 nhưng chỉ lấy top-5 trước rerank, reranker không nhìn thấy nó. Nếu đoạn đúng đã có trong candidates nhưng bị cắt vì context budget, tăng khả năng của generator chưa giải quyết nguyên nhân.

## 5. Căn cứ và dẫn nguồn

Gán ID cho từng đoạn context; yêu cầu câu trả lời chỉ dẫn các ID đã cung cấp. Backend ánh xạ ID sang đường dẫn thật, kiểm tra ID tồn tại và quyền hiện tại trước khi hiển thị. Việc ID đúng chỉ xác minh nguồn có tồn tại; vẫn cần đánh giá nội dung nguồn có hỗ trợ khẳng định hay không.

Ví dụ: nếu truy vấn hỏi giới hạn của một hệ thống mà nguồn chỉ mô tả kiến trúc, câu trả lời phải nêu chưa có dữ liệu về giới hạn. Nếu hai nguồn mâu thuẫn, trình bày mâu thuẫn và thời điểm/phạm vi, thay vì âm thầm chọn một con số.

## 6. Quyền truy cập và vòng đời dữ liệu

Thiết kế đề xuất cho trợ lý nhiều tenant:

1. Xác định tenant và nhóm được phép từ session đáng tin.
2. Áp dụng phạm vi quyền ngay khi truy xuất, trước rerank và gửi context tới model.
3. Kiểm tra lại quyền khi đọc nguồn nếu quyền có thể đổi trong lúc request chạy.
4. Cô lập cache theo tenant, phạm vi quyền và phiên bản dữ liệu/cấu hình. Quyền đổi phải làm mất hiệu lực cache liên quan.
5. Khi xóa hoặc thu hồi tài liệu, cập nhật index, bản sao context và cache theo chính sách lưu trữ.

Lọc sau khi model đã nhận context là quá muộn. Embedding/index cũng là dữ liệu cần bảo vệ; không coi vector là biện pháp ẩn danh hóa.

Khi thay embedding model, tạo index mới tương thích với query encoder, chạy eval, chuyển traffic có kiểm soát và giữ đường rollback. Cùng số chiều không có nghĩa cùng không gian vector.

## 7. Failure mode và hướng xử lý

| Hiện tượng | Kiểm tra đầu tiên |
|---|---|
| Không có đoạn liên quan | Parse, filter quyền, index freshness, query và recall |
| Có đoạn đúng nhưng trả lời sai | Context bị cắt, mâu thuẫn nguồn, prompt và generation |
| Câu trả lời dùng tài liệu cũ | Đồng bộ sửa/xóa, index revision và cache invalidation |
| Câu hỏi mã lỗi bị trả nhầm | Keyword baseline và kết hợp lexical/dense |
| Trả nội dung của người khác | Filter quyền, cache key, log và phạm vi truy xuất |

Đánh giá retrieval riêng bằng câu hỏi có đoạn liên quan đã gán nhãn; đánh giá generation trên độ đúng, đủ và nguồn hỗ trợ. Xem [Đánh giá, vận hành](../production/evaluation_operations.md).

## 8. Thực hành Feynman: từ tài liệu tới câu trả lời

**Tự giảng khi đã đóng bài:** dùng một câu hỏi cụ thể để giải thích hai đường đi: file được ingest ra sao và query được xử lý thế nào. Phân biệt tìm đúng đoạn, đưa đoạn vào context và dùng đoạn để trả lời; không chỉ đọc các tên retriever/reranker/generator.

| Khi bạn chỉ nói… | Câu hỏi tìm lỗ hổng | Đọc lại |
|---|---|---|
| “Tài liệu được lưu vào AI” | Nội dung nằm ở weight hay index/storage? Khi sửa file cần đổi gì? | Mục 2 và 3: Ingest |
| “Vector gần nghĩa là đáp án đúng” | Điểm similarity đo gì; ai kiểm tra bằng chứng hỗ trợ khẳng định? | Mục 4.2 và 5 |
| “Rerank sẽ tìm lại đoạn đúng” | Reranker có nhận đoạn đó trong candidate set không? | Mục 4.3 và 4.4 |

**Đổi tình huống:** đoạn duy nhất chứa đáp án đứng hạng 8, retriever chỉ gửi top-5 cho reranker. Giải thích reranker tốt hơn có thể tự khôi phục đoạn ấy không. Xét thêm trường hợp đã tìm được đoạn đúng nhưng đoạn thuộc tenant khác: lọc câu trả lời sau generation có đủ không?

??? note "Đối chiếu sau khi tự làm"

    Reranker chỉ chấm lại candidates nhận được, nên không tự lấy đoạn hạng 8 đã bị loại. Cần xem candidate budget hoặc chất lượng retrieval; tăng top-k cũng có đánh đổi latency/nhiễu và phải eval lại.

    Tài liệu ngoài quyền phải bị ngăn trước khi gửi context vào model. Lọc câu trả lời sau đó không hoàn tác việc model đã nhận dữ liệu. Nguồn hợp lệ về ID cũng chưa chứng minh nội dung hỗ trợ đúng khẳng định.

**Viết lại:** sửa ví von “mở sách” bằng cách nói rõ phần sách nào thực sự được phép đọc và được đưa vào. Tự đặt một lỗi khác như xóa tài liệu nhưng cache chưa hết hạn; dự đoán tầng cần kiểm tra trước.

**Bài tập mở rộng:** chọn tài liệu WebSocket và System Design. Tạo câu hỏi dùng từ đồng nghĩa, identifier chính xác và câu chưa có đáp án. So keyword/hybrid bằng cùng query; ghi đoạn đúng có vào context không trước khi đổi prompt.
