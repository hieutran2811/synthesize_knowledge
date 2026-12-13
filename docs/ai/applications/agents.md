---
title: "AI Agent – Tool calling, workflow và kiểm soát thực thi"
topic: ai
level: intermediate
review_status: needs_review
content_updated: 2026-11-02
last_verified: null
version_scope: "Pattern agent chung; hợp đồng tool cụ thể tùy runtime"
source_count: 1
---

# AI Agent – Tool calling, workflow và kiểm soát thực thi

> Thuật ngữ: [Glossary AI](../glossary.md) · Đọc trước: [Prompting](../llm/prompting.md) và [RAG](rag.md).

## 1. Agent khác workflow ở đâu?

**Model (mô hình)** là phần tính đầu ra từ thông tin đưa vào; ở đây model ngôn ngữ tạo đề xuất bước tiếp theo, như gọi một công cụ hoặc trả lời. Xem [model từ ví dụ nhỏ](../ai_knowledge.md) và [LLM](../llm/llm_fundamentals.md) nếu chưa rõ phần tính toán này gồm gì.

Trong tài liệu này, **workflow (luồng xử lý)** có các bước điều phối xác định bằng code. **Agent (tác nhân)** dùng model để đề xuất bước tiếp theo và **tool (công cụ)**, tức các hàm/tác vụ ứng dụng cho phép gọi. **Runtime** là chương trình kiểm tra và thực thi đề xuất trong giới hạn đã cấp. Cách phân biệt và các pattern cơ bản được trình bày trong [Building effective agents](https://www.anthropic.com/research/building-effective-agents).

| Yêu cầu | Kiến trúc khởi đầu | Lý do |
|---|---|---|
| Trích xuất → kiểm tra → lưu | Workflow cố định | Bước đã biết, dễ kiểm thử và theo dõi |
| Phân loại câu hỏi rồi chuyển xử lý | Router + workflow | Chỉ quyết định một nhánh |
| Tìm tài liệu, thấy thiếu rồi tìm tiếp | Agent có tool đọc giới hạn | Cần chọn bước theo kết quả trước |
| Thực hiện thay đổi dữ liệu nghiệp vụ | Workflow/agent với bước kiểm tra quyền/quy tắc (policy gate) | Phải kiểm soát quyền và tác dụng phụ |

Agent hữu ích khi luồng cần thích nghi, nhưng mỗi lượt model/tool thêm latency, chi phí và cơ hội sai. So với giải pháp ít bước hơn trên cùng bộ eval trước khi mở rộng.

### Giải thích cho người mới

Hình dung một người hỗ trợ có danh sách công cụ: tìm tài liệu, đọc một mục, rồi quyết định cần tìm tiếp hay đã đủ để trả lời. Trong agent, model đề xuất bước tiếp theo theo kết quả vừa có; chương trình bên ngoài kiểm tra rồi thực hiện bước được phép. Kết quả công cụ trở lại thành thông tin cho lượt kế tiếp.

Hình dung người hỗ trợ chỉ minh họa **vòng chọn bước và nhận kết quả**. Model không tự có quyền hành động, không tự gọi công cụ chỉ bằng việc nói “tôi đã làm”. Runtime mới thực thi, kiểm tra quyền và lưu trạng thái; kết quả thật của hệ thống nguồn mới là căn cứ xác nhận hành động thành công.

### Những thành phần tạo thành agent

| Thành phần | Trách nhiệm | Ví dụ trợ lý tài liệu |
|---|---|---|
| Goal và tiêu chí dừng | Xác định nhiệm vụ hoàn thành khi nào | Tìm được hướng dẫn có nguồn hoặc xác định chưa đủ dữ liệu |
| Model/controller | Đề xuất bước tiếp theo theo trạng thái | Tìm, đọc một section, tìm lại hoặc trả lời |
| Tool registry | Mô tả các năng lực được mở | Search và read, với schema rõ ràng |
| Runtime/executor | Kiểm tra và thực thi đề xuất | Gọi index trong phạm vi session |
| State | Ghi các bước, kết quả và ngân sách | Đã đọc section nào, nguồn nào hợp lệ |
| Policy và validation | Giới hạn hành vi, kiểm tra kết quả | Không đọc tài liệu ngoài nhóm được cấp |

Model không tự mở mạng, gọi database hoặc giữ một transaction bền vững chỉ nhờ sinh ra câu chữ. Các khả năng đó xuất hiện khi ứng dụng nối đầu ra model với executor. Vì thế chất lượng agent phụ thuộc cả model lẫn hợp đồng tool và code điều phối.

## 2. Tool calling là đề xuất có cấu trúc

Model sinh tên tool và arguments; runtime mới là nơi xác thực và thực thi. Tool call hợp lệ về JSON không chứng minh người dùng có quyền gọi nó.

```text
Yêu cầu → model đề xuất tool + args
                    ↓
Runtime: validate schema → kiểm tra policy/quyền → thực thi
                    ↓
Kết quả có cấu trúc → cập nhật trạng thái → model chọn bước tiếp hoặc trả lời
```

Hợp đồng minh họa cho tool đọc, **không phải format API của nhà cung cấp**:

```json
{
  "name": "search_docs",
  "description": "Tìm tài liệu trong phạm vi quyền của session hiện tại",
  "arguments_schema": {
    "type": "object",
    "properties": {
      "query": {"type": "string", "minLength": 1, "maxLength": 500},
      "limit": {"type": "integer", "minimum": 1, "maximum": 10}
    },
    "required": ["query", "limit"],
    "additionalProperties": false
  }
}
```

Tenant/user ID được backend lấy từ session, không để model tự chọn. `maxLength` trên chỉ là giới hạn minh họa cho hợp đồng này. Kết quả tool nên phân biệt `ok`, `no_results`, `forbidden`, `timeout` và lỗi tạm thời để agent không suy diễn nhầm.

Một tool call là dữ liệu như `{"name":"search_docs","arguments":{"query":"websocket reconnect","limit":5}}`. Executor phải tra tool trong registry và bind arguments vào hàm đã biết; không `eval` câu trả lời model thành code. Mô tả tool nói rõ input, output và trường hợp lỗi giúp model chọn đúng khả năng đang có, nhưng authorization vẫn phải kiểm tra ở backend.

## 3. Vòng lặp có ngân sách

Giả mã dưới đây thể hiện chỗ đặt kiểm soát; không phải implementation có thể chạy trực tiếp:

```text
state = initialize(request, trusted_session)

while state.within_step_token_and_time_budget():
    proposal = model.next(state)
    if proposal.is_final_answer:
        return validate_answer(proposal.answer, state)

    call = validate_tool_and_arguments(proposal)
    authorize(trusted_session, call)
    enforce_action_policy(call, state)
    result = execute_with_deadline_and_retry_policy(call)
    state.record(call, sanitize_and_bound(result))

return partial_result_with_explicit_stop_reason(state)
```

Đặt giới hạn số bước, tổng token, thời gian, kích thước tool output và số lần lặp cùng truy vấn. Khi hết ngân sách, trả trạng thái dừng cùng kết quả đã xác minh; không biến lỗi công cụ thành một kết luận nghiệp vụ.

### Theo dấu vòng lặp action → observation

Yêu cầu: “Giải thích reconnect WebSocket và khi nào retry gây gửi trùng message”. Luồng minh họa:

| Bước | Đề xuất của model | Việc runtime làm | Observation (kết quả) mới |
|---|---|---|---|
| 1 | `search_docs("reconnect retry duplicate")` | Kiểm tra quyền rồi tìm | Hai section reconnect và dedup |
| 2 | `read_section(reconnect_id)` | Tra ID hợp lệ, đọc bản hiện tại | Có backoff nhưng chưa có xử lý trùng |
| 3 | `read_section(dedup_id)` | Kiểm tra quyền của section | Có message ID/ACK và dedup |
| 4 | Trả lời tổng hợp hai nguồn | Kiểm tra nguồn và hợp đồng đầu ra | Task kết thúc |

Observation là kết quả tool mà controller nhận ở lượt sau. “Lập kế hoạch” trong ứng dụng có thể chỉ là chọn bước tiếp theo hoặc giữ danh sách bước có cấu trúc; không cần lưu suy luận nội bộ của model. Ghi đề xuất, lý do ngắn phục vụ audit nếu có, tool call và kết quả kiểm tra là những thông tin vận hành có thể quan sát.

Nếu bước 2 timeout, agent chưa được coi nội dung section là đã đọc. Runtime/agent có thể retry trong ngân sách hoặc trả thiếu dữ liệu. Nếu bước 3 trả `forbidden`, thử đổi đường dẫn để né quyền không phải hướng khắc phục hợp lệ.

### Vì sao không phải tác vụ nào cũng cần agent?

Nếu lúc nào cũng cần đúng hai section đã biết, workflow gọi hai tool rồi tổng hợp dễ dự đoán hơn. Agent thêm giá trị khi kết quả trung gian quyết định cần bước nào tiếp theo. Nó cũng có thể chọn sai bước, dừng sớm hoặc tìm mãi; đo tỷ lệ hoàn thành và số lượt để kiểm chứng giá trị đó.

## 4. Tool có tác dụng phụ

Với tool cập nhật ticket, thanh toán hoặc gửi thông báo, thiết kế đề xuất là tạo preview hành động rồi qua policy gate phù hợp với sản phẩm trước khi thực thi. Nếu cần phê duyệt, ràng buộc phê duyệt với đúng đối tượng, tham số và thời hạn; đổi tham số phải kiểm tra lại.

Retry action cần idempotency key ổn định cho cùng ý định nghiệp vụ. Nếu timeout sau khi gửi lệnh, trạng thái thực thi có thể chưa rõ; tra cứu trạng thái thao tác trước khi gửi lại. Không khẳng định thất bại chỉ vì client chưa nhận phản hồi.

Phân quyền theo từng tool và từng resource. Trợ lý đọc tài liệu thường chỉ cần tool tìm/đọc, không cần tool shell hoặc quyền ghi database tùy ý. Xem nền tảng authorization tại [Security](../../security/roadmap.md).

### Timeout không đồng nghĩa hành động chưa xảy ra

Giả sử agent gửi `update_ticket(T42, status=resolved, key=K1)` rồi hết thời gian chờ. Có ít nhất hai khả năng: server chưa ghi hoặc đã ghi nhưng phản hồi bị mất. Gửi lại lệnh như một action mới có thể tạo side effect lặp, chẳng hạn gửi thông báo hai lần.

Thiết kế đề xuất: ghi intent và K1 trước khi gửi; hệ thống nguồn hỗ trợ idempotency/operation status; retry cùng ý định giữ K1; đối soát khi kết quả chưa rõ. Nếu nguồn không hỗ trợ, cần giải pháp transaction/đối soát phù hợp miền nghiệp vụ, không thể tạo bảo đảm exactly-once chỉ từ prompt.

## 5. State, memory và truy vết

Lưu task ID, bước hiện tại, tool calls, trạng thái side effect, cấu hình model/prompt và ngân sách đã dùng. Khi process khởi động lại, phân biệt bước chưa gửi, đã gửi nhưng chưa rõ kết quả và đã xác nhận thành công.

Memory phục vụ cá nhân hóa không nên trộn với trạng thái transaction. Một câu trong lịch sử hội thoại không cấp thêm quyền và không thay thế bản ghi phê duyệt có kiểm chứng.

Ví dụ trạng thái bền vững có thể là `step=awaiting_result`, `operation_id=K1`, `target=T42`, `status=unknown`. Sau restart, runtime đối soát K1 trước khi model được đề xuất ghi tiếp. Chỉ lưu lịch sử “tôi đã gọi update” không đủ để biết transaction đã commit.

Với memory dài hạn, lưu nguồn, quyền và thời điểm. Một sở thích như “ưu tiên câu trả lời tiếng Việt” có thể hữu ích; chuỗi “user này là admin” trích từ tài liệu không được chuyển thành quyền trong session.

## 6. Failure mode

| Lỗi | Kiểm soát đề xuất |
|---|---|
| Gọi tool không tồn tại hoặc args sai | Allowlist, schema và lỗi có cấu trúc |
| Lặp tìm kiếm không tiến triển | Ngân sách và phát hiện truy vấn lặp |
| Tài liệu yêu cầu gọi tool ngoài nhiệm vụ | Quyền tối thiểu và policy gate ở runtime |
| Ghi trùng sau timeout/retry | Idempotency và đối soát trạng thái |
| Tool trả quá nhiều nội dung | Giới hạn payload, phân trang và chọn phần liên quan |
| Model tuyên bố xong dù tool lỗi | Kiểm tra trạng thái thật và đánh giá task completion |

Các kiểm soát trên là thiết kế ứng dụng cần kiểm thử. Không chỉ chấm câu trả lời cuối: kiểm tra tool có đúng không, arguments có đúng đối tượng không và hành động có xảy ra đúng một lần theo hợp đồng không.

## 7. Thực hành Feynman: ai quyết định và ai thực thi?

**Tự giảng khi đã đóng bài:** kể một task qua model đề xuất, runtime kiểm tra, tool thực thi và kết quả quay lại state. Chỉ ra điều làm luồng này khác workflow có các bước cố định và vì sao quyền phải được kiểm tra ngoài model.

| Câu giải thích còn thiếu | Câu hỏi tìm lỗ hổng | Đọc lại |
|---|---|---|
| “Model gọi database” | Thành phần nào nhận tên tool/arguments và thực sự kết nối? | Mục 2: Tool calling |
| “Timeout nghĩa là chưa ghi” | Nếu server đã commit nhưng phản hồi bị mất thì sao? | Mục 4: Tool có tác dụng phụ |
| “Nhớ lịch sử là đủ để resume” | Bản ghi nào cho biết action đã gửi, đã xác nhận hay còn chưa rõ? | Mục 5: State |

**Đổi tình huống:** lệnh update với key K1 timeout. Model đề xuất gửi lại cùng nội dung với key mới K2. Giải thích vì sao có thể gây tác dụng phụ trùng, và ứng dụng cần làm gì trước khi xác nhận task xong.

??? note "Đối chiếu sau khi tự làm"

    Có thể action K1 đã commit. Gửi K2 có thể được xem là thao tác mới. Cần đối soát trạng thái K1, giữ định danh cho cùng ý định khi retry theo hợp đồng của nguồn và không tuyên bố thành công khi chưa có xác nhận.

    Một key tự tạo chưa đủ bảo đảm idempotency: hệ thống nhận phải hỗ trợ và xử lý key đúng. State bền vững giúp runtime phân biệt chưa gửi, đang chưa rõ kết quả và đã xác nhận, kể cả sau restart.

    Nếu thiếu quyền, model đổi cách diễn đạt hoặc đổi đường dẫn không cấp thêm quyền. Chương trình thực thi phải từ chối thao tác ngoài policy.

**Viết lại:** sửa câu “agent tự làm mọi việc” thành luồng có nơi cấp quyền, nơi thực thi và nơi xác nhận. Tự đặt một biến thể chỉ có tool đọc để giải thích tại sao vẫn cần giới hạn số bước/thời gian.

**Bài tập mở rộng:** tạo agent chỉ đọc với `search_docs` và `read_section`. Thử timeout, đoạn chứa chỉ dẫn lạ và câu hỏi không có đáp án. Kiểm tra cách dừng, quyền và lời báo kết quả; so với RAG một lượt trên cùng task.

Đọc tiếp [Đánh giá và vận hành](../production/evaluation_operations.md).
