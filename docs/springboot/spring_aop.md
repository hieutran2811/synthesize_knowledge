---
title: "Spring AOP (Aspect-Oriented Programming)"
topic: springboot
level: mixed
review_status: in_review
content_updated: 2026-12-28
last_verified: null
version_scope: "Spring Framework 7.1.1 (Spring Boot 4.2.1), AspectJ 1.9.27 annotations, Java 21; có khung Boot 2.7 / 3.x khác gì"
source_count: 6
---
# Spring AOP (Aspect-Oriented Programming)

> Thuật ngữ: [glossary](glossary.md) · Đọc trước: [Spring Core](spring_core.md), [Patterns: Structural (Proxy)](../java/patterns/structural.md) · Học tiếp: [Spring Boot Data (transaction)](springboot_data.md), [Spring Boot Core](springboot_core.md)

**Bài này dành cho ai:** người đã dùng `@Transactional`, `@Cacheable`, `@Async` và từng gặp chuyện annotation "không ăn". Người mới bắt đầu từ mục 1; người đã đi làm đọc mục 3–4 (cái gì được bọc, self-invocation) và mục 6 (thứ tự aspect).

**Học xong bạn làm được:**

1. Nói được bean bạn nhận khi tiêm là proxy loại nào (CGLIB hay JDK), và hệ quả khi lấy bean theo class.
2. Đoán đúng một lời gọi có đi qua `@Transactional`/`@Async`/aspect hay không: method `public`, `protected`, `final`, gọi qua `this`.
3. Chọn cách sửa self-invocation phù hợp và giải thích được cái giá của từng cách.

