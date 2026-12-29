---
title: "Spring Boot Scheduling & Batch – Deep Dive"
topic: springboot
level: mixed
review_status: in_review
content_updated: 2026-12-29
last_verified: null
version_scope: "Spring Boot 4.2.1, Spring Framework 7.1.1, Spring Batch 6.1.1, ShedLock 7.13.0, Quartz 2.5.2, Java 21; gồm cả @Async; có khung Boot 2.7 / 3.x khác gì"
source_count: 18
---
# Spring Boot Scheduling & Batch – Deep Dive

> Thuật ngữ: [glossary](glossary.md) · Đọc trước: [Spring AOP](spring_aop.md) (proxy, self-invocation), [Concurrency](../java/core/concurrency.md) (`ThreadPoolExecutor`) · Học tiếp: [Spring Boot Messaging](springboot_messaging.md) (poller của outbox), [Spring Boot Production](springboot_production.md)

**Bài này dành cho ai:** người cần chạy việc theo lịch, chạy việc nền, hoặc xử lý một khối dữ liệu lớn trong ứng dụng Spring Boot. Bài gồm năm công cụ: `@Scheduled`, `@Async`, ShedLock, Quartz và Spring Batch. Người mới đọc mục 1–3. Người đã đi làm đọc mục 2.2 (một job chậm chặn mọi job), mục 3.2 (vì sao tăng `max-size` không có tác dụng), mục 5 (nhiều instance) và mục 7.2 (Batch không restart được nếu thiếu JDBC).

**Học xong bạn làm được:**

1. Dự đoán job `@Scheduled` nào sẽ bị trễ, chạy chồng hay chạy trùng, từ cấu hình thread và số instance.
2. Cấu hình executor cho `@Async` sao cho nó thực sự lớn thêm khi tải tăng, và biết exception của việc nền đi đâu.
3. Chọn giữa `@Scheduled` + ShedLock, Quartz và Spring Batch cho một yêu cầu cụ thể, kèm lý do.

