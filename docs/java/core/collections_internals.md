---
title: "Collections Internals – Advanced Deep Dive"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-25
last_verified: null
version_scope: "JDK 21 (Eclipse Temurin 21.0.13.1+2); hằng số và thuật toán theo mã nguồn tag jdk-21.0.13+9; số đo lab J1, J10; khung \"Java 11 khác gì\""
source_count: 14
---

# Collections Internals – Advanced Deep Dive

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Collections](collections.md) · Học tiếp: [Concurrency](concurrency.md), [Performance tuning](performance_tuning.md).

**Bài này dành cho ai:** người dùng `HashMap`, `ArrayList` hằng ngày, muốn biết bên trong chúng làm gì để chọn đúng cấu trúc, khởi tạo đúng kích thước, và hiểu những hiện tượng lạ như `ConcurrentModificationException` hay map chậm hẳn đi.

**Học xong bạn làm được:**

1. Mô tả `HashMap` từ hash tới bucket tới cây đỏ đen, và tính khi nào nó resize.
2. Giải thích vì sao `ArrayList` gần như luôn thắng `LinkedList`, có số đo.
3. Chọn đúng cấu trúc cho hàng đợi, ưu tiên, tập enum, cache yếu, và collection bất biến.

Hằng số lấy từ mã nguồn tag [`jdk-21.0.13+9`](https://github.com/openjdk/jdk21u/tree/jdk-21.0.13+9); số đo từ lab **J1** (HashMap treeify) và **J10** (tăng trưởng, resize, iterator, list), Temurin 21.0.13.

<span id="internals"></span>

## 1. `HashMap` từ bên trong

### 1.1 Từ khóa tới bucket

`HashMap` giữ một mảng `table` có độ dài là **lũy thừa của 2**. Đặt `put(k, v)`:

1. Tính `h = k.hashCode()`, rồi **trộn** nửa cao vào nửa thấp: `h ^ (h >>> 16)` ([HashMap.java](https://github.com/openjdk/jdk21u/blob/jdk-21.0.13+9/src/java.base/share/classes/java/util/HashMap.java), method `hash`).
2. Vị trí bucket = `h & (table.length - 1)`, tức lấy các bit thấp. Vì độ dài là lũy thừa của 2, phép AND này thay cho phép chia lấy dư.
3. Bucket trống thì đặt node vào; có rồi thì so `equals` với từng node trong bucket.

Bước trộn tồn tại vì bước 2 chỉ dùng **bit thấp**: hai `hashCode` khác nhau chỉ ở bit cao sẽ rơi vào cùng bucket nếu không trộn.

### 1.2 Khi nào resize

Hằng số: dung lượng mặc định **16**, hệ số tải **0,75** ([HashMap.java](https://github.com/openjdk/jdk21u/blob/jdk-21.0.13+9/src/java.base/share/classes/java/util/HashMap.java)). Khi số phần tử vượt `dung lượng × 0,75`, bảng **gấp đôi** và mọi node được chia lại.

**Lab J10,** thêm 200 khóa `Integer` vào `new HashMap<>()`:

```text
size1->table16, size13->table32, size25->table64, size49->table128, size97->table256, size193->table512
```

Phần tử thứ 13 vượt ngưỡng 16 × 0,75 = 12 nên bảng lên 32, và cứ thế. Bảng được tạo **lười**: `new HashMap<>()` chưa cấp mảng, lần `put` đầu tiên mới tạo bảng 16.

**Khởi tạo đúng kích thước** để tránh resize: cần chứa n phần tử thì dung lượng phải lớn hơn n / 0,75. Với 200 phần tử, bảng 256 chỉ chứa được 192 trước khi resize, nên cần 512; lab J10 tạo `new HashMap<>(267)` và nhận đúng bảng 512, không resize lần nào. Từ JDK 19 có `HashMap.newHashMap(n)` làm sẵn phép tính này ([HashMap javadoc](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/HashMap.html)).

**Dễ nhầm:** `new HashMap<>(200)` **không** chứa được 200 phần tử mà không resize: 200 được làm tròn lên 256, và 256 × 0,75 = 192.

### 1.3 Bucket thành cây

Khi nhiều khóa rơi vào một bucket (hash xấu, hoặc bị tấn công bằng khóa cố tình trùng hash), bucket từ danh sách liên kết thành **cây đỏ đen**, đưa tìm kiếm từ O(n) về O(log n). Hằng số: `TREEIFY_THRESHOLD = 8`, `UNTREEIFY_THRESHOLD = 6`, `MIN_TREEIFY_CAPACITY = 64`.

**Lab J1,** mọi khóa có cùng `hashCode`:

| Số khóa trong bucket | Bảng (map mặc định) | Kiểu node |
|---|---|---|
| 1–8 | 16 | `Node` (danh sách) |
| 9 | **32** (resize thay vì thành cây) | `Node` |
| 10 | **64** (resize lần nữa) | `Node` |
| 11 | 64 | **`TreeNode`** |

Map khởi tạo sẵn 64 ô thì thành cây ngay ở khóa thứ 9. Quy tắc: bucket thành cây khi **vượt 8 node và bảng có ít nhất 64 ô**; bảng nhỏ hơn thì resize trước, vì trùng bucket ở bảng nhỏ thường là do bảng nhỏ, không phải do hash xấu.

Cây chỉ sắp được hiệu quả khi khóa `Comparable`. **Lab J1,** 20.000 khóa cùng hash, tra 20.000 lần: khóa `Comparable` mất khoảng **1,3 ms**; khóa không `Comparable` (cây phải dò cả hai nhánh) mất khoảng **1.100 ms**, chậm gần 900 lần.

**Dễ nhầm:** `hashCode()` trả về hằng số vẫn "đúng" theo hợp đồng (bằng nhau khi `equals`), nhưng biến map thành một bucket duy nhất. Sửa `equals` mà quên `hashCode` thì tệ hơn: map **không tìm thấy** khóa vừa `put` ([Object methods](object_methods.md)).

### 1.4 Thứ tự duyệt

`HashMap` không giữ thứ tự chèn, và thứ tự có thể đổi sau một lần resize. Cần thứ tự chèn thì dùng `LinkedHashMap`; cần sắp theo khóa thì `TreeMap`.

## 2. `ArrayList` và `LinkedList`

### 2.1 `ArrayList` tăng 1,5 lần

`ArrayList` là một mảng `elementData` cộng một biến `size`. Khi đầy, mảng mới lớn hơn **một nửa** (`oldCapacity >> 1`, [ArrayList.java](https://github.com/openjdk/jdk21u/blob/jdk-21.0.13+9/src/java.base/share/classes/java/util/ArrayList.java)). **Lab J10,** thêm 200 phần tử vào `new ArrayList<>()`, dung lượng lần lượt:

```text
0, 10, 15, 22, 33, 49, 73, 109, 163, 244
```

Danh sách mới tạo có dung lượng 0; lần `add` đầu cấp 10 (`DEFAULT_CAPACITY`). Mỗi lần tăng là một lần chép cả mảng, nhưng vì tăng theo cấp số nhân, chi phí trung bình mỗi `add` vẫn là hằng số. Biết trước kích thước thì `new ArrayList<>(n)` bỏ được mọi lần chép.

### 2.2 Vì sao `LinkedList` hầu như không bao giờ đáng dùng

**Lab J10,** 100.000 phần tử, lấy phần tử giữa 2.000 lần:

| | `ArrayList` | `LinkedList` |
|---|---|---|
| `get(n/2)` × 2.000 | 6–166 µs | **94.000–104.000 µs** |
| Duyệt cả danh sách | 415–983 µs | 510–5.030 µs |

`get(i)` của `LinkedList` phải đi từng node từ đầu hoặc cuối gần nhất: O(n). Ngay cả duyệt tuần tự (O(n) cho cả hai) `LinkedList` cũng không nhanh hơn, vì node rải rác trên heap trong khi mảng nằm liền nhau và hợp với cache của CPU. Mỗi node `LinkedList` còn tốn thêm một object với hai con trỏ.

`LinkedList` chỉ có lợi khi chèn, xóa **tại một iterator đang đứng** ở giữa danh sách rất dài; trường hợp hàng đợi hai đầu thì `ArrayDeque` tốt hơn (§4).

<span id="how-collections-utility-class-deep-dive"></span>

## 3. Iterator fail-fast: bảo vệ "tốt nhất có thể"

Iterator của `ArrayList`, `HashMap` đếm số lần collection bị sửa cấu trúc (`modCount`). Phát hiện bị sửa trong lúc duyệt mà không qua iterator thì ném `ConcurrentModificationException`.

**Lab J10:**

```java
for (Integer x : list) if (x == 2) list.remove(x);   // [1,2,3,4] → ConcurrentModificationException
for (Integer x : list) if (x == 3) list.remove(x);   // [1,2,3,4] → không lỗi, kết quả [1,2,4]
```

Trường hợp thứ hai **không ném lỗi** và **bỏ qua phần tử 4**: xóa phần tử áp chót làm `size` giảm đúng bằng vị trí con trỏ, vòng lặp tưởng đã hết danh sách. Javadoc nói rõ fail-fast chỉ là "best-effort" và không được dựa vào nó để đúng ([`ConcurrentModificationException`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/ConcurrentModificationException.html)).

Cách đúng: `list.removeIf(x -> x == 3)`, hoặc dùng `Iterator.remove()`. `ConcurrentModificationException` cũng **không** phải cơ chế phát hiện lỗi đa luồng: hai thread sửa một `ArrayList` có thể làm hỏng dữ liệu mà không ném gì; dùng collection của `java.util.concurrent` ([Concurrency §6](concurrency.md#6-collection-cho-nhieu-thread)).

<span id="how-arraydeque-internals-circular-buffer"></span>
<span id="circular-buffer"></span>
<span id="how-deque-vs-queue-interface-methods"></span>

## 4. `ArrayDeque`: hàng đợi hai đầu bằng mảng vòng

`ArrayDeque` giữ một mảng và hai chỉ số đầu, đuôi chạy vòng quanh mảng (mảng vòng). Thêm, bớt ở cả hai đầu đều O(1) và không tạo object node. Đây là lựa chọn mặc định cho stack (thay `Stack`, vốn đồng bộ hóa không cần thiết) và hàng đợi đơn luồng ([`ArrayDeque`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/ArrayDeque.html)). Không chứa được `null`.

| Thao tác | Ném exception khi thất bại | Trả giá trị đặc biệt |
|---|---|---|
| Thêm | `add`, `addFirst` | `offer`, `offerFirst` (trả `false`) |
| Lấy và bỏ | `remove`, `removeFirst` | `poll`, `pollFirst` (trả `null`) |
| Xem | `element`, `getFirst` | `peek`, `peekFirst` (trả `null`) |

<span id="how-priorityqueue-internals-binary-heap"></span>
<span id="java-priorityqueue"></span>
<span id="binary-heap-array"></span>
<span id="offer-sift-up-swim"></span>
<span id="poll-sift-down-sink"></span>

## 5. `PriorityQueue`: binary heap trong mảng

`PriorityQueue` là một **binary heap** lưu trong mảng: phần tử ở vị trí i có con ở 2i+1 và 2i+2; cha luôn nhỏ hơn hoặc bằng con, nên phần tử nhỏ nhất ở vị trí 0 ([`PriorityQueue`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/PriorityQueue.html)).

| Thao tác | Cách làm | Chi phí |
|---|---|---|
| `offer` | Đặt cuối mảng, đổi chỗ với cha khi nhỏ hơn (sift up) | O(log n) |
| `poll` | Lấy gốc, đưa phần tử cuối lên gốc, đổi chỗ với con nhỏ hơn (sift down) | O(log n) |
| `peek` | Đọc vị trí 0 | O(1) |
| `remove(Object)`, `contains` | Dò tuyến tính | O(n) |

**Dễ nhầm:** duyệt `PriorityQueue` bằng for-each **không** theo thứ tự ưu tiên, chỉ theo thứ tự trong mảng. Muốn theo thứ tự thì `poll` lần lượt.

<span id="1-dijkstras-shortest-path-voi-priorityqueue"></span>

Ứng dụng kinh điển: thuật toán Dijkstra, lấy top-k (giữ heap kích thước k), hàng đợi việc theo hạn chót.

<span id="how-enumset-bit-vector"></span>
<span id="how-enummap-array-based"></span>
<span id="2-enummap-cho-state-machine"></span>

## 6. `EnumSet` và `EnumMap`

`EnumSet` lưu tập hợp enum dưới dạng **bit vector**: enum tối đa 64 hằng số dùng một `long`, mỗi bit một hằng số; `contains`, `add` là một phép toán bit ([`EnumSet`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/EnumSet.html)). `EnumMap` là một mảng đánh chỉ số theo `ordinal()` ([`EnumMap`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/EnumMap.html)). Cả hai nhanh và gọn hơn `HashSet`/`HashMap` với khóa enum, và duyệt theo thứ tự khai báo. Hợp cho máy trạng thái: `EnumMap<Status, Set<Status>>` mô tả các chuyển trạng thái hợp lệ.

<span id="how-weakhashmap"></span>
<span id="3-weakhashmap-cho-metadata-cache"></span>
<span id="how-identityhashmap"></span>

## 7. `WeakHashMap` và `IdentityHashMap`

| Map | So khóa bằng | Khóa bị dọn khi | Dùng cho |
|---|---|---|---|
| `WeakHashMap` | `equals` | Không còn tham chiếu mạnh nào tới khóa ([GC §5](../jvm/gc.md#5-bon-loai-tham-chieu)) | Gắn metadata vào object mà không giữ object sống |
| `IdentityHashMap` | `==` | — | Thuật toán duyệt đồ thị object (serialization, deep copy) |

`WeakHashMap` **không** phải cache theo giá trị: khóa là `String` literal hay `Integer` nhỏ (luôn có tham chiếu mạnh từ pool/cache) thì không bao giờ bị dọn; và giá trị tham chiếu ngược lại khóa thì khóa không bao giờ chết ([`WeakHashMap`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/WeakHashMap.html)). Cần cache thật thì dùng thư viện cache có giới hạn.

<span id="how-java-9-immutable-collections"></span>
<span id="4-immutable-collections-cho-configuration"></span>

## 8. Collection bất biến (`List.of`, `Map.of`)

Từ JDK 9, `List.of`, `Set.of`, `Map.of` và từ JDK 10 `List.copyOf` tạo collection **không sửa được** ([`List`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/List.html), mục "Unmodifiable Lists"):

- Gọi `add`, `remove`, `set` ném `UnsupportedOperationException`.
- **Không chấp nhận `null`** (cả phần tử lẫn khi tra `contains(null)` ở một số cài đặt): dữ liệu từ nguồn ngoài có `null` sẽ lỗi ngay lúc tạo.
- Thứ tự duyệt của `Set.of`, `Map.of` là không xác định và có thể khác giữa các lần chạy JVM: đừng viết test phụ thuộc vào nó.

`Collections.unmodifiableList(list)` thì khác: chỉ là **khung nhìn** chỉ đọc, list gốc đổi thì khung nhìn đổi theo.

<span id="how-spliterator-parallel-stream-engine"></span>

## 9. Spliterator: thứ quyết định `parallelStream` có chia được không

`parallelStream` chia dữ liệu bằng `Spliterator` của nguồn ([`Spliterator`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/Spliterator.html)). `ArrayList` và mảng biết chính xác kích thước, chia đôi bằng chỉ số: chia tốt. `LinkedList` phải đi từng node để chia: chia kém. Đây là một lý do nữa để không đặt `LinkedList` làm nguồn của `parallelStream` ([Concurrency nâng cao §4.1](concurrency_advanced.md#41-parallelstream-chay-tren-common-pool)).

<span id="components-collection-selection-guide-expanded"></span>
<span id="trade-offs"></span>

## 10. Chọn cấu trúc nào

| Cần | Chọn | Tránh |
|---|---|---|
| Danh sách theo chỉ số | `ArrayList` | `LinkedList` |
| Stack, hàng đợi một thread | `ArrayDeque` | `Stack`, `LinkedList` |
| Hàng đợi ưu tiên | `PriorityQueue` | Sắp lại list sau mỗi lần thêm |
| Map tra theo khóa | `HashMap` (khởi tạo đúng cỡ khi biết trước) | `Hashtable` |
| Giữ thứ tự chèn | `LinkedHashMap` | Phụ thuộc thứ tự của `HashMap` |
| Khóa là enum | `EnumMap`, `EnumSet` | `HashMap<Enum, …>` |
| Dữ liệu cấu hình, hằng số | `List.of`, `Map.of` | Collection sửa được truyền ra ngoài |
| Nhiều thread | `ConcurrentHashMap`, hàng đợi blocking ([Concurrency §6](concurrency.md#6-collection-cho-nhieu-thread)) | Collection thường kèm khóa tự làm |

<span id="real-world-usage-production"></span>

## 11. Vì sao thiết kế như vậy

| Quyết định | Lý do được công bố | Suy luận của tác giả |
|---|---|---|
| Bảng `HashMap` là lũy thừa của 2, trộn hash | Chú thích trong HashMap.java: lấy chỉ số bằng AND, trộn bit cao để bù | Nhanh hơn chia lấy dư; đổi lại phụ thuộc vào chất lượng bit thấp |
| Treeify chỉ khi bảng ≥ 64 | Chú thích của `MIN_TREEIFY_CAPACITY` | Bảng nhỏ thì resize rẻ hơn và đúng hướng hơn dựng cây |
| `ArrayList` tăng 1,5 lần | Mã nguồn `grow` | Cân bằng giữa số lần chép và bộ nhớ thừa |
| Fail-fast chỉ "best-effort" | Javadoc `ConcurrentModificationException` | Kiểm tra chắc chắn sẽ tốn chi phí cho mọi thao tác |

!!! note "Java 11 khác gì"
    Hằng số và thuật toán của `HashMap`, `ArrayList` giống nhau trên 11 và 21. Java 21 thêm `HashMap.newHashMap(n)` (JDK 19) và *sequenced collections* ([JEP 431](https://openjdk.org/jeps/431)): `getFirst()`, `getLast()`, `reversed()` có chung trên `List`, `Deque`, `LinkedHashMap`, `LinkedHashSet`. Code Java 11 dùng `list.get(list.size() - 1)` để lấy phần tử cuối.

## 12. Tự giải thích theo Feynman

1. `new HashMap<>(1000)` nhận đúng 1.000 phần tử. Có resize không? Dung lượng bảng cuối là bao nhiêu?
2. Lab J1: vì sao khóa thứ 9 và thứ 10 cùng bucket làm bảng resize thay vì thành cây?
3. Vì sao `LinkedList` duyệt tuần tự cũng không nhanh hơn `ArrayList`, dù cả hai đều O(n)?
4. Vòng for-each xóa phần tử áp chót không ném `ConcurrentModificationException`. Vì sao đó vẫn là lỗi?
5. Dịch vụ nhận JSON có trường `tags` có thể là `null` trong mảng, rồi gọi `List.copyOf(tags)`. Chuyện gì xảy ra?

**Sai câu nào thì đọc lại:** câu 1 → §1.2 · câu 2 → §1.3 · câu 3 → §2.2 · câu 4 → §3 · câu 5 → §8.

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (số CPU, phiên bản JDK, cấu hình) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

??? note "Đáp án 1"

    1.000 được làm tròn lên 1.024; ngưỡng là 1.024 × 0,75 = 768. Phần tử thứ 769 làm bảng lên **2.048**: có một lần resize. Muốn không resize thì yêu cầu dung lượng lớn hơn 1.000 / 0,75 ≈ 1.334 (làm tròn thành 2.048 ngay từ đầu), hoặc dùng `HashMap.newHashMap(1000)`.

??? note "Đáp án 2"

    Bucket thành cây chỉ khi **vượt 8 node và bảng có ít nhất 64 ô**. Bảng lúc đó mới 16 rồi 32, nên `HashMap` resize thay vì dựng cây, vì ở bảng nhỏ, trùng bucket thường do bảng nhỏ. Tới khi bảng đạt 64, khóa thứ 11 làm bucket thành cây.

??? note "Đáp án 3"

    Phần tử `ArrayList` nằm liền nhau trong một mảng, CPU đọc trước được và tận dụng cache. Node `LinkedList` là các object rải rác trên heap, mỗi bước là một lần nhảy con trỏ, thường trượt cache. Cùng O(n) nhưng hằng số khác nhau nhiều (lab J10).

??? note "Đáp án 4"

    Phần tử cuối **bị bỏ qua** mà không có lỗi nào: xóa áp chót làm `size` giảm đúng bằng vị trí của con trỏ, iterator tưởng đã hết (lab J10: `[1,2,3,4]` thành `[1,2,4]`, phần tử 4 không được duyệt). Fail-fast chỉ là best-effort. Dùng `removeIf` hoặc `Iterator.remove()`.

??? note "Đáp án 5"

    `List.copyOf` ném `NullPointerException` vì collection bất biến không chấp nhận `null`. Lọc `null` trước, hoặc quyết định rõ ràng `null` trong dữ liệu đầu vào nghĩa là gì.

## 13. Thử trên máy của bạn

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<thư-mục-mới> --only J1,J10
```

## 14. Học tiếp

- [Concurrency](concurrency.md): collection cho nhiều thread.
- [Performance tuning](performance_tuning.md): đo cấp phát và chi phí của cấu trúc dữ liệu bằng JFR.

<span id="ghi-chu-chu-e-lien-quan"></span>
