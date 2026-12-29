---
title: "Sealed Classes & Interfaces (Java 17)"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-25
last_verified: null
version_scope: "JLS SE 21 §8.1.1.2, §8.1.6, §9.1.1.4, §9.1.4, §14.11.1.1; JEP 409 (Java 17), JEP 441 (Java 21); javac và HotSpot JDK 21 (Temurin 21.0.13.1+2); số đo lab J18, J19; khung \"Java 11 khác gì\""
source_count: 8
---

# Sealed Classes & Interfaces (Java 17)

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Records](records.md) · Học tiếp: [Pattern matching](pattern_matching.md).

**Bài này dành cho ai:** người đã từng thêm một loại mới vào hệ thống (một hình thức thanh toán, một trạng thái đơn hàng) rồi quên sửa một chỗ `if/else instanceof` ở đâu đó, và muốn trình biên dịch tìm giúp những chỗ đó.

**Học xong bạn làm được:**

1. Khai báo một sealed interface với tập con được phép, và chọn `final`, `sealed` hay `non-sealed` cho từng lớp con.
2. Viết `switch` không cần `default` mà trình biên dịch vẫn bảo đảm xử lý đủ mọi trường hợp.
3. Chọn giữa sealed interface, enum và abstract class cho một mô hình dữ liệu.

