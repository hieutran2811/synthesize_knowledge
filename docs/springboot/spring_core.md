---
title: "Spring Core – IoC & Dependency Injection"
topic: springboot
level: mixed
review_status: in_review
content_updated: 2026-12-28
last_verified: null
version_scope: "Spring Framework 7.1.1 (Spring Boot 4.2.1), Java 21; có khung Boot 2.7 / 3.x khác gì"
source_count: 6
---
# Spring Core – IoC & Dependency Injection

> Thuật ngữ: [glossary](glossary.md) · Đọc trước: [Object methods](../java/core/object_methods.md), [Patterns: Creational](../java/patterns/creational.md) · Học tiếp: [Spring AOP](spring_aop.md), [Spring Boot Core](springboot_core.md)

**Bài này dành cho ai:** người đã viết Java và từng dùng `@Autowired`, `@Service`, nhưng chưa biết container làm gì giữa lúc gọi `SpringApplication.run` và lúc bean đầu tiên được dùng. Người mới học Spring đọc từ mục 1; người đã đi làm có thể nhảy tới mục 3 (thứ tự callback), mục 6 (scope) và mục 7 (vòng phụ thuộc).

**Học xong bạn làm được:**

1. Kể đúng thứ tự một bean đi qua: tạo object, tiêm phụ thuộc, `Aware`, `BeanPostProcessor`, init, proxy, destroy; và biết callback nào thấy proxy.
2. Đoán được Spring chọn bean nào khi có hai ứng viên cùng kiểu, và vì sao việc chọn theo tên tham số phụ thuộc cờ `-parameters` của javac.
3. Nhận ra ba lỗi hay gặp: prototype bị "đóng băng" trong singleton, vòng phụ thuộc, và bean bị tạo hai lần âm thầm.

