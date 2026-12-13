---
title: "Machine Learning – Dữ liệu, huấn luyện và đánh giá"
topic: ai
level: beginner
review_status: needs_review
content_updated: 2026-11-02
last_verified: null
version_scope: "Nguyên lý ML; giả mã không phụ thuộc API thư viện"
source_count: 7
---

# Machine Learning – Dữ liệu, huấn luyện và đánh giá

> Thuật ngữ: [Glossary AI](../glossary.md) · Lộ trình: [roadmap](../roadmap.md).

## 1. Model là gì và nó học điều gì?

**Model (mô hình học máy)** là cách tính hoặc tập quy tắc cùng các giá trị đang dùng để tạo dự đoán từ đầu vào. Với đơn hàng, nó có thể nhận khoảng cách và tình trạng kho để dự đoán đơn có giao trễ hay không. Nếu chưa biết model gồm những gì, đọc [ví dụ model đóng gói](../ai_knowledge.md) trước công thức bên dưới.

**Dataset (tập dữ liệu)** là tập nhiều quan sát; mỗi quan sát là một **sample/example (mẫu)**. Thông tin dùng làm đầu vào gọi là **feature (đặc trưng)**; đáp án quan sát được dùng khi học/đánh giá gọi là **label/target (nhãn/giá trị đích)**. Mục 1.1 chỉ từng thành phần này trên một bảng đơn hàng.

### Giải thích cho người mới

Muốn đoán đơn nào sẽ giao trễ, ta xem các đơn cũ: khoảng cách, lượng hàng và kết quả giao thực tế. Thuật toán học tìm cách kết hợp thông tin đã có lúc đặt hàng để dự đoán kết quả đến sau. Sau đó dùng cách kết hợp ấy cho đơn mới; không được dùng trước ngày giao thực tế của chính đơn đang cần đoán.

“Xem ví dụ cũ” ở đây tương ứng với việc tối ưu một model trên dataset, không phải model tự điều tra nguyên nhân trễ. Muốn biết nó có dùng được cho đơn mới hay chỉ khớp đơn cũ, cần dữ liệu đánh giá giữ riêng và cách chia đúng kịch bản triển khai.

Viết cách tính dự đoán bằng ký hiệu:

```text
y_hat = f(x; theta)
x: thông tin đầu vào của một mẫu
f: cách tính của model
theta: tập giá trị có thể được học, gọi là parameter (tham số)
y_hat: kết quả dự đoán, khác với y là đáp án thật nếu đã có
```

**Training (huấn luyện)** là dùng dữ liệu để tìm/cập nhật phần được học của model. **Loss (hàm mất mát)** tính mức sai của dự đoán để làm mục tiêu cho việc học; **metric (chỉ số đánh giá)** đo một khía cạnh chất lượng cần theo dõi. **Inference (chạy dự đoán)** dùng model hiện có cho đầu vào, không mặc định cập nhật tham số. Loss thấp trên dữ liệu đã thấy chưa chứng minh model xử lý tốt dữ liệu mới.

| Cách học | Dữ liệu | Ví dụ | Điểm cần chú ý |
|---|---|---|---|
| Supervised | Có nhãn mục tiêu | Ticket → nhóm hỗ trợ | Chất lượng nhãn và thời điểm nhãn xuất hiện |
| Unsupervised | Không có nhãn mục tiêu cho nhiệm vụ | Gom cụm hành vi | Cụm cần diễn giải theo nghiệp vụ |
| Self-supervised | Mục tiêu tạo từ chính dữ liệu | Dự đoán phần văn bản kế tiếp | Nhiệm vụ học ban đầu khác với mục tiêu sản phẩm |

Feature là thông tin model dùng ở thời điểm dự đoán. Dự báo đơn hàng trễ ngay khi đặt hàng không được dùng `actual_delivery_time`: giá trị này chỉ xuất hiện sau sự kiện cần dự báo.

### 1.1. Dataset, sample, feature và label khác nhau thế nào?

Giả sử cần dự báo đơn hàng có trễ hay không **ngay lúc checkout**:

| order_id | distance_km | items | warehouse_load | late |
|---|---|---|---|---|
| A | 5 | 2 | 0.3 | 0 |
| B | 25 | 1 | 0.9 | 1 |
| C | 8 | 4 | 0.5 | 0 |