Đặc tả: [JLS SE 21 §8.1.1.2](https://docs.oracle.com/javase/specs/jls/se21/html/jls-8.html#jls-8.1.1.2), [JEP 409](https://openjdk.org/jeps/409). Số đo lấy từ lab **J18** (`docs/java/labs/java/ModernLab.java`) và **J19**, lần chạy `t11-lab-2026-12-25-r9`.

<span id="what-sealed-class-la-gi"></span>

## 1. Ai được phép kế thừa: một danh sách đóng

Bình thường, ai cũng kế thừa được một class không `final` hay cài được một interface `public`. `sealed` cho tác giả nói: **chỉ những lớp này** được làm lớp con.

```java
sealed interface Shape permits Circle, Square {}
record Circle(double r) implements Shape {}
record Square(double side) implements Shape {}
```

Bất kỳ class nào khác cố `implements Shape` đều là lỗi biên dịch. Danh sách này đọc được lúc chạy. **Lab J18:**

```text
sealed|is_sealed=true|permitted=[Circle, Square]
```

JEP 409 nêu ba mục tiêu: cho tác giả kiểm soát code nào chịu trách nhiệm cài đặt một kiểu; giới hạn việc kế thừa một cách khai báo, rõ hơn so với access modifier; và tạo nền cho việc **kiểm tra đầy đủ** của pattern matching (§4).

<span id="how-3-tu-khoa"></span>
<span id="sealed-classinterface-gioi-han-subtype"></span>
<span id="permits-danh-sach-subtype-uoc-phep"></span>
<span id="subtype-phai-chon-1-trong-3"></span>

## 2. Quy tắc: `permits` và ba lựa chọn cho lớp con

- **`permits`** liệt kê lớp con được phép. Nếu mọi lớp con nằm cùng file với lớp sealed, có thể bỏ `permits`; trình biên dịch tự suy ra.
- Lớp con phải ở **cùng module** với lớp sealed; nếu chương trình không dùng module (unnamed module, trường hợp phổ biến), thì phải **cùng package** ([JLS §8.1.6](https://docs.oracle.com/javase/specs/jls/se21/html/jls-8.html#jls-8.1.6) cho class, [§9.1.4](https://docs.oracle.com/javase/specs/jls/se21/html/jls-9.html#jls-9.1.4) cho interface).
- Mỗi lớp con phải chọn **một trong ba**:

| Lớp con khai báo | Nghĩa | Dùng khi |
|---|---|---|
| `final` (record ngầm là final) | Dừng ở đây, không ai kế thừa tiếp | Mặc định cho lá của cây |
| `sealed ... permits ...` | Tiếp tục một danh sách đóng ở tầng dưới | Phân loại nhiều tầng |
| `non-sealed` | Mở lại: ai cũng kế thừa được lớp con này | Một nhánh cần cho bên ngoài mở rộng |

```java
sealed interface Payment permits Card, BankTransfer, Wallet {}
record Card(String last4) implements Payment {}
sealed interface BankTransfer extends Payment permits Domestic, International {}
record Domestic(String bank) implements BankTransfer {}
record International(String swift) implements BankTransfer {}
non-sealed interface Wallet extends Payment {}            // ví điện tử: đối tác tự cài
```

**Dễ nhầm:** `non-sealed` làm mất bảo đảm đầy đủ cho nhánh đó: một `switch` trên `Payment` muốn đủ thì phải có nhãn cho `Wallet` (bắt mọi lớp cài nó), vì không ai biết hết các lớp cài `Wallet`.

<span id="how-algebraic-data-types-adt"></span>
<span id="payment-domain-example"></span>

## 3. Sealed cộng record: mô hình "hoặc cái này, hoặc cái kia"

Hai cấu trúc ghép lại diễn đạt được hai câu thường gặp khi mô hình dữ liệu:

- **Record** nói "và": `Card` **có** số thẻ **và** ngày hết hạn.
- **Sealed interface** nói "hoặc": `Payment` **là** `Card` **hoặc** `BankTransfer` **hoặc** `Wallet`, không có gì khác.

Trong lý thuyết kiểu, đó là *kiểu dữ liệu đại số* (algebraic data type): kiểu tích (record) và kiểu tổng (sealed). Điều thực dụng là: kết quả của một thao tác giờ mô tả được đầy đủ bằng kiểu, thay vì bằng `null` và cờ boolean.

```java
sealed interface ChargeResult permits Approved, Declined, NeedsVerification {}
record Approved(String transactionId) implements ChargeResult {}
record Declined(String reason) implements ChargeResult {}
record NeedsVerification(URI challengeUrl) implements ChargeResult {}
```

Người gọi không thể "quên" trường hợp `NeedsVerification`, nhờ §4.

<span id="how-exhaustive-pattern-matching"></span>
<span id="how-guarded-patterns-java-21"></span>

## 4. `switch` đầy đủ: trình biên dịch đếm hộ bạn

Với một sealed interface, `switch` có thể bỏ `default`, vì trình biên dịch biết hết các trường hợp ([JLS §14.11.1.1](https://docs.oracle.com/javase/specs/jls/se21/html/jls-14.html#jls-14.11.1.1), pattern cho `switch` chính thức từ Java 21, [JEP 441](https://openjdk.org/jeps/441)):

```java
static double area(Shape s) {
    return switch (s) {
        case Circle c -> Math.PI * c.r() * c.r();
        case Square q -> q.side() * q.side();
    };
}
```

Lab J18: `area(new Square(2))` trả 4.0. Bây giờ thêm `Triangle` vào `permits` mà không sửa `switch`. **Lab J19**, javac 21:

```text
SealedMissing.java:8: error: the switch expression does not cover all possible input values
```

Đó là giá trị thật của sealed: thêm một loại mới làm **mọi** `switch` chưa xử lý nó trở thành lỗi biên dịch, thay vì một nhánh `else` lặng lẽ chạy sai lúc production.

**Đừng thêm `default` "cho chắc".** Với `default`, `switch` luôn đầy đủ, nên trình biên dịch không còn lý do báo lỗi khi bạn thêm `Triangle`, và `Triangle` sẽ rơi vào `default`. Chỉ dùng `default` khi bạn thực sự muốn gộp mọi trường hợp còn lại.

**Ba giới hạn cần biết:**

- **`null` vẫn ném lỗi.** Lab J18: `area(null)` ném `NullPointerException`. Đầy đủ theo kiểu không bao gồm `null`; muốn xử lý thì thêm `case null` ([Pattern matching §5](pattern_matching.md#5-null-trong-switch)).
- **Biên dịch riêng lẻ.** Nếu thư viện chứa `Shape` thêm `Triangle` mà code chứa `switch` không được biên dịch lại, giá trị `Triangle` không khớp nhãn nào và `switch` ném `MatchException` lúc chạy (theo JEP 441; lab chưa thử trường hợp này). Thêm lớp con vào một sealed interface công khai là thay đổi phá vỡ tương thích với người dùng thư viện.
- **Điều kiện `when`** làm trình biên dịch không tính nhãn đó là phủ hết kiểu (trừ trường hợp vô nghĩa khi điều kiện là hằng `true`) ([Pattern matching §3](pattern_matching.md#3-pattern-trong-switch-java-21)): `case Circle c when c.r() > 0` không thay được `case Circle c`.

<span id="how-sealed-voi-visitor-pattern-hien-ai-hon"></span>

## 5. Thay cho mẫu Visitor

Trước Java 17, cách để có "xử lý đủ mọi loại" là mẫu Visitor: mỗi lớp có `accept(Visitor v)`, mỗi thao tác mới là một lớp `Visitor` với một method cho mỗi loại. Đúng nhưng dài, và mỗi thao tác mới phải chạm vào cả cây kế thừa.

| | Visitor | Sealed + `switch` |
|---|---|---|
| Thêm thao tác mới | Thêm một lớp Visitor | Thêm một method có `switch` |
| Thêm loại dữ liệu mới | Sửa interface Visitor và mọi cài đặt | Thêm vào `permits`, trình biên dịch chỉ các `switch` cần sửa |
| Code cho một thao tác | Rải trong nhiều method `visitX` | Một chỗ |
| Cần Java | Bất kỳ | 21 cho pattern trong `switch` |

<span id="why-tai-sao-can-sealed"></span>
<span id="when-khi-nao-dung-sealed"></span>
<span id="compare-sealed-vs-enum-vs-abstract-class"></span>
<span id="trade-offs"></span>

## 6. Sealed, enum hay abstract class

| Cần | Chọn | Vì sao |
|---|---|---|
| Tập giá trị cố định, mỗi giá trị **không** mang dữ liệu riêng (trạng thái `NEW`, `PAID`) | `enum` | Mỗi hằng là một object duy nhất; có `values()`, `EnumMap`, `switch` đầy đủ |
| Tập loại cố định, mỗi loại mang **dữ liệu khác nhau** (`Card` có số thẻ, `BankTransfer` có ngân hàng) | `sealed` + record | Mỗi loại có trường riêng; `switch` vẫn đầy đủ |
| Cây kế thừa **mở**, chia sẻ code chung | abstract class | Không giới hạn lớp con |
| Mở cho người khác cài nhưng vẫn muốn kiểm soát vài nhánh | `sealed` với một nhánh `non-sealed` | §2 |

## 7. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| Danh sách lớp con khai báo ở lớp cha | JEP 409 mục tiêu 1, 2 | Đọc một chỗ là biết mọi lớp con | Lớp cha phải biết lớp con (phụ thuộc hai chiều trong cùng package/module) |
| Lớp con bắt buộc chọn `final`/`sealed`/`non-sealed` | JLS §8.1.1.2 | Không có lớp con "vô tình mở" làm hỏng kiểm tra đầy đủ | Thêm một từ khóa phải nghĩ |
| Cùng module hoặc cùng package | JLS §8.1.6, §9.1.4 | Danh sách đóng được kiểm tra lúc biên dịch | Không tách lớp con ra thư viện khác được |
| Kiểm tra đầy đủ của `switch` | JEP 409 mục tiêu 3, JEP 441 | Thêm loại mới thành lỗi biên dịch (lab J19) | Với biên dịch riêng lẻ, sai lệch chỉ lộ ra lúc chạy (`MatchException`) |

<span id="real-world-usage-production"></span>
<span id="1-http-response-model"></span>
<span id="2-order-state-machine"></span>
<span id="3-validation-result"></span>

Ba mẫu dùng thực tế: kết quả gọi dịch vụ ngoài (`Success`, `ClientError`, `ServerError`, `Timeout`); kết quả kiểm tra dữ liệu (`Valid`, `Invalid(List<String> errors)`); trạng thái của một quy trình khi mỗi trạng thái mang dữ liệu khác nhau (`Pending`, `Shipped(String tracking)`, `Cancelled(String reason)`). Nếu trạng thái không mang dữ liệu thì `enum` đơn giản hơn.

## 8. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| "the switch expression does not cover all possible input values" | Thiếu nhãn cho một lớp con (thường vừa thêm vào `permits`) | Lab J19; thêm nhãn, đừng thêm `default` |
| "class is not allowed to extend sealed class" | Lớp không có trong `permits`, hoặc khác package/module | Kiểm `permits` và vị trí lớp |
| `NullPointerException` ở dòng `switch` | Không có `case null` | Lab J18 |
| `MatchException` lúc chạy, sau khi nâng phiên bản thư viện | Thư viện thêm lớp con, code của bạn chưa biên dịch lại | Biên dịch lại; javac sẽ chỉ `switch` thiếu nhãn |
| `switch` không báo lỗi dù đã thêm lớp con | Có `default` | Bỏ `default` nếu muốn trình biên dịch kiểm |

## 9. Tự giải thích theo Feynman

1. Vì sao một `switch` trên sealed interface không cần `default`, còn trên interface thường thì cần?
2. Bạn thêm `Triangle` vào `permits Shape`. Kể những gì xảy ra với (a) code có `switch` không `default`, (b) code có `default`, (c) code của đội khác dùng thư viện bạn mà không biên dịch lại.
3. Khi nào chọn `enum`, khi nào chọn sealed interface với record?
4. `non-sealed` làm mất gì?
5. Một phát biểu sai: "switch đầy đủ trên sealed thì không bao giờ ném exception". Chỉ ra hai trường hợp.
6. **Dự đoán (chưa chạy trong lab):** `Square` là lớp con `non-sealed` của `Shape`, và một đội khác viết `class Cube extends Square`. Một `switch` chỉ có `case Circle c` và `case Square s` có biên dịch được không, và một `Cube` rơi vào nhánh nào? Ghi dự đoán trước khi đọc đáp án.
7. **Đổi một dữ kiện:** chuyển `Circle` sang một package khác với `Shape`, trong một chương trình không dùng module. Chuyện gì xảy ra?

**Sai câu nào thì đọc lại:** câu 1 → §4 · câu 2 → §4 · câu 3 → §6 · câu 4 → §2 · câu 5 → §4 · câu 6 → §2, §4 · câu 7 → §2.

??? note "Đáp án"
    1. Trình biên dịch biết đủ danh sách lớp con của sealed interface, nên kiểm được mọi nhánh đã có nhãn. Với interface thường, bất kỳ class nào cũng có thể cài nó, kể cả class viết sau này, nên không thể đủ nếu thiếu `default`.
    2. (a) Lỗi biên dịch "does not cover all possible input values" (lab J19): trình biên dịch chỉ đúng chỗ cần sửa. (b) Biên dịch được, `Triangle` rơi vào `default`, có thể chạy sai mà không ai biết. (c) Code cũ không biết `Triangle`; khi gặp giá trị đó, `switch` ném `MatchException` lúc chạy (theo JEP 441).
    3. `enum` khi các giá trị không mang dữ liệu riêng; sealed với record khi mỗi loại mang dữ liệu khác nhau.
    4. Nhánh `non-sealed` mở cho ai cũng kế thừa, nên trình biên dịch không còn biết hết các loại trong nhánh đó; `switch` phải có nhãn bắt cả nhánh.
    5. `null` khi không có `case null` (lab J18: `NullPointerException`), và `MatchException` khi có lớp con mới mà code chưa biên dịch lại. Thêm nữa: accessor của record hay điều kiện `when` có thể tự ném exception.
    6. Biên dịch được, và `Cube` vào nhánh `case Square s`. Nhãn `Square s` khớp mọi object là `Square`, kể cả lớp con của nó, nên nó phủ trọn nhánh `non-sealed` dù trình biên dịch không biết `Cube` tồn tại. Cái mất là độ chi tiết: muốn xử lý `Cube` riêng thì phải tự thêm nhãn `case Cube c` **trước** `case Square s`, và trình biên dịch sẽ không nhắc bạn. (Suy luận từ luật ở §2 và §4; lab chưa chạy.)
    7. Lỗi biên dịch: ngoài module có tên, lớp con được phép phải cùng package với lớp sealed ([JLS §8.1.6](https://docs.oracle.com/javase/specs/jls/se21/html/jls-8.html#jls-8.1.6)). Muốn tách package thì phải đưa cả nhóm vào một module có tên. (Suy luận từ đặc tả; lab J19 chưa có ca này.)

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (thêm lớp con, `non-sealed` hay `final`, có hay không `default`) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 10. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-25-r9`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J18,J19
```

- **J18** in danh sách lớp con được phép, kết quả `area`, và `NullPointerException` khi không có `case null`.
- **J19** biên dịch `SealedMissing.java` (thiếu nhãn `Triangle`) và kiểm thông báo lỗi.

Tự thử thêm (chưa chạy trong lab): tách `Shape` và các lớp con thành một jar, biên dịch một class có `switch` đầy đủ dựa trên jar đó, rồi thêm lớp con mới vào jar mà không biên dịch lại class kia, để thấy `MatchException`.

!!! note "Java 11 khác gì"
    Java 11 không có `sealed`: tính năng là preview ở Java 15–16 và chính thức từ Java 17 ([JEP 409](https://openjdk.org/jeps/409)). Pattern trong `switch` (§4) cần Java 21; trên Java 17 có sealed nhưng chưa có kiểm tra đầy đủ của `switch` với pattern (lab J19: `--release 17` báo `patterns in switch statements are not supported in -source 17`). Trên Java 11, cách gần nhất là class trừu tượng với constructor package-private (chỉ lớp trong package kế thừa được) cộng mẫu Visitor ở §5 để có kiểm tra đủ.

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 11. Học tiếp

- [Pattern matching](pattern_matching.md): `switch` với pattern, record pattern, `when`, `case null`.
- [Records](records.md): lá của cây sealed thường là record.