**Nguồn:** [Spring Framework 7.1 – Customizing the nature of a bean](https://docs.spring.io/spring-framework/reference/7.1/core/beans/factory-nature.html), [Container extension points](https://docs.spring.io/spring-framework/reference/7.1/core/beans/factory-extension.html), [Bean scopes](https://docs.spring.io/spring-framework/reference/7.1/core/beans/factory-scopes.html), mã nguồn `AbstractAutowireCapableBeanFactory`, `PostProcessorRegistrationDelegate`, `DefaultListableBeanFactory` ở tag [v7.1.1](https://github.com/spring-projects/spring-framework/tree/v7.1.1). Số đo: lab B1, B4, B5, B8 trong [run_lab.py](labs/run_lab.py), lần chạy `t12-lab-2026-12-28-r4` (Spring Boot 4.2.1, Temurin 21.0.12.1); các ca `@Priority` và `@Fallback` của B8 ở `t12-lab-2026-12-29-r9`, ca `@Fallback` trùng tên tham số ở `t12-lab-2026-12-29-r10`. Thứ tự chọn ứng viên: [mã nguồn `DefaultListableBeanFactory` 7.1.1](https://github.com/spring-projects/spring-framework/blob/v7.1.1/spring-beans/src/main/java/org/springframework/beans/factory/support/DefaultListableBeanFactory.java).

---

## 1. Vấn đề mà container giải quyết

Một `OrderService` cần `OrderRepository` và `PaymentClient`. Cách đơn giản nhất là tự `new`:

```java
class OrderService {
    private final OrderRepository repo = new JdbcOrderRepository(dataSource);   // dataSource lấy ở đâu?
    private final PaymentClient payment = new HttpPaymentClient("https://pay");   // URL cứng trong code
}
```

Ba vấn đề xuất hiện ngay khi ứng dụng lớn lên:

| Vấn đề | Khi tự `new` | Khi container tạo |
|---|---|---|
| Ai tạo `DataSource` dùng chung | Mỗi class tự tạo, mỗi class một pool kết nối | Một bean `DataSource` duy nhất, tiêm vào nơi cần |
| Đổi cài đặt khi test | Phải sửa code `OrderService` | Đưa bean giả vào container của test |
| Thêm transaction, cache, log quanh method | Viết tay trong từng method | Container bọc bean bằng proxy (xem [Spring AOP](spring_aop.md)) |

**IoC (Inversion of Control, đảo ngược quyền điều khiển)** nghĩa là class không tự đi tìm phụ thuộc nữa; một bên thứ ba (container) tạo object và đưa phụ thuộc vào. **DI (Dependency Injection, tiêm phụ thuộc)** là cách đưa vào cụ thể: qua constructor, setter hoặc field.

Mỗi object do container quản lý gọi là **bean**. Container trong ứng dụng Spring Boot là một `ApplicationContext`. Nó là `BeanFactory` (nơi tạo và giữ bean) cộng thêm sự kiện, đa ngôn ngữ, tải tài nguyên và vòng đời ứng dụng.

| | `BeanFactory` thuần | `ApplicationContext` |
|---|---|---|
| Tạo singleton | Khi có người gọi `getBean` lần đầu | Tạo hết singleton không lazy ngay lúc `refresh()` |
| Tự đăng ký `BeanPostProcessor` | Không, phải gọi tay | Có, tìm mọi bean kiểu `BeanPostProcessor` |
| Sự kiện, `@EventListener` | Không | Có |
| Spring Boot dùng | Bên trong | Đây là thứ `SpringApplication.run` trả về |

Điểm thứ hai quan trọng hơn vẻ ngoài: `@Autowired`, `@PostConstruct`, `@Transactional` đều do các `BeanPostProcessor` xử lý. Dùng `BeanFactory` thuần thì những annotation này không có tác dụng gì.

## 2. Container khởi động qua những bước nào

`ApplicationContext.refresh()` là nơi mọi thứ xảy ra. Bỏ chi tiết, nó đi qua các bước sau (tên method lấy từ `AbstractApplicationContext` 7.1.1):

| Bước | Việc làm | Hệ quả cần nhớ |
|---|---|---|
| 1. Đọc định nghĩa bean | Quét `@Component`, đọc `@Configuration`/`@Bean`/`@Import`, nạp auto-configuration | Lúc này mới có **bean definition** (công thức tạo bean), chưa có object |
| 2. `invokeBeanFactoryPostProcessors` | Chạy `BeanFactoryPostProcessor`, có thể sửa hoặc thêm định nghĩa | `ConfigurationClassPostProcessor` xử lý `@Configuration` ở bước này |
| 3. `registerBeanPostProcessors` | Tạo và xếp hàng mọi `BeanPostProcessor` | Thứ tự xếp quyết định callback nào chạy trước (mục 3) |
| 4. `finishBeanFactoryInitialization` | Tạo mọi singleton không lazy (`preInstantiateSingletons`) | Lỗi tạo bean làm cả ứng dụng không khởi động |
| 5. `SmartInitializingSingleton` | Gọi `afterSingletonsInstantiated()` khi mọi singleton đã xong | Chỗ an toàn để dùng bean khác mà không sợ thứ tự tạo |
| 6. `finishRefresh` | Khởi động `SmartLifecycle`, phát `ContextRefreshedEvent` | Web server, listener của Kafka bắt đầu nhận việc ở đây |

Spring Boot thêm các bước của riêng nó quanh `refresh()`: chuẩn bị `Environment`, chạy runner, phát `ApplicationReadyEvent`. Thứ tự đầy đủ đo được nằm ở [Spring Boot Core, mục 5](springboot_core.md#5-vong-oi-ung-dung-su-kien-va-runner).

## 3. Vòng đời một bean, theo đúng thứ tự đo được

Lab B1 tạo một bean `Engine` cài mọi callback: constructor injection, setter `@Autowired`, ba interface `Aware`, `@PostConstruct`, `InitializingBean`, `initMethod`, `@PreDestroy`, `DisposableBean`, `destroyMethod`. Lab còn có hai `BeanPostProcessor` tự viết: một cái cài `PriorityOrdered`, một cái không khai báo thứ tự. Một aspect bọc method `run()`, nên `Engine` sẽ thành proxy.

Thứ tự đo được (B1, r4):

| # | Callback | Ai gọi |
|---|---|---|
| 1 | `Engine(Dep)` – constructor, đã có `Dep` | `createBeanInstance` |
| 2 | setter `@Autowired setOther(...)` | `populateBean` → `AutowiredAnnotationBeanPostProcessor` |
| 3 | `setBeanName`, rồi `setBeanFactory` | `invokeAwareMethods` (gọi thẳng, không qua post-processor) |
| 4 | `setApplicationContext` | `ApplicationContextAwareProcessor`, post-processor đầu tiên trong chuỗi |
| 5 | `priorityBpp.before` | BPP tự viết có `PriorityOrdered` |
| 6 | `plainBpp.before` | BPP tự viết không có thứ tự |
| 7 | `@PostConstruct` | `CommonAnnotationBeanPostProcessor` |
| 8 | `afterPropertiesSet()` | `invokeInitMethods` |
| 9 | `initMethod` khai báo trong `@Bean` | `invokeInitMethods` |
| 10 | `priorityBpp.after` – thấy bean **thật** (`aopProxy=false`) | |
| 11 | `plainBpp.after` – thấy **proxy** (`aopProxy=true`) | bộ tạo proxy chạy giữa 10 và 11 |

Đọc bảng theo ba ý.

**Ý 1: tiêm phụ thuộc xong rồi mới tới `Aware` và init.** Trong `@PostConstruct`, mọi field `@Autowired` đã có giá trị. Trong constructor thì chỉ có những gì được truyền qua tham số.

**Ý 2: `@PostConstruct` chạy sau `before` của BPP tự viết, kể cả BPP không khai báo thứ tự.** Lý do nằm ở `PostProcessorRegistrationDelegate.registerBeanPostProcessors`: các post-processor "nội bộ" (loại `MergedBeanDefinitionPostProcessor`, gồm cả bộ xử lý `@PostConstruct` và `@Autowired`) được đăng ký lại ở **cuối** chuỗi ("Finally, re-register all internal BeanPostProcessors"). Vì thế mọi BPP thường của bạn chạy `before` trước khi `@PostConstruct` được gọi.

**Ý 3: proxy được tạo ở bước sau init.** Bộ tạo proxy của AOP (`AnnotationAwareAspectJAutoProxyCreator`) là một BPP loại `Ordered`. Nó chạy sau các BPP `PriorityOrdered` và trước BPP không thứ tự. Bean bạn nhận khi tiêm là kết quả cuối của chuỗi, tức là proxy. Còn `this` bên trong bean vẫn là object thật, và đó là gốc của lỗi self-invocation ở [Spring AOP](spring_aop.md#4-self-invocation-loi-hay-gap-nhat).

!!! warning "Dễ nhầm"
    "`BeanPostProcessor.postProcessBeforeInitialization` luôn chạy trước `@PostConstruct`" thì đúng với BPP bạn tự viết, nhưng lý do không phải vì "before" đứng trước "init" trong tên gọi. `@PostConstruct` **cũng** được gọi từ một `postProcessBeforeInitialization`, của `CommonAnnotationBeanPostProcessor`. Nó chạy sau vì bị xếp cuối chuỗi. Một BPP muốn chạy sau `@PostConstruct` phải đặt logic ở `postProcessAfterInitialization`.

### 3.1 Khi tắt ứng dụng

Lab B1 đóng context và đo tiếp:

| # | Bước | Ghi chú |
|---|---|---|
| 1 | `ContextClosedEvent` | Listener còn dùng được mọi bean |
| 2 | `SmartLifecycle.stop()` | Server, consumer ngừng nhận việc trước khi bean bị hủy |
| 3 | `Closer.close()` | Bean `@Bean` có method `close()` công khai: Spring **tự đoán** destroy method |
| 4 | `@PreDestroy`, rồi `DisposableBean.destroy()`, rồi `destroyMethod` của `Engine` | Đúng thứ tự ngược với init |
| 5 | `@PreDestroy` của `Dep` | Bean bị phụ thuộc được hủy **sau** bean phụ thuộc vào nó |

Bước 3 là cái bẫy ít người biết. Khi `@Bean` trả về object có `close()` hoặc `shutdown()` công khai, mặc định `destroyMethod` là "(inferred)", nên Spring gọi method đó lúc tắt. Nếu bạn `@Bean` một `ExecutorService` dùng chung với thư viện khác, nó sẽ bị shutdown cùng context. Muốn tắt hành vi này thì khai báo `@Bean(destroyMethod = "")`.

Prototype thì khác hẳn: container **không bao giờ** gọi `@PreDestroy` của prototype (lab B5: 6 prototype được tạo, 0 lần destroy khi đóng context). Ai lấy prototype thì người đó tự dọn.

## 4. Khai báo bean: ba cách và tên bean

| Cách | Dùng khi | Tên bean mặc định |
|---|---|---|
| `@Component`, `@Service`, `@Repository`, `@Controller` + component scan | Class của chính bạn | Tên class viết thường chữ đầu: `orderService`. Class lồng `Outer.Inner` thành `outer.Inner` |
| `@Bean` trong `@Configuration` | Class của thư viện, hoặc cần logic khi tạo | Tên method |
| `@Import(X.class)` | Gom cấu hình, hoặc đăng ký class không quét | **Tên đầy đủ của class**, ví dụ `lab.b4.CycleLab$CA` (thấy trong thông báo lỗi của lab B4) |

Tên bean quan trọng vì hai thứ dựa vào nó: `@Qualifier("...")` và việc chọn ứng viên theo tên tham số (mục 5). Đổi cách khai báo từ `@ComponentScan` sang `@Import` làm đổi tên bean, và `@Qualifier` cũ sẽ không còn khớp.

`@Repository` ngoài ý nghĩa đặt tên còn bật việc dịch exception: exception của JDBC/JPA được đổi thành `DataAccessException` của Spring. `@Configuration` mặc định ở chế độ "full" (`proxyBeanMethods = true`): class được CGLIB bọc để lời gọi `@Bean` method từ `@Bean` method khác trả về đúng singleton. `@Configuration(proxyBeanMethods = false)` bỏ lớp bọc này để khởi động nhanh hơn, và các auto-configuration của Spring Boot đều dùng chế độ đó.

## 5. Spring chọn bean nào để tiêm

Với một điểm tiêm kiểu `Notifier`, `DefaultListableBeanFactory` làm như sau:

1. Tìm mọi bean có kiểu khớp `Notifier`.
2. Lọc theo `@Qualifier` nếu điểm tiêm có.
3. Còn một ứng viên: dùng nó.
4. Còn nhiều: chọn bean `@Primary`; nếu không có `@Primary` mà chỉ đúng **một** ứng viên không gắn `@Fallback`, chọn ứng viên đó; nếu chưa được thì so **tên bean với tên tham số hoặc tên field** (và với tên mà `@Qualifier` gợi ý); lối tắt theo tên chạy trước mọi bước khác bỏ qua bean `@Fallback`, nhưng lần so tên ở bước này thì không, nên với từ ba ứng viên trở lên một bean `@Fallback` trùng tên tham số vẫn có thể được chọn; nếu vẫn không được thì chọn theo `@Priority` (giá trị nhỏ hơn thắng).
5. Vẫn không chọn được: `NoUniqueBeanDefinitionException`.

Thứ tự ở bước 4 lấy từ `DefaultListableBeanFactory` ở tag 7.1.1: `determinePrimaryCandidate` xét `@Primary` rồi tới ứng viên duy nhất không `@Fallback`; sau đó `determineAutowireCandidate` xét tên rồi `@Priority`; lối tắt theo tên trong `doResolveDependency` bỏ qua bean `@Fallback`. Tên tham số đứng **trước** `@Priority` từ Spring Framework 6.2; ở 6.1 trở về trước, `@Priority` đứng trước tên.

Lab B8 có hai bean `emailNotifier`, `smsNotifier`:

| Điểm tiêm | Kết quả (B8, r4; ba dòng `@Priority`/`@Fallback` ở r9, dòng cuối ở r10) |
|---|---|
| `ByType(Notifier notifier)` | Lỗi khởi động `NoUniqueBeanDefinitionException: expected single matching bean but found 2` |
| `ByName(Notifier smsNotifier)` – build bằng Maven | Nhận `sms` |
| Cùng class, biên dịch bằng `javac` **không** có `-parameters` | Lỗi `NoUniqueBeanDefinitionException`; `isNamePresent()` = `false` |
| Thêm bean `@Primary` | Nhận bean `@Primary` |
| `@Qualifier("smsNotifier")` khi có `@Primary` | `@Qualifier` thắng, nhận `sms` |
| `List<Notifier>` / `Map<String, Notifier>` | List theo `@Order` (`sms` order 1, `email` order 2); key của Map là tên bean |
| `emailNotifier` có `@Priority(1)`, `smsNotifier` có `@Priority(5)`; điểm tiêm `ByName(Notifier smsNotifier)` | **Nhận `sms`**: tên tham số thắng `@Priority`. Biên dịch không có `-parameters` thì nhận `email` (`@Priority` quyết định) |
| Cùng hai bean `@Priority`; điểm tiêm `ByType(Notifier notifier)` (tên không khớp bean nào) | Nhận `email`, giá trị `@Priority` nhỏ hơn |
| `emailNotifier` gắn `@Fallback`, `smsNotifier` bình thường; điểm tiêm `ByType` | Nhận `sms` |
| `smsNotifier` gắn `@Fallback`, `emailNotifier` bình thường; điểm tiêm `ByName(Notifier smsNotifier)` | **Nhận `email`**: với hai ứng viên, bean `@Fallback` thua dù tên khớp tham số (ứng viên duy nhất không `@Fallback` được chọn trước bước so tên) |

Dòng thứ ba là bẫy khi build ngoài Maven/Gradle chuẩn. Tên tham số chỉ tồn tại trong file `.class` khi javac chạy với `-parameters`; `spring-boot-starter-parent` bật cờ này cho bạn. Từ Spring Framework 6.1, Spring bỏ hẳn cách đọc tên tham số từ thông tin debug (`LocalVariableTableParameterNameDiscoverer`). Vì thế project tự cấu hình compiler, hoặc IDE build khác với Maven, sẽ gặp lỗi chỉ ở một máy.

### 5.1 Constructor, setter hay field

| Kiểu tiêm | Ưu điểm | Nhược điểm | Dùng khi |
|---|---|---|---|
| Constructor | Field `final`, không có object thiếu phụ thuộc, test không cần container | Vòng phụ thuộc không giải được (mục 7) | Mặc định |
| Setter | Phụ thuộc tùy chọn, đổi được sau khi tạo | Object có thể dùng khi chưa đủ phụ thuộc | Cấu hình tùy chọn |
| Field `@Autowired` | Ít code | Không `final`, test phải dùng reflection, che giấu class có quá nhiều phụ thuộc | Code test, hoặc không dùng |

Một class chỉ có một constructor thì không cần `@Autowired`: Spring tự dùng constructor đó.

## 6. Scope: singleton, prototype và cái bẫy ở giữa

| Scope | Số instance | Ai hủy |
|---|---|---|
| `singleton` (mặc định) | Một cho mỗi container | Container, lúc đóng |
| `prototype` | Một mỗi lần `getBean` hoặc mỗi điểm tiêm | Không ai, bạn tự lo |
| `request`, `session`, `application` | Một mỗi HTTP request / session / `ServletContext` | Container web |

Cái bẫy nằm ở chữ "mỗi điểm tiêm". Lab B5 tiêm prototype `Cart` vào singleton `Shop`:

| Cách lấy `Cart` trong `Shop` | Kết quả (B5, r4) |
|---|---|
| Tiêm thẳng qua constructor | Luôn cùng một instance: tiêm một lần lúc tạo `Shop`, không bao giờ đổi |
| `ObjectProvider<Cart>.getObject()` | Instance mới mỗi lần gọi |
| Scoped proxy `@Scope(value = "prototype", proxyMode = TARGET_CLASS)` | Proxy CGLIB; `add("x")` rồi `size()` trả về **0** |

Dòng cuối đáng nhớ nhất. Scoped proxy cho prototype tạo instance mới **ở mỗi lời gọi method**: `add` chạy trên instance thứ nhất, `size` chạy trên instance thứ hai (lab đếm đúng 1 instance cho mỗi lời gọi). Proxy này hợp với scope `request` hoặc `session`, nơi "instance hiện tại" được xác định theo request; ghép với prototype thì gần như luôn sai. Muốn "mỗi lần một cái mới" thì dùng `ObjectProvider`.

## 7. Vòng phụ thuộc

A cần B, B cần A. Lab B4 thử các biến thể trên Spring Boot 4.2.1:

| Ca | `allow-circular-references` | Kết quả (B4, r4) |
|---|---|---|
| Hai constructor cần nhau | `false` (mặc định Boot) | Lỗi `BeanCurrentlyInCreationException` |
| Hai constructor cần nhau | `true` | Vẫn lỗi: không có object nào để đưa trước |
| Hai field `@Autowired` cần nhau | `false` | Lỗi `BeanCurrentlyInCreationException` |
| Hai field `@Autowired` cần nhau | `true` | Khởi động được |
| Constructor, tham số đánh dấu `@Lazy` | `false` | Khởi động được; thứ được tiêm là proxy CGLIB |
| Field, A có `@Transactional` | `true` | Khởi động được; B nhận **proxy** của A |
| Field, A có `@Async`, Spring thuần | `true` | Khởi động được, nhưng constructor của A chạy **hai lần**; chỉ 1 trong 2 instance được `@PreDestroy` |

**Vì sao field cycle giải được mà constructor cycle thì không.** Với field injection, Spring tạo A bằng constructor rỗng, rồi đặt một "tham chiếu sớm" (early reference) của A vào bộ đệm trước khi tiêm field. Khi tạo B và B cần A, B nhận tham chiếu sớm đó. Với constructor injection, A chưa thể tồn tại trước khi có B, nên không có gì để đưa trước. `@Lazy` phá vòng bằng cách tiêm một proxy, và proxy chỉ đi lấy B thật ở lời gọi đầu tiên.

**Vì sao A có `@Transactional` vẫn ổn.** Bộ tạo proxy AOP cài `getEarlyBeanReference`: tham chiếu sớm đưa cho B đã là proxy, trùng với proxy tạo sau init.

**Vì sao `@Async` thì lạ.** `@Async` dùng một post-processor khác (`AsyncAnnotationBeanPostProcessor`). Post-processor này không tạo proxy ở bước tham chiếu sớm, nên B nhận A thô, trong khi A cuối cùng lại bị bọc proxy. `doCreateBean` phát hiện ra và ném `BeanCurrentlyInCreationException` "...injected into other beans [B] in its raw version...". Từ Spring Framework 6.2.3, vòng tạo singleton (`preInstantiateSingleton`) bắt **mọi** `BeanCurrentlyInCreationException` và coi đó là "bean đang được thread khác khởi tạo". Lab B4 ghi được đúng dòng log INFO này:

```
Bean 'lab.b4.CycleLab$AA' marked for pre-instantiation (not lazy-init) but currently initialized by other thread - skipping it in mainline thread
```

Sau đó, khi tạo B, Spring tạo A **lại từ đầu**: thứ tự constructor đo được là `AA,AB,AB,AA`. Kết quả cuối có vẻ đúng, vì B thấy proxy và `@Async` chạy trên thread khác. Nhưng constructor có tác dụng phụ đã chạy hai lần, và instance đầu tiên không bao giờ được destroy (đo được: 2 instance `AA`, 1 lần `@PreDestroy`). Lab chỉ ghi được dòng log ở ca Spring thuần, vì các ca Spring Boot tắt log; ca Spring Boot cũng cho thứ tự constructor `AA,AB,AB,AA`.

!!! warning "Dễ nhầm"
    "Bật `spring.main.allow-circular-references=true` là xong." Cờ này chỉ cứu được vòng qua field hoặc setter. Nó không cứu được constructor, và với bean được bọc bởi post-processor không hỗ trợ tham chiếu sớm, nó đổi một lỗi rõ ràng thành một bean bị tạo hai lần. Cách sửa đúng là cắt vòng: tách phần dùng chung ra bean thứ ba, đổi một chiều sang sự kiện, hoặc dùng `ObjectProvider`/`@Lazy` một cách có chủ đích.

## 8. Sự kiện trong container

`ApplicationEventPublisher.publishEvent(...)` gọi các `@EventListener` **ngay trên thread của người phát**, theo thứ tự `@Order`. Listener ném exception thì exception lên tới người phát, và listener sau không chạy. Điều này đã đo ở [Patterns: Enterprise, lab J49](../java/patterns/patterns_enterprise.md). Muốn listener chạy sau khi transaction commit thì dùng `@TransactionalEventListener` (mặc định phase `AFTER_COMMIT`). Muốn chạy bất đồng bộ thì thêm `@Async` cùng một executor có giới hạn (xem [Scheduling & Async](springboot_scheduling.md)).

## 9. `@Conditional` và `@Profile`

`@Conditional(SomeCondition.class)` cho phép một bean definition chỉ được đăng ký khi điều kiện đúng. Điều kiện được xét ở bước 1–2 của mục 2, trước khi bean nào được tạo. `@Profile("prod")` là một `@Conditional` dựng sẵn, xét danh sách profile đang bật. Spring Boot xây cả hệ auto-configuration trên cơ chế này bằng các `@ConditionalOnClass`, `@ConditionalOnMissingBean`, `@ConditionalOnProperty` (xem [Spring Boot Core, mục 2](springboot_core.md#2-auto-configuration-tu-classpath-en-bean)).

## 10. Vì sao thiết kế như vậy

| Lựa chọn của Spring | Được gì | Trả giá gì |
|---|---|---|
| Tách bean definition khỏi bean instance | Sửa được công thức trước khi tạo (điều kiện, override, proxy) | Lỗi cấu hình chỉ lộ lúc khởi động, không lộ lúc biên dịch |
| Mọi annotation xử lý bằng `BeanPostProcessor` | Thêm tính năng mà không sửa container | Thứ tự callback phụ thuộc thứ tự xếp BPP, khó đoán (mục 3) |
| Tạo hết singleton lúc khởi động | Lỗi lộ sớm, request đầu không chậm | Khởi động lâu hơn; lazy-init đổi điều này (xem [Spring Boot Core, mục 7](springboot_core.md#7-khoi-ong-nhanh-hon-lazy-init-va-cac-lua-chon-khac)) |
| Proxy thay vì sửa bytecode | Không cần agent hay bước build đặc biệt | Self-call, method `final`, class `final` không được bọc |
| Chọn ứng viên theo tên khi có nhiều bean, trước cả `@Priority` | Đỡ phải viết `@Qualifier`; tên ở điểm tiêm là ý định rõ nhất | Phụ thuộc `-parameters`; đổi tên tham số là đổi bean được tiêm, kể cả khi bean kia có `@Priority` cao hơn |

## 11. Bảng chẩn đoán

| Triệu chứng | Nghi phạm đầu tiên | Kiểm tra |
|---|---|---|
| `NoUniqueBeanDefinitionException` chỉ trên một máy hoặc CI | Build không có `-parameters` | `javap -v` xem có `MethodParameters`; hoặc `Parameter.isNamePresent()` |
| `@PostConstruct` thấy field `null` | Field được gán sau init (setter gọi tay), hoặc bean tạo bằng `new` | Bean có nằm trong context không |
| Prototype luôn trả cùng dữ liệu | Prototype tiêm thẳng vào singleton | Đổi sang `ObjectProvider` |
| Scoped proxy "quên" dữ liệu vừa thêm | Prototype scoped proxy tạo instance mỗi lời gọi | Đổi sang `ObjectProvider` |
| `BeanCurrentlyInCreationException` lúc khởi động | Vòng phụ thuộc | Đọc chuỗi tên bean trong lỗi, cắt vòng |
| Constructor của một bean chạy hai lần | Vòng phụ thuộc có bean `@Async` (Spring 6.2.3+) | Bật log INFO của `DefaultListableBeanFactory`, tìm "skipping it in mainline thread" |
| Executor dùng chung bị shutdown khi context đóng | `destroyMethod` được tự đoán là `shutdown`/`close` | `@Bean(destroyMethod = "")` |
| `@Qualifier("x")` hết khớp sau khi refactor | Bean chuyển từ scan sang `@Import`, tên thành tên đầy đủ của class | Đặt tên tường minh `@Component("x")` |

## 12. Tự kiểm tra kiểu Feynman

1. Giải thích cho đồng nghiệp mới vì sao trong `@PostConstruct` dùng được field `@Autowired`, còn trong constructor thì không.
2. Một BPP tự viết, không cài `Ordered`, in log trong `postProcessBeforeInitialization`. Log đó in trước hay sau `@PostConstruct` của bean? Vì sao?
3. `Shop` (singleton) nhận `Cart` (prototype) qua constructor. Gọi `shop.cart()` ba lần thì có mấy instance `Cart`? Sửa thế nào để mỗi lần một cái mới?
4. Hai bean `Notifier`; điểm tiêm là `Notifier smsNotifier`. Kể hai điều kiện để Spring chọn được bean `smsNotifier`.
5. Vì sao bật `allow-circular-references=true` cứu được vòng qua field nhưng không cứu được vòng qua constructor?
6. **Dự đoán (chưa chạy trong lab):** đổi `PriorityBpp` trong lab B1 thành chỉ cài `Ordered` với `HIGHEST_PRECEDENCE`, không cài `PriorityOrdered`. Ở `postProcessAfterInitialization`, nó thấy bean thật hay proxy?
7. **Phát biểu sai:** "Spring gọi `@PreDestroy` cho mọi bean khi context đóng." Sửa lại cho đúng.
8. **Đổi một dữ kiện (chưa chạy trong lab):** trong ca vòng phụ thuộc có `@Async`, đổi thứ tự `@Import` để B được tạo trước A, trên Spring thuần. Constructor của A chạy mấy lần?

**Sai câu nào thì đọc lại:** câu 1–2 → mục 3; câu 3 → mục 6; câu 4 → mục 5; câu 5, 8 → mục 7; câu 6 → mục 3 (ý 3); câu 7 → mục 3.1.

??? note "Đáp án"
    1. Trong constructor, object chưa tồn tại thì Spring chưa thể tiêm field; chỉ có những gì truyền qua tham số. Tiêm field xảy ra ở `populateBean`, sau constructor và trước mọi callback init. Lab B1 đo được thứ tự constructor → setter `@Autowired` → `Aware` → `@PostConstruct`. (Đã đo.)
    2. **Trước.** Lab B1 đo được `plainBpp.before` ở vị trí 6, `@PostConstruct` ở vị trí 7. Lý do: `@PostConstruct` được gọi từ `postProcessBeforeInitialization` của `CommonAnnotationBeanPostProcessor`, mà loại post-processor nội bộ này bị đăng ký lại ở cuối chuỗi. (Đã đo; cơ chế đọc từ `PostProcessorRegistrationDelegate`.)
    3. **Một** instance, vì tiêm một lần lúc tạo `Shop`. Dùng `ObjectProvider<Cart>` và gọi `getObject()` mỗi lần cần, sẽ ra instance mới. Không dùng scoped proxy cho prototype: lab B5 cho thấy `add` rồi `size` ra 0. (Đã đo.)
    4. Không có `@Primary`, và class được biên dịch với `-parameters` để tên `smsNotifier` có trong bytecode; trên Spring 6.2 trở lên tên được xét trước cả `@Priority`. Lab B8: build Maven thì nhận `sms`, kể cả khi `emailNotifier` có `@Priority` cao hơn; javac không có `-parameters` thì lỗi `NoUniqueBeanDefinitionException` (hoặc nhận bean `@Priority` cao hơn nếu có). (Đã đo.)
    5. Với field, Spring tạo được A bằng constructor rỗng rồi đưa tham chiếu sớm của A cho B. Với constructor, A không thể tồn tại trước khi có B, nên không có gì để đưa trước. Lab B4: constructor cycle lỗi ở cả `false` lẫn `true`, field cycle chạy khi `true`. (Đã đo.)
    6. Suy luận, chưa đo: BPP loại `Ordered` được xếp chung nhóm với bộ tạo proxy AOP, cũng là `Ordered` và có order `HIGHEST_PRECEDENCE`. Khi hai cái có cùng giá trị order, thứ tự giữa chúng phụ thuộc thứ tự đăng ký, nên không nên dựa vào. Muốn chắc chắn thấy bean thật thì dùng `PriorityOrdered`; muốn chắc chắn thấy proxy thì không cài thứ tự nào. (Suy luận từ cách `registerBeanPostProcessors` xếp nhóm.)
    7. Container gọi `@PreDestroy` cho singleton (và bean scope web khi scope kết thúc), **không** gọi cho prototype. Lab B5: 6 prototype được tạo, 0 lần destroy. Thứ tự hủy singleton là ngược với phụ thuộc: bean phụ thuộc vào `Dep` bị hủy trước `Dep` (lab B1). (Đã đo.)
    8. Suy luận, chưa đo trên Spring thuần: một lần. Khi B được tạo trước, A được tạo đầy đủ (kể cả bọc proxy `@Async`) trong lúc B đang chờ, nên B nhận đúng proxy và không có tham chiếu thô nào bị lộ. Lab B4 đã đo ca này trên Spring Boot (`field_cycle_async_b_first`): thứ tự constructor `AB,AA`, mỗi cái một lần. (Ca Spring Boot đã đo; ca Spring thuần là suy luận.)

**Sau khi đối chiếu:** câu nào bạn trả lời đúng nhưng lý do khác đáp án, hãy đọc lại mục tương ứng. Thứ tự callback của Spring hay được nhớ đúng kết quả nhưng sai cơ chế, và cơ chế sai sẽ đoán sai ở ca tiếp theo.

## 13. Thử trên máy

```bash
python docs/springboot/labs/run_lab.py                                    # xem kế hoạch
python docs/springboot/labs/run_lab.py --run --only B1,B4,B5,B8 \
       --output artifacts/runs/t12-lab-<ngày>-r1 --docker-data D:/        # cần Docker, khoảng 10 phút lần đầu
```

Mở `result.json`, xem `raw_output.B1` để thấy 35 bước theo thứ tự. Bài tập: thêm một bean thứ ba phụ thuộc `Engine` rồi đoán thứ tự hủy trước khi chạy.

!!! note "Boot 2.7 / 3.x khác gì"
    - **Vòng phụ thuộc:** cấm theo mặc định từ Spring Boot 2.6. Spring Framework thuần (không Boot) vẫn cho phép theo mặc định.
    - **Bean bị tạo hai lần:** trên Spring Framework 5.3 (Boot 2.7) và 6.0–6.2.2, vòng phụ thuộc có `@Async` làm ứng dụng **không khởi động** với lỗi "raw version". Hành vi nuốt lỗi rồi tạo lại chỉ có từ 6.2.3. Đã kiểm trên mã nguồn từng tag; không chạy lab trên các bản cũ.
    - **Tên tham số:** Spring 5.3 còn đọc tên tham số từ thông tin debug, nên code biên dịch không có `-parameters` vẫn chọn được bean theo tên. Spring 6.1 bỏ cách này.
    - **Thứ tự chọn ứng viên:** tới Spring 6.1 (Boot 3.3) là `@Primary`, rồi `@Priority`, rồi tên. Từ Spring 6.2 (Boot 3.4): `@Primary`, rồi ứng viên duy nhất không `@Fallback` (annotation mới), rồi tên, rồi `@Priority`. Một bean `@Priority` cao hơn có thể không còn được tiêm sau khi nâng lên Boot 3.4 nếu tên tham số khớp bean khác. Đã kiểm trên mã nguồn `DefaultListableBeanFactory` ở tag 6.1.0 và 7.1.1, và lab B8 (r9) trên 7.1.1.
    - **Annotation vòng đời:** Boot 2.7 dùng `javax.annotation.PostConstruct`; Boot 3+ dùng `jakarta.annotation.PostConstruct`. Spring Framework 6.1–6.2 (Boot 3.2–3.5) vẫn nhận bản `javax` nếu thư viện `javax.annotation-api` có trên classpath; Spring 6.0 và 7.x thì không. Trên Boot 4, một `@PostConstruct` còn import `javax` sẽ **lặng lẽ không chạy**. Đã kiểm trên mã nguồn `CommonAnnotationBeanPostProcessor` ở các tag 6.0.0, 6.1.0, 6.2.10, 7.0.0, 7.1.1.
    - **`@Transactional` trên method `protected` / package-private:** chỉ có tác dụng với proxy CGLIB từ Spring 6.0 (xem [Spring AOP](spring_aop.md)).

## Học tiếp

- [Spring AOP](spring_aop.md): proxy được tạo ở bước 10–11 của mục 3 trông thế nào, và cái gì không được bọc.
- [Spring Boot Core](springboot_core.md): Spring Boot dựng container như thế nào từ classpath và file cấu hình.
- [Patterns: Creational](../java/patterns/creational.md): singleton của Spring khác singleton của GoF ở đâu.
