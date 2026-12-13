---
title: "Deep Learning – Neural network, backpropagation và Transformer"
topic: ai
level: intermediate
review_status: needs_review
content_updated: 2026-11-02
last_verified: null
version_scope: "Nguyên lý neural network và scaled dot-product attention"
source_count: 11
---

# Deep Learning – Neural network, backpropagation và Transformer

> Thuật ngữ: [Glossary AI](../glossary.md) · Nền tảng: [Machine learning](machine_learning.md).

Trong bài này, **model (mô hình)** là cách tính dự đoán từ đầu vào cùng các giá trị đang dùng; dạng model được học sâu là một mạng gồm các lớp phép tính nối nhau. Nếu chưa rõ model, tham số, dữ liệu học và dự đoán khác nhau thế nào, đọc [ví dụ nền tảng](../ai_knowledge.md) và phần đầu bài [Machine learning](machine_learning.md).

Sau bài này, người đọc cần tự tính được một dự đoán và một bước điều chỉnh các hệ số, giải thích vì sao mạng cần phép biến đổi phi tuyến và theo dấu thông tin qua attention/Transformer. Các con số minh họa là ví dụ tự xây dựng, không phải trọng số của một model thực tế.

## 1. Deep learning là gì và vì sao cần nhiều tầng?

**Deep learning (học sâu)** là học máy bằng **neural network (mạng nơ-ron)** nhiều tầng biến đổi. Mạng này gồm các **layer (tầng/lớp)** nối nhau: mỗi tầng nhận các con số, biến đổi chúng rồi chuyển kết quả sang tầng sau. **Biểu diễn được học** là các giá trị trung gian do quá trình huấn luyện hình thành, thay vì toàn bộ đặc trưng phải do người viết hệ thống chọn trước.

Ví dụ nhận diện lỗi từ ảnh: đầu vào là cường độ pixel; các tầng có thể học tổ hợp cục bộ rồi kết hợp thành dấu hiệu phục vụ phân loại. Không có quy tắc bắt buộc “tầng 1 luôn học cạnh, tầng 2 luôn học hình”; biểu diễn phụ thuộc kiến trúc, dữ liệu và **loss (hàm đo mức sai dùng làm mục tiêu khi học)**.

“Học” nghĩa là điều chỉnh **tham số**, tức các giá trị có thể thay đổi trong cách tính, để giảm sai số theo mục tiêu đã định. Khi **inference (chạy dự đoán)**, mạng thực hiện phép tính với tham số hiện có. Nó không tự biết đâu là bằng chứng đúng và không tự sửa được đáp án mẫu đã bị gán sai trong dữ liệu học.

### Giải thích cho người mới

Hình dung một chuỗi bảng tính: mỗi bảng nhận các số, nhân với hệ số, cộng phần điều chỉnh rồi biến đổi kết quả trước khi gửi sang bảng sau. Ban đầu hệ số chưa phù hợp; ta so kết quả cuối với đáp án mẫu để biết nên chỉnh các hệ số theo hướng nào. Chỉnh nhiều lần trên dữ liệu là phần học, còn chạy chuỗi bảng tính với hệ số đã có là inference.

Trong hình dung này, bảng tương ứng với layer, hệ số tương ứng với weight, phần điều chỉnh là bias. Mạng thật không thử sửa tùy ý: backpropagation tính gradient, optimizer dùng chúng để cập nhật. Ví von cũng chưa giải thích activation và attention; các mục sau đưa phép tính chính xác thay cho hình dung đó.

## 2. Từ vector tới neuron và layer

### 2.1. Scalar, vector, matrix và tensor

| Khái niệm | Ví dụ | Dùng ở đâu? |
|---|---|---|
| Scalar: một số | `0.7` | Loss của một batch |
| Vector: dãy số | `[2, 1]` | Hai feature (đặc trưng đầu vào) của một mẫu |
| Matrix: bảng hai chiều | 32 hàng × 2 cột | Batch (lô) 32 mẫu, mỗi mẫu 2 feature |
| Tensor: mảng nhiều chiều | `[batch, tokens, features]` | Lô chuỗi; token là đơn vị văn bản được mã hóa thành số |

