---
title: "Build Tools: Maven & Gradle (Deep Dive)"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-26
last_verified: null
version_scope: "Apache Maven 3.9.16 (image maven:3.9-eclipse-temurin-21), maven-dependency-plugin 3.8.1, maven-enforcer-plugin 3.5.0; tài liệu Gradle bản hiện hành; số đo lab J40, J25; khung \"Java 11 khác gì\""
source_count: 10
---

# Build Tools: Maven & Gradle (Deep Dive)

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Class loader](../jvm/classloader.md), [Errors §linkage](../core/errors.md) · Học tiếp: [Java modules](../modern/java_modules.md), [Testing](../core/testing.md).

**Bài này dành cho ai:** người chạy `mvn package` hay `./gradlew build` mỗi ngày nhưng chưa từng đọc cây phụ thuộc, và từng gặp `NoSuchMethodError` trên môi trường thật dù code biên dịch không lỗi.

**Học xong bạn làm được:**

1. Giải thích một build tool làm gì: tải phụ thuộc, chạy các bước theo thứ tự, và **chọn một phiên bản** khi nhiều thư viện cần các phiên bản khác nhau.
2. Đọc cây phụ thuộc, tìm xung đột phiên bản, và sửa đúng cách (biết vì sao `dependencyManagement` đôi khi không có tác dụng).
3. Chọn giữa Maven và Gradle, và đặt các rào chắn (enforcer, khóa phiên bản, xác minh) cho dự án thật.