Mỗi hàng là một **sample** (mẫu). Ba cột giữa là các **feature** đầu vào có tại thời điểm dự báo. `late` là **label**: kết quả thật, chỉ biết sau khi giao. Cả bảng là dataset; `order_id` dùng truy vết, không mặc định nên đưa vào model.

Khi train, mỗi mẫu có cả `x=[distance_km, items, warehouse_load]` và `y=late`. Khi inference cho đơn mới, chỉ có `x`; model dự đoán `y_hat`. Backend lấy label đến sau để đo chất lượng, không thể chờ label rồi mới gọi đó là dự báo.

### 1.2. Tham số được học bằng cách nào?

Để thấy cơ chế mà chưa cần mạng neural, xét hồi quy một feature `y_hat=w*x+b`. Ta chọn `w,b`, dự đoán cho mẫu train, đo sai số, rồi thay `w,b` để giảm sai số tổng. Một nghiệm tốt trên train phải được đánh giá thêm trên dữ liệu chưa dùng để chọn nghiệm.

**Parameter** như `w,b` là giá trị được thuật toán học. **Hyperparameter** như độ sâu cây, learning rate, độ mạnh regularization là lựa chọn cấu hình được so bằng validation. Đổi hyperparameter rồi xem test liên tục sẽ khiến test dần trở thành một phần quá trình chọn model.

### 1.3. Các model khác nhau ở cơ chế ra sao?

| Model | Cách dự đoán | Cách học ở mức khái niệm | Khi cân nhắc và giới hạn |
|---|---|---|---|
| Linear regression | Cộng các feature theo trọng số để ra con số | Chọn trọng số giảm sai số, có thể kèm regularization | Baseline hồi quy dễ phân tích; quan hệ chưa được biến đổi vẫn tuyến tính |
| Logistic regression | Tính điểm tuyến tính rồi sigmoid/softmax để phân loại | Giảm loss phân loại trên nhãn train | Baseline phân loại; không tự học mọi tương tác phi tuyến |
| Decision tree | Đi qua chuỗi câu hỏi như `distance > 10?` tới lá | Chọn feature/ngưỡng tách để các nhóm con thuần hơn hoặc giảm sai số | Biểu diễn quan hệ phi tuyến; cây sâu dễ khớp nhiễu |
| Random forest | Gộp nhiều cây | Huấn luyện cây với ngẫu nhiên về mẫu/feature rồi lấy trung bình/bỏ phiếu | Giảm phụ thuộc một cây; tốn tài nguyên hơn |
| Gradient boosting | Cộng các cây/model yếu theo từng bước | Bước mới nhắm giảm phần loss còn lại của tổ hợp hiện tại | Linh hoạt trên dữ liệu bảng; cần kiểm soát độ phức tạp |

