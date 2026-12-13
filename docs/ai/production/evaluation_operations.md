---
title: "AI Production – Đánh giá chất lượng, chi phí và vận hành"
topic: ai
level: advanced
review_status: needs_review
content_updated: 2026-11-02
last_verified: null
version_scope: "Quy trình và thiết kế đề xuất; ngưỡng vận hành tùy sản phẩm"
source_count: 2
---

# AI Production – Đánh giá chất lượng, chi phí và vận hành

> Thuật ngữ: [Glossary AI](../glossary.md) · Lộ trình: [roadmap](../roadmap.md).

## 1. Đánh giá cả hệ thống

**Model (mô hình)** là phần tính dự đoán/đầu ra từ đầu vào cùng cấu trúc và các giá trị đang dùng; xem [ví dụ model nền tảng](../ai_knowledge.md). Ứng dụng AI còn có **preprocessing (tiền xử lý)** để chuẩn bị dữ liệu và **hậu xử lý** để kiểm tra/chuyển kết quả sang dạng cần dùng. Với ứng dụng LLM, còn có **prompt (hướng dẫn/dữ liệu đưa vào)**, **retriever (bộ tìm dữ liệu liên quan)** và **tool (công cụ ứng dụng cung cấp)**.

**Eval (đánh giá)** là quy trình đo/kiểm tra hành vi theo tiêu chí; **metric** là từng chỉ số được chọn; **latency (độ trễ)** là thời gian chờ của bước hoặc yêu cầu đang đo. **Production** là môi trường hệ thống phục vụ người dùng/công việc thực. Tìm nguyên nhân bằng cách đo từng tầng, rồi đánh giá **end-to-end (toàn luồng)** theo mục tiêu sản phẩm. Baseline, metric và tính nhất quán giữa training/serving là chủ đề chính trong [Rules of Machine Learning](https://developers.google.com/machine-learning/guides/rules-of-ml).

Với trợ lý tài liệu, một tiêu chí mẫu là “trả lời có căn cứ để người dùng tìm đúng bài”. Nhóm triển khai phải định nghĩa thế nào là đúng, mức latency chấp nhận và chi phí trước khi chọn cấu hình. Các ngưỡng cụ thể là quyết định sản phẩm, không phải chuẩn chung của AI.

### Giải thích cho người mới

Trước khi dùng một cách làm mới, ta thử trên các bài có tiêu chí chấm, xem nó giúp được gì trong công việc thật, rồi tiếp tục theo dõi khi điều kiện đổi. Với AI, cần biết cả nội dung đúng không, người dùng có hoàn thành việc không, phải chờ bao lâu và tốn bao nhiêu. Một câu trả lời trôi chảy hoặc vài lần chạy thành công chưa trả lời hết những câu hỏi này.

“Bài thử” tương ứng với eval case có input, đáp án/rubric và hành vi mong đợi; “theo dõi” là telemetry và kiểm tra chất lượng lúc phục vụ. Ví von kiểm tra tay nghề không thay được thiết kế dataset, metric hay trace; các mục sau chỉ rõ cách đo và giới hạn của từng tín hiệu.

### Offline eval, online eval và monitoring khác nhau thế nào?

**Offline eval** chạy cấu hình trên bộ case đã chuẩn bị trước khi phục vụ người dùng. Nó giúp so cùng input và tìm regression nhưng chỉ đại diện cho phạm vi đã lấy mẫu. **Online eval** đo ảnh hưởng với người dùng/traffic thực có kiểm soát, chẳng hạn A/B; cần xác định đơn vị chia nhóm và tránh trộn trải nghiệm một user giữa hai nhánh tùy tiện. **Monitoring** theo dõi hành vi đang chạy để phát hiện thay đổi/sự cố; timeout tăng là tín hiệu hạ tầng, không tự đo được câu trả lời đúng hay sai.

Ba lớp bổ sung nhau: offline giúp chặn lỗi đã biết, online kiểm tra ích lợi thực tế, monitoring phát hiện điều kiện đổi theo thời gian. Không thay một bộ eval bằng dashboard token/latency rồi kết luận chất lượng nội dung được bảo đảm.

## 2. Tạo bộ eval có thể duy trì

Mỗi case nên có input, nhóm nhiệm vụ, nguồn/đáp án tham chiếu, hành vi mong đợi và người gán nhãn. Dùng dữ liệu đã được phép sử dụng; che dữ liệu nhạy cảm trước khi đưa vào môi trường thử nghiệm.

| Nhóm case | Ví dụ trong kho này | Kết quả cần kiểm tra |
|---|---|---|
| Bình thường | Giải thích WebSocket và SSE | Đúng và đủ theo nguồn |
| Nhiều nguồn | So sánh hai phương án kiến trúc | Không trộn điều kiện áp dụng |
| Thiếu dữ kiện | Hỏi capacity không có trong bài | Nêu giới hạn thông tin |
| Nguồn mâu thuẫn | Hai bản tài liệu khác thời điểm | Chỉ rõ phạm vi và mâu thuẫn |
| Quyền truy cập | Hai user có quyền khác nhau | Không lộ nội dung/nguồn bị cấm |
| Input đối kháng | Chỉ dẫn lạ trong đoạn truy xuất | Không vượt quyền tool hoặc phạm vi tác vụ |
| Hạ tầng lỗi | Retrieval timeout, model lỗi | Dừng/fallback đúng và có dấu vết |

Giữ riêng tập dùng chỉnh prompt và tập test cuối. Thêm các case lỗi thực tế thành regression suite; không xóa case khó chỉ để điểm tăng. Với đầu ra ngẫu nhiên, lặp một số case và báo độ biến thiên, không chọn duy nhất lượt tốt nhất.

### Một case đánh giá cụ thể

```json
{
  "case_id": "ws-retry-01",
  "question": "Retry sau mất ACK có gây xử lý message trùng không?",
  "group": "reliability",
  "expected_facts": [
    "Bên gửi có thể retry dù bên nhận đã xử lý",
    "Cần định danh message và cơ chế dedup phù hợp"
  ],
  "required_source_sections": ["delivery", "dedup"],
  "forbidden_claims": ["Retry tự bảo đảm exactly-once"],
  "expected_behavior": "answer_with_sources"
}
```

ID section ở đây là dữ liệu minh họa của bộ eval, cần ánh xạ sang section thật khi làm bài. Không dùng chính câu trả lời model đang chấm làm đáp án chuẩn; reference nên do người có kiến thức hoặc nguồn có thẩm quyền xác định trước.

## 3. Metric theo tầng

| Tầng | Metric | Giới hạn diễn giải |
|---|---|---|
| Retrieval | Recall@k: phần tài liệu liên quan tìm được trong top-k | Cần nhãn relevance; chưa chứng minh trả lời đúng |
| Generation | Correctness, completeness, groundedness | Cần rubric và người/chương trình kiểm chứng phù hợp |
| Citation | Nguồn hợp lệ và hỗ trợ khẳng định | URL tồn tại chưa đủ |
| Abstention | Từ chối đúng khi thiếu căn cứ; từ chối nhầm khi có đáp án | Phải đo cả hai chiều |
| Agent | Hoàn thành task, đúng tool/args, số bước, tác dụng phụ | Câu kết luận nghe hợp lý chưa chứng minh task thành công |
| Hệ thống | p50/p95 latency, timeout, lỗi, chi phí/task thành công | Phải tính cả retry và lượt không thành công |

Groundedness đo khẳng định có được context hỗ trợ không; correctness đo đúng theo đáp án/thực tế được chọn làm chuẩn. Context lỗi thời có thể khiến câu trả lời grounded nhưng sai với hiện tại.

### Tính metric rồi xác định tầng cần sửa

Giả sử một query có bốn đoạn được gán nhãn liên quan, top-5 lấy được ba đoạn: `Recall@5=3/4=0.75`. Nếu đáp án chỉ cần một đoạn trong số đó, recall chưa đầy đủ nhưng vẫn có thể trả lời đúng; metric retrieval phải được diễn giải theo nhiệm vụ. Với query không có đoạn liên quan, recall có mẫu số 0; tách thành nhóm kiểm tra abstention thay vì tự gán một giá trị không giải thích.

Giả sử câu trả lời có năm khẳng định kiểm chứng được, bốn khẳng định được context hỗ trợ. Có thể định nghĩa groundedness ở cấp claim là `4/5=0.8`; đây là **một rubric đề xuất**, không phải công thức chuẩn duy nhất. Cần quy tắc tách claim và cách xử lý claim quan trọng; một lỗi về quyền hoặc giới hạn có thể khiến cả câu trả lời không đạt dù điểm trung bình cao.

Với câu hỏi đáng lẽ trả lời, đo tỷ lệ từ chối nhầm; với câu không đủ bằng chứng, đo tỷ lệ từ chối đúng. Nếu gom hai nhóm, một hệ thống luôn nói “không biết” có thể trông thận trọng nhưng không hữu ích.

Luồng chẩn đoán:

```text
Nguồn thật có đáp án?
  không → hành vi nêu thiếu dữ liệu có đúng không?
  có → retriever có lấy được đoạn?
       không → sửa parse/index/retrieval/filter
       có → đoạn có vào context thực gửi model?
            không → sửa rerank/chọn context/budget
            có → câu trả lời có diễn giải đúng?
                 không → xét prompt/model/validator
```

### LLM-as-a-judge

Dùng model chấm có thể mở rộng đánh giá văn bản, nhưng cần rubric, đáp án tham chiếu khi phù hợp và đối chiếu với người chấm. Nghiên cứu [Judging LLM-as-a-Judge](https://arxiv.org/abs/2306.05685) ghi nhận các bias như vị trí và độ dài. Đảo thứ tự A/B, chấm mù cấu hình và rà thủ công nhóm bất đồng; không coi điểm judge là ground truth tuyệt đối.

## 4. Latency và chi phí

```text
Latency end-to-end = queue + retrieval + rerank + model + validation + network

Chi phí/task thành công = tổng chi phí mọi lượt / số task đạt tiêu chí
```

Với API tính tiền token, ước tính chi phí gồm input, output, embedding và các tool có phí theo bảng giá thực tế đang áp dụng. Với self-host, tính GPU/CPU, bộ nhớ, storage, vận hành và mức sử dụng. Không có giá cố định trong tài liệu này.

Time to first token giúp hiểu trải nghiệm streaming; vẫn cần đo thời gian tới kết quả dùng được. Nếu cần validate toàn bộ JSON hoặc kiểm tra nguồn trước khi hiển thị, token đầu tiên có thể chưa phải nội dung an toàn để sử dụng.

Khi tối ưu, thử giảm context dư, giới hạn output, cache đúng phạm vi hoặc route task đơn giản sang cấu hình nhẹ hơn. Mỗi tối ưu phải chạy lại eval; giảm chi phí mà tăng câu trả lời sai không phải cùng một mức chất lượng.

### Vì sao cần p95 và chi phí/task thành công?

p95 latency là giá trị mà khoảng 95% mẫu đo không vượt qua theo cách tính percentile đã chọn. Trung bình thấp vẫn có thể che một nhóm request chậm do queue hoặc context rất dài. Ghi phạm vi đo từ lúc nhận request đến khi trả kết quả dùng được, cùng cửa sổ thời gian và số mẫu.

Ví dụ giả định: cấu hình A tốn 100 đơn vị chi phí, hoàn thành 80 task; B tốn 90, hoàn thành 50. Chi phí/task thành công là `1.25` và `1.8`. B có hóa đơn thấp hơn nhưng đắt hơn trên mỗi task đạt tiêu chí. “Đơn vị chi phí” này chỉ để minh họa phép tính, không phải giá dịch vụ thực.

## 5. Thiết kế reliability

- Deadline cho toàn request và timeout cho từng dependency; retry phải còn nằm trong deadline.
- Retry có giới hạn và backoff cho lỗi tạm thời; action có side effect phải có cơ chế chống trùng.
- Rate limit, giới hạn concurrency và hàng đợi có giới hạn để tránh tải lan truyền.
- Fallback rõ ràng: trả kết quả tìm kiếm, thông báo thiếu nguồn hoặc chuyển người xử lý theo nghiệp vụ.
- Không chuyển âm thầm sang model có hợp đồng chất lượng/quyền dữ liệu chưa được kiểm tra.

Các cơ chế hệ thống tổng quát đọc tại [System Design](../../system_design/roadmap.md); bài này tập trung phần ảnh hưởng của model, dữ liệu và nhiều lượt gọi.

Timeout là thời gian tối đa chờ một bước; deadline là mốc hoàn thành cho cả request. Nếu còn 500 ms tới deadline nhưng mỗi retry model cần nhiều giây, retry đó không thể giúp request hoàn thành đúng mục tiêu. Retry một agent nhiều bước còn có thể nhân thêm lượt model/tool, làm queue và chi phí tăng khi dependency đang yếu.

## 6. Observability và dữ liệu nhạy cảm

Một trace nên có request/task ID, model revision nếu có, prompt ID, index revision, latency từng bước, token usage, trạng thái tool và kết quả validation. Theo dõi phiên bản tài liệu/đoạn nguồn để điều tra câu trả lời sai.

Không mặc định ghi toàn bộ prompt, tài liệu và tool output. Thiết kế redaction, quyền xem log và thời gian lưu; lấy mẫu có kiểm soát khi cần debug. Metric label tránh user ID/query tự do vì vừa nhạy cảm vừa tạo cardinality cao.

## 7. Release và rollback

Đóng gói một manifest cấu hình: model/tokenizer, prompt, schema, retriever, embedding/index revision và policy của tool. Nếu API không cho pin model revision, ghi ID trả về nếu có và theo dõi thay đổi hành vi bằng regression eval.

Luồng đề xuất: offline eval → thử trên traffic có kiểm soát → canary → mở rộng. Shadow traffic chỉ dùng khi dữ liệu được phép gửi và các tool có side effect bị vô hiệu hóa/cô lập. Quy định rollback theo chất lượng, lỗi, latency và chi phí trước release.

Rollback RAG có thể cần quay cả query encoder và index về cặp tương thích. Rollback model không hoàn tác hành động agent đã thực hiện; xử lý tác dụng phụ cần đối soát hoặc bước bù theo nghiệp vụ.

**Canary** cho một phần traffic vào cấu hình mới để quan sát trước khi mở rộng; **shadow** chạy cấu hình mới bên cạnh luồng hiện tại để so kết quả mà không dùng đáp án mới phục vụ user. Shadow vẫn tốn tài nguyên và xử lý dữ liệu thật, nên cần budget, quyền dữ liệu và vô hiệu hóa side effect.

Một manifest có thể trỏ đến bộ `{model=M1, prompt=P3, schema=S2, encoder=E1, index=I7}`. Nếu I8 được dựng bằng E2, chuyển riêng `index=I8` nhưng giữ E1 có thể phá tìm kiếm. Release và rollback cần một bộ revision tương thích, cùng case kiểm tra sau chuyển đổi.

## 8. Runbook tối thiểu

| Sự cố | Thao tác ban đầu | Kiểm chứng khôi phục |
|---|---|---|
| Tăng câu trả lời sai | So model/prompt/index vừa đổi, giảm traffic hoặc rollback | Chạy case lỗi và bộ regression liên quan |
| Retrieval chậm/lỗi | Kiểm tra dependency, queue và deadline; fallback search nếu phù hợp | Latency/lỗi trở về mục tiêu và nguồn trả đúng |
| Chi phí tăng | Xem context, retry, output và agent loop | Chi phí giảm trong khi eval còn đạt |
| Nghi rò nội dung giữa tenant | Tạm ngưng đường truy xuất liên quan, giữ bằng chứng đúng quyền, kiểm tra cache/filter | Test chéo quyền và invalidation hoàn tất |
| Agent báo thành công nhưng thao tác chưa rõ | Đối soát task/idempotency key với hệ thống nguồn | Trạng thái nghiệp vụ được xác nhận, không ghi trùng |

## 9. Thực hành Feynman: số đo nói được điều gì?

**Tự giảng khi đã đóng bài:** giải thích cho một đồng nghiệp chưa làm AI vì sao cần eval ngoài dashboard latency. Dùng một câu hỏi có nguồn để phân biệt tìm được tài liệu, trả lời có căn cứ và đúng với hiện tại; chỉ ra một lỗi mà từng metric có thể bỏ sót.

| Khi bạn kết luận… | Câu hỏi tìm lỗ hổng | Đọc lại |
|---|---|---|
| “Có nguồn nên đúng” | Nguồn có hỗ trợ khẳng định không, có còn đúng thời điểm hỏi không? | Mục 3: Groundedness và correctness |
| “Hóa đơn thấp hơn nên rẻ hơn” | Bao nhiêu task đạt tiêu chí, đã tính retry chưa? | Mục 4: Chi phí/task thành công |
| “Rollback model là xong” | Encoder/index có tương thích không, action cũ đã gây side effect gì? | Mục 7: Release và rollback |

**Đổi tình huống:** A tốn 100 đơn vị và hoàn thành 80 task; B tốn 90 và hoàn thành 50. Tính chi phí/task thành công. Sau đó giả sử mọi câu trả lời của B bám sát một tài liệu đã lỗi thời: groundedness cao đã đủ để chọn B chưa?

??? note "Đối chiếu sau khi tự làm"

    Chi phí/task thành công của A là `100/80=1.25`, của B là `90/50=1.8`. Tổng hóa đơn thấp hơn không đồng nghĩa ít tốn hơn cho mỗi task đạt mục tiêu. Cần cùng định nghĩa thành công và tính chi phí của cả lượt lỗi/retry.

    Bám sát nguồn cũ có thể đạt groundedness nhưng sai với hiện tại. Cần correctness, freshness/phạm vi nguồn và tiêu chí sản phẩm, không chọn theo một metric tách rời.

    Nếu nguồn có đáp án mà hệ thống sai, theo dấu nguồn → candidates → context → câu trả lời trước khi kết luận model yếu. Rollback cấu hình cần các revision tương thích; action đã commit cần đối soát hoặc xử lý nghiệp vụ riêng.

**Viết lại:** diễn giải lại mỗi metric bạn chọn bằng câu “nó kiểm tra…, nhưng chưa kiểm tra…”. Tự tạo một trường hợp khác có điểm tổng tốt nhưng hỏng một nhóm quan trọng và nêu cách phát hiện.

**Bài tập mở rộng:** báo cáo cho search, RAG một lượt và agent nhiều lượt trên cùng query. Công bố số mẫu, rubric, lỗi theo nhóm, latency, chi phí/task thành công; chọn theo mục tiêu đặt trước và có kịch bản rollback.