Tài liệu: Maven [Dependency Mechanism](https://maven.apache.org/guides/introduction/introduction-to-dependency-mechanism.html), [Build Lifecycle](https://maven.apache.org/guides/introduction/introduction-to-the-lifecycle.html), [dependencyConvergence](https://maven.apache.org/enforcer/enforcer-rules/dependencyConvergence.html); Gradle [Graph resolution](https://docs.gradle.org/current/userguide/graph_resolution.html), [Java Library plugin](https://docs.gradle.org/current/userguide/java_library_plugin.html), [Build cache](https://docs.gradle.org/current/userguide/build_cache.html). Số đo lấy từ lab **J40** (`docs/java/labs/mediation/`), lần chạy `t11-lab-2026-12-26-r24`, Maven 3.9.16.

<span id="what-build-tool-la-gi-giai-quyet-gi"></span>

## 1. Build tool giải quyết ba việc

1. **Lấy phụ thuộc:** bạn khai báo "cần Jackson 2.21.9", build tool tải nó cùng mọi thứ **nó** cần (phụ thuộc bắc cầu) từ kho (Maven Central), lưu vào cache cục bộ (`~/.m2/repository`, `~/.gradle/caches`).
2. **Chạy các bước theo thứ tự:** biên dịch, chạy test, đóng gói, phát hành.
3. **Chọn một phiên bản khi có xung đột:** nếu thư viện A cần `util 2.0` mà bạn khai báo `util 1.0`, class path chỉ chứa được **một** bản. Build tool phải chọn, và cách chọn của Maven khác Gradle.

Việc thứ ba ít người để ý nhất, nhưng là nguồn của các lỗi khó tìm nhất (§4).

<span id="phan-1-maven"></span>
<span id="components-pom-coordinates"></span>

## 2. Maven: tọa độ và vòng đời

Mỗi artifact có **tọa độ** `groupId:artifactId:version` (ví dụ `com.fasterxml.jackson.core:jackson-databind:2.21.9`). File `pom.xml` khai báo tọa độ của dự án, các phụ thuộc và plugin.

<span id="how-build-lifecycle-phase-goal"></span>

Maven chạy theo **vòng đời** cố định gồm các **phase**: `validate` → `compile` → `test` → `package` → `verify` → `install` → `deploy`. Gọi `mvn package` là chạy mọi phase **đến** `package`. Mỗi phase gắn một hoặc nhiều **goal** của plugin (ví dụ `compiler:compile` gắn vào `compile`, `surefire:test` gắn vào `test`). Hình dung một dây chuyền: bạn chỉ chọn trạm dừng, các trạm trước luôn chạy.

<span id="how-dependency-scopes"></span>

| Scope | Có lúc biên dịch | Có lúc chạy test | Đóng vào ứng dụng | Ví dụ |
|---|---|---|---|---|
| `compile` (mặc định) | Có | Có | Có | Jackson, Spring |
| `provided` | Có | Có | Không (môi trường chạy cung cấp) | Servlet API khi deploy vào Tomcat ngoài |
| `runtime` | Không | Có | Có | Driver JDBC |
| `test` | Chỉ code test | Có | Không | JUnit, Mockito |

<span id="how-transitive-dependency-mediation"></span>

## 3. Maven chọn phiên bản: "nearest wins"

Khi cùng một artifact xuất hiện nhiều lần với phiên bản khác nhau, Maven chọn bản có đường đi **ngắn nhất** từ dự án của bạn trong cây phụ thuộc ("nearest definition"); nếu cùng độ sâu thì bản khai báo trước thắng. **Lab J40** dựng đúng tình huống:

- `app` khai báo trực tiếp `util 1.0` và `lib-a 1.0`.
- `lib-a` được biên dịch với `util 2.0` và gọi method `Text.title()`, chỉ có từ bản 2.0.

```text
[INFO] +- lab.mediation:util:jar:1.0:compile
[INFO] \- lab.mediation:lib-a:jar:1.0:compile
[INFO]    \- (lab.mediation:util:jar:2.0:compile - omitted for conflict with 1.0)
```

`util 1.0` ở độ sâu 1 thắng `util 2.0` ở độ sâu 2. Build **thành công**, không cảnh báo. Lỗi chỉ hiện khi chạy:

```text
mediation|util_on_classpath=util-1.0.jar|result=NoSuchMethodError:'java.lang.String lab.util.Text.title(java.lang.String)'
```

`lib-a` gọi một method không có trong bản `util` đang nằm trên class path. Đây đúng là lỗi liên kết ở [Errors](../core/errors.md) (lab J25), và nguồn gốc của nó là một quyết định im lặng của build tool.

<span id="how-dependencymanagement-bom-quan-ly-version-tap-trung"></span>

## 4. Sửa xung đột: cái gì có tác dụng, cái gì không

Lab J40 thử ba cách:

| Cách | Bản `util` trên class path | Kết quả |
|---|---|---|
| Không làm gì | `util-1.0.jar` | `NoSuchMethodError` |
| Profile `pinned`: thêm `dependencyManagement` đặt `util` = 2.0 | **`util-1.0.jar`** | Vẫn `NoSuchMethodError` |
| Profile `upgrade`: đổi chính khai báo trực tiếp thành 2.0 | `util-2.0.jar` | `Hello An` |

Cách thứ hai **không có tác dụng**, và đây là chỗ nhiều người nhầm. Tài liệu Maven ghi: dependency management "takes precedence over dependency mediation **for transitive dependencies**". Nó áp cho phụ thuộc bắc cầu và cho khai báo **không ghi phiên bản**; một phiên bản ghi thẳng trong `<dependencies>` của chính `pom.xml` đó vẫn thắng.

!!! warning "Dễ nhầm"
    "Thêm `dependencyManagement` (hay import một BOM) là khóa được phiên bản." Chỉ đúng khi khai báo trực tiếp **không** ghi phiên bản, hoặc với phụ thuộc bắc cầu. Lab J40: `dependencyManagement` đặt 2.0 nhưng khai báo trực tiếp ghi 1.0, nên class path vẫn có 1.0. Khi dùng BOM (như của Spring Boot), hãy **bỏ** `<version>` ở các khai báo trực tiếp để BOM có tác dụng.

**BOM** (bill of materials) là một `pom` chỉ chứa `dependencyManagement`, được `import` vào dự án để dùng một bộ phiên bản đã kiểm thử cùng nhau. Spring Boot quản lý phiên bản của hàng trăm thư viện theo cách này (lab `c3app` của repo import BOM của Spring Boot 4.2.1; lab `dataapp` ghi thẳng cùng các phiên bản Jackson và Hibernate Validator mà BOM đó quản lý).

**Rào chắn:** quy tắc `dependencyConvergence` của maven-enforcer-plugin làm build **thất bại** khi có xung đột. Lab J40:

```text
[INFO] BUILD FAILURE
[ERROR] Dependency convergence error for lab.mediation:util:jar:1.0 paths to dependency are:
```

Lỗi lúc build rẻ hơn nhiều so với `NoSuchMethodError` trên production. Với dự án có nhiều thư viện, quy tắc này có thể báo rất nhiều xung đột vô hại lúc đầu; xử lý dần bằng cách khai báo rõ phiên bản cần dùng.

<span id="how-multi-module-reactor"></span>
<span id="how-profiles-plugin-pho-bien"></span>

## 5. Nhiều module, profile và plugin

- **Multi-module (reactor):** một `pom` cha liệt kê các module con; Maven sắp thứ tự build theo phụ thuộc giữa chúng. Đặt `dependencyManagement` và `pluginManagement` ở `pom` cha để mọi module dùng cùng phiên bản.
- **Profile:** một khối cấu hình bật theo tên (`-Pnative`), biến môi trường, hệ điều hành. Lab J40 dùng profile `enforce`, `pinned`, `upgrade` để chạy ba biến thể trên cùng một `pom`. Đừng dùng profile để tạo các bản build khác nhau cho các môi trường (dev/prod): cùng một artifact nên chạy được ở mọi nơi, cấu hình đưa vào lúc chạy.
- **Plugin hay dùng:** `maven-compiler-plugin` (`release`, `-parameters`, xem [Reflection §2](../core/reflection_annotations.md)), `surefire`/`failsafe` (test đơn vị và test tích hợp), `maven-dependency-plugin` (`tree`, `copy-dependencies`, `analyze`), `spring-boot-maven-plugin` (đóng gói jar chạy được).

<span id="phan-2-gradle"></span>
<span id="components-build-script-task-graph"></span>

## 6. Gradle: đồ thị task và "highest wins"

Gradle không có vòng đời cố định. Script build (Kotlin hoặc Groovy) khai báo các **task** và phụ thuộc giữa chúng; Gradle dựng **đồ thị task** rồi chỉ chạy những task cần cho mục tiêu.

Khác biệt quan trọng nhất về phụ thuộc: khi có xung đột, Gradle mặc định **chọn phiên bản cao nhất** trong mọi phiên bản được yêu cầu trên cả đồ thị ([Graph resolution](https://docs.gradle.org/current/userguide/graph_resolution.html): "selects the highest version"). Với tình huống ở lab J40, Gradle sẽ chọn `util 2.0`, và lỗi `NoSuchMethodError` không xảy ra. Cái giá ngược lại: code của **bạn** viết cho `util 1.0` có thể chạy với 2.0 mà bạn không chủ động nâng; nếu 2.0 bỏ một method bạn dùng, lỗi chuyển sang phía bạn. (Lab chỉ chạy Maven; hành vi của Gradle lấy từ tài liệu.)

<span id="how-configurations-quan-trong-nhat-api-vs-implementation"></span>
<span id="api-vs-implementation-tang-toc-build-ong-goi-tot-hon"></span>

**`api` và `implementation`** (plugin `java-library`): phụ thuộc khai báo `implementation` **không** lộ ra cho module dùng thư viện của bạn lúc biên dịch; khai báo `api` thì có. Dùng `implementation` mặc định, chỉ dùng `api` khi kiểu của phụ thuộc xuất hiện trong API công khai của bạn. Lợi ích: module dùng thư viện không vô tình phụ thuộc vào phụ thuộc nội bộ của nó, và đổi phụ thuộc `implementation` không bắt các module đó biên dịch lại. Đây là cùng ý tưởng với `requires` và `requires transitive` của module ([Java modules §2](../modern/java_modules.md)).

<span id="how-vi-sao-gradle-co-the-nhanh-hon-maven"></span>

**Vì sao Gradle có thể nhanh hơn:** mỗi task khai báo input và output; nếu không đổi thì task được bỏ qua (incremental build), và kết quả có thể lấy từ **build cache** (cục bộ hoặc chia sẻ cho cả đội, [Build cache](https://docs.gradle.org/current/userguide/build_cache.html)). Thêm một tiến trình nền (daemon) giữ JVM đã chạy nóng giữa các lần build. Maven có các cơ chế tương tự qua extension, nhưng không phải mặc định.

<span id="how-version-catalog-platform-bom"></span>
<span id="how-custom-task-wrapper"></span>

**Version catalog và platform:** `libs.versions.toml` gom mọi phiên bản về một file ([Version catalogs](https://docs.gradle.org/current/userguide/version_catalogs.html)); `platform(...)` import một BOM Maven. **Wrapper** (`gradlew`, và `mvnw` cho Maven) ghim phiên bản build tool trong repo để mọi máy và CI dùng cùng một bản.

<span id="compare-maven-vs-gradle"></span>
<span id="when-chon-build-tool-nao"></span>
<span id="trade-offs"></span>

## 7. Chọn Maven hay Gradle

| Tiêu chí | Maven | Gradle |
|---|---|---|
| Cấu hình | XML khai báo, vòng đời cố định | Script, linh hoạt |
| Chọn phiên bản khi xung đột | Gần nhất thắng (lab J40) | Cao nhất thắng (tài liệu Gradle) |
| Tốc độ build lớn | Ổn; tăng tốc qua extension | Incremental, build cache, daemon mặc định |
| Đọc hiểu cho người mới | Dễ: mọi dự án giống nhau | Khó hơn: mỗi script một kiểu |
| Hệ sinh thái Spring Boot | Hỗ trợ đầy đủ | Hỗ trợ đầy đủ |
| Android | Không | Chuẩn |

Quy tắc thực dụng: dự án backend thông thường, đội đã quen Maven → giữ Maven. Monorepo lớn với thời gian build là vấn đề → Gradle. Điều quan trọng hơn chọn tool là **biết tool của bạn chọn phiên bản thế nào** và đặt rào chắn (§4, §8).

<span id="real-world-usage"></span>
<span id="bao-mat-quan-tri-dependency-cho-ca-2"></span>
<span id="cicd"></span>
<span id="spring-boot"></span>

## 8. Quản trị phụ thuộc trong dự án thật

- **Xem cây trước khi sửa:** `mvn dependency:tree -Dverbose` (thấy dòng `omitted for conflict`, như lab J40), `./gradlew dependencies` hoặc `dependencyInsight --dependency util`.
- **Chặn xung đột lúc build:** `dependencyConvergence` (Maven), `failOnVersionConflict()` (Gradle).
- **Dùng BOM và bỏ `<version>` ở khai báo trực tiếp** để có một nguồn phiên bản duy nhất (§4).
- **Bảo mật chuỗi cung ứng:** quét lỗ hổng phụ thuộc trong CI; Gradle có xác minh checksum và chữ ký phụ thuộc ([Dependency verification](https://docs.gradle.org/current/userguide/dependency_verification.html)); chỉ dùng kho tin cậy hoặc một proxy nội bộ.
- **CI tái lập được:** wrapper ghim phiên bản tool, cache thư mục phụ thuộc giữa các lần chạy, build một lần rồi dùng cùng artifact cho mọi môi trường.
- **Spring Boot:** kế thừa `spring-boot-starter-parent` để có phiên bản đã kiểm thử, cấu hình `-parameters` và plugin đóng gói; chỉ import BOM `spring-boot-dependencies` thì có phiên bản nhưng **không** có `-parameters`, phải tự thêm ([Reflection §2](../core/reflection_annotations.md)). Khi buộc phải đổi phiên bản một thư viện mà BOM quản lý, đổi qua thuộc tính của BOM (ví dụ `<jackson-bom.version>`) thay vì thêm `<version>` rải rác.

## 9. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| Maven: gần nhất thắng | Maven Dependency Mechanism | Khai báo trực tiếp luôn có hiệu lực; đoán được từ `pom` của bạn | Thư viện bắc cầu có thể nhận bản cũ hơn bản nó cần (lab J40: `NoSuchMethodError`) |
| `dependencyManagement` chỉ áp cho bắc cầu và khai báo không phiên bản | Maven Dependency Mechanism | Khai báo trực tiếp không bị ghi đè ngầm | Thêm `dependencyManagement` mà không bỏ `<version>` thì không có tác dụng (lab J40) |
| Gradle: cao nhất thắng | Gradle Graph resolution | Thư viện bắc cầu ít khi thiếu method | Code của bạn có thể chạy với bản mới hơn mà không chủ động nâng |
| Vòng đời cố định (Maven) và đồ thị task (Gradle) | Tài liệu hai tool | Maven: mọi dự án giống nhau. Gradle: chỉ chạy việc cần | Maven: khó tùy biến. Gradle: script khó đọc |

## 10. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| `NoSuchMethodError`/`NoClassDefFoundError` lúc chạy, build không lỗi | Bản thư viện trên class path cũ hơn bản một thư viện khác cần | Lab J40; `mvn dependency:tree -Dverbose`, tìm `omitted for conflict` |
| Thêm `dependencyManagement`/BOM mà phiên bản không đổi | Khai báo trực tiếp vẫn ghi `<version>` | Lab J40; bỏ `<version>` hoặc đổi chính khai báo đó |
| Build chạy được trên máy này, lỗi trên máy khác | Khác phiên bản tool, hoặc phạm vi phiên bản (`[1.0,)`), hoặc cache cục bộ | Dùng wrapper; tránh phạm vi phiên bản; build sạch trong CI |
| Lớp có ở `compile` nhưng thiếu khi chạy trên server | Scope `provided` mà server không cung cấp | Kiểm scope |
| Test tích hợp không chạy với `mvn test` | Test tích hợp gắn vào `failsafe` ở phase `verify` | `mvn verify` |
| Build Maven quá chậm với nhiều module | Không dùng incremental/cache | Chạy song song (`-T`), extension build cache, hoặc cân nhắc Gradle |

## 11. Tự giải thích theo Feynman

1. Kể ba việc của một build tool, và nói việc nào gây lỗi khó tìm nhất.
2. `mvn package` chạy những phase nào? Vì sao không cần gọi `compile` trước?
3. Lab J40: vì sao Maven chọn `util 1.0`, và vì sao lỗi chỉ hiện khi chạy?
4. Vì sao profile `pinned` (thêm `dependencyManagement` = 2.0) không sửa được lỗi, còn profile `upgrade` thì sửa được?
5. Gradle chọn phiên bản nào trong tình huống của lab J40, và cái giá của cách chọn đó là gì?
6. **Dự đoán (chưa chạy trong lab):** bỏ hẳn `<version>` ở khai báo trực tiếp `util` trong `app` và giữ `dependencyManagement` đặt 2.0. Class path chứa bản nào, và `App` in ra gì?
7. **Phát biểu sai:** "build thành công nghĩa là các thư viện tương thích với nhau". Sửa lại bằng kết quả của lab J40.
8. **Đổi một dữ kiện:** `app` không khai báo `util` trực tiếp, nhưng có thêm một thư viện `lib-b` (độ sâu 1) phụ thuộc `util 1.0`, khai báo **trước** `lib-a`. Maven chọn bản nào?

**Sai câu nào thì đọc lại:** câu 1 → §1 · câu 2 → §2 · câu 3 → §3 · câu 4 → §4 · câu 5 → §6 · câu 6 → §4 · câu 7 → §3, §4 · câu 8 → §3.

??? note "Đáp án"
    1. Lấy phụ thuộc (kể cả bắc cầu), chạy các bước theo thứ tự, chọn một phiên bản khi xung đột. Việc chọn phiên bản gây lỗi khó tìm nhất, vì nó im lặng và lỗi chỉ hiện lúc chạy.
    2. Mọi phase từ `validate` tới `package`: `validate`, `compile`, `test`, `package` (cùng các phase phụ giữa chúng). Vòng đời là một dây chuyền: chọn trạm dừng thì các trạm trước luôn chạy.
    3. `util 1.0` khai báo trực tiếp ở độ sâu 1, gần hơn `util 2.0` ở độ sâu 2 (qua `lib-a`), nên thắng ("nearest definition"). Build chỉ biên dịch code của `app`; `lib-a` đã biên dịch sẵn với 2.0, nên chỉ khi `lib-a` thật sự gọi `Text.title()` lúc chạy thì mới ném `NoSuchMethodError` (lab J40).
    4. `dependencyManagement` chỉ áp cho phụ thuộc bắc cầu và khai báo không ghi phiên bản; khai báo trực tiếp ghi 1.0 vẫn thắng (lab J40: vẫn `util-1.0.jar`). Profile `upgrade` đổi chính khai báo trực tiếp thành 2.0 nên class path có `util-2.0.jar` và chạy đúng.
    5. Bản cao nhất, `util 2.0`, theo tài liệu Gradle; `lib-a` chạy đúng. Cái giá: code của `app` viết cho 1.0 giờ chạy với 2.0 mà bạn không chủ động nâng; nếu 2.0 bỏ hoặc đổi method `app` dùng, lỗi chuyển sang phía `app`. (Lab chỉ chạy Maven.)
    6. `util-2.0.jar`, và `App` in `Hello An`: khai báo không có phiên bản lấy phiên bản từ `dependencyManagement`. (Suy luận từ tài liệu Maven và kết quả của hai profile; lab chưa chạy biến thể này.)
    7. Lab J40: build `app` thành công với `util 1.0`, nhưng `lib-a` cần method của 2.0 nên chạy thì `NoSuchMethodError`. Build chỉ kiểm code của bạn biên dịch được; nó không kiểm thư viện bắc cầu có tìm thấy mọi method nó cần trong bản được chọn. Chỉ có quy tắc như `dependencyConvergence` mới biến xung đột thành lỗi build.
    8. `util 1.0`: cả hai đường đều ở độ sâu 2 (`app → lib-b → util 1.0` và `app → lib-a → util 2.0`), cùng độ sâu thì khai báo trước thắng, và `lib-b` đứng trước. (Theo quy tắc "first declaration wins" trong tài liệu Maven; lab chưa chạy biến thể này.)

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (độ sâu, thứ tự khai báo, có hay không `<version>`, Maven hay Gradle) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 12. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-26-r24`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J40
```

Thư mục `mediation/` có `util-1.0`, `util-2.0`, `lib-a` và `app`. Lab cài ba artifact đầu vào kho Maven cục bộ của container, rồi chạy `app` với cấu hình mặc định và các profile `pinned`, `upgrade`, `enforce`.

Tự thử thêm (chưa chạy trong lab): câu 6 và câu 8, và dựng lại tình huống bằng Gradle để thấy "highest wins".

!!! note "Java 11 khác gì"
    Maven và Gradle không phụ thuộc phiên bản Java của ứng dụng, nhưng chính chúng cũng cần một JDK để chạy: Maven 3.9 chạy trên Java 8 trở lên; các bản Gradle mới cần Java 17 để chạy chính Gradle (vẫn build được ứng dụng Java 11 qua toolchain). Với dự án Java 11, đặt `maven.compiler.release` (hoặc toolchain của Gradle) là 11 để javac kiểm cả API: biên dịch bằng JDK 21 với `--release 11` sẽ báo lỗi nếu code dùng API chỉ có từ Java 12 trở đi.

<span id="ghi-chu-chu-e-tiep-theo"></span>
<span id="tai-lieu-chinh-thuc-e-kiem-tra-hanh-vi-theo-phien-ban"></span>

## 13. Học tiếp

- [Errors](../core/errors.md): `NoSuchMethodError` và các lỗi liên kết khác.
- [Java modules](../modern/java_modules.md): phụ thuộc khai báo ở cấp ngôn ngữ.
- [Testing](../core/testing.md): surefire, failsafe và test tích hợp.
