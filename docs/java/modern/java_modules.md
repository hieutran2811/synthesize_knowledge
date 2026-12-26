---
title: "Java Module System (JPMS) – Java 9+"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-26
last_verified: null
version_scope: "JLS SE 21 §7.7; JEP 200, JEP 261, JEP 282, JEP 403; javac, java, jdeps, jlink JDK 21 (Temurin 21.0.13.1+2); số đo lab J38, J31; khung \"Java 11 khác gì\""
source_count: 9
---

# Java Module System (JPMS) – Java 9+

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Encapsulation](../oop/encapsulation.md), [Class loader](../jvm/classloader.md) · Học tiếp: [GraalVM native image](graalvm_native.md), [Build tools](../build/build_tools.md).

**Bài này dành cho ai:** người chưa bao giờ viết `module-info.java`, nhưng gặp `InaccessibleObjectException` khi nâng Java, hoặc muốn làm image Docker nhỏ hơn mà chưa biết bắt đầu từ đâu.

**Học xong bạn làm được:**

1. Giải thích module giải quyết vấn đề gì của class path, bằng các lỗi đo được trong lab.
2. Đọc và viết một `module-info.java` với `requires`, `exports`, `opens`, `uses`, `provides`.
3. Quyết định có nên chuyển ứng dụng sang module không, và dùng `jdeps` + `jlink` để có runtime nhỏ ngay cả khi không chuyển.

