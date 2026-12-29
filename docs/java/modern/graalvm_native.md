---
title: "GraalVM Native Image – Java"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-26
last_verified: null
version_scope: "GraalVM CE 21.0.2+13.1 (native-image 21.0.2, Substrate VM serial GC) trong image ghcr.io/graalvm/native-image-community:21; tài liệu GraalVM bản mới nhất; Spring Boot 4.2 (native image); số đo lab J39 (JVM của cùng image); khung \"Java 11 khác gì\""
source_count: 7
---

# GraalVM Native Image – Java

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [JIT compiler](../jvm/jit_compiler.md), [Reflection](../core/reflection_annotations.md) · Học tiếp: [Java modules](java_modules.md), [Performance tuning](../core/performance_tuning.md).

**Bài này dành cho ai:** người nghe "native image khởi động trong mili giây" và muốn biết đổi lại phải trả gì, trước khi đề xuất dùng nó cho một service thật.

**Học xong bạn làm được:**

1. Giải thích native image khác JVM ở đâu: biên dịch trước toàn bộ, "thế giới đóng", không còn JIT.
2. Đo và đọc đúng kết quả của một bản build, kể cả nhận ra một bản build **không thật sự native**.
3. Quyết định khi nào native image đáng dùng, và khai báo metadata cho reflection để nó chạy đúng.