**Shape** là kích thước theo từng chiều. Cùng chứa sáu số nhưng shape `[2, 3]` và `[3, 2]` có vai trò khác khi nhân ma trận. Tensor là cách tổ chức số liệu; không phải một loại tri thức riêng.

### 2.2. Một neuron tính gì?

Với đầu vào `x = [x1, x2]`, một neuron tính:

```text
z = w1*x1 + w2*x2 + b
h = activation(z)
```

`w1, w2` là **weight**: quyết định từng feature tác động bao nhiêu. `b` là **bias**: dịch mức phản ứng ngay cả khi các feature bằng 0. `activation` là hàm biến đổi sau tổng có trọng số. Weight và bias được học; đầu vào `x` do pipeline dữ liệu cung cấp.

Ví dụ `x=[2,1]`, `w=[0.5,-1]`, `b=0.5`: `z=0.5`. Nếu activation là ReLU, `h=max(0,0.5)=0.5`. Đây là kết quả tính toán, chưa phải xác suất hay một “quyết định có ý thức”.

### 2.3. Layer và hidden representation

Một **fully connected layer** có nhiều neuron; mỗi neuron nhận mọi feature của tầng trước. Với một mẫu dạng vector cột:

```text
x: [d_in, 1]
W: [d_out, d_in]
b: [d_out, 1]
z = W*x + b: [d_out, 1]
h = activation(z): [d_out, 1]
```

