---
title: "JVM ClassLoader (Deep Dive)"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-25
last_verified: null
version_scope: "HotSpot JDK 21 (Eclipse Temurin 21.0.13.1+2, Linux x64); đặc tả JVMS SE 21 chương 5, JLS SE 21 §12.4; khung \"Java 11 khác gì\""
source_count: 10
---

# JVM ClassLoader (Deep Dive)

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Runtime Data Areas](runtime_data_areas.md) · Học tiếp: [JIT](jit_compiler.md), [GC](gc.md).

**Bài này dành cho ai:** người từng gặp `ClassNotFoundException`, `NoClassDefFoundError` hay `ClassCastException: X cannot be cast to X` mà không hiểu vì sao, hoặc cần hiểu Tomcat, Spring Boot và các plugin nạp class thế nào.

**Học xong bạn làm được:**

1. Kể ba bước một class đi qua trước khi chạy được (load, link, initialize), và biết static initializer chạy lúc nào.
2. Giải thích vì sao hai class cùng tên có thể là hai kiểu khác nhau, và đọc ra nguyên nhân của `ClassCastException: X cannot be cast to X`.
3. Chẩn đoán Metaspace phình do classloader bị rò.

Số đo trong bài lấy từ lab **J7** (Temurin 21.0.13.1+2, `docs/java/labs/java/ClassLoaderLab.java`).

<span id="what-classloader-la-gi"></span>

## 1. ClassLoader làm gì