Tài liệu: [GraalVM Native Image](https://www.graalvm.org/latest/reference-manual/native-image/), [Reachability metadata](https://www.graalvm.org/latest/reference-manual/native-image/metadata/), [Tracing agent](https://www.graalvm.org/latest/reference-manual/native-image/metadata/AutomaticMetadataCollection/), [Tùy chọn build](https://www.graalvm.org/latest/reference-manual/native-image/overview/Options/), [Spring Boot: native image](https://docs.spring.io/spring-boot/reference/packaging/native-image/index.html). Số đo lấy từ lab **J39** (`docs/java/labs/native/`), lần chạy `t11-lab-2026-12-26-r26`, image `ghcr.io/graalvm/native-image-community:21` (GraalVM CE 21.0.2), container 4 CPU, 6 GB.

<span id="1-graalvm-native-image-overview"></span>
<span id="what-graalvm-native-image-la-gi"></span>
<span id="how-kien-truc"></span>

## 1. Biên dịch trước toàn bộ, trong một "thế giới đóng"

Trên JVM thường, chương trình khởi động bằng cách nạp lớp, chạy bằng trình thông dịch, rồi JIT biên dịch dần những đoạn chạy nhiều ([JIT compiler](../jvm/jit_compiler.md)). Native image làm mọi thứ đó **lúc build**:

1. **Phân tích những gì dùng được tới.** Bắt đầu từ `main`, công cụ `native-image` lần theo mọi lời gọi có thể xảy ra, trên code của bạn, thư viện và JDK. Lớp và method không bao giờ được gọi tới thì bị bỏ.
2. **Khởi tạo một phần lúc build.** Một số lớp chạy khối `static {}` ngay lúc build; kết quả được chụp lại thành "heap ảnh" nằm sẵn trong file.
3. **Biên dịch ra mã máy.** Mọi thứ còn lại được biên dịch trước (AOT) thành một file chạy được, kèm một runtime nhỏ (Substrate VM) lo GC và thread.

Giả định cốt lõi là **thế giới đóng**: mọi lớp sẽ dùng lúc chạy phải được biết lúc build. Không nạp lớp mới lúc chạy, không có JIT. Hình dung chuẩn bị sẵn cơm hộp cho chuyến đi: mở ra ăn được ngay, nhưng chỉ có đúng những món đã đóng hộp từ trước.

## 2. Số đo: được gì

**Lab J39** chạy cùng một chương trình (in tên VM và RAM đỉnh rồi thoát) trên JVM và dưới dạng native image:

| | JVM (GraalVM 21.0.2, `java -cp`) | Native image (`--no-fallback`) |
|---|---|---|
| Thời gian từ lúc chạy tới lúc thoát, 5 lần | 41–46 ms | 1–5 ms |
| RAM đỉnh của tiến trình (`VmHWM`) | 41.160 KB | 8.864 KB |
| Tên VM in ra | `OpenJDK 64-Bit Server VM` | `Substrate VM` |
| Kích thước file | (cần cả JDK) | 13.548 KB |

Và phía build:

| Bản build | Thời gian | RAM đỉnh của công cụ build |
|---|---|---|
| `--no-fallback`, không metadata | 24 giây | 1,16 GB |
| `--no-fallback`, có `reflect-config.json` | 21 giây | (không ghi) |

Với chương trình "hello world", native image khởi động nhanh hơn khoảng 10–40 lần và dùng ít RAM hơn khoảng 4–5 lần. Đổi lại, build tốn hàng chục giây và hơn 1 GB RAM **cho một lớp**; ứng dụng Spring Boot thật tốn vài phút và vài GB. Lab đo thời gian bằng `date` quanh cả tiến trình, nên con số JVM gồm cả việc khởi động JVM; đó đúng là thứ một serverless function hay một lệnh CLI phải trả.

<span id="3-reflection-dynamic-features"></span>
<span id="what-van-e-voi-aot"></span>

## 3. Reflection trong thế giới đóng

Phân tích ở §1 nhìn thấy lời gọi trực tiếp. Nó **không** biết lớp nào sẽ được tìm bằng một chuỗi chỉ có lúc chạy. **Lab J39** chạy `Class.forName(args[1])` với tên lớp truyền từ dòng lệnh:

| Chạy trên | Kết quả |
|---|---|
| JVM | `created_Target` |
| Native image, không metadata | `ClassNotFoundException` |
| Native image, có `reflect-config.json` liệt kê `NativeLab$Target` | `created_Target` |

Lớp `Target` có trong mã nguồn, nhưng vì không ai gọi nó trực tiếp, phân tích đã bỏ nó khỏi image. Cùng loại vấn đề xảy ra với: dynamic proxy, đọc resource (`getResource`), Java serialization, JNI, và mọi thư viện dựa trên reflection (Jackson, Hibernate, Spring). Những thứ đó cần **metadata** khai báo trước.

<span id="how-reflection-configuration"></span>

Khai báo metadata: đặt file JSON trong `META-INF/native-image/<groupId>/<artifactId>/` trên classpath. Lab dùng định dạng `reflect-config.json` của GraalVM 21:

```json
[ { "name": "NativeLab$Target", "methods": [ { "name": "<init>", "parameterTypes": [] } ] } ]
```

Tài liệu bản mới nhất của GraalVM dùng một file chung `reachability-metadata.json` và vẫn đọc các định dạng cũ ([Reachability metadata](https://www.graalvm.org/latest/reference-manual/native-image/metadata/)). Khi `Class.forName` nhận một **chuỗi hằng** trong code, phân tích tự nhận ra và không cần file.

<span id="4-tracing-agent-auto-generate-config"></span>
<span id="how-java-agent-tu-ong-detect-reflection-calls"></span>

**Tự thu metadata:** chạy ứng dụng trên JVM với tracing agent (`java -agentlib:native-image-agent=config-output-dir=...`). Agent ghi lại mọi lệnh reflection, proxy, resource thực sự xảy ra. Giới hạn: agent chỉ thấy những đường code đã chạy trong lần đó, nên phải chạy đủ các tình huống (thường là cả bộ test). Với thư viện phổ biến, metadata đã có sẵn trong GraalVM Reachability Metadata Repository mà plugin Maven/Gradle tự tải.

## 4. Cái bẫy: bản build "native" nhưng vẫn cần JVM

Lần chạy đầu của lab (r25) cho kết quả lạ: bản build không có tùy chọn gì khởi động chậm như JVM, và reflection theo tên lúc chạy vẫn chạy. Lần r26 đo rõ:

```text
build_default_note|text=Generating fallback image...
native|mode=hello|...|vm=OpenJDK 64-Bit Server VM|peak_rss_kb=56220     (bản build mặc định)
native|mode=hello|...|vm=Substrate VM|peak_rss_kb=8864                  (bản --no-fallback)
```

Với GraalVM 21.0.2, khi phân tích gặp tính năng động mà nó không giải được (ở đây là `Class.forName` với tên lúc chạy), `native-image` mặc định tạo một **fallback image**: một file chạy được nhưng thực chất khởi động một JVM bên trong. Build vẫn "thành công" (35 giây, 13.716 KB), và không có lỗi nào ngoài một dòng log.

!!! warning "Dễ nhầm"
    "Build `native-image` thành công nghĩa là đã có native image." Với GraalVM 21, không chắc: lab J39 cho thấy bản build mặc định là fallback, in `vm=OpenJDK 64-Bit Server VM` và dùng 56 MB RAM. Luôn build với `--no-fallback` (lỗi thì báo lỗi thay vì lặng lẽ cần JVM), và kiểm tên VM hoặc thời gian khởi động của file kết quả. Tài liệu tùy chọn bản mới nhất không còn mô tả fallback; lab chỉ đo bản 21.0.2.

<span id="5-spring-boot-native"></span>
<span id="how-spring-aot-processing"></span>
<span id="how-native-hints-spring-aot"></span>
<span id="how-native-specific-limitations"></span>

## 5. Spring Boot với native image

Spring dựa nhiều vào reflection và quyết định cấu hình lúc chạy, nên Spring Boot thêm một bước **AOT processing** lúc build ([Spring Boot: native image](https://docs.spring.io/spring-boot/reference/packaging/native-image/index.html)):

- Chạy phần khởi tạo của Spring lúc build để biết **bean nào tồn tại**, rồi sinh code Java tạo đúng các bean đó (thay cho việc quét classpath và đọc annotation lúc chạy).
- Sinh metadata (reflection, proxy, resource) cho những gì Spring cần, qua API `RuntimeHints`; thư viện và code của bạn bổ sung hint của riêng mình.

Hệ quả cần biết trước:

- **Cấu hình bị "đóng băng" lúc build:** điều kiện như `@ConditionalOnProperty`, `@Profile` được quyết định khi build, không phải khi chạy. Đổi profile lúc chạy không làm xuất hiện bean mới.
- Không nạp thêm lớp lúc chạy; thư viện chưa có metadata có thể lỗi ở những đường code ít chạy.
- Mỗi lần build chậm hơn nhiều so với build jar; thường chỉ build native ở pipeline phát hành, còn phát triển hằng ngày vẫn chạy trên JVM.

<span id="2-setup-build"></span>
<span id="how-installation"></span>
<span id="how-mavengradle-config"></span>
<span id="6-dockerfile-native-image-containers"></span>

## 6. Build và đóng gói

- Cài: một bản GraalVM có `native-image` (lab dùng image Docker chính thức), hoặc build trong container để máy dev không cần cài.
- Maven/Gradle: plugin `native-maven-plugin`/`org.graalvm.buildtools.native`; với Spring Boot, `mvn -Pnative native:compile` hoặc `./gradlew nativeCompile`.
- Docker: build nhiều tầng: tầng 1 dùng image GraalVM để build (cần CPU và RAM, lab: 1,16 GB cho một lớp), tầng 2 chỉ chép file chạy vào một image nền nhỏ. Native image build cho Linux chạy trên Linux; muốn image cho kiến trúc khác (ARM) thì build trên kiến trúc đó.
- **Phiên bản:** image `native-image-community:21` mà lab dùng là GraalVM CE **21.0.2** (01/2024), cũ hơn nhiều so với các bản vá JDK 21 hiện tại (lab Temurin dùng 21.0.13). Bản Community cho JDK 21 không theo kịp các bản vá JDK; kiểm phiên bản trước khi chọn.

<span id="7-performance-characteristics"></span>
<span id="how-startup-memory-comparison"></span>
<span id="how-memory-footprint-breakdown"></span>

## 7. Không có JIT: hiệu năng khi chạy lâu

Native image khởi động nhanh vì đã biên dịch trước, nhưng cũng vì thế mà **không có JIT** tối ưu theo dữ liệu chạy thật (inline theo type profile, [Polymorphism §4](../oop/polymorphism.md)). Với service chạy lâu và tải cao, thông lượng đỉnh của native image có thể thấp hơn JVM đã chạy nóng; Oracle GraalVM có tối ưu theo profile (PGO) để bù một phần. Thêm nữa, Substrate VM bản Community dùng **Serial GC** (dòng `Substrate VM ... serial gc` khi in phiên bản), không có G1 hay ZGC: heap lớn và nhiều thread sẽ có pause dài hơn. Lab J39 chỉ đo chương trình ngắn, **chưa** đo thông lượng hay GC khi chạy lâu.

Nguồn tiết kiệm RAM: không có trình biên dịch JIT, không có metadata của lớp không dùng, không có bytecode, và heap ảnh khởi tạo sẵn.

<span id="why-khi-nao-can-native-image"></span>
<span id="8-compare-trade-offs"></span>
<span id="compare-graalvm-native-vs-jvm-vs-jlink"></span>
<span id="compare-quarkus-vs-spring-native-vs-micronaut"></span>
<span id="trade-offs"></span>

## 8. Khi nào nên dùng

| Tình huống | Chọn | Vì sao |
|---|---|---|
| Serverless, scale-to-zero, lệnh CLI chạy ngắn | Native image | Khởi động mili giây, RAM nhỏ (lab J39) |
| Nhiều instance nhỏ, chi phí tính theo RAM | Native image (sau khi đo thông lượng) | RAM đỉnh nhỏ hơn vài lần |
| Service chạy lâu, tải cao, cần thông lượng đỉnh | JVM | JIT tối ưu theo dữ liệu thật; GC hiện đại |
| Chỉ muốn image container nhỏ hơn | JVM + `jlink` | 53 MB so với 295 MB, không đổi cách chạy ([Java modules §6](java_modules.md)) |
| Dùng nhiều thư viện dựa trên reflection chưa có metadata | JVM | Chi phí khai báo metadata và rủi ro lỗi lúc chạy cao |

Framework thiết kế cho AOT từ đầu (Quarkus, Micronaut) làm phần lớn việc lúc build nên thường ít ma sát với native image hơn; Spring Boot đạt được qua bước AOT ở §5. Lab không so sánh các framework.

## 9. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| Thế giới đóng, phân tích lúc build | Tài liệu Native Image | Bỏ được code không dùng; khởi động không cần nạp lớp (lab: 1–5 ms) | Reflection theo tên lúc chạy cần metadata (lab: `ClassNotFoundException`) |
| Biên dịch trước, không JIT | Tài liệu Native Image | RAM nhỏ (lab: 8,9 so với 41 MB) | Không tối ưu theo profile lúc chạy |
| Fallback image khi không giải được tính năng động (GraalVM 21) | Lab J39 | Build không thất bại | Kết quả vẫn cần JVM mà không báo rõ |
| Spring AOT quyết định bean lúc build | Spring Boot | Khởi động không quét classpath | Cấu hình đóng băng lúc build |

## 10. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| File "native" khởi động chậm như JVM | Fallback image | Lab J39; log build có "Generating fallback image"; build lại với `--no-fallback` |
| `ClassNotFoundException`/`NoSuchMethodException` chỉ khi chạy native | Thiếu metadata reflection | Lab J39; tracing agent hoặc thêm vào `reflect-config.json`/`reachability-metadata.json` |
| Resource (file cấu hình, template) không tìm thấy khi chạy native | Thiếu metadata resource | Thêm khai báo resource |
| Bean có điều kiện không xuất hiện khi chạy native | Điều kiện được quyết định lúc build (Spring AOT) | Build với đúng profile/thuộc tính |
| Build bị kill hoặc rất chậm | Thiếu RAM/CPU cho công cụ build | Lab J39: 1,16 GB cho một lớp; tăng giới hạn container |
| Pause GC dài dưới tải | Serial GC của Substrate VM bản Community | In phiên bản (`serial gc`); đo và so với JVM |

## 11. Tự giải thích theo Feynman

1. Dùng ví dụ cơm hộp, giải thích "thế giới đóng" và vì sao nó làm khởi động nhanh.
2. Lab J39: vì sao `Class.forName(args[1])` chạy trên JVM mà native image ném `ClassNotFoundException`?
3. Fallback image là gì? Làm sao biết một bản build có phải fallback không?
4. Kể ba hệ quả của việc Spring Boot quyết định bean lúc build.
5. Vì sao native image có thể chậm hơn JVM với một service chạy lâu, dù khởi động nhanh hơn?
6. **Dự đoán (chưa chạy trong lab):** đổi code thành `Class.forName("NativeLab$Target")` (chuỗi hằng) và build `--no-fallback` không có file metadata. Chạy native thì ra gì?
7. **Phát biểu sai:** "native image luôn tốt hơn JVM vì nhanh hơn và nhẹ hơn". Sửa lại bằng số đo và giới hạn của lab J39.
8. **Đổi một dữ kiện:** chạy tracing agent với một bộ test chỉ đi qua 70% đường code. Bản native build từ metadata đó có rủi ro gì?

**Sai câu nào thì đọc lại:** câu 1 → §1 · câu 2 → §3 · câu 3 → §4 · câu 4 → §5 · câu 5 → §7 · câu 6 → §3 · câu 7 → §2, §7, §8 · câu 8 → §3.

??? note "Đáp án"
    1. Mọi món (lớp, method) được chuẩn bị và đóng hộp lúc build; lúc chạy chỉ mở ra dùng, không phải nấu (nạp lớp, thông dịch, JIT). Đổi lại, chỉ có những món đã đóng hộp: không thêm lớp mới lúc chạy.
    2. Phân tích lúc build không biết chuỗi `args[1]` sẽ là gì, nên không giữ lớp `Target` (không ai gọi nó trực tiếp). JVM thì nạp lớp từ classpath lúc chạy (lab J39).
    3. Một file chạy được nhưng bên trong khởi động JVM, được tạo khi phân tích không giải được tính năng động. Nhận biết: log build "Generating fallback image", tên VM in ra là `OpenJDK 64-Bit Server VM`, khởi động chậm như JVM (lab J39: 56 MB RAM). Phòng tránh: `--no-fallback`.
    4. Điều kiện (`@ConditionalOnProperty`, `@Profile`) bị đóng băng lúc build; không nạp lớp mới lúc chạy; build chậm hơn nhiều nên thường chỉ build native khi phát hành.
    5. Không có JIT tối ưu theo dữ liệu thật (inline theo type profile), và bản Community dùng Serial GC. JVM chạy nóng có thể cho thông lượng cao hơn. (Cơ chế từ tài liệu; lab J39 chưa đo thông lượng.)
    6. `created_Target`: khi tên lớp là chuỗi hằng, phân tích nhận ra lời gọi và tự giữ lớp đó. (Theo tài liệu metadata; lab chưa chạy biến thể này.)
    7. Lab J39: nhanh hơn khoảng 10–40 lần khi khởi động (1–5 ms so với 41–46 ms) và RAM đỉnh nhỏ hơn khoảng 4–5 lần cho một chương trình ngắn. Nhưng build tốn 21–35 giây và 1,16 GB RAM cho một lớp, reflection cần metadata, bản build mặc định có thể là fallback, và lab chưa đo thông lượng hay GC khi chạy lâu. "Tốt hơn" phụ thuộc vào việc khởi động hay thông lượng quan trọng hơn.
    8. 30% đường code chưa chạy có thể dùng reflection/resource chưa được ghi lại; bản native sẽ lỗi `ClassNotFoundException` hoặc thiếu resource đúng ở những đường đó, thường là đường xử lý lỗi hay tính năng ít dùng, và chỉ lộ ra trên production.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (chuỗi hằng hay chuỗi lúc chạy, có hay không `--no-fallback`, có hay không metadata) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 12. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-26-r26`; lần `r25` có thiết kế đo sai, vì bản build mặc định là fallback, và được giữ lại làm bằng chứng):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J39
```

Lab tải image `ghcr.io/graalvm/native-image-community:21` (khoảng 1,41 GB theo `docker images` trên máy chạy lab; không phải số đo của runner), build ba bản (mặc định, `--no-fallback`, `--no-fallback` với `native/config/`), rồi so thời gian khởi động, RAM đỉnh và reflection với JVM của cùng image. Cần ít nhất 4 CPU và 6 GB RAM cho container.

Tự thử thêm (chưa chạy trong lab): câu 6, và tracing agent trên chương trình của lab.

!!! note "Java 11 khác gì"
    GraalVM từng có bản cho Java 11 (dòng GraalVM 21.x, 22.x), nay đã hết hỗ trợ. Spring Boot 3 trở lên (native image chính thức) cần Java 17, nên với dự án Java 11 thì native image thực tế đi kèm việc nâng cả Java lẫn Spring. Cách giảm thời gian khởi động không đổi cách chạy trên JVM là CDS ([Class loader](../jvm/classloader.md)).

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 13. Học tiếp

- [Java modules](java_modules.md): `jlink` cho image nhỏ mà vẫn chạy trên JVM.
- [JIT compiler](../jvm/jit_compiler.md): những gì native image từ bỏ.
- [Reflection](../core/reflection_annotations.md): vì sao reflection cần khai báo trước.