Đặc tả: [JLS SE 21 §7.7](https://docs.oracle.com/javase/specs/jls/se21/html/jls-7.html#jls-7.7) (khai báo module), [JEP 261](https://openjdk.org/jeps/261) (hệ thống module), [JEP 200](https://openjdk.org/jeps/200) (JDK chia module), [JEP 282](https://openjdk.org/jeps/282) (`jlink`); công cụ [`jdeps`](https://docs.oracle.com/en/java/javase/21/docs/specs/man/jdeps.html), [`jlink`](https://docs.oracle.com/en/java/javase/21/docs/specs/man/jlink.html). Số đo lấy từ lab **J38** (`docs/java/labs/modules/`), lần chạy `t11-lab-2026-12-26-r24`.

<span id="muc-luc"></span>
<span id="1-what-why-module-system"></span>
<span id="11-van-e-truoc-java-9"></span>

## 1. Ba vấn đề của class path

Trước Java 9, JVM chỉ có một **class path**: một danh sách jar phẳng. Khi cần một lớp, JVM tìm từ jar đầu tới jar cuối và lấy lớp đầu tiên tìm thấy. Ba vấn đề sinh ra từ đó:

1. **Thiếu phụ thuộc chỉ lộ ra lúc chạy.** Quên một jar thì ứng dụng vẫn khởi động, rồi ném `NoClassDefFoundError` khi chạy tới đoạn code cần lớp đó.
2. **Hai jar chứa cùng một package không ai báo.** JVM lấy lớp của jar đứng trước; jar kia bị che. Gọi là **split package**.
3. **`public` là public với cả thế giới.** Một lớp `public` trong package "nội bộ" (như `sun.misc.Unsafe` của JDK) vẫn dùng được từ mọi nơi, nên thư viện phụ thuộc vào nội bộ của nhau và của JDK.

Module (Java 9, [JEP 261](https://openjdk.org/jeps/261)) biến ba vấn đề đó thành **lỗi lúc biên dịch hoặc lúc khởi động**. JDK cũng tự chia thành khoảng 70 module ([JEP 200](https://openjdk.org/jeps/200)); lab J38 đếm 69 file trong thư mục `jmods` của JDK 21 (lần chạy `r31`).

<span id="12-cau-truc-module"></span>
<span id="2-module-infojava-cu-phap"></span>
<span id="21-directives"></span>
<span id="22-module-directives-summary"></span>

## 2. `module-info.java`: một module khai báo gì

Một module là một nhóm package có tên, kèm file `module-info.java` ở gốc mã nguồn:

```java
module lab.api {
    exports lab.api;                 // chỉ package này dùng được từ module khác
}

module lab.impl {
    requires lab.api;                // cần module lab.api
    provides lab.api.Greeter with lab.impl.HelloGreeter;   // cung cấp một service
}

module lab.app {
    requires lab.api;
    uses lab.api.Greeter;            // dùng service, không cần biết ai cung cấp
}
```

| Chỉ thị | Nghĩa |
|---|---|
| `requires M` | Module này đọc được module M |
| `requires transitive M` | Ai đọc module này cũng đọc được M (dùng khi API của bạn trả kiểu của M) |
| `requires static M` | Cần M lúc biên dịch, không bắt buộc lúc chạy (annotation, tính năng tùy chọn) |
| `exports P` | Lớp `public` trong package P dùng được từ module khác, lúc biên dịch và lúc chạy |
| `exports P to M` | Chỉ module M được dùng |
| `opens P` | Cho phép **reflection sâu** (kể cả `private`) vào package P lúc chạy, không mở cho biên dịch |
| `uses S` / `provides S with I` | Khai báo dùng và cung cấp service, tìm bằng `ServiceLoader` |

`exports` và `opens` tách nhau có chủ ý: Hibernate hay Jackson cần đọc field `private` của entity/DTO (cần `opens`), nhưng code khác không cần biên dịch dựa vào package đó (không cần `exports`).

## 3. Module trong lab: ba vấn đề thành lỗi sớm

**Lab J38** dựng ba module như §2 và vài trường hợp sai cố ý:

```text
module|greeting=hello An|reflect_internal=IllegalAccessException|app_module=lab.app|modules_in_layer=48
```

| Thử | Kết quả |
|---|---|
| `lab.app` tìm `Greeter` qua `ServiceLoader` | `hello An`: tìm thấy bản cài của `lab.impl`, dù `lab.app` không `requires lab.impl` |
| Reflection vào `lab.api.internal.Secret` (package không `exports`, không `opens`) | `IllegalAccessException` |
| Biên dịch module `lab.peek` dùng `lab.api.internal.Secret` | `error: package lab.api.internal is not visible` |
| Biên dịch module `lab.both` `requires` hai module cùng chứa package `lab.shared` | `error: module lab.both reads package lab.shared from both lab.dup1 and lab.dup2` |
| Chạy một chương trình với cả hai module đó trên module path | `java.lang.LayerInstantiationException: Package lab.shared in both module lab.dup2 and module lab.dup1` |

So với class path: package nội bộ dùng được, split package không ai báo, thiếu jar chỉ lộ khi chạy tới. Với module, mỗi thứ là một lỗi rõ ràng **trước khi** code nghiệp vụ chạy.

<span id="4-services-loose-coupling"></span>

**Service là cách tách phụ thuộc:** `lab.app` chỉ biết interface `Greeter` trong `lab.api`. Thêm một module cung cấp `Greeter` mới vào module path là đủ để `ServiceLoader` tìm thấy, không phải sửa hay biên dịch lại `lab.app`.

<span id="3-module-types"></span>

## 4. Ba loại module

| Loại | Từ đâu | Đọc được | Mở cho |
|---|---|---|---|
| Module có tên | Jar có `module-info.class`, đặt trên module path | Chỉ những gì `requires` | Chỉ những gì `exports`/`opens` |
| Module tự động (automatic) | Jar **không** có `module-info`, đặt trên module path; tên lấy từ `Automatic-Module-Name` trong manifest hoặc tên file | Mọi module | Mọi package |
| Module không tên (unnamed) | Mọi thứ trên class path | Mọi module | Mọi package; nhưng module có tên không `requires` được nó |

Module tự động là cây cầu để chuyển dần: thư viện chưa có `module-info` vẫn được module của bạn `requires` theo tên. Một thư viện chưa chia module nên ít nhất khai báo `Automatic-Module-Name` để tên không phụ thuộc vào tên file jar.

!!! warning "Dễ nhầm"
    "Ứng dụng của tôi không có `module-info.java`, nên module không ảnh hưởng gì." Có ảnh hưởng: code của bạn nằm trong module không tên, nhưng **JDK** là các module có tên và chỉ mở những gì nó `exports`. Đó là lý do reflection vào nội bộ JDK bị chặn từ JDK 17 kể cả với ứng dụng class path (lab J31: `InaccessibleObjectException`, [JEP 403](https://openjdk.org/jeps/403)).

<span id="5-migration-tu-classpath"></span>
<span id="51-bottom-up-migration-strategy"></span>
<span id="52-common-issues-fixes"></span>
<span id="53-maven-gradle-setup"></span>

## 5. Chuyển ứng dụng sang module

Phần lớn ứng dụng Spring Boot hiện nay **vẫn chạy trên class path**, và điều đó hoàn toàn ổn. Nếu muốn chuyển:

- **Từ dưới lên:** chuyển các module lá (không phụ thuộc module nội bộ khác) trước, đặt thư viện chưa chia module trên module path như module tự động.
- **Lỗi thường gặp:**
  - Framework cần reflection: thêm `opens` cho package entity, DTO, cấu hình (hoặc `opens ... to` đúng module của framework).
  - Split package giữa các thư viện cũ (nhiều jar cùng chứa `javax.annotation`, chẳng hạn): phải loại bớt jar, vì module path không cho phép.
  - Thư viện dùng nội bộ JDK: `--add-opens`/`--add-exports` tạm thời, rồi nâng thư viện.
- **Maven/Gradle:** đặt `module-info.java` ở `src/main/java`; plugin compiler tự đưa phụ thuộc lên module path khi thấy file này. Test thường chạy với `--patch-module` hoặc trên class path; cấu hình phần này hay là nơi tốn công nhất.

<span id="6-jlink-custom-jre"></span>

## 6. `jdeps` và `jlink`: runtime nhỏ, kể cả khi không dùng module

`jlink` ghép một runtime **chỉ gồm các module cần dùng**. **Lab J38**:

```text
sizes|app_image_mb=53|base_image_mb=53|jdk_mb=295|image_modules=4
```

- Image cho ứng dụng 3 module: 53 MB, chứa đúng 4 module (`java.base` và ba module của lab), chạy được ngay (`/tmp/img/bin/java -m lab.app/lab.app.Main` in `hello An`).
- JDK đầy đủ: 295 MB. Image chỉ có `java.base`: 53 MB.

Ứng dụng class path cũng dùng được `jlink`: chạy `jdeps --print-module-deps` trên các jar để biết cần module nào của JDK, rồi đưa danh sách đó cho `jlink --add-modules`. Lab J38 chạy `jdeps` trên một lớp dùng `java.sql.Timestamp` và `java.net.http.HttpClient`, kết quả `java.base,java.net.http,java.sql`. Cách này cho image Docker nhỏ mà không phải viết `module-info` nào. Giới hạn cần biết: `jlink` chỉ ghép module có tên, không ghép module tự động (chưa đo trong lab), và runtime thiếu một module mà thư viện cần (qua reflection) chỉ lộ ra lúc chạy, nên phải chạy test trên image đã ghép.

<span id="7-trade-offs-khi-nao-dung"></span>
<span id="71-trade-offs"></span>
<span id="72-khi-nao-dung"></span>

## 7. Khi nào nên dùng module

| Tình huống | Nên | Vì sao |
|---|---|---|
| Viết thư viện dùng chung | Có `module-info`, hoặc ít nhất `Automatic-Module-Name` | Người dùng chọn được module path; ranh giới API rõ |
| Ứng dụng lớn, nhiều đội, cần chặn phụ thuộc vào nội bộ của nhau | Module, hoặc công cụ kiểm kiến trúc | `exports` là ranh giới trình biên dịch kiểm |
| Ứng dụng Spring Boot thông thường | Ở lại class path | Ít ma sát với framework dùng reflection; lợi ích nhỏ |
| Cần image container nhỏ | `jdeps` + `jlink`, không cần chuyển module | Lab J38: 53 so với 295 MB |
| Native image | Không cần module | GraalVM tự phân tích phần được dùng ([GraalVM](graalvm_native.md)) |

## 8. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| Phụ thuộc khai báo, kiểm lúc biên dịch và khởi động | JEP 261 | Thiếu module, split package lộ ra sớm (lab J38) | Phải khai báo và giữ đúng `module-info` |
| `exports` khác `opens` | JLS §7.7 | Cho framework reflection mà không mở cho biên dịch | Hai khái niệm để học; quên `opens` thì framework lỗi lúc chạy |
| Class path vẫn được hỗ trợ (module không tên) | JEP 261 | Ứng dụng cũ chạy không đổi | Không có ranh giới giữa các jar của chính bạn |
| JDK chia module, chặn nội bộ | JEP 200, JEP 403 | JDK đổi phần cài đặt tự do; `jlink` ghép được runtime nhỏ | Thư viện cũ dùng nội bộ JDK hỏng khi nâng lên 17+ |

<span id="73-useful-commands"></span>

## 9. Lệnh hữu ích và bảng chẩn đoán

| Lệnh | Làm gì |
|---|---|
| `java --list-modules` | Liệt kê module của runtime hiện tại (lab: image `jlink` có 4) |
| `java --describe-module java.sql` | Xem một module `requires`/`exports` gì |
| `java --show-module-resolution -m ...` | In quá trình giải phụ thuộc lúc khởi động |
| `jdeps --print-module-deps app.jar` | Module JDK mà jar cần (lab: `java.base,java.net.http,java.sql`) |
| `jlink --add-modules ... --output img --strip-debug --no-header-files --no-man-pages` | Ghép runtime nhỏ |

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| `package X is not visible` | Module chứa X không `exports` X | Lab J38; thêm `exports` hoặc dùng API công khai |
| `module M reads package P from both A and B` / `LayerInstantiationException: Package P in both module ...` | Split package | Lab J38; loại một jar hoặc gộp package |
| `IllegalAccessException`/`InaccessibleObjectException` khi framework reflection | Thiếu `opens` (hoặc nội bộ JDK) | Lab J38, J31; `opens P` hoặc `--add-opens` |
| `ServiceLoader` không tìm thấy bản cài | Module cung cấp thiếu `provides`, hoặc không nằm trên module path | Lab J38; `--show-module-resolution` |
| Ứng dụng chạy trên image `jlink` bị `ClassNotFoundException` | Thiếu module JDK mà thư viện dùng qua reflection | So danh sách `jdeps` với danh sách `--add-modules`; chạy test trên image |

## 10. Tự giải thích theo Feynman

1. Kể ba vấn đề của class path, và với mỗi vấn đề, lab J38 cho thấy module biến nó thành lỗi gì.
2. `exports` và `opens` khác nhau thế nào? Vì sao Hibernate cần `opens` mà không cần `exports`?
3. Vì sao `lab.app` tìm được bản cài `Greeter` của `lab.impl` dù không `requires lab.impl`?
4. Một ứng dụng không có `module-info` vẫn bị ảnh hưởng bởi module ở đâu?
5. Làm sao có runtime nhỏ cho một ứng dụng class path mà không chuyển sang module?
6. **Dự đoán (chưa chạy trong lab):** đổi `module lab.api` thành `exports lab.api; opens lab.api.internal;` rồi chạy lại `lab.app`. Dòng `reflect_internal` ra gì? Còn việc biên dịch `lab.peek` thì sao?
7. **Phát biểu sai:** "module làm ứng dụng chạy nhanh hơn". Sửa lại: lab J38 đo được lợi ích nào, và lợi ích đó không phải tốc độ.
8. **Đổi một dữ kiện:** hai jar cùng chứa package `lab.shared` được đặt trên **class path** thay vì module path. Chuyện gì xảy ra khi chạy?

**Sai câu nào thì đọc lại:** câu 1 → §1, §3 · câu 2 → §2 · câu 3 → §3 · câu 4 → §4 · câu 5 → §6 · câu 6 → §2, §3 · câu 7 → §6, §7 · câu 8 → §1.

??? note "Đáp án"
    1. Package nội bộ dùng được từ ngoài → `package lab.api.internal is not visible` khi biên dịch và `IllegalAccessException` khi reflection; split package không ai báo → lỗi biên dịch "reads package lab.shared from both" và `LayerInstantiationException` khi chạy; thiếu phụ thuộc lộ khi chạy tới → module thiếu `requires` bị báo khi biên dịch hoặc khởi động.
    2. `exports` mở package cho biên dịch và truy cập `public` lúc chạy; `opens` chỉ mở cho reflection sâu lúc chạy (kể cả `private`). Hibernate đọc/ghi field `private` của entity bằng reflection, không cần biên dịch dựa vào package đó.
    3. `lab.app` khai báo `uses lab.api.Greeter`; `lab.impl` khai báo `provides lab.api.Greeter with ...`. Lúc chạy, `ServiceLoader` tìm mọi module trên module path có `provides` cho interface đó (lab J38: `hello An`).
    4. JDK là các module có tên và chỉ mở những gì nó `exports`. Code class path nằm trong module không tên nên vẫn bị chặn khi reflection vào nội bộ JDK (lab J31, JEP 403).
    5. `jdeps --print-module-deps` trên các jar, rồi `jlink --add-modules <danh sách>` để ghép runtime chỉ có các module JDK cần dùng (lab J38: `jdeps` cho `java.base,java.net.http,java.sql`; image 53 MB so với JDK 295 MB).
    6. `reflect_internal` thành `loaded, newInstance=...` (tạo được object): `opens` cho phép reflection sâu. Biên dịch `lab.peek` vẫn lỗi `is not visible`, vì `opens` không mở cho biên dịch. (Suy luận từ JLS §7.7; lab chưa chạy biến thể này.)
    7. Lab J38 đo kích thước: image `jlink` 53 MB so với 295 MB, chỉ 4 module. Lợi ích chính là lỗi sớm hơn, ranh giới rõ hơn và runtime nhỏ hơn; lab không đo tốc độ chạy, và module không phải cơ chế tăng tốc.
    8. Không có lỗi nào: JVM lấy lớp của jar đứng trước trên class path, jar kia bị che. Nếu hai jar có lớp cùng tên khác nội dung, hành vi phụ thuộc vào thứ tự jar. (Suy luận từ cơ chế class path ở §1; lab J38 chỉ chạy ca module path.)

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (`exports` hay `opens`, module path hay class path, module có tên hay tự động) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 11. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-26-r24`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J38
```

Thư mục `modules/`: `src/` (ba module chạy được), `fail/lab.peek` (dùng package không `exports`), `dup/` (split package), `plain/Uses.java` (cho `jdeps`). Lab biên dịch, chạy, rồi ghép image bằng `jlink` và đo kích thước.

Tự thử thêm (chưa chạy trong lab): câu 6 và câu 8.

!!! note "Java 11 khác gì"
    Module, `jdeps` và `jlink` đều có từ Java 9, nên Java 11 làm được mọi thứ trong bài. Khác biệt đo được nằm ở mức độ chặn nội bộ JDK: Java 11 vẫn cho reflection vào nội bộ JDK từ class path (chỉ in cảnh báo), Java 17+ thì chặn (lab J31). Ứng dụng chạy ổn trên Java 11 có thể cần thêm `--add-opens` hoặc nâng thư viện khi lên 21.

<span id="ghi-chu-keywords"></span>

## 12. Học tiếp

- [Encapsulation](../oop/encapsulation.md): `private`, reflection và giới hạn của chúng.
- [GraalVM native image](graalvm_native.md): một cách khác để có runtime nhỏ và khởi động nhanh.
- [Build tools](../build/build_tools.md): phụ thuộc giữa các jar ở cấp build.