**Nguồn:** [Spring Boot 4.2 – Task execution and scheduling](https://docs.spring.io/spring-boot/4.2/reference/features/task-execution-and-scheduling.html), [Graceful shutdown](https://docs.spring.io/spring-boot/4.2/reference/web/graceful-shutdown.html), [Quartz](https://docs.spring.io/spring-boot/4.2/reference/io/quartz.html), [Spring Batch](https://docs.spring.io/spring-boot/4.2/reference/io/spring-batch.html), [Spring Framework 7.1 – Task execution and scheduling](https://docs.spring.io/spring-framework/reference/7.1/integration/scheduling.html), [`CronExpression` javadoc](https://docs.spring.io/spring-framework/docs/7.1.1/javadoc-api/org/springframework/scheduling/support/CronExpression.html), [mã nguồn `ExecutorConfigurationSupport` 7.1.1](https://github.com/spring-projects/spring-framework/blob/v7.1.1/spring-context/src/main/java/org/springframework/scheduling/concurrent/ExecutorConfigurationSupport.java), [`LifecycleProperties` của Boot 4.2.1](https://github.com/spring-projects/spring-boot/blob/v4.2.1/core/spring-boot-autoconfigure/src/main/java/org/springframework/boot/autoconfigure/context/LifecycleProperties.java), [`ThreadPoolExecutor` javadoc (Java 21)](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/ThreadPoolExecutor.html), [ShedLock](https://github.com/lukas-krecan/ShedLock), [`quartz.properties` 2.5.2](https://github.com/quartz-scheduler/quartz/blob/v2.5.2/quartz/src/main/resources/org/quartz/quartz.properties), [Spring Batch – Domain language](https://docs.spring.io/spring-batch/reference/domain.html), [Configuring a JobRepository](https://docs.spring.io/spring-batch/reference/job/configuring-repository.html), [Restart](https://docs.spring.io/spring-batch/reference/step/chunk-oriented-processing/restart.html), [Skip](https://docs.spring.io/spring-batch/reference/step/chunk-oriented-processing/configuring-skip.html), [Scaling and parallel processing](https://docs.spring.io/spring-batch/reference/scalability.html), [Kubernetes – Pod termination](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/). Số đo: lab B15, B16 trong [run_lab.py](labs/run_lab.py) (project `labs/asyncapp`, H2 trong bộ nhớ), lần chạy `t12-lab-2026-12-29-r7` (B15; các ca virtual thread ở `t12-lab-2026-12-29-r9`) và `t12-lab-2026-12-29-r6` (B16); [javadoc `SimpleAsyncTaskScheduler` 7.1.1](https://docs.spring.io/spring-framework/docs/7.1.1/javadoc-api/org/springframework/scheduling/concurrent/SimpleAsyncTaskScheduler.html); lab J8 của topic Java (`ThreadPoolExecutor`).

---

## 1. Năm công cụ, năm câu hỏi khác nhau

<span id="what-scheduling-va-batch-giai-quyet-viec-gi"></span>
<span id="why-vi-sao-khong-at-moi-viec-vao-mot-cron-method"></span>
<span id="components-ban-o-lua-chon"></span>
<span id="when-chon-nhanh"></span>
<span id="muc-luc"></span>

Các công cụ trong bài này hay bị gộp làm một ("chạy nền"), nhưng mỗi cái trả lời một câu hỏi khác:

| Công cụ | Câu hỏi nó trả lời | Nhớ được gì sau khi ứng dụng khởi động lại? | Mặc định cần biết |
|---|---|---|---|
| `@Scheduled` | **Khi nào** chạy một method | Không gì cả | 1 thread cho mọi job (mục 2) |
| `@Async` | Chạy method này **trên thread khác** để người gọi khỏi chờ | Không gì cả; việc đang xếp hàng mất khi tắt | 8 thread, hàng đợi không giới hạn (mục 3) |
| ShedLock | Khi có nhiều instance, **instance nào** được chạy lần này | Chỉ khóa | Instance không lấy được khóa thì bỏ qua lần đó (mục 5) |
| Quartz | Khi nào chạy, với lịch **lưu trong database**, sửa được lúc chạy | Lịch, trigger, lần chạy bị lỡ (với JDBC store) | Lưu trong bộ nhớ nếu không cấu hình (mục 6) |
| Spring Batch | **Xử lý** một khối dữ liệu lớn theo từng phần, làm tiếp được sau khi lỗi | Vị trí đã xử lý tới đâu (với JDBC store) | Không nhớ gì nếu thiếu starter JDBC (mục 7) |

Ba công cụ đầu kích hoạt việc; Spring Batch là cách làm việc. Một hệ thống thường ghép chúng: `@Scheduled` + ShedLock gọi một job Spring Batch lúc 2 giờ sáng.

## 2. `@Scheduled`: một thread cho cả ứng dụng

<span id="1-scheduled-tac-vu-inh-ky"></span>
<span id="11-setup"></span>
<span id="13-thread-pool-cho-scheduling"></span>

### 2.1 Spring Boot tạo gì

Đặt `@EnableScheduling` lên một lớp cấu hình. Spring Boot tạo một `TaskScheduler`, và mọi method `@Scheduled` trong ứng dụng chạy trên đó. Lab B15 đọc lại bean thật:

| Cấu hình | Scheduler | Thread |
|---|---|---|
| Mặc định | `ThreadPoolTaskScheduler` | **1** thread, tên `scheduling-1` |
| `spring.threads.virtual.enabled=true` | `SimpleAsyncTaskScheduler` | `fixedRate` và cron: mỗi lần chạy một virtual thread mới; `fixedDelay`: chung **một** thread của scheduler. Tài liệu Boot ghi rõ scheduler này bỏ qua mọi thuộc tính về pool |

Đổi số thread bằng `spring.task.scheduling.pool.size`.

### 2.2 Một job chậm làm trễ mọi job khác

Lab B15 có hai job cùng nhịp 100 ms: một job "báo cáo" mất 1 giây, một job "heartbeat" gần như không tốn gì. Đếm số lần chạy trong 3 giây:

| Cấu hình | Heartbeat chạy | Báo cáo chạy | Báo cáo chạy chồng tối đa |
|---|---|---|---|
| `pool.size=1` (mặc định), `fixedRate` | **2–3** lần | 3 lần | 1 |
| `pool.size=2`, `fixedRate` | 31 lần | 4 lần | 1 |
| Virtual thread, `fixedRate` | 31 lần | **31** lần | **11** |
| Virtual thread, `fixedDelay` | **2** lần | 3 lần | 1 |

Với một thread, heartbeat phải xếp hàng sau báo cáo, nên chỉ chạy được khoảng mỗi giây một lần thay vì 10 lần mỗi giây. Nếu heartbeat là việc gia hạn khóa hay gửi tín hiệu "còn sống", hệ thống khác sẽ tưởng ứng dụng đã chết. Quy tắc: số thread scheduler ít nhất bằng số job có thể chạy cùng lúc, hoặc đưa job chậm sang `@Async` (mục 2.3).

Bật virtual thread **không** phải cách chữa an toàn. Hai dòng cuối của bảng (lab B15, r9) cho thấy `SimpleAsyncTaskScheduler` xử lý hai loại nhịp khác hẳn nhau. Với `fixedRate` (và cron), mỗi lần đến nhịp nó giao việc cho một virtual thread mới mà **không chờ lần trước xong**: heartbeat hết bị chặn, nhưng job báo cáo 1 giây nhịp 100 ms chạy chồng tới 11 lần cùng lúc. Với `fixedDelay`, mọi job chạy trên **một** thread của scheduler để giữ nghĩa "nghỉ sau khi xong", nên heartbeat vẫn bị chặn như cấu hình mặc định. Javadoc của lớp này ở 7.1.1 ghi đúng hai điều đó: nó "không theo dõi lúc task thực sự xong, chỉ theo dõi lúc giao cho thread", và `fixedDelay` "chạy trên một thread scheduler duy nhất". Muốn giới hạn số lần chạy cùng lúc, đặt `setConcurrencyLimit` cho scheduler.

### 2.3 `fixedRate`, `fixedDelay` và chạy chồng

| Kiểu | Đếm thời gian từ | Ghi chú |
|---|---|---|
| `fixedDelay = 5000` | Lúc lần trước **kết thúc** | Hợp với polling: luôn có 5 giây nghỉ giữa hai lần |
| `fixedRate = 5000` | Lúc lần trước **bắt đầu** | Job chạy lâu hơn nhịp thì lần sau bắt đầu muộn, nhưng không chạy chồng (với scheduler mặc định; bật virtual thread thì chạy chồng) |
| `cron = "0 0 2 * * *"` | Theo đồng hồ và múi giờ | Mục 2.5 |
| `initialDelay` | Chờ trước lần đầu | Dùng riêng (không kèm nhịp) thì job chỉ chạy một lần |

Lab B15: `fixedRate = 200`, job chạy 500 ms, scheduler có 4 thread. Trong 2,5 giây job chạy **5** lần và không bao giờ có hai lần cùng lúc, dù còn 3 thread rảnh. Với `ThreadPoolTaskScheduler` (cấu hình mặc định), một method `@Scheduled` không bao giờ chạy chồng với chính nó, đúng như hợp đồng của `ScheduledExecutorService`. Điều này **không** còn đúng khi bật virtual thread: `fixedRate` và cron chạy chồng (mục 2.2).

Thêm `@Async` lên cùng method thì mọi thứ khác đi: scheduler chỉ **nộp** việc cho executor của `@Async` rồi đi tiếp. Lab B15: **13** lần chạy, tối đa **3** lần cùng lúc. Đó là cách để job chậm không chặn scheduler, nhưng đổi lại các lần chạy có thể chồng nhau; job phải chịu được điều đó.

### 2.4 Job ném exception vẫn chạy tiếp

Lab B15: một job `fixedDelay = 100` lần nào cũng ném exception, chạy **15** lần trong 1,5 giây. Spring ghi log lỗi rồi lên lịch lần sau như bình thường; không có cơ chế dừng hay chờ lâu hơn. Gọi một API đang sập mỗi 100 ms sẽ đẩy thêm tải vào chính API đó. Muốn chờ lâu dần sau lỗi, bạn tự viết (đếm lỗi liên tiếp, bỏ qua vài nhịp) hoặc dùng Resilience4j quanh lời gọi.

### 2.5 Cron: 6 trường và múi giờ

<span id="12-cron-expressions-variants"></span>

Cron của Spring có **6** trường: `giây phút giờ ngày-trong-tháng tháng thứ`. Lab B15 thử `CronExpression.parse` của Spring 7.1:

| Biểu thức | Kết quả |
|---|---|
| `0 2 * * *` (5 trường kiểu Unix) | `IllegalArgumentException` |
| `0 0 2 * * *` | Hợp lệ: 2 giờ sáng mỗi ngày |
| `0 0 2 ? * *` (dấu `?` kiểu Quartz) | Hợp lệ |
| `0 0 2 * * ? 2027` (7 trường kiểu Quartz, có năm) | `IllegalArgumentException` |
| `@daily` | Hợp lệ |
| `0 0 0 31 * *`, lần kế tiếp sau 31/1/2027 | **31/3/2027**: bỏ qua tháng 2 vì không có ngày 31 |
| `0 0 0 L * *`, lần kế tiếp sau 31/1/2027 | 28/2/2027: `L` là ngày cuối tháng |

**Múi giờ.** Không ghi `zone`, cron dùng múi giờ mặc định của JVM. Container `eclipse-temurin` trong lab chạy múi giờ `Etc/UTC`. Từ 0 giờ UTC ngày 29/12/2026, "2 giờ sáng" theo UTC là 02:00Z, còn theo `Asia/Ho_Chi_Minh` là 19:00Z, tức 2 giờ sáng giờ Việt Nam. Job chạy đúng giờ trên máy dev (giờ Việt Nam) có thể chạy lệch 7 tiếng trên server. Luôn ghi rõ: `@Scheduled(cron = "0 0 2 * * *", zone = "Asia/Ho_Chi_Minh")`.

### 2.6 Lịch đổi được lúc chạy

<span id="14-dynamic-scheduling-runtime"></span>

`@Scheduled` cố định lúc khởi động (giá trị có thể lấy từ cấu hình, như `cron = "${report.cron}"`, nhưng chỉ đọc một lần). Muốn đổi lịch lúc chạy, cài `SchedulingConfigurer` và đăng ký task với một `Trigger` tự tính lần chạy kế tiếp từ database, hoặc gọi thẳng `TaskScheduler.schedule(task, trigger)` và giữ lại `ScheduledFuture` để hủy. Khi người dùng cần tạo, sửa, xem lịch qua giao diện và lịch phải còn sau khi khởi động lại, Quartz với JDBC store (mục 6) thường hợp hơn tự viết.

## 3. `@Async`: executor không bao giờ lớn thêm

### 3.1 Spring Boot tạo gì

`@EnableAsync` cùng `@Async` trên một method public của bean: lời gọi đi qua proxy, proxy nộp việc cho executor rồi trả về ngay. Lab B15 đọc executor mà Spring Boot tạo (bean `applicationTaskExecutor`; Spring MVC dùng chính nó cho request bất đồng bộ):

| Cấu hình | Executor | Core | Max | Hàng đợi | Giữ thread rảnh |
|---|---|---|---|---|---|
| Mặc định | `ThreadPoolTaskExecutor`, thread `task-N` | 8 | 2 147 483 647 | 2 147 483 647 | 60 giây |
| `spring.threads.virtual.enabled=true` | `SimpleAsyncTaskExecutor` | (mỗi việc một virtual thread) | | | |

### 3.2 Vì sao `max-size` một mình không có tác dụng

`ThreadPoolExecutor` của Java nhận việc mới theo thứ tự: còn dưới `core` thì tạo thread; đủ `core` thì **xếp hàng**; hàng đợi đầy mới tạo thêm thread tới `max`; đủ `max` và hàng đợi đầy thì **từ chối**. Hàng đợi mặc định gần như vô hạn nên không bao giờ đầy, và pool không bao giờ vượt 8 thread. Lab B15 nộp 40 việc, mỗi việc 200 ms:

| Cấu hình | Thời gian xong | Thread chạy cùng lúc tối đa | Bị từ chối |
|---|---|---|---|
| Mặc định | 1001 ms | 8 | 0 |
| `pool.max-size=16` | **1001 ms** | **8** | 0 |
| `pool.max-size=16`, `pool.queue-capacity=10` | 402 ms | 16 | **14** |
| Virtual thread | 202 ms | 40 | 0 |

Dòng hai là bẫy: tăng `max-size` mà không giới hạn hàng đợi thì không đổi gì. Dòng ba: 16 việc chạy, 10 việc xếp hàng, 14 việc còn lại bị từ chối bằng `TaskRejectedException`, ném ra **ngay tại chỗ gọi** method `@Async`. Hàng đợi có giới hạn buộc bạn quyết định làm gì khi quá tải; hàng đợi vô hạn chỉ dời vấn đề thành độ trễ tăng dần và bộ nhớ phình ra. Lab J8 của topic Java đo đúng quy tắc này trên `ThreadPoolExecutor` trần.

### 3.3 Exception và self-invocation

Lab B15:

| Method `@Async` | Người gọi | Exception đi đâu |
|---|---|---|
| Trả về `void` | Gọi xong bình thường, không biết gì | `SimpleAsyncUncaughtExceptionHandler` ghi một dòng `ERROR` vào log, hết |
| Trả về `CompletableFuture<T>` | Gọi xong bình thường | Nằm trong future: `get()` ném lại `IllegalStateException` gốc |
| Gọi qua `this.inner()` từ method khác cùng bean | | Không có gì bất đồng bộ: `inner` chạy trên chính thread `main` của người gọi |

Với method `void`, cách duy nhất để biết lỗi là cài `AsyncUncaughtExceptionHandler` riêng qua `AsyncConfigurer` (đếm lỗi, cảnh báo). Self-invocation bỏ qua proxy, giống hệt `@Transactional` ([Spring AOP](spring_aop.md)).

**Thứ không đi theo sang thread mới:** transaction (việc `@Async` chạy ngoài transaction của người gọi), `SecurityContext` (bài [Spring Security](spring_security.md) mục 8 có số đo), MDC của log và trace context. Muốn mang theo, cài `TaskDecorator` cho executor để chép các giá trị đó sang thread mới.

## 4. Tắt ứng dụng khi job đang chạy

Kubernetes gửi `SIGTERM`, chờ tối đa `terminationGracePeriodSeconds` (mặc định 30 giây), rồi `SIGKILL`. Lab B15 đóng context khi một job dài 3 giây mới chạy được 500 ms:

| Cấu hình | `close()` mất | Job |
|---|---|---|
| Mặc định | 2500 ms | **Chạy xong** |
| `spring.task.scheduling.shutdown.await-termination=true` | 2501 ms | Chạy xong |
| `spring.lifecycle.timeout-per-shutdown-phase=1s` | 1001 ms | **Bị ngắt** (`InterruptedException`) ở mốc 1501 ms |

Kết quả dòng đầu trái với điều nhiều bài viết cũ nói ("mặc định ngắt ngay"). Mã nguồn `ExecutorConfigurationSupport` của Spring 7.1.1 cho thấy từ Spring 6.1, khi context đóng, scheduler làm ba bước: ngừng nhận việc mới (`executor.shutdown()`); ở pha stop của lifecycle, **chờ các task đang chạy xong**; tới bước destroy mới gọi `shutdownNow()` để ngắt những gì còn lại. Thời gian chờ ở pha stop bị giới hạn bởi `spring.lifecycle.timeout-per-shutdown-phase`, mặc định **30 giây** trong `LifecycleProperties` của Boot 4.2.1. Dòng ba đặt giới hạn 1 giây nên job bị ngắt.

Các số đo ở bảng trên dùng `ThreadPoolTaskScheduler` (cấu hình mặc định). Khi bật virtual thread, `SimpleAsyncTaskScheduler` chỉ ngừng phát nhịp và ngừng task `fixedDelay` khi tắt, **không** dừng các task đã giao cho thread (javadoc 7.1.1); chờ chúng xong cần đặt `setTaskTerminationTimeout`. Lab chưa đo trường hợp này.

Hệ quả thực tế:

- Job ngắn hơn 30 giây thường được chạy xong khi deploy. Job dài hơn sẽ bị ngắt (khi hết pha), hoặc bị Kubernetes giết nếu `terminationGracePeriodSeconds` ngắn hơn tổng thời gian tắt.
- Job phải chịu được việc bị ngắt giữa chừng: kiểm `Thread.interrupted()` trong vòng lặp dài, ghi kết quả theo từng phần, và chạy lại được (idempotent).
- Việc `@Async` đang **xếp hàng** (chưa chạy) không được ghi ở đâu: tắt ứng dụng là mất. Việc không được mất thì đưa vào database hoặc broker, không để trong hàng đợi của executor.

## 5. Nhiều instance: mỗi instance đều chạy job

<span id="2-distributed-scheduling-shedlock"></span>
<span id="21-why-bai-toan-nhieu-replica"></span>

`@Scheduled` không biết có instance khác. Chạy 3 pod thì job gửi email báo cáo chạy 3 lần. Lab B15 chạy hai instance (hai application context) trên cùng một database, job cron mỗi giây ghi một dòng:

| Cách chạy | Trong 4,5 giây | Ghi chú |
|---|---|---|
| Không khóa | 10 lần trong 5 nhịp giây | Mỗi nhịp **cả hai** instance đều chạy (5 lần mỗi bên) |
| ShedLock (`lockAtLeastFor = 500ms`) | 4 lần trong 4 nhịp giây | Mỗi nhịp đúng **một** instance chạy; lượt chia giữa A và B tùy ai lấy khóa trước |
| ShedLock, job 1500 ms nhưng `lockAtMostFor = 500ms` | 7 lần | Tối đa **2** lần chạy cùng lúc trên hai instance |

### 5.1 ShedLock làm gì

<span id="22-how-shedlock-voi-jdbc"></span>

ShedLock là **khóa dùng chung**, không phải scheduler. Mỗi instance vẫn tự lên lịch như cũ; trước khi chạy, nó thử ghi vào bảng `shedlock` một dòng "khóa `report` thuộc về tôi tới thời điểm T". Ghi được thì chạy; không ghi được (instance khác đang giữ) thì **bỏ qua lần này**, không xếp hàng chờ.

```java
@Configuration
@EnableScheduling
@EnableSchedulerLock(defaultLockAtMostFor = "10m")
class SchedulingConfig {
    @Bean
    LockProvider lockProvider(DataSource ds) {
        return new JdbcTemplateLockProvider(JdbcTemplateLockProvider.Configuration.builder()
                .withJdbcTemplate(new JdbcTemplate(ds))
                .usingDbTime()                     // dùng giờ của database, không tin giờ từng máy
                .build());
    }
}

@Scheduled(cron = "0 0 2 * * *", zone = "Asia/Ho_Chi_Minh")
@SchedulerLock(name = "nightlyReport", lockAtLeastFor = "1m", lockAtMostFor = "30m")
public void nightlyReport() { ... }
```

- `lockAtMostFor` là lưới an toàn khi instance giữ khóa chết giữa chừng: hết thời gian này khóa tự hết hạn. Nó phải **dài hơn lần chạy lâu nhất** có thể. Dòng ba của bảng cho thấy chuyện gì xảy ra nếu ngắn hơn: khóa hết hạn khi job còn chạy, instance kia lấy khóa và chạy chồng.
- `lockAtLeastFor` giữ khóa thêm một lúc sau khi job xong nhanh, để instance có đồng hồ lệch vài trăm mili giây không chạy lại cùng nhịp đó.
- Bỏ qua lần chạy là bình thường. Nếu "lần 2 giờ sáng không được phép mất", ShedLock không đủ: instance giữ khóa chết thì không ai chạy bù.

### 5.2 Các cách khác

<span id="23-other-distributed-scheduling-options"></span>

| Cách | Hợp khi | Cái giá |
|---|---|---|
| ShedLock + JDBC | Đã có database, job vài phút tới vài giờ | Thêm một bảng; lần bị bỏ qua không được chạy bù |
| Quartz cluster (JDBC store) | Lịch động, cần chạy bù lần bị lỡ | Hơn chục bảng, cấu hình phức tạp hơn (mục 6) |
| Kubernetes CronJob | Job tách hẳn khỏi web app, chạy trong pod riêng | Phải đặt `concurrencyPolicy: Forbid`, deadline, retry; mỗi lần chạy khởi động một JVM |
| Chỉ một instance chạy scheduler (cờ cấu hình) | Rất đơn giản | Instance đó chết thì không job nào chạy |

## 6. Quartz: lịch được lưu lại

<span id="3-quartz-scheduler"></span>
<span id="31-setup"></span>
<span id="32-job-definition"></span>
<span id="33-programmatic-job-scheduling"></span>

Quartz tách **Job** (việc cần làm) khỏi **Trigger** (khi nào làm). Với `spring-boot-starter-quartz`, Spring Boot tạo `Scheduler` và tự đăng ký mọi bean `JobDetail` và `Trigger`. Ba mặc định quan trọng (tài liệu Boot 4.2 và `quartz.properties` của Quartz 2.5.2):

| Mặc định | Giá trị | Hệ quả |
|---|---|---|
| Job store | **Trong bộ nhớ** (`RAMJobStore`) | Khởi động lại là mất mọi lịch tạo lúc chạy; nhiều instance thì mỗi instance một bản lịch riêng, job chạy trùng |
| Thread pool | 10 thread | Tối đa 10 job chạy cùng lúc trên một instance |
| `misfireThreshold` | 60 giây | Trigger trễ quá 60 giây (ứng dụng tắt, hết thread) bị coi là **lỡ**, và xử lý theo misfire instruction của trigger |

Muốn lịch còn sau khi khởi động lại và chỉ một instance chạy mỗi lần: `spring.quartz.job-store-type=jdbc`, `spring.quartz.properties.org.quartz.jobStore.isClustered=true`, và tạo schema (`spring.quartz.jdbc.initialize-schema`). **Misfire instruction** quyết định lần bị lỡ: chạy bù ngay một lần, chạy bù tất cả, hay bỏ qua và chờ lần kế tiếp. Không có lựa chọn đúng cho mọi việc: báo cáo cuối ngày thường cần chạy bù, còn lời nhắc "5 phút nữa họp" thì không. Phần này dựa trên tài liệu; lab không đo Quartz.

## 7. Spring Batch: xử lý lô có điểm khôi phục

<span id="4-spring-batch-xu-ly-du-lieu-lon"></span>
<span id="41-components-core-concepts"></span>

### 7.1 Bốn khái niệm

Bài toán: nhập 2 triệu dòng CSV vào database mỗi đêm. Làm trong một transaction thì lỗi ở dòng 1,9 triệu là mất hết. Làm từng dòng một transaction thì chậm, và lỗi giữa chừng không biết làm tiếp từ đâu. Spring Batch chia việc thành:

- **Chunk:** đọc N mục, xử lý từng mục, ghi cả N mục trong **một** transaction. Commit xong chunk này mới sang chunk sau.
- **Step:** một chuỗi chunk (đọc CSV, ghi bảng). **Job:** một hoặc nhiều step.
- **JobInstance:** một lần chạy "về mặt nghiệp vụ", xác định bởi tên job cộng các tham số định danh (ví dụ `run.date=2026-12-29`). Một JobInstance có thể có nhiều **JobExecution** (lần thử): lần đầu lỗi, lần sau chạy tiếp.
- **ExecutionContext:** reader và writer lưu vị trí của mình vào đây sau mỗi chunk (ví dụ "đã đọc 50 dòng"). `JobRepository` ghi tất cả những thứ này xuống database.

Restart chạy được là nhờ hai thứ: chunk commit cùng với vị trí đã lưu, và vị trí đó nằm ở nơi còn tồn tại sau khi tiến trình chết.

### 7.2 Spring Boot 4: hai loại job repository

<span id="42-setup"></span>

Spring Boot 4.2 cấu hình được ba loại kho cho metadata của Batch: trong bộ nhớ, JDBC và MongoDB. Bạn chọn bằng starter: `spring-boot-starter-batch` chỉ có kho trong bộ nhớ; `spring-boot-starter-batch-jdbc` dùng JDBC. Tài liệu Spring Batch 6.1 mô tả `ResourcelessJobRepository` (kho trong bộ nhớ) là "không dùng và không lưu metadata", "dành cho trường hợp không cần restart", và chỉ giữ trạng thái của **một** lần chạy.

### 7.3 Restart sau lỗi: JDBC và trong bộ nhớ

<span id="43-complete-example-csv-database-import"></span>
<span id="44-trigger-job"></span>

Lab B16: CSV 100 dòng, chunk 10, dòng 57 làm processor ném exception. Sau lần lỗi, lab đóng application context và mở context mới trên cùng database (giống tiến trình chết rồi khởi động lại), chạy job với **cùng tham số**, rồi chạy lần thứ ba:

| Job repository | Lần 1 | Lần 2, sau khi "khởi động lại" | Lần 3, cùng tham số | Số dòng trong bảng đích |
|---|---|---|---|---|
| JDBC (`SimpleJobRepository`) | FAILED, ghi 50 dòng | COMPLETED, chỉ xử lý **50 dòng còn lại** | `JobInstanceAlreadyCompleteException` | 100, không trùng |
| Trong bộ nhớ (`ResourcelessJobRepository`) | FAILED, ghi 50 dòng | COMPLETED, xử lý lại **cả 100 dòng** | `JobInstanceAlreadyCompleteException` | **150**: 50 dòng trùng |

Đọc bảng:

- Lần 1 ghi đúng 50 dòng: 5 chunk đầu commit; chunk thứ sáu (dòng 51–60) rollback khi gặp dòng 57.
- Với JDBC, lần 2 đọc vị trí đã lưu ("đã đọc 50") và bắt đầu từ dòng 51.
- Với kho trong bộ nhớ, tiến trình mới không biết gì về lần chạy trước, nên đọc lại từ dòng 1 và ghi trùng 50 dòng. Lần 3 vẫn bị từ chối vì trong **cùng tiến trình** kho trong bộ nhớ còn nhớ lần chạy cuối; sang tiến trình khác thì nó sẽ chạy lại từ đầu.

Kết luận: job cần restart thì phải dùng `spring-boot-starter-batch-jdbc` và một database bền. Writer cũng nên idempotent (upsert theo khóa), vì restart chỉ an toàn ở mức chunk đã commit.

### 7.4 Spring Boot chạy job ngay khi khởi động

Lab B16: với `spring.batch.job.enabled` để mặc định (`true`) và đúng một bean `Job`, job chạy **trong lúc ứng dụng khởi động**: ngay sau khi `run()` trả về, bảng đích đã có 100 dòng. Ứng dụng web có kèm job Batch sẽ chạy job mỗi lần deploy hay restart pod. Trong ứng dụng web, đặt `spring.batch.job.enabled=false` và khởi chạy job có chủ ý qua `JobOperator.start(job, params)` (Spring Batch 6 dùng `JobOperator` thay cho `JobLauncher`), từ `@Scheduled` + ShedLock hoặc từ một endpoint quản trị.

### 7.5 Skip, retry và chạy song song

<span id="45-parallel-steps"></span>
<span id="46-partitioned-step-xu-ly-song-song-theo-partition"></span>

- **Skip:** bỏ qua tối đa N mục lỗi thuộc các loại exception chỉ định (dòng CSV sai định dạng), và ghi chúng ra chỗ riêng để kiểm tra. **Retry:** thử lại mục gặp lỗi chớp nhoáng (deadlock, timeout). Lỗi nghiệp vụ không nên retry.
- **Song song:** chia một step thành nhiều **partition** (theo khoảng ID, theo ngày), mỗi partition chạy trên một thread hoặc một máy, mỗi partition có ExecutionContext riêng nên restart vẫn đúng. Các step độc lập có thể chạy song song bằng `split`. Chunk lớn hơn thì ít commit hơn, nhưng mỗi lần rollback mất nhiều việc hơn và giữ khóa lâu hơn.

Phần này dựa trên tài liệu Spring Batch; lab B16 chỉ đo restart và chạy lúc khởi động.

## 8. Vì sao thiết kế như vậy

<span id="5-compare-chon-cong-cu-nao"></span>
<span id="6-trade-offs-cac-anh-oi-quan-trong"></span>

| Quyết định | Lý do của người thiết kế | Cái giá bạn trả |
|---|---|---|
| Scheduler mặc định 1 thread | Đa số ứng dụng có vài job ngắn; 1 thread tránh hai job tranh nhau tài nguyên | Một job chậm chặn mọi job khác |
| `@Scheduled` không chạy chồng với chính nó (scheduler mặc định) | Theo hợp đồng của `ScheduledExecutorService`; đa số job không an toàn khi chạy chồng | Job chậm làm nhịp thực tế giãn ra |
| Scheduler cho virtual thread giao mỗi lần `fixedRate`/cron cho thread mới | Không cần đặt kích thước pool; job ngắn không chặn nhau | Job chậm chạy chồng chính nó; `fixedDelay` vẫn chung một thread |
| Executor `@Async` có hàng đợi không giới hạn | Không bao giờ từ chối việc, không bất ngờ ném exception | Pool không bao giờ vượt 8 thread; quá tải biến thành độ trễ và bộ nhớ |
| `@Async void` chỉ log exception | Không có ai để trả exception về | Lỗi việc nền dễ bị bỏ qua |
| Đóng context chờ task đang chạy, có giới hạn | Deploy không cắt ngang việc đang làm dở nếu kịp | Tắt ứng dụng có thể mất tới 30 giây |
| ShedLock bỏ qua thay vì xếp hàng | Khóa đơn giản, không cần hàng đợi phân tán | Lần bị bỏ qua không được chạy bù |
| Batch mặc định không lưu metadata (Boot 4) | Không bắt mọi job phải có database | Restart không làm tiếp được, ghi trùng |

**Chọn nhanh:** job ngắn, một instance thì dùng `@Scheduled`. Nhiều instance, chấp nhận lỡ một lần thì thêm ShedLock. Lịch do người dùng sửa, hoặc phải chạy bù thì dùng Quartz JDBC. Khối dữ liệu lớn, cần làm tiếp sau lỗi thì dùng Spring Batch với JDBC, kích hoạt bằng một trong các cách trên.

## 9. Bảng chẩn đoán

<span id="7-production-checklist"></span>

| Triệu chứng | Nguyên nhân hay gặp | Kiểm tra |
|---|---|---|
| Job A trễ đúng lúc job B đang chạy | Scheduler 1 thread (hoặc virtual thread với `fixedDelay`) | Tên thread trong log (`scheduling-1` cho mọi job); tăng `pool.size` |
| Sau khi bật virtual thread, một job chạy nhiều bản cùng lúc | `SimpleAsyncTaskScheduler` không chờ lần `fixedRate`/cron trước xong | Đếm số lần chạy đang dở; `setConcurrencyLimit`, khóa trong job, hoặc đổi sang `fixedDelay` |
| Email báo cáo gửi 3 lần mỗi sáng | 3 instance, không có khóa | Đếm instance; thêm ShedLock |
| Hai lần chạy chồng nhau dù đã có ShedLock | `lockAtMostFor` ngắn hơn thời gian job | So thời gian job dài nhất với `lockAtMostFor` |
| Job chạy lúc 9 giờ sáng thay vì 2 giờ sáng | Cron theo UTC của container | Thêm `zone`; kiểm `TimeZone.getDefault()` |
| Job lịch ngày 31 không chạy tháng 2, 4, 6... | `31` chỉ khớp tháng có ngày 31 | Dùng `L` |
| Tăng `max-size` mà việc nền vẫn chậm | Hàng đợi không giới hạn | Đặt `queue-capacity`; đếm thread `task-N` |
| `TaskRejectedException` khi tải cao | Hàng đợi có giới hạn đã đầy | Đây là tín hiệu quá tải: giảm tải, tăng pool hoặc dùng broker |
| Việc nền lỗi mà không ai biết | `@Async void`, exception chỉ vào log | Trả `CompletableFuture` hoặc cài `AsyncUncaughtExceptionHandler` |
| Deploy mất đúng 30 giây | Pha shutdown chờ job dài | Job có tôn trọng interrupt không; giảm thời gian mỗi lần chạy |
| Job Batch chạy mỗi lần pod khởi động | `spring.batch.job.enabled` mặc định `true` | Đặt `false`, khởi chạy có chủ ý |
| Restart job Batch ghi trùng dữ liệu | Kho metadata trong bộ nhớ | Có `spring-boot-starter-batch-jdbc` không; `JobRepository` là lớp nào |

**Checklist trước khi lên production:** số thread scheduler đủ cho các job chạy cùng lúc; nếu bật virtual thread, job `fixedRate`/cron chịu được chạy chồng hoặc có giới hạn; mọi cron có `zone`; job chạy trên nhiều instance có ShedLock với `lockAtMostFor` lớn hơn lần chạy dài nhất; executor `@Async` có `queue-capacity` và chính sách khi bị từ chối; exception của việc nền được đếm và cảnh báo; job chịu được bị ngắt và chạy lại; Batch dùng kho JDBC và `spring.batch.job.enabled=false` trong ứng dụng web.

## 10. Tự kiểm tra kiểu Feynman

1. Giải thích vì sao một job báo cáo chậm có thể làm hệ thống giám sát báo ứng dụng "chết", dù ứng dụng vẫn phục vụ request bình thường.
2. Vì sao đặt `spring.task.execution.pool.max-size=50` mà ứng dụng vẫn chỉ dùng 8 thread cho `@Async`? Sửa thế nào?
3. ShedLock khác một scheduler phân tán ở điểm nào? Khi nào điều đó thành vấn đề?
4. Job Batch lỗi ở dòng 57 với chunk 10. Lần chạy lại với kho JDBC bắt đầu từ dòng nào, và vì sao không phải dòng 57?
5. Vì sao job cron chạy đúng giờ trên laptop lại lệch 7 tiếng trên server?
6. **Dự đoán (chưa chạy trong lab):** lab B15, bật virtual thread, nhưng job báo cáo (1 giây) đổi sang `cron = "* * * * * *"` (mỗi giây) và chạy 5 giây. Có lúc nào hai lần báo cáo chạy cùng lúc không?
7. **Phát biểu sai:** "Khi ứng dụng tắt, Spring ngắt ngay các job `@Scheduled` đang chạy." Sửa lại cho đúng với Spring 7.1 và Boot 4.2.
8. **Đổi một dữ kiện (chưa chạy trong lab):** lab B16, kho JDBC, nhưng lần 2 chạy với `run.date=2026-12-30` thay vì cùng tham số. Bảng đích có bao nhiêu dòng sau lần 2?

**Sai câu nào thì đọc lại:** câu 1, 6 → mục 2.2, 2.3; câu 2 → mục 3.2; câu 3 → mục 5; câu 4, 8 → mục 7.1, 7.3; câu 5 → mục 2.5; câu 7 → mục 4.

??? note "Đáp án"
    1. Mọi job `@Scheduled` chung một thread scheduler. Job báo cáo chiếm thread thì job heartbeat (gửi tín hiệu còn sống, gia hạn khóa) phải xếp hàng. Lab B15: heartbeat nhịp 100 ms chỉ chạy 3 lần trong 3 giây với 1 thread, 31 lần với 2 thread. Request web chạy trên thread Tomcat nên không bị ảnh hưởng. (Đã đo.)
    2. `ThreadPoolExecutor` chỉ tạo thread vượt `core` khi hàng đợi đầy, mà hàng đợi mặc định gần như vô hạn. Phải đặt thêm `queue-capacity`. Lab B15: `max-size=16` một mình vẫn 8 thread và 1001 ms cho 40 việc; thêm `queue-capacity=10` thì 16 thread, 402 ms, và 14 việc bị từ chối. (Đã đo.)
    3. ShedLock không lên lịch: mỗi instance tự lên lịch, ShedLock chỉ cho một instance chạy mỗi lần, instance khác bỏ qua. Nếu instance giữ khóa chết giữa chừng, lần đó không ai chạy bù; và nếu job dài hơn `lockAtMostFor`, hai instance chạy chồng. Lab B15: `lockAtMostFor` 500 ms cho job 1500 ms có lúc 2 lần chạy cùng lúc. (Đã đo phần chạy chồng; phần không chạy bù suy ra từ cách ShedLock hoạt động.)
    4. Từ dòng 51. Năm chunk đầu (dòng 1–50) đã commit cùng vị trí "đã đọc 50" trong ExecutionContext. Chunk thứ sáu (dòng 51–60) rollback toàn bộ khi gặp dòng 57, nên vị trí đã lưu vẫn là 50. Lab B16: lần 2 xử lý 50 dòng, bảng đích đủ 100 dòng không trùng. (Đã đo.)
    5. Cron không ghi `zone` dùng múi giờ mặc định của JVM; container thường chạy UTC. Lab B15: container `Etc/UTC`, "2 giờ sáng" theo UTC là 02:00Z, còn theo giờ Việt Nam là 19:00Z ngày hôm trước. (Đã đo.)
    6. Suy luận, chưa đo: có thể có, khi một lần chạy kéo dài quá 1 giây (job 1 giây cộng chút trễ). `SimpleAsyncTaskScheduler` giao mỗi lần đến nhịp cron cho một thread mới mà không chờ lần trước xong (javadoc 7.1.1), giống `fixedRate` trong lab B15, nơi job chạy chồng tới 11 lần. Với job cron chạy lâu hơn chu kỳ, chạy chồng là gần như chắc chắn.
    7. Spring 6.1 trở lên ngừng nhận việc mới, rồi **chờ** task đang chạy xong trong pha stop, tối đa `spring.lifecycle.timeout-per-shutdown-phase` (mặc định 30 giây); hết thời gian đó mới ngắt. Lab B15: mặc định, job 3 giây chạy xong và `close()` mất 2500 ms; với giới hạn 1 giây, job bị ngắt ở mốc 1501 ms. (Đã đo.)
    8. Suy luận, chưa đo: 150 dòng. Tham số khác nghĩa là JobInstance mới, không phải restart; job đọc lại từ dòng 1 và ghi cả 100 dòng, cộng 50 dòng của lần 1. Restart chỉ xảy ra khi chạy lại đúng JobInstance đã lỗi.

**Sau khi đối chiếu:** nếu sai câu 1, 2 hoặc 6, hãy vẽ các thread của ứng dụng (Tomcat, `scheduling-N`, `task-N`) và đặt từng job lên đúng thread của nó. Phần lớn bẫy trong bài đến từ chỗ hai việc tưởng độc lập lại chung một thread hoặc chung một hàng đợi.

## 11. Thử trên máy

```bash
python docs/springboot/labs/run_lab.py --run --output artifacts/runs/t12-lab-<ngày>-r1 --only B15,B16
```

Kết quả chính (B15 ở r7, các ca virtual thread ở r9, B16 ở r6): scheduler 1 thread làm heartbeat chỉ chạy 3 lần trong 3 giây; bật virtual thread thì `fixedRate` chạy chồng tới 11 lần còn `fixedDelay` vẫn chặn heartbeat; `fixedRate` không chạy chồng, thêm `@Async` thì tới 3 lần cùng lúc; `max-size=16` một mình không đổi gì, có `queue-capacity=10` thì 14 việc bị từ chối; đóng context chờ job 3 giây chạy xong; hai instance không khóa chạy 10 lần trong 5 nhịp, ShedLock còn 1 lần mỗi nhịp; Batch với kho JDBC làm tiếp 50 dòng còn lại, kho trong bộ nhớ ghi trùng 50 dòng. Lần chạy r6 có một kiểm tra B15 sai vì runner cắt mất cuối dòng cron (lỗi của runner, không phải của Spring); r7 chạy lại B15 sau khi sửa. Thử thêm: câu 6 và 8 ở mục 10.

!!! note "Boot 2.7 / 3.x khác gì"
    - **Boot 2.7:** scheduler mặc định cũng 1 thread; executor `@Async` cũng 8 thread với hàng đợi không giới hạn. Đóng context gọi `shutdown()` trên executor, nên task `@Scheduled` đang chạy bị ngắt (`shutdownNow`) trừ khi bật `await-termination` (mã nguồn `ExecutorConfigurationSupport` 5.3.39: chưa có pha stop của lifecycle; pha này có từ 6.1.0). Spring Batch 4: `@EnableBatchProcessing` bắt buộc, cần một `DataSource`.
    - **Boot 3.0–3.5:** Spring Batch 5 bỏ yêu cầu `@EnableBatchProcessing` khi dùng auto-configuration; `JobBuilderFactory` bị loại, dùng `new JobBuilder(name, jobRepository)`. Từ Spring 6.1 (Boot 3.2): virtual thread cho scheduler và executor; đóng context chờ task đang chạy trong pha stop (mục 4).
    - **Boot 4 (Spring 7, Batch 6):** starter tách `spring-boot-starter-batch` (kho trong bộ nhớ) và `spring-boot-starter-batch-jdbc`; `JobOperator` thay cho `JobLauncher`; `chunk(int)` với `.transactionManager(...)` thay cho `chunk(int, transactionManager)`; package `org.springframework.batch.infrastructure.item` cho reader và writer.

## Học tiếp

<span id="8-ghi-chu"></span>
<span id="9-nguon-tham-khao-chinh-thuc"></span>

- [Spring Boot Messaging](springboot_messaging.md): poller của outbox chạy bằng `@Scheduled` + ShedLock.
- [Concurrency](../java/core/concurrency.md): `ThreadPoolExecutor`, hàng đợi, chính sách từ chối.
- [Spring Boot Production](springboot_production.md): graceful shutdown, health check, giám sát job.
