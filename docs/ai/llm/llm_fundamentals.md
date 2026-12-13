---
title: "LLM Fundamentals – Token, context, inference và fine-tuning"
topic: ai
level: intermediate
review_status: needs_review
content_updated: 2026-11-02
last_verified: null
version_scope: "LLM tự hồi quy; khả năng và giới hạn cụ thể tùy model"
source_count: 8
---

# LLM Fundamentals – Token, context, inference và fine-tuning

> Thuật ngữ: [Glossary AI](../glossary.md) · Nền tảng: [Deep learning](../fundamentals/deep_learning.md).

## 1. Model ngôn ngữ sinh văn bản thế nào?

**Model (mô hình)** là cách tính có các giá trị đang dùng để tạo đầu ra từ đầu vào; [bài nền tảng](../ai_knowledge.md) đi qua một ví dụ nhỏ trước khi xét mạng lớn. **Language model (mô hình ngôn ngữ)** tính khả năng xuất hiện của các đơn vị văn bản trong ngữ cảnh. **LLM** là viết tắt của *Large Language Model*, mô hình ngôn ngữ lớn; bài này xét loại dùng để sinh văn bản theo từng bước.

Các từ cần hiểu trước sơ đồ:

| Thuật ngữ | Nghĩa và vai trò |
|---|---|
| Token | Đơn vị văn bản được mã hóa thành một số ID; có thể là mảnh từ, từ hoặc dấu câu |
| Tokenizer | Bộ chuyển văn bản thành dãy ID token để model xử lý |
| Context | Phần thông tin được đưa vào lần xử lý hiện tại, như câu hỏi và lịch sử đã chọn |
| Prompt | Yêu cầu, hướng dẫn và dữ liệu đầu vào cung cấp cho model |
| Phân phối xác suất | Các giá trị biểu thị khả năng của những lựa chọn; ở đây là token nào có thể đi tiếp |
| Inference | Chạy model hiện có để tính đầu ra; với bài này là sinh văn bản |