**Nguồn:** [Spring Framework 7.1 – Proxying mechanisms](https://docs.spring.io/spring-framework/reference/7.1/core/aop/proxying.html), [Declaring advice](https://docs.spring.io/spring-framework/reference/7.1/core/aop/ataspectj/advice.html), [Declaring a pointcut](https://docs.spring.io/spring-framework/reference/7.1/core/aop/ataspectj/pointcuts.html), [Using @Transactional](https://docs.spring.io/spring-framework/reference/7.1/data-access/transaction/declarative/annotations.html), mã nguồn `DefaultAopProxyFactory`, `AbstractTransactionManagementConfiguration`, `AopAutoConfiguration` ở tag [Spring Framework v7.1.1](https://github.com/spring-projects/spring-framework/tree/v7.1.1) và [Spring Boot v4.2.1](https://github.com/spring-projects/spring-boot/tree/v4.2.1). Số đo: lab B1, B2, B3 trong [run_lab.py](labs/run_lab.py), lần chạy `t12-lab-2026-12-28-r4`.

---

## 1. Vấn đề: code "xuyên ngang" nhiều class

Mở transaction, ghi log thời gian chạy, kiểm quyền, thử lại khi lỗi. Những việc này cần ở hàng chục method thuộc nhiều class, nhưng không thuộc nghiệp vụ của class nào. Viết tay vào từng method thì code nghiệp vụ bị chôn giữa code hạ tầng, và quên một chỗ là có lỗi.

**AOP (lập trình hướng khía cạnh)** gom việc xuyên ngang vào một chỗ gọi là **aspect**, rồi khai báo nó áp vào những method nào. Năm từ cần biết:

| Từ | Nghĩa | Ví dụ |
|---|---|---|
| Join point | Điểm có thể chen code vào. Trong Spring AOP, đó luôn là **một lần gọi method** | `OrderService.place(...)` được gọi |
| Pointcut | Biểu thức chọn join point | `execution(* com.shop..*Service.*(..))` |
| Advice | Đoạn code chạy tại join point, cùng thời điểm chạy | `@Around` đo thời gian |
| Aspect | Class gom pointcut và advice | `@Aspect class Timing` |
| Proxy | Object đứng trước bean thật, chạy advice rồi gọi bean thật | `OrderService$$SpringCGLIB$$0` |

Spring AOP **không sửa bytecode** của class bạn viết. Nó tạo một object khác (proxy) đứng trước bean thật, và container tiêm proxy thay cho bean. Mọi giới hạn ở mục 3–4 đều đến từ quyết định này.

## 2. Hai loại proxy và loại nào được chọn

| | JDK dynamic proxy | CGLIB proxy |
|---|---|---|
| Cách tạo | Class mới cài **interface** của bean (`java.lang.reflect.Proxy`) | Class **con** của class bean, sinh lúc chạy |
| Tên class (lab B2) | `jdk.proxy2.$Proxy54` | `lab.b2.ProxyLab$PaymentService$$SpringCGLIB$$0` |
| Cần gì | Bean phải có interface | Class không `final`; method cần bọc không `final`, không `private` |
| Lấy bean theo class cài đặt | Không được, proxy không phải class đó | Được |

`DefaultAopProxyFactory.createAopProxy` chọn như sau: nếu `proxyTargetClass = true` **hoặc** bean không có interface nào do người dùng viết thì dùng CGLIB (trừ khi bản thân target là interface hay lambda); ngược lại dùng JDK proxy.

Spring Framework thuần mặc định `proxyTargetClass = false`. **Spring Boot đổi mặc định này thành `true`**: `AopAutoConfiguration` bật CGLIB khi `spring.aop.proxy-target-class` không được đặt (`matchIfMissing = true`). Lab B2 đo hai cấu hình:

| Cấu hình | `PaymentService implements PaymentPort` | `ReportService` (không interface) | `getBean(PaymentService.class)` |
|---|---|---|---|
| Mặc định Spring Boot | CGLIB | CGLIB | Được |
| `spring.aop.proxy-target-class=false` | **JDK proxy** | CGLIB (không có interface để dùng JDK) | **`NoSuchBeanDefinitionException`** |

Dòng thứ hai giải thích một lỗi kinh điển: tắt CGLIB rồi tiêm theo class cài đặt (`@Autowired PaymentService`) thì ứng dụng không khởi động được, vì bean trong container là một `$Proxy54` chỉ cài `PaymentPort`.

## 3. Cái gì thực sự được bọc

Lab B2 đặt `@Transactional` lên nhiều loại method rồi kiểm `TransactionSynchronizationManager.isActualTransactionActive()` bên trong:

| Method | Gọi từ | Có transaction? (B2, r4) | Lý do |
|---|---|---|---|
| `public` | Bean khác | Có | Proxy override method này |
| Qua interface, proxy JDK | Bean khác | Có | Proxy JDK chặn mọi method của interface |
| `protected` | Bean khác cùng package | **Có** | Spring 6+ nhận `@Transactional` trên method không `public` khi dùng proxy CGLIB |
| package-private | Bean khác cùng package | **Có** | Cùng lý do |
| `public final` | Bean khác | **Không**, và field `helper` đọc ra **`null`** | CGLIB không override được method `final` |
| `public`, gọi qua `this` từ method khác cùng bean | Chính bean | **Không** | `this` là object thật, không phải proxy (mục 4) |
| Class `final` có method `@Transactional` | — | Ứng dụng **không khởi động**: `IllegalArgumentException: Cannot subclass final class` | CGLIB không tạo được class con |

Dòng `final` đáng giải thích kỹ. CGLIB tạo proxy bằng Objenesis, không gọi constructor, nên mọi field của object proxy đều `null`. Bình thường điều đó không sao, vì mọi method đã bị override để chuyển tiếp sang bean thật. Method `final` không bị override, nên nó chạy **trên chính object proxy**: không có transaction, và mọi field bên trong là `null`. Triệu chứng thường thấy là `NullPointerException` ở một dòng "không thể null". Kotlin làm class và method `final` theo mặc định, nên dự án Kotlin cần plugin `kotlin-spring` (all-open).

Method `private` không bao giờ được bọc: class con không nhìn thấy method `private` để override.

!!! warning "Dễ nhầm"
    "`@Transactional` chỉ chạy trên method `public`." Câu này đúng với Spring 5.x. Từ Spring 6.0, cấu hình transaction mặc định tạo `AnnotationTransactionAttributeSource(false)`, tức là nhận cả method `protected` và package-private khi bean dùng proxy CGLIB (lab B2 đo được cả hai đều có transaction). Với proxy JDK, chỉ method của interface được chặn. Điều không đổi là `private`, `final` và self-call.

## 4. Self-invocation: lỗi hay gặp nhất

```java
@Service
class Orders {
    @Transactional
    public void viaThis() {
        this.inner();                  // inner có REQUIRES_NEW
    }
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void inner() { ... }
}
```

Người viết mong `inner()` chạy trong transaction riêng. Lời gọi đi theo đường này: controller gọi `proxy.viaThis()` → proxy mở transaction `viaThis` → gọi `orders.viaThis()` trên object thật → `this.inner()` là lời gọi Java thường trên object thật, **không đi qua proxy** → `inner()` chạy ngay trong transaction `viaThis`.

Lab B3 dùng transaction manager thật (H2) và in tên transaction mà `inner()` nhìn thấy:

| Cách gọi `inner()` (REQUIRES_NEW) từ trong `@Transactional` | Transaction mà `inner()` thấy (B3, r4) |
|---|---|
| `this.inner()` | `viaThis`: **vẫn transaction cũ** |
| Qua tham chiếu tới chính proxy (`ObjectProvider<Orders>`) | `inner`: transaction mới |
| Chuyển `inner()` sang bean khác | `inner`: transaction mới |
| `AopContext.currentProxy()` khi chưa bật `exposeProxy` | `IllegalStateException` |
| `AopContext.currentProxy()` với `@EnableAspectJAutoProxy(exposeProxy = true)` | `inner`: transaction mới |
| Method không có `@Transactional` gọi `this.txOnly()` có `@Transactional` | Không có transaction nào |

Dòng cuối là biến thể nguy hiểm hơn. Một method `public` không có annotation, gọi một method `@Transactional` trong cùng class, thì chạy **không có transaction**. Ghi một phần dữ liệu rồi gặp lỗi sẽ không có gì được rollback.

So sánh các cách sửa:

| Cách | Ưu | Nhược |
|---|---|---|
| Tách method sang bean khác | Rõ ràng, không phụ thuộc cơ chế proxy | Thêm một class |
| Tiêm proxy của chính mình (`ObjectProvider<Self>` hoặc `@Lazy Self self`) | Không phải tách class | Người đọc phải biết vì sao có tham chiếu tới chính mình |
| `AopContext.currentProxy()` + `exposeProxy = true` | Không thêm field | Code phụ thuộc API của Spring AOP; quên bật cờ là lỗi lúc chạy |
| `TransactionTemplate` gọi tường minh | Không phụ thuộc proxy, thấy rõ ranh giới transaction | Code dài hơn annotation |
| AspectJ weaving (biên dịch hoặc load-time) | Bọc cả self-call, `private`, `final` | Thêm bước build hoặc java agent; ít người trong nhóm quen |

Cùng một lỗi xảy ra với **mọi** tính năng dựa trên proxy: `@Async`, `@Cacheable`, `@Retryable`, `@PreAuthorize`, aspect tự viết.

## 5. Viết một aspect

Spring Boot 4 cần `spring-boot-starter-aspectj` (trước Boot 4 tên là `spring-boot-starter-aop`). Starter này mang thư viện annotation của AspectJ; Spring chỉ dùng phần annotation và cú pháp pointcut, còn việc bọc vẫn là proxy.

```java
@Aspect
@Component
@Order(10)                                          // nhỏ hơn = bọc ngoài hơn (mục 6)
class Timing {
    @Around("@annotation(com.shop.Timed)")          // mọi method có @Timed
    Object around(ProceedingJoinPoint pjp) throws Throwable {
        long t0 = System.nanoTime();
        try {
            return pjp.proceed();                   // quên dòng này = method thật không bao giờ chạy
        } finally {
            log.info("{} took {} µs", pjp.getSignature().toShortString(), (System.nanoTime() - t0) / 1000);
        }
    }
}
```

Năm loại advice:

| Advice | Chạy khi | Đổi được kết quả? |
|---|---|---|
| `@Before` | Trước method | Không (chỉ ném exception để chặn) |
| `@AfterReturning` | Method trả về bình thường | Không đổi được giá trị trả về, chỉ đọc |
| `@AfterThrowing` | Method ném exception | Không nuốt được exception; exception vẫn đi tiếp |
| `@After` | Luôn chạy, như `finally` | Không |
| `@Around` | Bọc toàn bộ | Có: đổi tham số, đổi kết quả, nuốt hoặc đổi exception, gọi lại nhiều lần |

Pointcut hay dùng:

| Biểu thức | Chọn |
|---|---|
| `execution(* com.shop..*Service.*(..))` | Mọi method của class tên kết thúc bằng `Service` trong `com.shop` và package con |
| `@annotation(com.shop.Timed)` | Method có annotation `@Timed` |
| `@within(org.springframework.stereotype.Service)` | Mọi method của class có `@Service` |
| `within(com.shop.web..*)` | Mọi method của class trong package |
| `bean(*Repository)` | Bean có tên khớp mẫu (chỉ Spring AOP có) |

Khi viết aspect, nhớ là pointcut chỉ khớp lời gọi đi qua proxy. Pointcut `execution(...)` khớp một method `private` vẫn không bao giờ chạy advice. Lab B1 đo thêm rằng aspect làm bean thành proxy sau mọi callback init: bean thấy được trong `@PostConstruct` là object thật, chưa có aspect (xem [Spring Core, mục 3](spring_core.md#3-vong-oi-mot-bean-theo-ung-thu-tu-o-uoc)).

## 6. Nhiều aspect trên một method: thứ tự

Khi nhiều advisor áp vào cùng một method, Spring xếp theo `@Order` (hoặc `Ordered`). Số nhỏ hơn có độ ưu tiên cao hơn, tức là bọc **ngoài** hơn: vào trước, ra sau.

| Aspect | Order mặc định |
|---|---|
| Transaction (`@EnableTransactionManagement`) | `Ordered.LOWEST_PRECEDENCE` |
| Aspect tự viết không có `@Order` | `Ordered.LOWEST_PRECEDENCE` |

Khi hai advisor có cùng order, tài liệu Spring nói thứ tự giữa chúng **không xác định**. Hệ quả thực tế: aspect "thử lại khi lỗi" mà không đặt `@Order` có thể nằm trong hoặc ngoài transaction. Nằm trong thì mỗi lần thử lại dùng cùng một transaction đã hỏng, nên thử lại vô ích. Muốn aspect bọc ngoài transaction thì đặt `@Order` nhỏ hơn (ví dụ `@Order(1)`), hoặc đặt `@EnableTransactionManagement(order = ...)`.

Trong một aspect có nhiều advice cho cùng join point, tài liệu Spring 7.1 xếp độ ưu tiên từ cao xuống thấp: `@Around`, `@Before`, `@After`, `@AfterReturning`, `@AfterThrowing`. Tài liệu lưu ý thêm: trong cùng aspect, `@After` thực tế chạy **sau** `@AfterReturning`/`@AfterThrowing`, giống khối `finally`. Phần này theo tài liệu; lab chưa đo thứ tự advice.

## 7. Vì sao thiết kế như vậy

| Lựa chọn | Được gì | Trả giá gì |
|---|---|---|
| Proxy lúc chạy thay vì sửa bytecode | Không cần agent, không cần bước build | Self-call, `final`, `private` không được bọc |
| Spring Boot mặc định CGLIB | Tiêm theo class cài đặt vẫn chạy; ít bất ngờ hơn khi bean có interface | Class và method phải không `final`; mỗi bean proxy thêm một class sinh lúc chạy |
| Join point chỉ là lời gọi method | Đơn giản, đủ cho transaction, cache, bảo mật | Không chặn được truy cập field hay constructor (AspectJ đầy đủ thì được) |
| Proxy tạo sau init | Callback init chạy trên object thật, không bị advice can thiệp | Trong `@PostConstruct`, gọi method `@Transactional` của chính mình không có transaction |

## 8. Bảng chẩn đoán

| Triệu chứng | Nghi phạm đầu tiên | Kiểm tra |
|---|---|---|
| `@Transactional`/`@Async`/`@Cacheable` "không ăn" | Self-call qua `this` | Đặt breakpoint, xem stack có lớp `CglibAopProxy` không |
| NPE trên field "không thể null" trong method của bean | Method `final` trên proxy CGLIB | `Modifier.isFinal(method.getModifiers())`; trong Kotlin kiểm plugin all-open |
| `Cannot subclass final class` khi khởi động | Class `final` có annotation cần proxy | Bỏ `final` hoặc dùng interface + JDK proxy |
| `NoSuchBeanDefinitionException` khi tiêm theo class cài đặt | `spring.aop.proxy-target-class=false` và bean có interface | Tiêm theo interface, hoặc bỏ cấu hình |
| Thử lại khi lỗi vẫn thất bại theo cùng một cách | Aspect retry nằm trong transaction | So `@Order` của aspect với order của transaction |
| `IllegalStateException` từ `AopContext.currentProxy()` | Chưa bật `exposeProxy` | `@EnableAspectJAutoProxy(exposeProxy = true)` |
| Advice không chạy cho method `private` | Proxy không override được `private` | Đổi sang `protected`/`public`, hoặc dùng AspectJ weaving |

## 9. Tự kiểm tra kiểu Feynman

1. Giải thích bằng lời thường vì sao `this.inner()` không đi qua `@Transactional` của `inner()`.
2. Spring Boot tạo proxy loại nào cho `PaymentService implements PaymentPort`? Nếu đặt `spring.aop.proxy-target-class=false` thì `@Autowired PaymentService` còn chạy không?
3. Vì sao method `final` trên proxy CGLIB thấy field `null`, còn method thường thì không?
4. Kể ba cách sửa self-invocation và nhược điểm của mỗi cách.
5. Aspect retry và transaction cùng order mặc định. Điều gì có thể xảy ra, và sửa thế nào?
6. **Dự đoán (chưa chạy trong lab):** một method `protected` có `@Transactional` trong bean có interface, với `spring.aop.proxy-target-class=false`, được gọi từ bean khác cùng package qua tham chiếu kiểu class cài đặt. Có transaction không?
7. **Phát biểu sai:** "`@Transactional` trên method package-private bị Spring bỏ qua." Sửa lại cho đúng với Spring Boot 4.
8. **Đổi một dữ kiện (chưa chạy trong lab):** trong lab B3, `viaThis()` không có `@Transactional` mà chỉ `inner()` có REQUIRES_NEW. `inner()` thấy transaction nào khi gọi qua `this`?

**Sai câu nào thì đọc lại:** câu 1, 4, 8 → mục 4; câu 2, 6 → mục 2–3; câu 3, 7 → mục 3; câu 5 → mục 6.

??? note "Đáp án"
    1. Container tiêm proxy cho người gọi bên ngoài, nhưng bên trong bean, `this` trỏ vào object thật. Lời gọi `this.inner()` là lời gọi Java bình thường, không có ai đứng giữa để mở transaction mới. Lab B3: `inner()` có REQUIRES_NEW nhưng thấy transaction `viaThis`. (Đã đo.)
    2. CGLIB, vì Spring Boot bật `proxyTargetClass` theo mặc định. Với `proxy-target-class=false` thì là JDK proxy chỉ cài `PaymentPort`; lab B2: `getBean(PaymentService.class)` ném `NoSuchBeanDefinitionException`, nên điểm tiêm `@Autowired PaymentService` làm ứng dụng không khởi động. (Đã đo phần `getBean`; phần khởi động là suy luận từ cùng cơ chế tìm bean.)
    3. Proxy CGLIB được tạo không qua constructor (Objenesis), nên field của object proxy là `null`. Method thường bị override để chuyển sang bean thật, nơi field đã được tiêm. Method `final` không override được nên chạy trên chính proxy. Lab B2: `active:false,helper_null:true`. (Đã đo.)
    4. Tách sang bean khác (thêm class); tiêm proxy của chính mình (khó hiểu với người đọc); `AopContext.currentProxy()` với `exposeProxy` (phụ thuộc API Spring, quên cờ là lỗi). Ngoài ra còn `TransactionTemplate` và AspectJ weaving. Lab B3 đo ba cách đầu, đều cho transaction mới. (Đã đo.)
    5. Thứ tự giữa hai advisor cùng order là không xác định. Nếu retry nằm trong transaction, mọi lần thử dùng cùng transaction đã hỏng, nên thử lại không có tác dụng. Đặt `@Order(1)` cho aspect retry để nó bọc ngoài. (Theo tài liệu Spring; lab chưa đo.)
    6. Suy luận, chưa đo: với `proxy-target-class=false` và bean có interface, proxy là JDK proxy; tham chiếu kiểu class cài đặt không lấy được (như lab B2). Nếu có được tham chiếu thì đó là object thật, và lời gọi không đi qua proxy, nên không có transaction. JDK proxy chỉ chặn method của interface, mà method `protected` không thể nằm trong interface. (Suy luận.)
    7. Với proxy CGLIB (mặc định Spring Boot), Spring 6+ nhận `@Transactional` trên method package-private và `protected` khi được gọi từ bean khác. Lab B2: cả hai có transaction. Câu đúng cho Spring 5.x, sai cho Spring Boot 3+/4. (Đã đo trên Boot 4.2.1.)
    8. Suy luận, chưa đo đúng ca này: `inner()` chạy không có transaction nào, vì lời gọi qua `this` không đi qua proxy. REQUIRES_NEW chỉ có tác dụng khi proxy chặn được lời gọi. Ca gần nhất đã đo là `outside_tx_this_call_active=false` trong lab B3 (method không annotation gọi method `@Transactional` qua `this`). (Suy luận dựa trên ca đã đo.)

**Sau khi đối chiếu:** nếu bạn sai câu 6 hoặc 8, hãy vẽ lại đường đi của lời gọi: ai giữ tham chiếu nào, tham chiếu đó là proxy hay object thật. Mọi câu hỏi về AOP của Spring đều trả lời được bằng hình vẽ đó.

## 10. Thử trên máy

```bash
python docs/springboot/labs/run_lab.py --run --only B2,B3 --output artifacts/runs/t12-lab-<ngày>-r1 --docker-data D:/
```

Bài tập: thêm vào `ReportService` một method `private` có `@Transactional`, gọi nó từ một method `public`, rồi đoán kết quả trước khi chạy.

!!! note "Boot 2.7 / 3.x khác gì"
    - **Starter:** Boot 2.7 và 3.x dùng `spring-boot-starter-aop`; Boot 4 đổi tên thành `spring-boot-starter-aspectj` (theo Spring Boot 4.0 Migration Guide).
    - **Method không `public`:** Spring 5.3 (Boot 2.7) bỏ qua `@Transactional` trên method `protected` và package-private. Spring 6.0 (Boot 3.0) bắt đầu nhận chúng với proxy CGLIB. Đã kiểm trên mã nguồn `ProxyTransactionManagementConfiguration` ở tag 6.0.0; lab chỉ chạy trên 7.1.1.
    - **Tên class proxy:** Spring 5.3 sinh `...$$EnhancerBySpringCGLIB$$...`; Spring 6+ sinh `...$$SpringCGLIB$$0`. Code nào so tên class để nhận diện proxy cần dùng `AopUtils.isAopProxy` thay thế.
    - **Mặc định CGLIB** của Spring Boot có từ Boot 2.0, nên không đổi khi nâng cấp từ 2.7.

## Học tiếp

- [Spring Boot Data](springboot_data.md): transaction, propagation và rollback rule, nơi proxy ở bài này làm việc nhiều nhất.
- [Spring Boot Core](springboot_core.md): `AopAutoConfiguration` là một auto-configuration như mọi cái khác.
- [Patterns: Structural](../java/patterns/structural.md): mẫu Proxy và Decorator trong Java thuần.
