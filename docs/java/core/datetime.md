---
title: "Date/Time API (java.time)"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-25
last_verified: null
version_scope: "javadoc java.time, ZonedDateTime, DateTimeFormatter, SimpleDateFormat, Clock, ZoneRules SE 21; JEP 150; HotSpot JDK 21 (Temurin 21.0.13.1+2, tzdata 2026f); số đo lab J23 (run r10; r17 thêm `WeekFields` theo ba locale và chạy lại phép thử `SimpleDateFormat`); khung \"Java 11 khác gì\""
source_count: 12
---

# Date/Time API (java.time)

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Records](../modern/records.md) (các kiểu java.time cũng là lớp giá trị bất biến) · Học tiếp: [JDBC](../data/jdbc.md), [Testing](testing.md).

**Bài này dành cho ai:** người lưu, tính và hiển thị ngày giờ trong ứng dụng thật: hạn thanh toán, báo cáo theo ngày, log, lịch chạy job. Lỗi ngày giờ hiếm khi ném exception; chúng cho ra **một con số lệch** (lệch 7 giờ, lệch một ngày, lệch một năm), thường chỉ vào vài ngày trong năm.

**Học xong bạn làm được:**

1. Chọn đúng kiểu (`Instant`, `LocalDate`, `ZonedDateTime`...) cho từng loại dữ liệu và biết lưu gì xuống database.
2. Giải thích vì sao "thêm một ngày" khác "thêm 24 giờ", và vì sao `YYYY` in sai năm vào cuối tháng 12.
3. Tránh các lỗi do múi giờ mặc định của container, do `SimpleDateFormat` dùng chung, và do độ chính xác của đồng hồ.