**Causal language model** là model dự đoán token kế tiếp từ các token trước đó, không dùng token tương lai để tạo dự đoán tại vị trí đang xét. Khi inference, hệ thống chọn token từ phân phối, thêm vào chuỗi và lặp đến điều kiện dừng. Xem [Text generation](https://huggingface.co/docs/transformers/llm_tutorial).

```text
Văn bản → tokenizer → token IDs → model → phân phối token kế tiếp
                                           ↓
                                  chọn token → nối vào chuỗi → lặp
```

Đây là mô tả cơ chế, không đủ để kết luận model trả lời đúng một câu hỏi. Một chuỗi có xác suất cao vẫn có thể chứa tên bài báo, đường dẫn hoặc con số không tồn tại.

### Giải thích cho người mới

Hình dung việc viết tiếp một đoạn văn bằng nhiều bước nhỏ: từ phần đang có, chọn một mảnh tiếp theo, nối vào rồi tiếp tục. LLM mã hóa các mảnh thành số và tính điểm cho những mảnh có thể xuất hiện kế tiếp. Câu hỏi, tài liệu và lịch sử được đưa vào đoạn đầu vào sẽ ảnh hưởng phép tính này.

“Mảnh” ở đây là token, không nhất thiết một từ; “chọn” là thuật toán decoding từ các điểm model tính được. Hình dung viết tiếp chỉ mô tả vòng sinh, không phải model có ý định như người viết hoặc tự đối chiếu từng câu với sự thật. Các mục sau nối vòng này với tokenizer, logits, context và KV cache.

### 1.1. Theo dấu một lượt sinh

Với causal Transformer, một lượt đi qua các thành phần sau:

1. Tokenizer chuyển prompt thành một dãy ID trong vocabulary (bộ token của model).
2. Bảng **embedding** đổi từng ID sang **vector**, tức một dãy số biểu diễn token; cơ chế vị trí bổ sung thứ tự.
3. Các **Transformer block** là các khối xử lý lặp lại trong mạng: **attention** trộn thông tin giữa các vị trí, **feed-forward** biến đổi thông tin tại từng vị trí. Xem [Deep learning](../fundamentals/deep_learning.md) để hiểu phép tính từng block.
4. LM head chiếu vector tại vị trí cuối thành **logits**: một điểm cho mỗi token trong vocabulary.
5. Decoding chọn ID tiếp theo từ logits/phân phối, nối ID vào chuỗi rồi tiếp tục.
6. Dừng khi gặp token kết thúc, điều kiện dừng hoặc ngân sách output; decoder đổi các ID sang văn bản.

Ví dụ giả lập: sau “Đơn hàng đang”, model có phân phối trên ba token `giao: 0.6`, `chờ: 0.3`, `lỗi: 0.1`. Nếu chọn `giao`, lượt tiếp dự đoán từ chuỗi “Đơn hàng đang giao”. Nó không sinh toàn bộ câu bằng một phép lấy ra bản ghi hoàn chỉnh. Phân phối ba token này chỉ để minh họa, không phải kết quả của model cụ thể.

### 1.2. Vì sao có thể sinh thông tin sai?

**Loss (hàm mất mát)** đo mức sai để làm mục tiêu khi học. Loss dự đoán token hướng quá trình học tới khớp các mẫu trong dữ liệu huấn luyện; nó không gọi database để kiểm tra từng khẳng định. Khi thiếu căn cứ, chuỗi “giống một câu trả lời đúng” vẫn có thể được chọn. Một đường dẫn đúng cú pháp hoặc tên tài liệu hợp văn phong chưa chứng minh đối tượng tồn tại.

Prompt rõ hơn có thể đổi hành vi; **retrieval (truy xuất dữ liệu)** hoặc **tool (công cụ do ứng dụng cung cấp)** đưa bằng chứng mới vào context; **validator (bộ kiểm tra đầu ra)** kiểm tra điều kiện độc lập. Chúng giải quyết các khâu khác nhau, và cần đánh giá toàn luồng để biết mức cải thiện thật.

## 2. Token không đồng nghĩa với từ

Tokenizer ánh xạ văn bản sang số; token có thể là từ, mảnh từ, dấu câu hoặc đơn vị khác tùy tokenizer. Hai model có thể chia cùng câu tiếng Việt khác nhau. Đếm token bằng tokenizer tương ứng thay vì cố định “một từ bằng một token”. Các cách tách được giới thiệu trong [Tokenizers](https://huggingface.co/learn/llm-course/en/chapter2/4).

Embedding ánh xạ ID thành vector. Embedding đầu vào của LLM và embedding dùng semantic search có thể đến từ các model khác nhau, với mục tiêu học khác nhau. Không mặc định vector của hai model có thể so trực tiếp, kể cả cùng số chiều.

Ví dụ tokenizer giả lập biến “học máy” thành ID `[17,42]`. Embedding lấy hàng 17 và 42 của bảng `E[vocabulary_size,d_model]`. Số 42 không có nghĩa token đó “lớn hơn” token 17; đó là chỉ mục. Hai token qua các block nhận biểu diễn phụ thuộc context, khác với vector tra bảng ban đầu.

Tokenizer và model phải tương thích. Dùng mapping ID của tokenizer A với bảng embedding model B khiến model nhận ý nghĩa khác với văn bản dự định. Khi dùng model chat, còn cần chat template: cách serialize role/message thành chuỗi token điều khiển mà model đã học. [Chat templates](https://huggingface.co/docs/transformers/chat_templating) giải thích vì sao các role cuối cùng vẫn được mã hóa thành chuỗi token.

## 3. Context và memory

Context là thông tin model nhận trong một lần xử lý: hướng dẫn, yêu cầu, lịch sử, tài liệu và kết quả tool. Ứng dụng phải quản lý phần nào được gửi lại. Memory dài hạn thường là dữ liệu lưu ngoài model rồi truy xuất khi cần.

Một ngân sách minh họa, **không phải giới hạn của model cụ thể**:

```text
Ngân sách request: 16.000 token
Hướng dẫn và câu hỏi:  2.000
Lịch sử đã chọn:       3.000
Tài liệu truy xuất:    7.000
Dự phòng đầu ra:       4.000
```

Giới hạn input, output và token nội bộ nếu có phải kiểm tra theo model/runtime đang dùng. Context dài hơn không bảo đảm dùng đúng mọi chi tiết. Khi thiếu chỗ, chọn nguồn liên quan, giữ câu hỏi hiện tại và kiểm tra việc cắt/tóm tắt có làm mất điều kiện quan trọng không.

### Context, memory và trọng số lưu thông tin ở đâu?

| Nơi giữ thông tin | Cách đưa vào hành vi hiện tại | Vòng đời |
|---|---|---|
| Weight | Tham gia mọi phép tính của model | Đổi bằng training hoặc thay model |
| Context request | Model attention lên token được cung cấp | Theo request hoặc session do runtime quản lý |
| Memory ứng dụng | Lưu trong DB/file rồi chọn phần gửi vào context | Theo chính sách lưu trữ và quyền của ứng dụng |

Ví dụ user nói “Tôi dùng PostgreSQL”. Request sau chỉ tận dụng được thông tin này nếu lịch sử hoặc bản ghi memory liên quan được đưa trở lại model. Việc lưu câu đó không tự cập nhật hàng tỷ trọng số. Nếu dịch vụ có tính năng memory phía server, đó vẫn là một cơ chế sản phẩm cần đọc hợp đồng riêng.

## 4. Decoding và độ ổn định

| Cấu hình | Tác dụng ở mức khái niệm | Điểm cần kiểm chứng |
|---|---|---|
| Greedy decoding | Chọn token có điểm cao nhất mỗi bước | Có thể lặp hoặc cho đáp án kém ở cấp toàn chuỗi |
| Sampling | Lấy mẫu từ phân phối | Kết quả có thể thay đổi giữa các lần chạy |
| Temperature | Điều chỉnh độ sắc của phân phối khi sampling | Không phải thang đo độ đúng |
| Top-p | Giới hạn tập ứng viên theo khối xác suất tích lũy | Tương tác với sampling và các bộ lọc khác |
| Output limit/stop | Giới hạn hoặc dừng sinh | Có thể cắt câu/JSON trước khi hoàn thành |

Đây là khái niệm chung; tên tham số, hỗ trợ và default tùy backend. Giảm randomness không sửa được nguồn sai hoặc yêu cầu mơ hồ; cũng không bảo đảm bit-for-bit reproducibility trên mọi hạ tầng.

### Temperature và top-p tác động vào bước nào?

Với sampling và `T>0`, tính `p_i=softmax(logit_i/T)`. Ví dụ logits `[2,1,0]`: `T=1` cho khoảng `[0.6652,0.2447,0.0900]`; `T=0.5` cho `[0.8668,0.1173,0.0159]`. Xác suất tập trung hơn vào token điểm cao nhưng “token điểm cao” không đồng nghĩa “fact đúng”. `T=0` không được thay trực tiếp vào công thức chia này; backend có thể dùng quy ước riêng như greedy.

Với phân phối `[0.6,0.3,0.1]` và `top-p=0.8`, lấy tập nhỏ nhất theo thứ tự xác suất có tổng ít nhất 0.8: hai token đầu, tổng 0.9. Chuẩn hóa lại thành `[2/3,1/3]` rồi lấy mẫu. Hai bộ lọc và thứ tự áp dụng phải theo backend thực tế; xem [Generation strategies](https://huggingface.co/docs/transformers/generation_strategies).

## 5. Pretraining, post-training và fine-tuning

- **Pretraining:** học biểu diễn và mẫu từ lượng dữ liệu lớn, thường bằng nhiệm vụ self-supervised.
- **Supervised fine-tuning (SFT):** học từ ví dụ đầu vào–đầu ra cho hành vi mong muốn.
- **Preference optimization:** điều chỉnh theo tín hiệu ưu tiên giữa các đầu ra; không đồng nghĩa tất cả kỹ thuật đều dùng cùng thuật toán RL.
- **PEFT/LoRA:** huấn luyện một phần tham số bổ sung thay vì cập nhật toàn bộ trọng số gốc. LoRA biểu diễn cập nhật trọng số qua các ma trận hạng thấp; xem [LoRA trong PEFT](https://huggingface.co/docs/peft/main/en/conceptual_guides/lora).

Fine-tuning cần tập train chất lượng, tập đánh giá giữ riêng và kiểm tra model có suy giảm nhiệm vụ khác không. Cần lưu base model, tokenizer, adapter, training data và cấu hình; chỉ lưu adapter chưa đủ để tái hiện hệ thống.

### 5.1. Model học next-token như thế nào?

Cho chuỗi token giả lập `[A,B,C,EOS]`, tạo cặp dịch một vị trí:

```text
Input:   A     B     C
Target:  B     C     EOS
Loss:    L1    L2    L3   → gộp loss → backward → optimizer
```

Vị trí A dự đoán B, vị trí B dự đoán C với context A+B. Causal mask ngăn vị trí đầu nhìn B/C khi tạo dự đoán. Khi training, prefix dùng token thật trong dữ liệu; khi generation, prefix có thêm token model vừa chọn. Vì đã biết chuỗi train, có thể tính nhiều vị trí cùng lượt với mask phù hợp.

Trong SFT hội thoại, ví dụ chứa yêu cầu và câu trả lời mẫu. Cấu hình có thể chỉ tính loss trên phần câu trả lời cần học; phần nào được mask phải kiểm tra theo training pipeline. Model học cách trả lời từ những ví dụ này, không có phép kiểm đúng/sai nghiệp vụ tự động nếu dataset không thể hiện nó.

### 5.2. LoRA giảm số tham số học ra sao?

Với một lớp tuyến tính `y=W*x`, full fine-tuning cập nhật toàn bộ W. LoRA giữ W gốc và học một cập nhật:

```text
W_effective = W + scale*B*A
A: [r,d_in]; B: [d_out,r]
```

Nếu W là `1000×1000` và `r=8`, phần cập nhật chỉ có `8*1000+1000*8=16.000` tham số thay vì một triệu phần tử W. Con số này chỉ xét một ma trận và bỏ qua bias/các phần khác; chưa phải tổng tiết kiệm của model. Ràng buộc hạng thấp giảm không gian cập nhật, đổi lại có thể không đáp ứng mọi mức thay đổi hành vi. Xem [paper LoRA](https://arxiv.org/abs/2106.09685).

## 6. Prompting, RAG hay fine-tuning?

| Nhu cầu | Hướng thử trước | Vì sao |
|---|---|---|
| Format hoặc yêu cầu chưa rõ | Prompt + schema + validation | Sửa hợp đồng đầu ra trước khi đổi trọng số |
| Trả lời tài liệu riêng, cần nguồn | RAG | Tách dữ liệu tra cứu khỏi tham số model |
| Phong cách hoặc tác vụ lặp lại chưa đạt | Fine-tuning sau khi có baseline/eval | Học hành vi từ ví dụ nhất quán |
| Tra cứu số dư/trạng thái đơn hàng hiện tại | Tool gọi hệ thống nguồn | Cần dữ liệu có thẩm quyền và kiểm tra quyền |

Các cách có thể kết hợp. RAG không chỉ định một kiểu database, còn fine-tuning không phải cơ chế bảo đảm ghi nhớ chính xác hoặc xóa một fact theo yêu cầu. Quyết định cần dựa trên cùng bộ eval và chi phí tổng.

## 7. Bộ nhớ và chi phí inference

Inference model tự hồi quy thường có **prefill** xử lý prompt và **decode** sinh tiếp token. KV cache giữ key/value từ token đã xử lý, giảm tính lại nhưng chiếm bộ nhớ và tăng theo context/concurrency. Các loại cache có đánh đổi riêng; xem [Cache strategies](https://huggingface.co/docs/transformers/main/en/kv_cache).

Ước lượng phần trọng số: `parameter_count × bytes_per_parameter`. Ví dụ giả định 7 tỷ tham số ở 2 byte/tham số cần khoảng 14 GB chỉ cho trọng số. Đây **không phải** tổng VRAM: còn cache, activation, buffer và overhead runtime.

Quantization giảm độ chính xác số để tiết kiệm bộ nhớ, nhưng tác động latency/chất lượng phụ thuộc kernel, phần cứng và nhiệm vụ. Benchmark bằng workload thực; không lấy dung lượng trọng số làm cam kết model sẽ chạy vừa GPU.

### KV cache lưu gì và tránh tính lại gì?

Prefill tính các biểu diễn K/V của prompt ở từng attention layer. Sau khi chọn token mới, lượt decode tính biểu diễn của token đó rồi nối K/V mới vào cache. Query mới attention lên K/V đã lưu và phần mới, thay vì tính lại toàn bộ K/V của prefix. Vì causal mask ngăn token cũ nhìn tương lai, biểu diễn prefix cũ có thể tái sử dụng trong trường hợp này.

Cache không phải đáp án sẵn, vector database hay memory tri thức dài hạn. Nó là trạng thái tính toán của prefix, gắn với model, vị trí và cấu hình tương thích. Xem [How caching works](https://huggingface.co/docs/transformers/cache_explanation).

Thêm context hoặc thêm request đồng thời thường tăng phần cache cần giữ. Một runtime dùng chung/cache prefix phải có cách cô lập quyền dữ liệu phù hợp; không suy ra “cache” mặc định an toàn cho mọi tenant. Quản lý quyền/index/cache của ứng dụng được giải thích ở [RAG](../applications/rag.md).

### Failure mode và bước điều tra

| Hiện tượng | Kiểm tra cơ chế liên quan |
|---|---|
| Text/role lộn xộn | Tokenizer, chat template và token kết thúc có đúng model không |
| JSON bị cắt | Stop reason và output budget trước khi sửa prompt |
| Tên/URL có vẻ đúng nhưng không tồn tại | Nguồn/tool kiểm chứng, không chỉ sampling |
| OOM khi tăng user dù model đã load | KV cache, context, batch/concurrency và buffer |
| Fine-tune cải thiện task A, hỏng B | Dataset, masking/loss và regression eval nhiều nhiệm vụ |

Để rollback, lưu cặp model/tokenizer/adapter cùng prompt và generation config. Nếu đổi toàn bộ cặp, chạy lại eval để phân biệt thay đổi format với thay đổi chất lượng nội dung.

## 8. Thực hành Feynman: sinh câu khác với nhớ thông tin thế nào?

**Tự giảng khi đã đóng bài:** theo dấu một câu hỏi qua ID, vector, các block, logits và bước chọn token. Nếu phải dùng “context” hoặc “memory”, nói rõ dữ liệu nằm ở đâu và bằng bước nào nó ảnh hưởng request hiện tại.

| Câu nói còn mơ hồ | Câu hỏi tìm lỗ hổng | Đọc lại |
|---|---|---|
| “Model đã nhớ câu tôi nói” | Thông tin nằm trong weight, lịch sử được gửi lại hay DB của ứng dụng? | Mục 3: Context, memory và trọng số |
| “Cache giữ tri thức” | KV cache đang lưu giá trị tính toán nào và gắn với prefix nào? | Mục 7: KV cache |
| “Giảm temperature thì đúng hơn” | Cấu hình này thay phân phối chọn token hay thêm bằng chứng mới? | Mục 4: Decoding |

**Đổi tình huống:** lượt đầu có câu “Tôi dùng PostgreSQL”. Lượt sau không gửi lịch sử, không lấy memory ngoài và không cập nhật weight. Có thể kết luận model đã lưu sở thích đó chỉ vì nó tình cờ nhắc lại PostgreSQL không? Sau đó xét cùng request nhưng tăng nhiệt độ lấy mẫu: thông tin nào đã thay đổi?

??? note "Đối chiếu sau khi tự làm"

    Không có kênh giữ và đưa lại thông tin đã nêu trong tình huống. Việc tình cờ sinh PostgreSQL không chứng minh model đã nhớ lượt đầu. Cần xác định cơ chế lưu và đầu vào thực tế để kiểm chứng.

    Thay temperature tác động phân phối lấy mẫu, không tự thêm lịch sử hay thay weight. KV cache là trạng thái tính toán của prefix tương thích, không đồng nghĩa kho sở thích lâu dài.

    Nếu JSON bị cắt, xem stop reason/output budget trước khi sửa prompt. Nếu đổi embedding model, cùng số chiều chưa bảo đảm cùng không gian vector; phải giữ query encoder và index tương thích.

**Viết lại:** thay câu “model nhớ vì đã chat” bằng mô tả có nơi lưu và đường đưa dữ liệu vào model. Tự tạo ví dụ khác, chẳng hạn đổi yêu cầu hiện tại khi lịch sử còn giữ yêu cầu cũ, rồi dự đoán ứng dụng cần chọn context thế nào.

Đọc tiếp [Prompting](prompting.md), [RAG](../applications/rag.md) và [Đánh giá, vận hành](../production/evaluation_operations.md).