Hidden layer là tầng trung gian giữa input và output. “Hidden” nghĩa là giá trị trung gian không phải nhãn đầu ra do dataset cung cấp. Lớp 2 đầu vào → 3 đầu ra có `3*2 + 3 = 9` tham số nếu có bias. Cách tổ chức tầng được giải thích trong [D2L: Multilayer Perceptrons](https://d2l.ai/chapter_multilayer-perceptrons/mlp.html).

## 3. Vì sao phải có activation phi tuyến?

Phép **affine** là nhân ma trận rồi cộng bias. Nếu chỉ xếp hai phép như vậy:

```text
h = W1*x + b1
y = W2*h + b2
  = (W2*W1)*x + (W2*b1 + b2)
```

Ta vẫn có thể gộp chúng thành một phép affine. Thêm tầng như vậy chưa tạo khả năng biểu diễn ranh giới phi tuyến. Activation xen giữa làm phép gộp này không còn đúng nói chung.

| Hàm | Cơ chế | Khi đọc model cần hiểu gì? |
|---|---|---|
| ReLU | `max(0,z)` | Giữ số dương, chặn số âm; vùng âm có gradient bằng 0 |
| Sigmoid | `1/(1+exp(-z))` | Ánh xạ một logit sang `(0,1)`, thường dùng cho nhị phân |
| Softmax | Chuẩn hóa `exp(z_i)` trên một tập logits | Các đầu ra dương, tổng bằng 1; dùng phân phối trên các lớp/token |

**Logit** là điểm thô trước bước chuyển sang phân phối. Giá trị sigmoid/softmax dùng như xác suất của model nhưng vẫn cần đánh giá calibration; nó không chứng minh xác suất đúng ngoài thực tế đã được hiệu chỉnh.

Ví dụ softmax cho logits `[2,1,0]` xấp xỉ `[0.6652,0.2447,0.0900]`. Nếu cộng cùng một hằng số vào mọi logit, phân phối không đổi. Đây cũng là cơ sở của cách tính ổn định hơn: trừ logit lớn nhất trước khi lấy `exp`.

## 4. Forward, loss, backward và optimizer qua một ví dụ số

### 4.1. Forward: tính từ đầu vào tới dự đoán

Dùng mạng nhỏ có một hidden neuron ReLU và đầu ra tuyến tính để hồi quy:

```text
x = [2,1], nhãn y = 2
w1 = 0.5, w2 = -1, b = 0.5, v = 2

z     = w1*x1 + w2*x2 + b = 0.5
h     = ReLU(z)             = 0.5
y_hat = v*h                 = 1
```

Dự đoán bằng 1, trong khi nhãn bằng 2. Các bước tiếp theo tính cách đổi tham số để giảm sai khác này.

### 4.2. Loss: biến sai khác thành một mục tiêu số

Chọn loss bình phương có hệ số `1/2` để đạo hàm gọn:

```text
L = 0.5*(y_hat-y)^2 = 0.5*(1-2)^2 = 0.5
```

Loss là mục tiêu training, không nhất thiết cùng đơn vị với metric sản phẩm. Với phân loại, có thể dùng cross-entropy: `L=-log(p_correct)`. Nếu model gán xác suất `0.8` cho lớp thật, loss khoảng `0.2231`; nếu chỉ gán `0.2`, loss khoảng `1.6094`.

### 4.3. Backward: sai số phụ thuộc từng trọng số thế nào?

Gradient là đạo hàm của loss theo tham số: nếu thay tham số một lượng nhỏ thì loss đổi thế nào ở điểm hiện tại. **Chain rule** nhân các đạo hàm dọc đường đi trong đồ thị tính toán.

```text
dL/dy_hat = y_hat-y          = -1
dL/dv     = dL/dy_hat * h    = -0.5
dL/dh     = dL/dy_hat * v    = -2
dL/dz     = dL/dh * ReLU'(z) = -2       # z=0.5 > 0
dL/dw1    = dL/dz * x1      = -4
dL/dw2    = dL/dz * x2      = -2
dL/db     = dL/dz           = -2
```

Đây là lan truyền ngược: bắt đầu ở loss rồi lần về tham số. Không gửi lại nhãn “đúng” cho từng hidden neuron; ảnh hưởng được tính qua đạo hàm. Xem [D2L: Backpropagation](https://d2l.ai/chapter_multilayer-perceptrons/backprop.html).

### 4.4. Optimizer: dùng gradient để đổi tham số

Với SGD và learning rate `eta=0.01`, cập nhật đồng thời bằng gradient của forward cũ:

```text
theta_new = theta_old - eta*gradient

w1_new = 0.54; w2_new = -0.98; b_new = 0.52; v_new = 2.005
z_new = 0.54*2 - 0.98 + 0.52 = 0.62
y_hat_new = 2.005*0.62 = 1.2431
L_new = 0.5*(1.2431-2)^2 ≈ 0.2864
```

Loss của mẫu này giảm từ `0.5` xuống khoảng `0.2864`. Không suy ra mỗi bước trên một batch luôn giảm loss của toàn dataset hoặc tăng chất lượng test. Learning rate quá lớn có thể đi quá xa khỏi vùng mà gradient hiện tại còn là chỉ dẫn tốt.

Có thể chạy lại phép tính bằng Python, chỉ dùng thư viện chuẩn:

```python
x1, x2, y = 2.0, 1.0, 2.0
w1, w2, b, v = 0.5, -1.0, 0.5, 2.0
eta = 0.01

z = w1*x1 + w2*x2 + b
h = max(0.0, z)
y_hat = v*h
loss_before = 0.5*(y_hat-y)**2

g_y = y_hat-y
g_v = g_y*h
g_z = g_y*v*(1.0 if z > 0.0 else 0.0)
g_w1, g_w2, g_b = g_z*x1, g_z*x2, g_z

w1, w2, b, v = (
    w1-eta*g_w1, w2-eta*g_w2, b-eta*g_b, v-eta*g_v
)
y_after = v*max(0.0, w1*x1+w2*x2+b)
loss_after = 0.5*(y_after-y)**2
print(f"prediction: {y_hat:.4f} -> {y_after:.4f}")
print(f"loss: {loss_before:.6f} -> {loss_after:.6f}")
```

Kết quả: prediction từ `1.0000` sang `1.2431`, loss từ `0.500000` sang `0.286449`. Ví dụ tránh điểm gãy `z=0` của ReLU để đạo hàm không cần thêm quy ước tại điểm đó.

### 4.5. Autograd, batch và một vòng training

Autograd lưu quan hệ các phép toán trong forward rồi tự tính gradient. Nó không chọn loss, phát hiện leakage hoặc quyết định metric thay người triển khai. Gradient có thể được tích lũy; vòng training phải chủ động xóa hoặc tích lũy theo thiết kế. Cơ chế được mô tả trong [PyTorch Autograd](https://docs.pytorch.org/tutorials/beginner/basics/autogradqs_tutorial.html).

```text
Cho mỗi epoch:
    Cho mỗi mini-batch:
        xóa gradient của bước trước nếu không chủ đích tích lũy
        forward → tính loss trung bình batch
        backward → gradient theo tham số
        optimizer step → cập nhật tham số
    chạy validation, không cập nhật trọng số
    lưu checkpoint theo tiêu chí đã chọn
```

Mini-batch ước lượng gradient bằng một nhóm mẫu. Epoch là một lượt qua tập training theo cách lấy mẫu đã định. Ví dụ 1.000 mẫu, batch 100, không drop mẫu: 10 optimizer step/epoch nếu không tích lũy gradient. Batch size và learning rate là cấu hình do người làm chọn; weight là giá trị model học.

## 5. Overfitting, regularization và train/eval

Model có nhiều tham số có thể học cả mẫu hữu ích lẫn nhiễu. Nếu train loss giảm nhưng validation loss tăng kéo dài, hãy kiểm tra overfitting và khác biệt dữ liệu trước khi chỉ tăng số epoch.

| Biện pháp | Cách tác động | Đánh đổi |
|---|---|---|
| L2 regularization | Thêm phạt độ lớn trọng số vào loss | Hạn chế nghiệm quá lớn; quá mạnh có thể underfit |
| Dropout | Ngẫu nhiên đặt một phần activation bằng 0 khi training | Làm mạng bớt dựa vào một tổ hợp cố định; cần chế độ inference phù hợp |
| Early stopping | Dừng/chọn checkpoint theo validation | Tốn lượt đánh giá; không dùng test để quyết định |
| Data augmentation | Tạo biến thể giữ nguyên nhãn hợp lệ | Tăng đa dạng; biến đổi sai có thể đổi nhãn |

Với inverted dropout, activation được giữ lại được chia cho `1-p`, trong đó `p` là xác suất drop, để giữ kỳ vọng. Ở inference thông thường không tiếp tục drop ngẫu nhiên theo cách training. Xem [D2L: Dropout](https://d2l.ai/chapter_multilayer-perceptrons/dropout.html).

Chế độ eval và tắt ghi gradient giải quyết hai việc khác nhau: eval điều chỉnh hành vi các layer như dropout; không ghi gradient giảm theo dõi đồ thị. Chuyển một chế độ không mặc định thay thế chế độ còn lại. Với PyTorch, đối chiếu [Module.eval](https://docs.pytorch.org/docs/stable/generated/torch.nn.Module.html) và [no_grad](https://docs.pytorch.org/docs/stable/generated/torch.no_grad.html) theo bản cài đặt; bài này không phụ thuộc một API training cụ thể.

## 6. Các họ kiến trúc hoạt động khác nhau thế nào?

### 6.1. MLP

MLP nối các fully connected layer với activation. Mỗi đầu ra của một tầng kết hợp mọi feature đầu vào tầng đó. Đổi lại sự linh hoạt là số weight tăng theo tích số chiều; nó không tự mã hóa cấu trúc lân cận như ảnh.

### 6.2. CNN

Convolution trượt một **kernel** nhỏ trên dữ liệu và dùng cùng trọng số ở nhiều vị trí. Ví dụ chuỗi `[1,2,0,1]` với kernel `[1,-1]`, stride 1, không padding, theo quy ước cross-correlation thường dùng: đầu ra `[-1,2,-1]`. Một phép kiểm tra cục bộ được tái sử dụng ở các vị trí khác nhau.

Kernel/stride/padding quyết định vùng nhìn và kích thước đầu ra. Nhiều tầng mở rộng vùng thông tin có thể kết hợp. Cơ chế chia sẻ trọng số phù hợp với mẫu cục bộ lặp lại; không biến mọi ảnh/chuỗi thành cùng một bài toán. Xem [D2L: Convolutions for Images](https://d2l.ai/chapter_convolutional-neural-networks/conv-layer.html).

### 6.3. RNN và LSTM

RNN cập nhật trạng thái `h_t = f(Wx_t + Uh_(t-1) + b)`. Mỗi bước nhận đầu vào mới và trạng thái trước, nên thông tin quá khứ đi qua chuỗi trạng thái. Đường truyền dài làm việc học phụ thuộc xa khó hơn; training cũng có phần tuần tự theo thời gian.

LSTM thêm cell state và các cổng học được để kiểm soát thông tin giữ, thêm và xuất. Nó cải thiện cách truyền trạng thái, nhưng không bảo đảm nhớ mọi sự kiện quá khứ. So sánh cơ chế này với attention bên dưới: attention cho một vị trí kết hợp trực tiếp nhiều vị trí được phép nhìn. Phương trình trạng thái nền tảng nằm ở [D2L: Recurrent Neural Networks](https://d2l.ai/chapter_recurrent-neural-networks/rnn.html).

## 7. Attention: Q, K, V đến từ đâu?

### 7.1. Vấn đề cần giải quyết

Trong chuỗi, ý nghĩa của một token phụ thuộc các token khác. Ta muốn tính biểu diễn mới cho mỗi vị trí bằng cách chọn mức đóng góp từ các vị trí liên quan. Trong self-attention, query, key và value đều được tạo từ **cùng chuỗi biểu diễn đầu vào** bằng các ma trận học được.

```text
X: [n,d_model]
Q = X*W_Q: [n,d_k]     # mỗi vị trí đang tìm kiểu thông tin nào
K = X*W_K: [n,d_k]     # mỗi vị trí được so khớp theo biểu diễn nào
V = X*W_V: [n,d_v]     # thông tin sẽ được trộn vào kết quả
```

Các chú thích trên là cách diễn giải vai trò, không phải Q/K/V chứa các câu hỏi hoặc khóa cơ sở dữ liệu thật. Ma trận `W_Q`, `W_K`, `W_V` được học bằng loss chung của mạng.

### 7.2. Bốn bước của scaled dot-product attention

1. Nhân `Q*K^T` để mỗi query có điểm với từng key: ma trận `[n,n]`.
2. Chia cho `sqrt(d_k)` để điều chỉnh thang điểm trước softmax.
3. Áp mask nếu cần, rồi softmax **theo các key của từng query** thành trọng số tổng bằng 1.
4. Nhân trọng số với `V` để có tổng có trọng số của các value.

```text
S = Q*K^T / sqrt(d_k)
A = softmax(S + mask)
O = A*V
```

Với một query `q=[1,0]`, hai key `k1=[1,0]`, `k2=[0,1]`:

```text
scores = [1/sqrt(2), 0] ≈ [0.7071,0]
weights = softmax(scores) ≈ [0.6698,0.3302]
v1=[10,0], v2=[0,20]
output ≈ 0.6698*v1 + 0.3302*v2 = [6.6976,6.6048]
```

Đầu ra trộn thông tin thay vì chọn cứng một token. Đây là phép tính của ví dụ tự dựng; không gán ý nghĩa ngữ pháp cụ thể cho hai chiều. Công thức tổng quát và scaling có trong [Attention Is All You Need](https://arxiv.org/abs/1706.03762).

### 7.3. Self-attention, cross-attention và multi-head

**Self-attention** lấy Q/K/V từ cùng một chuỗi. **Cross-attention** lấy Q từ một chuỗi, K/V từ nguồn khác, như decoder truy cập biểu diễn encoder. **Multi-head** thực hiện nhiều phép chiếu/attention, nối kết quả rồi chiếu về chiều của block. Nó tạo nhiều không gian kết hợp thông tin; không mặc định một head chuyên một quan hệ ngôn ngữ có thể đặt tên.

Trọng số attention cho biết phép trộn trong bước tính đó. Nó chưa đủ để kết luận nguyên nhân khiến toàn bộ mạng đưa ra đáp án, vì còn các head, tầng và đường residual khác.

## 8. Từ attention tới Transformer

Một block gồm nhiều thành phần có trách nhiệm khác nhau. Sơ đồ sau minh họa một block **pre-norm** đơn giản, lược dropout; Transformer gốc dùng cách đặt normalization khác:

```text
X → LayerNorm → self-attention → cộng lại X → H
H → LayerNorm → feed-forward   → cộng lại H → Y
```

| Thành phần | Vì sao cần và cách hoạt động |
|---|---|
| Position information | Attention không tự cung cấp thứ tự token; thêm biểu diễn vị trí hoặc điều chỉnh phép attention bằng vị trí |
| Attention | Trộn thông tin giữa các vị trí được phép nhìn |
| Feed-forward | Biến đổi phi tuyến từng vị trí bằng cùng bộ tham số, sau khi đã trộn context |
| Residual connection | Cộng đầu vào với phần biến đổi; tạo đường truyền thông tin/gradient trực tiếp hơn |
| Layer normalization | Chuẩn hóa các feature của mỗi vị trí, có tham số điều chỉnh học được |

Xếp nhiều block cho phép biểu diễn được cập nhật nhiều lần. Tài liệu [D2L: Transformer](https://d2l.ai/chapter_attention-mechanisms-and-transformers/transformer.html) mô tả cấu trúc và trách nhiệm các thành phần; vị trí norm, loại activation và positional encoding tùy kiến trúc cụ thể.

### Causal mask và ba kiểu kiến trúc

Khi dự đoán token kế tiếp, model không được nhìn token tương lai. Trước softmax, đặt điểm của vị trí bị cấm thành âm vô cùng để trọng số bằng 0:

```text
           key 1  key 2  key 3
query 1      có     -      -
query 2      có    có      -
query 3      có    có     có
```

Encoder thường cho self-attention hai phía để biểu diễn/phân loại. Causal decoder dùng mask để sinh tự hồi quy. Encoder–decoder dùng encoder cho đầu vào và decoder sinh kết quả, với cross-attention tới encoder. Xem [Hugging Face: How do Transformers work?](https://huggingface.co/learn/llm-course/en/chapter1/4).

Khi training, các token đích đã có trong dữ liệu nên có thể tính nhiều vị trí song song với mask phù hợp. Khi sinh, token tiếp theo chưa biết nên phải lấy kết quả trước để nối chuỗi. [LLM fundamentals](../llm/llm_fundamentals.md) nối tiếp cơ chế này tới logits, sampling và KV cache.

## 9. Khi nào chọn kiến trúc nào và đánh đổi gì?

| Nhu cầu | Hướng thử | Cái phải trả |
|---|---|---|
| Dữ liệu bảng nhỏ | Linear/tree baseline trước MLP | Feature và quy tắc vẫn cần thiết; deep model có thể không cải thiện |
| Mẫu cục bộ trên ảnh/chuỗi | CNN hoặc model pretrained phù hợp | Kernel/vùng nhìn là giả định kiến trúc cần kiểm chứng |
| Cập nhật trạng thái chuỗi | RNN/LSTM khi phù hợp workload | Phụ thuộc dài và phần tuần tự cần đánh giá |
| Kết hợp nhiều vị trí/token | Transformer pretrained | Context dài, cache và concurrency tốn tài nguyên |

Full attention có `n*n` cặp điểm cho `n` vị trí; lượng tính attention tăng bậc hai khi chiều khác cố định. Đó không phải công thức đầy đủ cho tổng bộ nhớ/latency: kernel có thể tránh lưu toàn ma trận, model có attention cục bộ, và còn chi phí feed-forward, cache, batch.

Transfer learning dùng model đã học làm điểm khởi đầu, rồi đóng băng hoặc fine-tune một phần/toàn bộ theo nhiệm vụ. Điều này có thể giảm nhu cầu training từ đầu nhưng vẫn cần kiểm tra tính phù hợp của dữ liệu và license model.

## 10. Failure mode và kiểm tra trước production

| Dấu hiệu | Cơ chế có thể gây ra | Cách kiểm tra/xử lý ban đầu |
|---|---|---|
| Loss NaN/Inf | Giá trị không hữu hạn, phép tính bất ổn, bước cập nhật quá lớn | Xem batch đầu lỗi, range input/logit/gradient; giảm nguyên nhân rồi chạy lại |
| Loss không giảm | Nhãn sai, parameter không cập nhật, activation/mask bất thường | Thử overfit tập rất nhỏ, so trọng số trước/sau một step |
| Validation tệ dù train tốt | Overfitting, leakage trong cách đánh giá, khác phân phối | Rà cách chia, preprocessing và kết quả theo nhóm |
| Inference dao động lạ | Chế độ layer, sampling hoặc dữ liệu đầu vào đổi | Kiểm tra eval mode và toàn bộ cấu hình inference |
| Hết bộ nhớ | Weight, activation, optimizer state, context hoặc batch quá lớn | Đo peak memory; thay batch/context/precision phù hợp rồi kiểm tra lại chất lượng |

Checkpoint cho inference thường cần trọng số và cấu hình/preprocessing/tokenizer tương ứng. Để tiếp tục training còn có thể cần optimizer, scheduler, vị trí dữ liệu và RNG state. Version cả pipeline; khi rollback phải dùng cặp tương thích thay vì chỉ chép một file weight.

## 11. Thực hành Feynman: mạng học bằng cách nào?

**Tự giảng khi đã đóng bài:** dùng một mạng nhỏ để nối năm việc: tính dự đoán → so với nhãn → tính ảnh hưởng của từng tham số → cập nhật → dự đoán lại. Định nghĩa bằng lời riêng “gradient” và “optimizer”; không chỉ đọc tên các bước. Với attention, giải thích mỗi vị trí lấy thông tin từ đâu và vì sao cần mask.

| Khi bạn nói… | Hãy hỏi tiếp… | Đọc lại |
|---|---|---|
| “Nhiều tầng làm model mạnh hơn” | Không có activation phi tuyến thì hai tầng affine khác một tầng ở đâu? | Mục 3: Activation |
| “Backprop làm model học” | Phần nào tính gradient, phần nào thật sự đổi weight? | Mục 4.3 và 4.4 |
| “Q/K/V là thông tin liên quan” | Chúng được tạo từ X bằng phép nào, trọng số được chuẩn hóa theo chiều nào? | Mục 7: Attention |

**Đổi tình huống:** trong ví dụ SGD, đặt `eta=0`. Dự đoán/loss có đổi sau backward không? Nếu giữ `eta>0` nhưng `z<0`, gradient qua nhánh ReLU thế nào? Giải thích tiếp vì sao bỏ causal mask làm bài toán dự đoán token kế tiếp khi train khác điều kiện generation.

??? note "Đối chiếu sau khi tự làm"

    `eta=0` khiến bước cập nhật ở ví dụ không đổi tham số, dù gradient đã được tính. Với cùng input và cấu hình, dự đoán/loss giữ nguyên. Backward và optimizer là hai công việc khác nhau.

    Tại vùng `z<0`, ReLU có đạo hàm bằng 0; đường đi qua nhánh ấy không truyền gradient về các tham số trước nó từ mẫu này. Không suy ra mọi tham số của một mạng lớn đều ngừng học.

    Không có phi tuyến giữa các lớp affine thì có thể gộp chúng thành một phép affine. Q/K/V đến từ phép chiếu học được; softmax chuẩn hóa các key cho từng query, không phải thay nhãn bằng một bước tra database.

    Khi bỏ causal mask, vị trí train có thể nhìn token tương lai mà generation chưa có. Training có chuỗi đích và mask nên xử lý nhiều vị trí cùng lượt được; generation phải chờ token mới để nối prefix.

**Viết lại và thử thêm:** tự tính bước SGD với `eta=0.001`; trước khi chạy code, dự đoán nó khác `eta=0.01` thế nào. Sau đó tự chọn một thay đổi khác như đổi nhãn hoặc một logit, giải thích và đối chiếu kết quả. So với [Machine learning](machine_learning.md) để chỉ ra vì sao học được một mẫu chưa chứng minh tổng quát tốt.