Tài liệu [Linear Models](https://scikit-learn.org/stable/modules/linear_model.html) và [Decision Trees](https://scikit-learn.org/stable/modules/tree.html) trình bày hai cơ chế đầu. Đây là hướng tạo baseline để đo, không phải xếp hạng cố định theo độ “thông minh”.

Cơ chế nhiều model kết hợp được trình bày trong [Ensemble methods](https://scikit-learn.org/stable/modules/ensemble.html). Random forest giảm biến thiên bằng cách gộp các cây khác nhau; boosting xây tổ hợp tuần tự theo mục tiêu loss. Hai cách không chỉ khác tên thư viện.

Unsupervised learning cũng có phép tối ưu cụ thể. Ví dụ k-means khởi tạo `k` tâm cụm, gán mỗi điểm vào tâm gần nhất, cập nhật tâm bằng trung bình các điểm được gán, rồi lặp. Nó tìm nhóm theo khoảng cách đã chọn, không tự biết nhóm nào là “khách hàng tốt”; scale feature và chọn `k` ảnh hưởng kết quả. Xem [Clustering](https://scikit-learn.org/stable/modules/clustering.html) để đối chiếu mục tiêu và giới hạn của k-means.

## 2. Chia dữ liệu theo cách sản phẩm hoạt động

**Score** là điểm số dự đoán; **threshold (ngưỡng)** là mốc biến điểm thành quyết định. Ví dụ một bộ phân loại cho score 0.7, còn ứng dụng chỉ cảnh báo khi score ít nhất 0.8. Chọn model, cấu hình và ngưỡng cần dữ liệu riêng với dữ liệu dùng chấm kết quả cuối:

- **Train:** học tham số và các phép biến đổi dữ liệu.
- **Validation:** chọn model, hyperparameter và threshold.
- **Test:** đánh giá cuối trên dữ liệu giữ riêng; không dùng để chỉnh model liên tục.

Chia ngẫu nhiên có thể để cùng khách hàng xuất hiện ở hai phía hoặc để dữ liệu tương lai giúp dự đoán quá khứ. Nếu mục tiêu là dự báo tháng tiếp theo, đánh giá theo thời gian; nếu cần tổng quát sang khách hàng mới, cân nhắc chia theo khách hàng. Không có tỷ lệ chia cố định đúng với mọi dataset.

Cross-validation lặp nhiều lượt train/validation để ước lượng độ ổn định. Chuỗi thời gian cần giữ quan hệ trước–sau; dữ liệu có nhóm cần giữ ranh giới nhóm. Xem [Model selection and evaluation](https://scikit-learn.org/stable/model_selection.html).

### Một lượt cross-validation diễn ra ra sao?

Giả sử giữ riêng test cuối, phần còn lại được chia ba fold `A,B,C`. Với mỗi cấu hình:

```text
Lượt 1: fit bằng B+C → đánh giá trên A
Lượt 2: fit bằng A+C → đánh giá trên B
Lượt 3: fit bằng A+B → đánh giá trên C
So trung bình và độ dao động giữa ba lượt để chọn cấu hình.
```

Mỗi lượt tạo model và preprocessing mới. Nếu lấy feature selection đã fit bằng cả A+B+C, fold đánh giá đã tham gia học dù classifier chưa nhìn nhãn của fold đó trực tiếp qua training của lượt.

Với dự báo đơn tháng tới, ví dụ thay cách chia bằng train tháng 1–6/validation tháng 7, rồi train tháng 1–7/validation tháng 8. Không đảo ngược thứ tự để lấy tương lai dự báo quá khứ. Đây là thiết kế minh họa; cần tính thêm độ trễ label và khoảng cách thời gian giữa các mẫu.

## 3. Data leakage

Data leakage là dùng thông tin khi xây model mà khi dự đoán thực tế sẽ không có. Một lỗi là chuẩn hóa hoặc chọn feature trên toàn bộ dữ liệu trước khi chia train/test. Fit các phép biến đổi trên train rồi dùng cùng phép biến đổi cho validation/test. [Common pitfalls của scikit-learn](https://scikit-learn.org/stable/common_pitfalls) giải thích cơ chế này.

Giả mã cho mỗi lần đánh giá:

```text
train, validation, test = split(raw_data, strategy=deployment_scenario)

for candidate in candidates:
    pipeline = [imputer, scaler, candidate]
    pipeline.fit(train.features, train.labels)
    score = evaluate(pipeline.predict(validation.features), validation.labels)
    save(pipeline, score)

selected = choose_using_validation(saved_pipelines)
final_report = evaluate(selected.predict(test.features), test.labels)
```

Mọi preprocessing có trạng thái nằm trong pipeline. Khi cross-validation, mỗi fold fit lại preprocessing trên phần train của fold đó. Nếu refit model cuối bằng train + validation, vẫn giữ test tách biệt.

### Fit và transform khác nhau thế nào?

`fit` **học trạng thái** từ dữ liệu; `transform` dùng trạng thái đã học để đổi dữ liệu. Với standardization, fit tính mean và standard deviation trên train; transform dùng chúng tính `(x-mean)/std` cho mọi tập. Nếu độ lệch chuẩn bằng 0 cần xử lý theo hợp đồng của pipeline.

Ví dụ tự dựng: train có giá trị `[0,2]`, mean bằng 1. Test có `[100]`. Nếu tính mean trên tất cả, mean thành 34; phân phối của test đã đổi phép biến đổi dùng trong training. Model chưa cần nhìn label test vẫn có thể bị đánh giá bằng một quy trình dùng thông tin ngoài phạm vi train.

| Bước | Trạng thái học từ train | Điều cần giữ khi inference |
|---|---|---|
| Imputation | Giá trị thay thế cho dữ liệu thiếu | Phân biệt thiếu thật với lỗi đọc dữ liệu |
| Scaling | Mean/scale | Cùng đơn vị và thứ tự feature |
| Categorical encoding | Mapping nhóm → biểu diễn số | Quy tắc cho nhóm chưa từng thấy |
| Feature selection | Danh sách feature được chọn | Cùng schema/định nghĩa feature |

Ngoài leakage do preprocessing còn có **target leakage**: dùng feature phát sinh sau kết quả, như trạng thái “đã bồi thường” để dự đoán đơn sẽ trễ. Cách chữa là kiểm tra thời điểm tạo feature, không chỉ chuyển code vào pipeline.

## 4. Chọn metric từ chi phí sai

Ví dụ 1.000 ticket chỉ có 10 ticket khẩn. Model luôn dự đoán “thường” đạt accuracy 99% nhưng bỏ sót toàn bộ ticket khẩn.

```text
precision = TP / (TP + FP)   # Trong số dự đoán dương, bao nhiêu đúng?
recall    = TP / (TP + FN)   # Trong số dương thật, tìm được bao nhiêu?
F1        = 2 * precision * recall / (precision + recall)
```

`TP/FP/FN` là đúng dương, sai dương và bỏ sót. Cần quy ước khi mẫu số bằng 0; không âm thầm thay cách tính giữa các lần chạy.

| Nhiệm vụ | Metric nên khảo sát | Điểm cần diễn giải |
|---|---|---|
| Phát hiện ticket khẩn | Precision, recall, confusion matrix | Bỏ sót và báo động giả có chi phí khác nhau |
| Phân loại nhiều nhóm | Macro-F1 và kết quả từng nhóm | Điểm tổng có thể che nhóm ít dữ liệu |
| Dự báo thời gian giao | MAE, RMSE, sai số theo phân khúc | RMSE nhạy hơn với sai số lớn |
| Xếp hạng bài đọc | Recall@k, nDCG@k | Cần định nghĩa tài liệu liên quan và vị trí hữu ích |

Threshold đổi cân bằng precision/recall mà không nhất thiết đổi model. Chọn threshold trên validation và kiểm tra lại trên test. Định nghĩa metric có trong [Metrics and scoring](https://scikit-learn.org/stable/modules/model_evaluation.html).

### Tính một confusion matrix nhỏ

Giả sử validation có 100 đơn, 20 đơn trễ. Model báo 25 đơn sẽ trễ, trong đó 15 đơn thực sự trễ:

```text
TP=15, FP=10, FN=5, TN=70
precision = 15/25 = 60%
recall    = 15/20 = 75%
accuracy  = (15+70)/100 = 85%
F1        = 2*0.6*0.75/(0.6+0.75) ≈ 66.7%
```

Hạ threshold làm nhiều đơn được báo dương hơn, thường tăng recall và có thể tăng FP. Nếu một lần bỏ sót gây thiệt hại gấp nhiều lần một cảnh báo nhầm, cấu hình có accuracy thấp hơn vẫn có thể phù hợp hơn. Tính chi phí trên validation bằng giá trị nghiệp vụ đã thống nhất, rồi giữ test để kiểm chứng lựa chọn.

Metric hồi quy có nghĩa khác: với sai số `[1,1,4]`, `MAE=(1+1+4)/3=2`, còn `RMSE=sqrt((1+1+16)/3)≈2.4495`. Bình phương khiến sai số lớn đóng góp mạnh hơn. Chọn metric theo hậu quả của sai số thay vì lấy con số nào đẹp hơn.

## 5. Baseline, underfitting và overfitting

**Baseline** là mốc so sánh: nhãn phổ biến, quy tắc nghiệp vụ hoặc model đơn giản. Nó giúp xác định model phức tạp có tạo giá trị thực không.

| Dấu hiệu | Giả thuyết cần kiểm tra | Bước tiếp theo |
|---|---|---|
| Train và validation đều kém | Feature thiếu thông tin, nhãn lỗi, model chưa phù hợp | Kiểm tra dữ liệu và baseline |
| Train tốt, validation kém | Overfitting hoặc hai tập khác phân phối | Kiểm tra cách chia, regularization và độ đa dạng dữ liệu |
| Offline tốt, production kém | Leakage, drift hoặc preprocessing lệch | Replay input thực và so pipeline |

Đây là dấu hiệu chẩn đoán, không phải kết luận tự động. Dữ liệu nhỏ khiến điểm dao động; báo cả số mẫu và độ biến thiên khi so sánh.

## 6. Vòng đời model production

Lưu cùng experiment: snapshot dữ liệu, cách chia, định nghĩa feature, cấu hình, seed, dependency và metric từng nhóm. Kiểm tra preprocessing online giống offline và feature có sẵn tại thời điểm dự đoán.

**Data drift** là thay đổi phân phối đầu vào; **concept drift** là thay đổi quan hệ giữa đầu vào và mục tiêu. Drift là tín hiệu điều tra, không tự chứng minh chất lượng giảm; cần theo dõi nhãn thật khi chúng đến đủ muộn.

Một pipeline online cụ thể:

```text
Đơn mới → kiểm tra schema/đơn vị → lấy feature tại thời điểm checkout
        → transform bằng artifact đã lưu → model score
        → áp threshold đã chọn → hành động nghiệp vụ
        → lưu prediction_id + revision
Giao hàng xong → nối label theo prediction_id → tính metric trễ theo thời gian
```

**Training-serving skew** là khác biệt giữa cách tạo đầu vào khi train và khi phục vụ. Ví dụ train dùng tổng số đơn cuối ngày nhưng online dùng số đơn tính đến hiện tại: tên feature giống nhau, thông tin thực tế khác nhau. Kiểm tra bằng replay cùng một sự kiện với pipeline offline/online.

Khi phát hiện suy giảm, có thể quay lại model và preprocessing tương thích trước đó; không tự động retrain rồi thay production chỉ vì histogram đổi. Cần biết lỗi từ dữ liệu, logic feature hay model, và chạy lại eval trước khi thay.

## 7. Thực hành Feynman: dự đoán mà không nhìn trước đáp án

**Tự giảng khi đã đóng bài:** kể lại đường đi của một đơn hàng từ lúc checkout đến khi có nhãn thật. Giải thích feature, label, train, validation và test bằng vai trò của chúng trong câu chuyện, rồi tự đặt ví dụ ở miền khác.

| Chỗ dễ giải thích thiếu | Câu hỏi tìm lỗ hổng | Đọc lại |
|---|---|---|
| “Chia dữ liệu để kiểm tra” | Nếu tương lai lọt vào train hoặc dùng test chọn threshold thì còn đo được điều gì? | Mục 2: Chia dữ liệu |
| “Chuẩn hóa trước cho tiện” | Mean/scale đã được học từ tập nào, lúc dự đoán có biết chúng theo cách đó không? | Mục 3: Fit và transform |

**Đổi tình huống:** model giữ nguyên và cho score `0.7`. Chuyển threshold từ `0.8` xuống `0.5` thì nhãn đổi ra sao nếu quy tắc là `score >= threshold`? Weight có đổi không? Sau đó giải thích vì sao thêm feature “ngày giao thực tế” không hợp lệ cho dự báo lúc checkout, dù điểm offline tăng.

??? note "Đối chiếu sau khi tự làm"

    Nhãn chuyển từ âm sang dương; quy tắc quyết định đổi, weight không đổi. Cần đo lại chi phí FP/FN của threshold trên validation thay vì gọi đây là model vừa học thêm.

    Ngày giao thực tế chưa có tại checkout, nên đưa nó vào là target leakage. Cách chia và pipeline hợp lệ phải phản ánh thông tin thật sự có ở thời điểm dự đoán.

    Nếu online thiếu feature từng có khi train, không tự điền 0 tùy ý: dùng quy tắc xử lý thiếu đã được kiểm chứng hoặc từ chối/fallback theo hợp đồng. Đọc lại mục 6 nếu chưa nối được preprocessing offline với online.

**Viết lại:** dùng một ví dụ do bạn tự tạo để phân biệt thay model, thay threshold và làm rò thông tin. Ghi lại chỗ bạn đã phải quay lại tài liệu.

**Bài tập mở rộng:** thiết kế dữ liệu dự báo đơn hàng trễ tại checkout; nêu năm feature hợp lệ, hai feature gây leakage, cách chia, baseline và chi phí FP/FN. Mô tả điều kiện để model mới thay baseline.

Đọc tiếp [Deep learning](deep_learning.md) và [Đánh giá, vận hành](../production/evaluation_operations.md).