Đặc tả: [javadoc gói `java.time`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/time/package-summary.html) ([JEP 150](https://openjdk.org/jeps/150), JSR 310, Java 8). Số đo lấy từ lab **J23** (`docs/java/labs/java/TimeLab.java`), lần chạy `t11-lab-2026-12-25-r10` (phần `WeekFields` ở §5.2 lấy từ lần chạy r17), JDK có dữ liệu múi giờ (tzdata) bản **2026f**.

<span id="what-javatime-la-gi"></span>
<span id="how-instant-machine-time"></span>
<span id="how-localdate-date-only"></span>
<span id="how-localtime-time-only"></span>
<span id="how-localdatetime"></span>

## 1. Hai loại "thời gian" khác hẳn nhau

Mọi rắc rối bắt đầu từ việc trộn hai khái niệm:

- **Thời điểm:** một điểm trên dòng thời gian, giống nhau ở mọi nơi trên Trái Đất. "Lúc đơn hàng được tạo", "lúc request tới". Trong Java là `Instant`: số giây (và nano giây) kể từ 1970-01-01T00:00Z.
- **Giờ treo tường:** con số mà con người đọc trên lịch và đồng hồ ở một nơi cụ thể. "Ngày 25/12", "9 giờ sáng". Trong Java là `LocalDate`, `LocalTime`, `LocalDateTime`. Không có múi giờ thì giờ treo tường **không** chỉ ra một thời điểm: 9 giờ sáng ở Hà Nội và 9 giờ sáng ở London cách nhau 7 tiếng.

| Kiểu | Là gì | Ví dụ dùng |
|---|---|---|
| `Instant` | Thời điểm | Thời gian tạo, sửa; log; token hết hạn |
| `LocalDate` | Một ngày trên lịch, không giờ, không múi giờ | Ngày sinh, ngày hóa đơn, ngày lễ |
| `LocalTime` | Giờ trong ngày | Giờ mở cửa, giờ chạy job hằng ngày |
| `LocalDateTime` | Ngày + giờ, **không** múi giờ | Lịch hẹn "9h ngày 10/1" khi múi giờ lưu riêng |
| `ZonedDateTime` | Ngày giờ + một **múi giờ có luật** (`Asia/Ho_Chi_Minh`) | Tính toán lịch, hiển thị cho người dùng |
| `OffsetDateTime` | Ngày giờ + một **độ lệch cố định** (`+07:00`) | Trao đổi qua API, cột `datetimeoffset` |
| `Duration` | Lượng thời gian tính bằng giây | Timeout, thời gian xử lý |
| `Period` | Lượng thời gian tính bằng năm, tháng, ngày | Kỳ hạn, tuổi |

Mọi kiểu trong `java.time` đều **bất biến** và an toàn đa luồng: `plusDays` trả object mới.

<span id="how-zoneddatetime-va-offsetdatetime"></span>

## 2. Múi giờ là một bộ luật, không phải một con số

`ZoneOffset.of("+07:00")` là một độ lệch cố định. `ZoneId.of("Asia/Ho_Chi_Minh")` là một **múi giờ**: bộ luật cho biết độ lệch tại mọi thời điểm trong lịch sử, lấy từ cơ sở dữ liệu múi giờ của [IANA](https://www.iana.org/time-zones) (tzdata) đóng gói sẵn trong JDK.

Lịch sử có ý nghĩa thật. Lab J23 hỏi độ lệch của `Asia/Ho_Chi_Minh` ở ba thời điểm:

| Thời điểm (UTC) | Độ lệch (lab J23) |
|---|---|
| 1970-01-01 | **+08:00** |
| 1976-01-01 | +07:00 |
| 2026-06-01 | +07:00 |

Miền Nam Việt Nam dùng +08:00 tới năm 1975. Một ngày sinh lưu dạng `Instant` lúc nửa đêm theo giờ địa phương những năm đó, nếu đổi ngược bằng `+07:00` cố định, sẽ lùi về 23 giờ **ngày hôm trước**. Đây là lý do ngày sinh nên lưu bằng `LocalDate`, không lưu bằng thời điểm.

Luật múi giờ thay đổi (các nước đổi giờ mùa hè, đổi múi) và JDK chỉ biết luật trong tzdata đi kèm. Bản JDK của lab có tzdata 2026f; JDK cũ thì tzdata cũ. Cập nhật JDK định kỳ, hoặc dùng công cụ TZUpdater của nhà cung cấp JDK.

**`ZonedDateTime` hay `OffsetDateTime`?** `ZonedDateTime` dùng để **tính** (cộng ngày qua đợt đổi giờ vẫn đúng). `OffsetDateTime` dùng để **trao đổi**: nó không phụ thuộc tzdata của bên nhận, và JSON, ISO 8601, `datetimeoffset` của SQL Server đều lưu độ lệch chứ không lưu tên múi giờ.

## 3. Giờ mùa hè: giờ không tồn tại và giờ có hai lần

Việt Nam hiện không đổi giờ mùa hè (lab J23: `Asia/Ho_Chi_Minh` không có luật chuyển giờ nào cho hiện tại). Nhưng người dùng, đối tác, server ở nước khác thì có. Tại New York, ngày 8/3/2026 đồng hồ nhảy từ 2:00 lên 3:00, và ngày 1/11/2026 lùi từ 2:00 về 1:00:

| Tình huống | Kết quả (lab J23) |
|---|---|
| Tạo 02:30 ngày 8/3 (giờ **không tồn tại**) | Thành **03:30-04:00**; số độ lệch hợp lệ là 0 |
| Tạo 01:30 ngày 1/11 (giờ **xảy ra hai lần**) | Chọn độ lệch sớm hơn, **-04:00**; số độ lệch hợp lệ là 2 |
| `.withLaterOffsetAtOverlap()` | -05:00 (lần 01:30 thứ hai) |

Javadoc [`ZonedDateTime`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/time/ZonedDateTime.html) mô tả đúng chiến lược này: rơi vào khoảng trống thì đẩy giờ lên bằng độ dài khoảng trống; rơi vào khoảng trùng thì giữ độ lệch trước đó. Không có exception nào: một job hẹn chạy lúc 02:30 hằng ngày ở New York sẽ chạy lúc 03:30 vào đúng một ngày mỗi năm.

<span id="how-duration-period"></span>
<span id="how-chronounit-temporaladjusters"></span>

## 4. "Thêm một ngày" khác "thêm 24 giờ"

`Period` đếm theo lịch (năm, tháng, ngày); `Duration` đếm theo đồng hồ (giây). Hầu hết các ngày, hai cách cho cùng kết quả. Ngày đổi giờ thì không. Lab J23, bắt đầu từ trưa 7/3/2026 ở New York:

| Thao tác | Kết quả (lab J23) |
|---|---|
| `plusDays(1)` | 2026-03-08T**12:00** (vẫn là trưa) |
| `plusHours(24)` | 2026-03-08T**13:00** |
| `Duration.between(trưa 7/3, trưa 8/3)` | **23** giờ |

Chọn theo ý nghĩa nghiệp vụ: "hẹn lại cùng giờ ngày mai" là `plusDays`; "token hết hạn sau 24 giờ" là `plus(Duration.ofHours(24))` trên một `Instant`.

Lịch còn hai điều đáng nhớ (lab J23):

- `LocalDate.of(2026, 1, 31).plusMonths(1)` cho **2026-02-28**: ngày được kẹp về ngày cuối tháng. Suy ra từ đó (lab chỉ cộng một lần): cộng một tháng hai lần từ 31/1 cho 28/3, không phải 31/3.
- `LocalDate.of(2026, 2, 29)` ném `DateTimeException`: năm 2026 không nhuận. `java.time` từ chối ngày không tồn tại ngay lúc tạo.

`ChronoUnit` đếm khoảng cách (`ChronoUnit.DAYS.between(a, b)`); [`TemporalAdjusters`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/time/temporal/TemporalAdjusters.html) nhảy tới mốc theo lịch (`lastDayOfMonth()`, `next(DayOfWeek.MONDAY)`, `firstInMonth(...)`).

<span id="how-datetimeformatter"></span>

## 5. Định dạng: `DateTimeFormatter`, và hai bẫy

### 5.1 `SimpleDateFormat` không được dùng chung giữa các thread

Javadoc [`SimpleDateFormat`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/text/SimpleDateFormat.html) ghi: "Date formats are not synchronized". Nó giữ trạng thái tạm (một `Calendar`) bên trong object. Lab J23 cho 8 thread dùng chung **một** formatter, mỗi thread parse một ngày khác nhau 20.000 lần:

| Formatter dùng chung | Kết quả sai | Exception |
|---|---|---|
| `SimpleDateFormat` | 72.742 trên 160.000 | 15.748 |
| `DateTimeFormatter` | 0 | 0 |

Đây là một lần chạy đua giữa các thread, nên con số đổi theo từng lần: lần chạy r17 cho 77.921 kết quả sai và 22.880 exception, một lần chạy lại của reviewer cho 77.383 và 18.137. Điều không đổi là gần một nửa kết quả sai **mà không có exception**: ngày của thread này lẫn sang thread khác. Code kiểu `private static final SimpleDateFormat FMT = ...` trong một service là lỗi chờ tải cao để lộ ra. `DateTimeFormatter` bất biến và an toàn đa luồng: khai báo một hằng `static final` là đúng.

### 5.2 `YYYY` không phải năm

Trong mẫu của [`DateTimeFormatter`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/time/format/DateTimeFormatter.html), `y` là năm (year-of-era) còn `Y` là **năm theo tuần** (week-based-year): năm mà **tuần** chứa ngày đó thuộc về. Lab J23 với ngày 28/12/2026:

| Mẫu | Kết quả (lab J23) |
|---|---|
| `yyyy-MM-dd` | 2026-12-28 |
| `YYYY-MM-dd` (`Locale.US`) | **2027**-12-28 |
| `YYYY-MM-dd` (`vi-VN`) | **2027**-12-28 |
| 31/12/2026 với `YYYY` (`vi-VN`) | **2027**-12-31 |

"Tuần" ở đây theo [`WeekFields.of(locale)`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/time/temporal/WeekFields.html): ngày nào là đầu tuần, và tuần đầu tiên của năm phải có **tối thiểu bao nhiêu ngày** thuộc năm đó. Lab J23 (lần chạy r17) in `YYYY` của bốn ngày theo ba locale:

| Locale | Đầu tuần | Số ngày tối thiểu | 15/12/2026 | 28/12/2026 | 1/1/2027 | 3/1/2027 |
|---|---|---|---|---|---|---|
| `en-US` | Chủ nhật | 1 | 2026 | **2027** | 2027 | 2027 |
| `vi-VN` | Thứ hai | 1 | 2026 | **2027** | 2027 | 2027 |
| `en-GB` | Thứ hai | 4 | 2026 | 2026 | **2026** | **2026** |

Với số ngày tối thiểu là 1 (Mỹ, Việt Nam), tuần nào chứa 1/1 cũng là tuần 1 của năm mới, nên những ngày cuối tháng 12 cùng tuần đó in ra năm sau. Với 4 (Anh, và chuẩn ISO 8601), 1/1/2027 rơi vào thứ sáu nên tuần chứa nó chỉ có 3 ngày của năm 2027, chưa đủ 4: cả tuần thuộc tuần 53 của năm 2026, và ngày 1 tới 3/1/2027 in ra **2026**. Lỗi đi theo chiều ngược lại, nhưng vẫn là lỗi. Nó chỉ hiện vào vài ngày cuối tháng 12 hoặc đầu tháng 1, đúng lúc chốt sổ cuối năm. Luôn dùng `yyyy` (hoặc `uuuu`), và tương tự `dd` (ngày trong tháng) chứ không phải `DD` (ngày trong năm).

<span id="how-clock-testability"></span>

## 6. Múi giờ mặc định, và vì sao không nên phụ thuộc vào nó

`LocalDateTime.now()`, `LocalDate.now()`, `new Date().toString()` dùng **múi giờ mặc định của JVM**, lấy từ hệ điều hành (biến `TZ`, `/etc/localtime`) hoặc cờ `-Duser.timezone`. Lab J23:

| Môi trường | `ZoneId.systemDefault()` (lab J23) |
|---|---|
| Container `eclipse-temurin:21-jdk`, không đặt gì | **`Etc/UTC`** |
| Cùng container, `TZ=Asia/Ho_Chi_Minh` | `Asia/Ho_Chi_Minh` |

Cùng một thời điểm, lab J23 in giờ địa phương 9 theo UTC và 16 theo `Asia/Ho_Chi_Minh`. Máy dev ở Việt Nam chạy +07:00, container production chạy UTC: báo cáo "theo ngày" lệch 7 giờ, đơn hàng tạo lúc 6 giờ sáng bị tính vào **ngày hôm trước**.

!!! warning "Dễ nhầm"
    "Server đặt ở Việt Nam thì múi giờ mặc định là +07:00." Múi giờ mặc định lấy từ cấu hình hệ điều hành bên trong container, không từ nơi đặt máy: image `eclipse-temurin` mặc định là UTC ở bất cứ đâu (lab J23). Đặt `TZ` cho container sửa được triệu chứng, nhưng code vẫn phụ thuộc vào một thứ nằm ngoài nó; truyền `ZoneId` rõ ràng mới là cách chữa.

Ba quy tắc:

1. **Lưu thời điểm bằng `Instant`** (hoặc cột có độ lệch), không lưu `LocalDateTime.now()`.
2. **Truyền múi giờ rõ ràng** khi đổi sang giờ treo tường: `instant.atZone(ZoneId.of("Asia/Ho_Chi_Minh"))`, lấy từ cấu hình người dùng hoặc công ty, không lấy từ JVM.
3. **Tiêm một [`Clock`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/time/Clock.html)** vào code nghiệp vụ (`LocalDate.now(clock)`). Production dùng `Clock.systemUTC()`, test dùng `Clock.fixed(...)` để kiểm "ngày cuối tháng", "giờ đổi giờ mùa hè" mà không phải chờ tới ngày đó.

## 7. Độ chính xác: đồng hồ chính xác hơn cột database

Lab J23 gọi `Instant.now()` 10.000 lần trong container Linux: **9.991** lần có phần lẻ dưới micro giây, tức JDK 21 trên Linux trả thời gian tới nano giây. Cột database thì làm tròn: `datetime2(7)` của SQL Server lưu tới 100 ns ([Microsoft Learn](https://learn.microsoft.com/en-us/sql/t-sql/data-types/datetime2-transact-sql)), `timestamp` của PostgreSQL tới 1 micro giây ([tài liệu PostgreSQL](https://www.postgresql.org/docs/current/datatype-datetime.html)).

Độ chính xác nano giây của đồng hồ hệ thống trên Linux có từ JDK 15 (sửa đổi JDK-8242504 trong hệ thống theo dõi lỗi của OpenJDK); trên JDK 11, `Instant.now()` trên Linux chỉ tới micro giây. Lab chưa đo trên JDK 11.

Hệ quả: lưu một `Instant` rồi đọc lại, giá trị **không bằng** giá trị trong bộ nhớ. Test `assertEquals(saved.getCreatedAt(), loaded.getCreatedAt())` fail ngẫu nhiên, và so sánh để phát hiện thay đổi (optimistic locking theo timestamp, dedup theo thời gian) báo sai. Cắt về độ chính xác của cột trước khi lưu: `Instant.now().truncatedTo(ChronoUnit.MICROS)`.

<span id="how-migration-tu-legacy-datecalendar"></span>
<span id="why-tai-sao-javautildatecalendar-te"></span>

## 8. `java.util.Date` và `Calendar`: vì sao bị thay thế, và cách chuyển

`Date` có từ Java 1.0 và có những lỗi thiết kế mà `java.time` sửa:

| Vấn đề của API cũ | Bằng chứng | `java.time` |
|---|---|---|
| Sửa được (`setTime`) | Lab J23: sửa qua một biến khác làm đổi object gốc | Bất biến |
| Tên sai: `Date` thật ra là một thời điểm | Javadoc `Date` | Tách `Instant` và `LocalDate` |
| `toString` dùng múi giờ mặc định | Lab J23: epoch in ra `Thu Jan 01 00:00:00 UTC 1970` trong container UTC | `toString` theo ISO 8601, không phụ thuộc máy |
| Tháng đánh số từ 0 trong `Calendar` | Javadoc `Calendar.JANUARY = 0` | `Month.JANUARY` = 1 |
| Formatter không an toàn đa luồng | Lab J23: 72.742 kết quả sai | `DateTimeFormatter` bất biến |

Chuyển đổi ở biên với code cũ: `date.toInstant()`, `Date.from(instant)`, `calendar.toInstant()`, `timestamp.toInstant()` (`java.sql.Timestamp`). JDBC 4.2 đọc ghi trực tiếp `LocalDate`, `LocalDateTime`, `OffsetDateTime` qua `setObject`/`getObject`, nên không cần `java.sql.Date` trong code mới ([JDBC](../data/jdbc.md)).

<span id="components-type-selection-guide"></span>

## 9. Chọn kiểu nào, lưu gì xuống database

| Dữ liệu | Kiểu Java | Cột gợi ý |
|---|---|---|
| Thời điểm sự kiện (tạo, sửa, thanh toán) | `Instant` (hoặc `OffsetDateTime` ở UTC) | `datetime2` lưu UTC, hoặc `datetimeoffset`; PostgreSQL `timestamptz` |
| Ngày theo lịch (ngày sinh, ngày hóa đơn, kỳ báo cáo) | `LocalDate` | `date` |
| Lịch hẹn theo giờ địa phương trong tương lai | `LocalDateTime` + `ZoneId` lưu riêng | Hai cột |
| Giờ trong ngày (giờ mở cửa) | `LocalTime` | `time` |
| Thời lượng | `Duration` | Số giây hoặc mili giây |
| Kỳ hạn theo lịch | `Period` | Chuỗi ISO (`P1M`) hoặc số tháng |

Lịch hẹn tương lai lưu giờ địa phương cộng tên múi giờ, không lưu `Instant`: nếu luật múi giờ đổi trước ngày hẹn, "9 giờ sáng" vẫn phải là 9 giờ sáng.

<span id="trade-offs"></span>

## 10. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| Tách thời điểm và giờ treo tường thành các kiểu khác nhau | JEP 150, javadoc `java.time` | Trình biên dịch bắt lỗi trộn hai khái niệm | Nhiều kiểu phải học |
| Mọi kiểu bất biến | Javadoc `java.time` | An toàn đa luồng (lab J23: 0 lỗi so với 72.742) | Mỗi phép tính tạo object mới |
| Giờ không tồn tại được đẩy lên, giờ trùng chọn độ lệch sớm hơn | Javadoc `ZonedDateTime` | Không ném exception giữa lúc chạy job | Kết quả "lặng lẽ" khác (lab J23: 02:30 thành 03:30) |
| `Period` và `Duration` tách riêng | Javadoc `java.time` | Diễn đạt đúng "một ngày" và "24 giờ" | Phải chọn đúng (lab J23: 12:00 so với 13:00) |
| Luật múi giờ lấy từ tzdata đóng gói trong JDK | Javadoc `ZoneRules` | Lịch sử đúng (lab J23: +08:00 năm 1970) | Phải cập nhật JDK khi luật đổi |
| Ngày không tồn tại bị từ chối, cộng tháng thì kẹp ngày | Javadoc `LocalDate` | Không có 30/2 | 31/1 + 1 tháng + 1 tháng là 28/3 |

<span id="real-world-usage-production"></span>

## 11. Bốn mẫu thực tế

<span id="1-cau-hinh-jackson-serializedeserialize-javatime"></span>

**JSON với Jackson.** Jackson đọc ghi `java.time` qua module [`jackson-datatype-jsr310`](https://github.com/FasterXML/jackson-modules-java8) (Spring Boot tự đăng ký). Tắt `WRITE_DATES_AS_TIMESTAMPS` để xuất chuỗi ISO 8601 (`2026-12-25T02:00:00Z`) thay vì mảng số; với API công khai, xuất `Instant` hoặc `OffsetDateTime` để bên nhận không phải đoán múi giờ.

<span id="2-tinh-business-days-ngay-lam-viec"></span>

**Ngày làm việc.** Duyệt `LocalDate` từng ngày, bỏ thứ 7, chủ nhật và các ngày trong bảng ngày nghỉ (lấy từ cấu hình hoặc database, vì Tết âm lịch và ngày nghỉ bù đổi theo năm). Không có API chuẩn nào biết lịch nghỉ của Việt Nam.

<span id="3-scheduling-next-occurrence"></span>

**Lần chạy tiếp theo của job.** Tính bằng `ZonedDateTime` theo múi giờ của nghiệp vụ, không theo JVM: `now.with(LocalTime.of(2, 30))`, nếu đã qua thì `plusDays(1)`. Với múi giờ có đổi giờ mùa hè, nhớ mục 3: 02:30 có thể thành 03:30, và 01:30 có thể xảy ra hai lần.

<span id="4-audit-log-voi-instant"></span>

**Nhật ký kiểm toán.** `Instant` lấy từ một `Clock` được tiêm, cắt về độ chính xác của cột, lưu UTC. Hiển thị đổi sang múi giờ của người xem ở tầng giao diện.

## 12. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| Mọi thời gian lệch đúng 7 giờ trên server | Múi giờ mặc định của container là UTC, code dùng `LocalDateTime.now()` | In `ZoneId.systemDefault()` trên server |
| Báo cáo cuối tháng 12 ra năm sau | Mẫu `YYYY` thay vì `yyyy` | Tìm `YYYY` trong code và template |
| Ngày parse sai ngẫu nhiên dưới tải, có lúc kèm exception lạ từ bên trong `SimpleDateFormat` | `SimpleDateFormat` dùng chung | Tìm `static ... SimpleDateFormat` |
| Job chạy lệch một giờ vào một ngày trong năm | Giờ hẹn rơi vào đợt đổi giờ mùa hè | Kiểm `getValidOffsets` ở giờ đó |
| Test so thời gian sau khi lưu fail ngẫu nhiên | `Instant.now()` có nano giây, cột làm tròn | So giá trị trước và sau lưu; `truncatedTo` |
| Ngày sinh cũ lệch một ngày | Lưu ngày sinh dạng thời điểm, đổi bằng độ lệch cố định | Kiểm độ lệch lịch sử của múi giờ (lab J23: +08:00 năm 1970) |
| Ngày đến hạn "31" thành 28 hoặc 30 | `plusMonths` kẹp ngày cuối tháng | Tính từ ngày gốc thay vì cộng dồn |

## 13. Tự giải thích theo Feynman

1. Vì sao "9 giờ sáng ngày 10/1" (`LocalDateTime`) không đủ để biết một thời điểm, còn `Instant` thì đủ?
2. Lab J23 cho `plusDays(1)` ra 12:00 nhưng `plusHours(24)` ra 13:00. Chuyện gì xảy ra ở giữa?
3. Vì sao `YYYY` in ra 2027 cho ngày 28/12/2026, mà lại in đúng cho ngày 15/12/2026?
4. Hơn 45% kết quả của `SimpleDateFormat` dùng chung bị sai mà không có exception. Vì sao lỗi này nguy hiểm hơn một exception?
5. Code chạy đúng trên máy dev nhưng báo cáo "đơn hàng hôm nay" trên server thiếu các đơn từ 0 giờ tới 7 giờ sáng. Giải thích và sửa.
6. **Dự đoán:** đổi locale của mẫu `YYYY-MM-dd` từ `Locale.US` sang `Locale.UK`. Ngày 28/12/2026 và ngày 1/1/2027 in ra gì? Ghi dự đoán trước khi đọc đáp án.
7. **Phát biểu sai, hãy bác bỏ:** "Cả server lẫn người dùng đều ở Việt Nam, nên lưu `LocalDateTime.now()` là đủ."
8. **Đổi một dữ kiện:** chạy phép thử độ chính xác của `Instant.now()` trong lab J23 trên JDK 11 thay vì JDK 21. Còn khoảng 9.991 trên 10.000 mẫu có phần lẻ dưới micro giây không?

**Sai câu nào thì đọc lại:** câu 1 → §1 · câu 2 → §4 · câu 3 → §5.2 · câu 4 → §5.1 · câu 5 → §6 · câu 6 → §5.2 · câu 7 → §6 · câu 8 → §7.

??? note "Đáp án"
    1. Giờ treo tường chỉ có nghĩa khi biết đọc ở đâu: 9 giờ sáng ở Hà Nội và ở London cách nhau 7 tiếng, và cùng một múi giờ còn có độ lệch khác nhau theo thời kỳ (lab J23: +08:00 năm 1970). `Instant` là số giây kể từ một mốc chung, giống nhau ở mọi nơi.
    2. Đêm 7 sang 8/3/2026, New York nhảy từ 2:00 lên 3:00, nên ngày 8/3 chỉ có 23 giờ. `plusDays` giữ giờ treo tường (vẫn là trưa); `plusHours(24)` cộng đúng 24 giờ đồng hồ, tức qua trưa thêm một giờ (lab J23: `Duration.between` là 23 giờ).
    3. `Y` là năm theo tuần. Với `Locale.US`, tuần nào chứa 1/1 cũng là tuần 1 của năm mới, và tuần chứa 1/1/2027 bắt đầu từ cuối tháng 12/2026, nên các ngày cuối tháng 12 trong tuần đó thuộc năm 2027 theo tuần. Ngày 15/12 nằm ở tuần thuộc hẳn năm 2026 nên hai mẫu cho cùng kết quả (lab J23, r17: cả ba locale đều in 2026 cho 15/12).
    4. Exception làm request thất bại và hiện lên log, nên được sửa. Kết quả sai mà không lỗi thì được lưu xuống database và đi vào báo cáo, hóa đơn; khi phát hiện thì dữ liệu đã hỏng và khó biết bản ghi nào bị ảnh hưởng (lab J23: 72.742 sai, 15.748 exception).
    5. Server chạy UTC (lab J23: `Etc/UTC`), nên "hôm nay" theo `LocalDate.now()` bắt đầu lúc 7 giờ sáng giờ Việt Nam; các đơn từ 0 giờ tới 7 giờ thuộc "hôm qua" theo UTC. Sửa: tính khoảng `[đầu ngày, đầu ngày sau)` theo `ZoneId.of("Asia/Ho_Chi_Minh")` (lấy từ cấu hình), đổi ra `Instant` rồi mới truy vấn.
    6. 28/12/2026 in ra 2026-12-28 (đúng, tình cờ), còn 1/1/2027 in ra **2026**-01-01 (lab J23, r17). `Locale.UK` đòi tuần đầu năm có ít nhất 4 ngày; tuần chứa 1/1/2027 chỉ có 3 ngày của năm mới nên thuộc tuần 53 của 2026. Đổi locale không sửa được lỗi, chỉ dời nó sang mấy ngày đầu tháng 1. Sửa đúng là dùng `yyyy` hoặc `uuuu`.
    7. Sai vì ba lý do. Container mặc định chạy UTC dù đặt ở đâu (lab J23: `Etc/UTC`), nên `LocalDateTime.now()` lệch 7 giờ so với máy dev. `LocalDateTime` không mang múi giờ, nên ngay khi có một người dùng, đối tác hay server ở nơi khác, giá trị đã lưu không đổi ngược được thành thời điểm. Và chính múi giờ Việt Nam đã đổi trong lịch sử (+08:00 năm 1970). Lưu thời điểm bằng `Instant`, đổi sang giờ địa phương bằng một `ZoneId` lấy từ cấu hình.
    8. Không: trên JDK 11, `Instant.now()` trên Linux chỉ có độ chính xác micro giây (nano giây có từ JDK 15), nên gần như không mẫu nào có phần lẻ dưới micro giây. Hệ quả tốt cho chuyện so sánh sau khi lưu vào cột micro giây, nhưng khi nâng lên JDK 21, các test từng pass có thể bắt đầu fail ngẫu nhiên (§7). Đây là suy luận, lab chưa đo trên JDK 11.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (locale, múi giờ của container, phiên bản JDK, loại cột) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 14. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-25-r10`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J23
```

`TimeLab` in: múi giờ mặc định và bản tzdata, giờ không tồn tại và giờ trùng ở New York, `plusDays` so với `plusHours`, `YYYY` so với `yyyy`, phép thử `SimpleDateFormat` dùng chung, độ lệch lịch sử của `Asia/Ho_Chi_Minh`, độ chính xác của `Instant.now()` và `Date` sửa được. Runner chạy lại phần múi giờ với `TZ=Asia/Ho_Chi_Minh`.

Tự thử thêm (chưa chạy trong lab): lưu `Instant.now()` vào một cột `datetime2(3)` của SQL Server trong lab cơ sở dữ liệu (`run_db_lab.py`), đọc lại và so với giá trị ban đầu.

!!! note "Java 11 khác gì"
    `java.time` có từ Java 8 và API hầu như không đổi tới 21; mọi kết quả về giờ mùa hè, `Period`/`Duration`, `YYYY`, `SimpleDateFormat` ở trên áp dụng nguyên cho Java 11. Hai điều khác theo bản JDK: **tzdata** đi kèm mỗi bản cập nhật JDK (JDK 11 cũ mang luật múi giờ cũ); và độ chính xác của `Instant.now()` trên Linux là micro giây trên JDK 11, nano giây từ JDK 15 (JDK-8242504; chưa đo trên JDK 11 trong lab).

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 15. Học tiếp

- [JDBC](../data/jdbc.md): đọc ghi kiểu `java.time` qua driver.
- [Testing](testing.md): `Clock` cố định trong test.
- [Object methods](object_methods.md): các kiểu `java.time` là lớp giá trị, so bằng `equals`.