Một file `.class` chỉ là byte trên đĩa (hoặc trong jar). **ClassLoader** là object tìm những byte đó theo tên class, đưa cho JVM để dựng thành một `Class` trong method area ([Runtime Data Areas §4](runtime_data_areas.md#4-method-area-metaspace-va-constant-pool)). JVM không nạp mọi class lúc khởi động: class được nạp **khi lần đầu cần tới**.

Lab J7: một chương trình chỉ chạy `java -version` đã nạp **394 class** của JDK. Mọi class đó đến từ *CDS archive* (bản dựng sẵn các class JDK, ánh xạ thẳng vào bộ nhớ thay vì đọc và phân tích lại), nên khởi động nhanh. Ứng dụng có thêm class của riêng nó thì số này lên vài nghìn tới vài chục nghìn. Nguồn: [Class Data Sharing](https://docs.oracle.com/en/java/javase/21/vm/class-data-sharing.html).

<span id="how-3-giai-oan-class-loading"></span>
<span id="giai-oan-1-loading"></span>
<span id="giai-oan-2-linking"></span>
<span id="giai-oan-3-initialization"></span>

## 2. Ba bước: load, link, initialize

Theo [JVMS SE 21 chương 5](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-5.html):

| Bước | Làm gì | Lỗi hay gặp |
|---|---|---|
| **Load** | Tìm byte của class theo tên, dựng `Class` | `ClassNotFoundException` (khi code gọi `loadClass`/`forName`), `NoClassDefFoundError` (khi JVM tự cần class đó) |
| **Link**: verify | Kiểm tra bytecode hợp lệ, không phá an toàn kiểu | `VerifyError` |
| **Link**: prepare | Cấp chỗ cho field `static`, gán giá trị mặc định (0, `null`) | |
| **Link**: resolve | Đổi tham chiếu tượng trưng ("method `foo` của class `Bar`") thành tham chiếu thật; có thể làm muộn, lúc lần đầu dùng | `NoSuchMethodError`, `NoSuchFieldError` |
| **Initialize** | Chạy static initializer (`static { ... }` và các gán `static` có giá trị), một lần duy nhất | `ExceptionInInitializerError`, rồi `NoClassDefFoundError` ở các lần dùng sau |

**Khi nào initialize?** Ở lần "sử dụng chủ động" đầu tiên ([JLS SE 21 §12.4.1](https://docs.oracle.com/javase/specs/jls/se21/html/jls-12.html#jls-12.4.1)): tạo instance, gọi method static, đọc hoặc gán field static không phải hằng số, hoặc khởi tạo class con. Nạp class thôi thì chưa initialize.

**Lab J7:**

```text
step|loadClass Lazy done           ← loadClass: class đã nạp, static initializer CHƯA chạy
init|Lazy static initializer ran   ← chỉ chạy khi gọi Class.forName
step|forName Lazy done
```

`Class.forName(name)` mặc định initialize class; `ClassLoader.loadClass(name)` thì không ([`Class.forName`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Class.html)).

**Dễ nhầm:** `NoClassDefFoundError` không phải lúc nào cũng là thiếu jar. Nếu static initializer của một class ném exception, lần đầu bạn thấy `ExceptionInInitializerError`, và **mọi lần sau** dùng class đó là `NoClassDefFoundError`. Nguyên nhân thật nằm ở lỗi đầu tiên trong log.

<span id="components-classloader-hierarchy"></span>
<span id="bootstrap-classloader"></span>
<span id="platform-classloader-java-9-extension-classloader-java-8"></span>
<span id="application-classloader"></span>

## 3. Ba loader có sẵn và mô hình ủy quyền cho cha

Từ JDK 9 (hệ thống module, [JEP 261](https://openjdk.org/jeps/261)), JVM có ba loader dựng sẵn ([`ClassLoader`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/ClassLoader.html)):

| Loader | Nạp gì | `getClassLoader()` trả về |
|---|---|---|
| Bootstrap | Module lõi: `java.base` (`String`, `Object`, `HashMap`…) | `null` |
| Platform | Phần còn lại của Java SE và JDK (`java.sql`…) | loader tên `platform` |
| Application (system) | Class trên classpath / module path của ứng dụng | loader tên `app` |

Lab J7 in ra đúng chuỗi này: loader của class ứng dụng tên `app`, cha của nó tên `platform`, và `String.class.getClassLoader()` là `null` (bootstrap).

<span id="how-parent-delegation-model"></span>

**Ủy quyền cho cha (parent delegation):** khi được hỏi một class, loader mặc định **hỏi cha trước**; chỉ khi cha không tìm thấy mới tự tìm. Vì vậy class của ứng dụng không thể thay `java.lang.String`: yêu cầu luôn đi lên bootstrap trước.

<span id="how-classloader-isolation-classloader-hell"></span>

## 4. Danh tính của class: tên cộng loader

Đây là ý quan trọng nhất của bài: JVM nhận diện một class bằng **cặp (tên đầy đủ, loader đã định nghĩa nó)**, không chỉ bằng tên ([JVMS §5.3](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-5.html#jvms-5.3)).

**Lab J7:** hai `URLClassLoader` tên A và B cùng đọc một thư mục, cha là platform loader (nên không ủy quyền được cho `app`), cùng nạp `ClassLoaderLab$Plugin`:

```text
identity|same_name=true|same_class=false|a_loader=A
cast|ClassCastException|Cannot cast ClassLoaderLab$Plugin to ClassLoaderLab$Plugin
```

Cùng tên, cùng byte, nhưng là **hai class khác nhau**, và ép kiểu giữa chúng thất bại với thông báo trông vô lý.

Hai tình huống thực tế sinh ra lỗi này:

- **Hai bản của một thư viện** trên hai loader (thư viện nằm cả trong `WEB-INF/lib` của webapp lẫn trong `lib/` chung của Tomcat). Object tạo ở loader này đi sang code của loader kia.
- **Hot reload** (devtools, plugin): class cũ và class mới cùng tên, object cũ còn giữ trong cache.

<span id="how-classforname-vs-classloaderloadclass"></span>

### 4.1 `Class.forName` dùng loader nào

`Class.forName(name)` dùng loader của **class đang gọi**. Trong framework, class cần nạp thường nằm ở loader con (code của ứng dụng), nên framework dùng **context classloader** của thread (`Thread.currentThread().getContextClassLoader()`). Lỗi `ClassNotFoundException` trong thread của thư viện bên thứ ba (scheduler, pool) hay do context classloader của thread đó không phải loader của ứng dụng.

<span id="how-memory-gc-cua-classloader"></span>

## 5. Khi nào class được dỡ khỏi bộ nhớ

Class nằm trong Metaspace cho tới khi **loader của nó** không còn được tham chiếu và bị GC thu hồi; class do loader dựng sẵn thì không bao giờ được dỡ. **Lab J7:** bỏ mọi tham chiếu tới A, B và object của chúng, gọi GC: `getUnloadedClassCount` tăng **2** (bản `Plugin` của A và của B), log `class+unload` có 2 dòng về `Plugin`.

Hệ quả: chỉ một tham chiếu còn sót (một `ThreadLocal`, một listener đăng ký vào singleton của loader cha, một thread do webapp tạo chưa dừng) giữ cả loader, kéo theo **mọi class** nó đã nạp. Redeploy một webapp nhiều lần mà Metaspace tăng mãi là dấu hiệu kinh điển. Chẩn đoán: `jcmd <pid> VM.classloader_stats` (số class theo loader), heap dump rồi tìm đường giữ loader cũ.

<span id="how-custom-classloader"></span>
<span id="when-khi-nao-can-custom-classloader"></span>

## 6. Viết classloader riêng: khi nào đáng

Hầu hết ứng dụng không cần. Lý do hợp lý: tách biệt plugin (mỗi plugin một loader, dỡ được), nạp class từ nguồn khác (mạng, mã hóa), sinh class lúc chạy. Cách đúng là kế thừa `ClassLoader` và **ghi đè `findClass`**, để giữ nguyên ủy quyền cho cha trong `loadClass`:

```java
class PluginLoader extends ClassLoader {
    PluginLoader(ClassLoader parent) { super(parent); }
    @Override protected Class<?> findClass(String name) throws ClassNotFoundException {
        byte[] b = readBytesFromPluginJar(name);            // nguồn của bạn
        if (b == null) throw new ClassNotFoundException(name);
        return defineClass(name, b, 0, b.length);
    }
}
```

Ghi đè `loadClass` để đảo thứ tự (con trước, cha sau) là kỹ thuật của container web, nhưng dễ gây đúng lỗi ở §4.

<span id="real-world-usage-production"></span>
<span id="1-spi-service-provider-interface"></span>
<span id="2-jdbc-driver-registration-java-4-cach-cu"></span>
<span id="3-tomcat-war-isolation"></span>
<span id="4-spring-boot-fat-jar-classloader"></span>

## 7. Gặp ở đâu trong thực tế

| Nơi | Chuyện gì xảy ra |
|---|---|
| **ServiceLoader (SPI)** | Tìm cài đặt của một interface qua file `META-INF/services/...` trong các jar ([`ServiceLoader`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/ServiceLoader.html)) |
| **JDBC driver** | Từ JDBC 4.0, `DriverManager` tự tìm driver bằng ServiceLoader; `Class.forName("com.mysql...Driver")` không còn cần ([`DriverManager`](https://docs.oracle.com/en/java/javase/21/docs/api/java.sql/java/sql/DriverManager.html)) |
| **Tomcat** | Mỗi webapp một loader riêng, ưu tiên `WEB-INF/classes` và `WEB-INF/lib` trước loader chung, để các webapp không đụng thư viện của nhau |
| **Spring Boot fat jar** | Một loader riêng của Spring Boot đọc các jar lồng bên trong jar chính (`BOOT-INF/lib`), vì loader chuẩn của JDK không đọc được jar lồng |
| **Agent, proxy, ORM** | Sinh class lúc chạy (proxy của Spring, Hibernate, Mockito), làm tăng số class trong Metaspace |

<span id="trade-offs"></span>

## 8. Vì sao thiết kế như vậy

| Quyết định | Lý do được công bố | Suy luận của tác giả |
|---|---|---|
| Ủy quyền cho cha | `ClassLoader` javadoc: mô hình ủy quyền mặc định | Class lõi luôn từ một nguồn tin cậy, không bị ứng dụng thay |
| Danh tính = tên + loader | JVMS §5.3 | Cho phép nhiều phiên bản một thư viện cùng chạy (webapp, plugin), đổi lại lỗi ép kiểu khó hiểu |
| Nạp lười | JVMS chương 5 cho phép resolve muộn | Khởi động nhanh hơn; lỗi thiếu class lộ ra muộn, lúc chạy tới code đó |
| Dỡ class theo loader | JLS §12.7 | Không phải theo dõi từng class; cái giá là một tham chiếu sót giữ cả loader |

## 9. Bảng chẩn đoán

| Lỗi | Nghĩa thật | Kiểm tra |
|---|---|---|
| `ClassNotFoundException` | Code gọi `forName`/`loadClass`, loader không tìm thấy | Jar có trên classpath của **đúng loader** không; context classloader |
| `NoClassDefFoundError` | Lúc biên dịch có, lúc chạy không có; hoặc static initializer từng lỗi | Tìm `ExceptionInInitializerError` đầu tiên trong log |
| `NoSuchMethodError` | Biên dịch với phiên bản thư viện này, chạy với phiên bản khác | `mvn dependency:tree`, tìm hai phiên bản của một thư viện |
| `ClassCastException: X cannot be cast to X` | Hai class cùng tên ở hai loader | In `x.getClass().getClassLoader()` ở hai phía |
| Metaspace tăng mãi sau mỗi redeploy | Loader cũ bị giữ | `jcmd VM.classloader_stats`, heap dump |

!!! note "Java 11 khác gì"
    Không khác: Java 11 đã có ba loader bootstrap, platform, application và hệ thống module từ JDK 9. Khác biệt đáng nhớ là với Java 8: loader thứ hai tên là *extension* (nạp từ `jre/lib/ext`), không có module, và loader ứng dụng là `URLClassLoader` (code cũ ép kiểu system loader sang `URLClassLoader` sẽ lỗi từ JDK 9).

<span id="compare-classloader-trong-java-8-vs-java-9"></span>

## 10. Tự giải thích theo Feynman

1. Gọi `MyConfig.class.getName()` có làm static initializer của `MyConfig` chạy không? Còn `MyConfig.VERSION` với `static final String VERSION = "1.0"`?
2. Log có một `ExceptionInInitializerError` lúc 08:00, sau đó hàng trăm `NoClassDefFoundError` cùng class. Nguyên nhân gốc ở đâu?
3. Vì sao `ClassCastException: com.acme.Order cannot be cast to com.acme.Order` không phải lỗi của JVM?
4. Webapp redeploy 20 lần, Metaspace tăng đều, heap bình thường. Nêu hai nguyên nhân có thể và cách kiểm.
5. Vì sao code mới không nên gọi `Class.forName` để đăng ký JDBC driver?

**Sai câu nào thì đọc lại:** câu 1 → §2 · câu 2 → §2 · câu 3 → §4 · câu 4 → §5 · câu 5 → §7.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (số CPU, phiên bản JDK, cấu hình) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

??? note "Đáp án 1"

    `MyConfig.class.getName()`: **không** initialize, chỉ cần class được nạp (lab J7: nạp xong mà static initializer chưa chạy). `MyConfig.VERSION`: cũng **không**, vì đó là hằng số lúc biên dịch: `javac` chép thẳng giá trị `"1.0"` vào class gọi ([JLS §12.4.1](https://docs.oracle.com/javase/specs/jls/se21/html/jls-12.html#jls-12.4.1) không coi đọc hằng số là sử dụng chủ động).

??? note "Đáp án 2"

    Ở `ExceptionInInitializerError` lúc 08:00: static initializer ném exception (thường là đọc cấu hình hay kết nối thất bại). Class bị đánh dấu khởi tạo hỏng, nên mọi lần dùng sau là `NoClassDefFoundError` dù jar vẫn còn. Sửa lỗi gốc rồi khởi động lại.

??? note "Đáp án 3"

    JVM nhận diện class bằng tên **cộng** loader. Object được tạo bởi class `Order` của loader A, còn code ép kiểu dùng `Order` của loader B: hai kiểu khác nhau (lab J7). Nguyên nhân thường là hai bản của một thư viện trên hai loader, hoặc hot reload.

??? note "Đáp án 4"

    (1) Một tham chiếu từ loader cha hay từ thread còn sống giữ loader cũ của webapp: `ThreadLocal` của thread trong pool chung, thread do webapp tạo chưa dừng, listener hay driver JDBC đăng ký vào `DriverManager` mà không hủy. (2) Thư viện sinh class liên tục (proxy, script) trong cùng loader. Kiểm bằng `jcmd <pid> VM.classloader_stats` (nhiều loader cũ cùng loại là dấu hiệu 1), rồi heap dump để tìm đường tham chiếu giữ loader.

??? note "Đáp án 5"

    Từ JDBC 4.0, driver khai báo trong `META-INF/services/java.sql.Driver` và `DriverManager` tự tìm bằng ServiceLoader. `Class.forName` thừa, và hard-code tên class làm code khó đổi driver.

## 11. Thử trên máy của bạn

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<thư-mục-mới> --only J7
java -Xlog:class+load -version | head      # xem từng class được nạp và nguồn của nó
```

## 12. Học tiếp

- [JIT](jit_compiler.md): class đã nạp được biên dịch thành mã máy thế nào.
- [GC](gc.md): loader và class được thu hồi ra sao.

<span id="ghi-chu-chu-e-tiep-theo"></span>
