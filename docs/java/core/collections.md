---
title: "Collections Framework (Deep Dive)"
topic: java
level: intermediate
review_status: in_review
content_updated: 2026-12-25
last_verified: null
version_scope: "javadoc List, Map, Set, Arrays, Collections, TreeSet, SequencedCollection SE 21; JEP 269, JEP 431; HotSpot JDK 21 (Temurin 21.0.13.1+2); số đo lab J22 (run r10), J9, J10; khung \"Java 11 khác gì\""
source_count: 7
---

# Collections Framework (Deep Dive)

> Thuật ngữ: [Glossary](../glossary.md) · Đọc trước: [Object methods](object_methods.md), [Generics](generics.md) · Học tiếp: [Collections internals](collections_internals.md), [Stream API](streams.md).

**Bài này dành cho ai:** người dùng `List`, `Map`, `Set` hằng ngày và đã từng gặp `UnsupportedOperationException`, `ConcurrentModificationException` hay `NullPointerException` từ một collection mà không hiểu vì sao. Bài này nói về **hợp đồng** của API; cấu trúc bên trong (bucket, resize, cây) nằm ở [Collections internals](collections_internals.md).

**Học xong bạn làm được:**

1. Chọn đúng interface và đúng lớp cài đặt cho một nhu cầu.
2. Phân biệt collection sửa được, không sửa được, và **view** của một collection khác.
3. Tránh các lỗi lúc chạy của `Arrays.asList`, `List.of`, `subList`, `TreeSet` và `Map.of`.

Đặc tả: javadoc [`List`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/List.html), [`Map`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/Map.html), [`Collections`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/Collections.html). Số đo lấy từ lab **J22** (`docs/java/labs/java/CollectionApiLab.java`), lần chạy `t11-lab-2026-12-25-r10`; phần đa luồng và iterator dẫn lab **J9**, **J10** đã đo ở làn sóng A.

<span id="what-collections-framework-la-gi"></span>
<span id="how-tong-quan-hierarchy"></span>

## 1. Bản đồ: interface trước, lớp cài đặt sau

Collections Framework tách **cái bạn cần** (interface) khỏi **cách làm** (lớp cài đặt):

| Interface | Ý nghĩa | Lớp cài đặt hay dùng |
|---|---|---|
| `List` | Dãy có thứ tự, truy cập theo vị trí, cho phép trùng | `ArrayList` |
| `Set` | Không trùng | `HashSet`, `LinkedHashSet` (giữ thứ tự thêm), `TreeSet` (sắp xếp) |
| `Queue`, `Deque` | Lấy ra ở đầu (và đuôi) | `ArrayDeque`, `PriorityQueue` |
| `Map` | Khóa → giá trị (không phải một `Collection`) | `HashMap`, `LinkedHashMap`, `TreeMap` |

Java 21 thêm **sequenced collections** ([JEP 431](https://openjdk.org/jeps/431)): `SequencedCollection` và `SequencedMap` cho mọi collection có thứ tự xác định (`List`, `Deque`, `LinkedHashSet`, `TreeSet`, `LinkedHashMap`...). Chúng có chung `getFirst()`, `getLast()`, `addFirst`, `removeLast` và `reversed()`. Trước đó, lấy phần tử cuối của một `LinkedHashSet` phải duyệt hết.

!!! warning "Dễ nhầm"
    "`TreeSet` là sequenced, nên `addFirst` đưa phần tử lên đầu." Không: trên `TreeSet` (và mọi `SortedSet`), `addFirst` và `addLast` ném `UnsupportedOperationException`, vì vị trí do comparator quyết định ([JEP 431](https://openjdk.org/jeps/431)). Đọc đầu cuối (`getFirst`, `getLast`, `reversed`) thì được.

Quy tắc khai báo: **biến và tham số dùng interface** (`List<Order> orders = new ArrayList<>()`), để đổi lớp cài đặt không phải sửa code gọi.

<span id="how-arraylist-internals"></span>
<span id="cau-truc-ben-trong"></span>
<span id="growth-strategy"></span>
<span id="performance"></span>
<span id="how-linkedlist-internals"></span>
<span id="cau-truc-doubly-linked-list"></span>
<span id="performance_1"></span>

## 2. `List`: `ArrayList` gần như luôn đúng

`ArrayList` là một mảng tự tăng 1,5 lần khi đầy. Truy cập theo vị trí tức thì, thêm vào cuối rẻ (tính trung bình). `LinkedList` chỉ thắng ở thêm/xóa giữa danh sách **khi đã đứng sẵn ở đó bằng iterator**; trong mọi trường hợp khác nó chậm hơn: lab J10 đo `get(i)` của `LinkedList` chậm khoảng 1.000 lần. Chi tiết và số đo: [Collections internals §2](collections_internals.md#2-arraylist-va-linkedlist). Cần hàng đợi hai đầu thì dùng `ArrayDeque`, không dùng `LinkedList`.

Ba cách tạo list trông giống nhau nhưng hợp đồng khác hẳn. Lab J22 đo `set` và `add`/`remove` của `Arrays.asList`, cùng hai dòng về `null` của `List.of`; các ô còn lại lấy theo javadoc:

| Thao tác | `new ArrayList<>(...)` | `Arrays.asList(arr)` | `List.of(...)` |
|---|---|---|---|
| `set(0, x)` | được | được, **và mảng gốc đổi theo** | `UnsupportedOperationException` |
| `add`, `remove` | được | `UnsupportedOperationException` | `UnsupportedOperationException` |
| Chứa `null` | được | được | `NullPointerException` khi tạo |
| `contains(null)` | `false` | `false` | **`NullPointerException`** |

`Arrays.asList` là một **lớp bọc kích thước cố định** quanh chính mảng truyền vào ([javadoc `Arrays.asList`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/Arrays.html)): không thêm bớt được, và ghi vào list là ghi vào mảng. `List.of` ([JEP 269](https://openjdk.org/jeps/269), Java 9) tạo list **không sửa được** và cấm `null`. Javadoc mục "Unmodifiable Lists" ghi rõ điều đó; lab J22 cho thấy thêm rằng ngay cả việc **hỏi** `contains(null)` cũng ném `NullPointerException`.

!!! warning "Dễ nhầm: `remove(1)` trên `List<Integer>`"
    `List` có hai method `remove`: `remove(int index)` và `remove(Object o)`. Với `List<Integer>`, `list.remove(1)` chọn bản `int`, tức **xóa phần tử ở vị trí 1**. Lab J22: `[10, 20, 30].remove(1)` cho `[10, 30]`; `remove(Integer.valueOf(1))` tìm giá trị 1, không thấy, list giữ nguyên `[10, 20, 30]`.

## 3. View hay bản sao

Nhiều method trả về một **view**: một object không có dữ liệu riêng, mọi thao tác đi thẳng xuống collection gốc. View rẻ (không chép), nhưng nó **thấy** mọi thay đổi của bản gốc. Lab J22 tạo list `[a, b]`, lấy một view và một bản sao, rồi thêm `c` vào list gốc:

| | Kích thước sau khi gốc thêm `c` (lab J22) | Sửa được qua nó? |
|---|---|---|
| `Collections.unmodifiableList(gốc)` | 3 | không (`UnsupportedOperationException`) |
| `List.copyOf(gốc)` | 2 | không |

"Unmodifiable" ở đây chỉ có nghĩa **bạn không sửa được qua view đó**; người giữ list gốc vẫn sửa được, và bạn thấy thay đổi. Muốn trả một list mà người gọi không sửa được **và** bạn cũng không đổi sau lưng họ, trả `List.copyOf(...)`.

**`subList` là view.** Lab J22: sửa phần tử qua `subList` thì list gốc đổi theo; `subList(1, 3).clear()` xóa đúng đoạn đó khỏi list gốc (cách xóa một khoảng gọn nhất). Nhưng nếu list gốc bị thêm/bớt bằng đường khác, javadoc `List.subList` nói ngữ nghĩa của view trở nên **không xác định**. `ArrayList` tự phát hiện và ném `ConcurrentModificationException` ở lần dùng view tiếp theo (lab J22). Đừng giữ `subList` lâu hơn một vài dòng code.

Các view khác: `map.keySet()`, `map.values()`, `map.entrySet()` (xóa qua chúng là xóa khỏi map), `reversed()` của Java 21 (lab J22: thêm `d` vào `LinkedHashSet` gốc, `reversed().getFirst()` thấy `d` ngay).

<span id="how-hashmap-internals-java-8"></span>
<span id="cau-truc-array-of-buckets"></span>
<span id="qua-trinh-putkey-value"></span>
<span id="vi-du-truc-quan"></span>
<span id="tai-sao-loadfactor-075"></span>
<span id="equals-va-hashcode-contract"></span>

## 4. `HashMap` và `HashSet`: nhanh, không có thứ tự

`HashMap` là một mảng các **bucket**. Hash của khóa chọn bucket, `equals` tìm đúng khóa trong bucket. Vì vậy khóa phải có `equals`/`hashCode` đúng hợp đồng và không đổi khi đang làm khóa ([Object methods §3](object_methods.md#3-hashcode-ba-quy-tac-va-quy-tac-quan-trong-nhat)). Map resize khi số phần tử vượt 0,75 × số bucket, và bucket quá dài thì thành cây: [Collections internals §1](collections_internals.md#1-hashmap-tu-ben-trong). `HashSet` chính là một `HashMap` chỉ dùng phần khóa.

### 4.1 `null`: mỗi loại map một luật

Lab J22:

| Thao tác | Kết quả |
|---|---|
| `HashMap.put(null, 1)` | được |
| `TreeMap.put(null, 1)` | `NullPointerException` (không so sánh được `null`) |
| `ConcurrentHashMap.put("k", null)` | `NullPointerException` |
| `Map.of("k", null)` | `NullPointerException` |

Với `HashMap`, `get(k)` trả `null` trong **hai** trường hợp khác nhau: khóa không có, hoặc khóa có với giá trị `null`. Lab J22: `get` của khóa có giá trị `null` và `get` của khóa không tồn tại đều ra `null`; `getOrDefault("k", -1)` vẫn trả `null` vì khóa có tồn tại. Phân biệt bằng `containsKey`, hoặc tốt hơn là đừng đặt giá trị `null` vào map. `ConcurrentHashMap` cấm `null` chính vì lý do này: giữa hai lời gọi `get` và `containsKey`, thread khác có thể đã đổi map.

### 4.2 Thứ tự duyệt không được cam kết, và `Map.of` chứng minh điều đó

Javadoc của `Map.of` ghi: "thứ tự duyệt không xác định và có thể thay đổi". Đây không phải câu cảnh báo cho có. Cài đặt trong JDK 21 (`ImmutableCollections`, tag jdk-21.0.13+9) đặt phần tử vào bảng theo hash như bình thường, nhưng một **salt ngẫu nhiên chọn lúc JVM khởi động** quyết định iterator bắt đầu từ ô nào và đi theo chiều nào. Vị trí của phần tử trong bảng không đổi; chỉ điểm bắt đầu và chiều duyệt đổi. Năm thứ tự dưới đây vì vậy đều là một vòng `abcdefgh`, chỉ xoay hoặc đảo chiều. Lab J22 chạy cùng chương trình in khóa của `Map.of("a", 1, …, "h", 8)` trong 5 JVM liên tiếp:

| Lần chạy | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| Thứ tự khóa | `hgfedcba` | `fghabcde` | `dcbahgfe` | `abcdefgh` | `hgfedcba` |

Test so sánh JSON xuất ra theo thứ tự, hay code lấy "phần tử đầu tiên" của `Map.of`/`Set.of`, sẽ pass ở máy này và fail ở lần chạy sau. `HashMap` cũng không cam kết thứ tự. Với khóa có hash cố định như `String`, thứ tự của nó thường lặp lại giữa các lần chạy, nhưng đổi khi số phần tử hay dung lượng đổi, và đổi giữa các lần chạy khi khóa dùng `hashCode` mặc định (theo địa chỉ). Cần thứ tự thì nói rõ: `LinkedHashMap` (thứ tự thêm) hoặc `TreeMap` (thứ tự khóa).

<span id="how-treemap-internals"></span>
<span id="cau-truc-red-black-tree-self-balancing-bst"></span>
<span id="how-comparable-vs-comparator"></span>
<span id="comparable-natural-ordering-implemented-boi-chinh-class"></span>
<span id="comparator-custom-ordering-tach-roi-khoi-class"></span>

## 5. `TreeSet` và `TreeMap`: duy nhất theo comparator

`TreeMap` là một cây đỏ-đen: khóa luôn sắp xếp, mọi thao tác O(log n), và có các method "điều hướng" mà `HashMap` không có: `floorKey`, `ceilingKey`, `headMap`, `subMap`, `firstEntry`. Dùng nó cho dữ liệu theo khoảng (bảng giá theo bậc, lịch theo thời gian). Thứ tự lấy từ `compareTo` của khóa (thứ tự tự nhiên) hoặc từ `Comparator` truyền vào constructor.

Điều ít người để ý: **`TreeSet` và `TreeMap` không dùng `equals`**. Hai phần tử là "một" khi `compare` trả 0. Lab J22 tạo `TreeSet` với comparator so độ dài chuỗi:

```java
Set<String> byLength = new TreeSet<>(Comparator.comparingInt(String::length));
byLength.addAll(List.of("ab", "cd", "efg"));
byLength.size()          // 2: "cd" cùng độ dài với "ab" nên bị coi là trùng
byLength.contains("zz")  // true: "zz" chưa từng được thêm vào
```

Javadoc `TreeSet` gọi điều kiện cần là comparator "nhất quán với `equals`". Comparator chỉ so một phần dữ liệu (chỉ ngày, chỉ tên, chỉ độ dài) sẽ âm thầm làm mất phần tử. Sửa bằng cách thêm tiêu chí phụ cho tới khi hai phần tử khác nhau không bao giờ cho 0: `comparing(Order::date).thenComparing(Order::id)`. Cùng hiện tượng với `BigDecimal`: [Object methods §4.2](object_methods.md#42-nhat-quan-voi-equals).

<span id="how-concurrenthashmap-java-8"></span>
<span id="tai-sao-khong-dung-hashmap-trong-multi-thread"></span>
<span id="concurrenthashmap-cas-synchronized-per-bucket-java-8"></span>
<span id="so-sanh-thread-safe-maps"></span>

## 6. Nhiều thread: collection thường không an toàn

`ArrayList`, `HashMap`, `HashSet` không được thiết kế cho nhiều thread cùng ghi. Hậu quả không phải lúc nào cũng là exception: ở lab J17, `parallel().forEach(list::add)` vào một `ArrayList` mất 57–66% phần tử mà không báo lỗi ([Stream API §7](streams.md#7-parallel-stream-khi-nao-nhanh-khi-nao-sai)).

Chọn collection cho nhiều thread theo bảng ở [Concurrency §6](concurrency.md#6-collection-cho-nhieu-thread): `ConcurrentHashMap` cho map dùng chung, `CopyOnWriteArrayList` cho list đọc nhiều ghi hiếm, `BlockingQueue` có giới hạn giữa producer và consumer. Một collection an toàn đa luồng vẫn không làm **chuỗi thao tác** của bạn an toàn: lab J9 cho thấy `if (map.get(k) == null) map.put(k, ...)` trên `ConcurrentHashMap` tạo giá trị 3.168–3.861 lần cho 2.000 khóa, còn `computeIfAbsent` đúng 2.000 lần.

<span id="how-fail-fast-vs-concurrent-iterators"></span>
<span id="fail-fast-arraylist-hashmap"></span>
<span id="weakly-consistent-snapshot-iterator-concurrenthashmap-copyonwritearraylist"></span>

**Iterator.** Iterator của `ArrayList` và `HashMap` là **fail-fast**: thấy collection bị sửa bằng đường khác thì ném `ConcurrentModificationException`. Đó chỉ là bảo vệ "tốt nhất có thể", không bảo đảm: lab J10 xóa phần tử áp chót trong vòng for-each và vòng lặp **kết thúc êm, bỏ sót phần tử cuối** ([Collections internals §3](collections_internals.md#3-iterator-fail-fast-bao-ve-tot-nhat-co-the)). Xóa trong lúc duyệt thì dùng `removeIf` hoặc `iterator.remove()`. Iterator của `ConcurrentHashMap` là *weakly consistent* (không ném lỗi, có thể thấy hoặc không thấy thay đổi đang xảy ra); của `CopyOnWriteArrayList` là ảnh chụp lúc tạo iterator.

<span id="when-chon-collection-nao"></span>
<span id="compare-lookup-performance"></span>

## 7. Chọn collection nào

| Nhu cầu | Chọn | Tránh |
|---|---|---|
| Danh sách thông thường | `ArrayList` (biết trước kích thước thì truyền vào constructor) | `LinkedList` |
| Hàng đợi, ngăn xếp | `ArrayDeque` | `Stack`, `LinkedList` |
| Lấy phần tử ưu tiên cao nhất | `PriorityQueue` | Sắp xếp lại list mỗi lần |
| Kiểm "đã có chưa" | `HashSet` | `List.contains` trên list lớn (duyệt hết) |
| Map tra cứu | `HashMap` | `Hashtable` |
| Giữ thứ tự thêm vào | `LinkedHashMap`, `LinkedHashSet` | Dựa vào thứ tự của `HashMap` |
| Truy vấn theo khoảng, sắp xếp | `TreeMap`, `TreeSet` (comparator nhất quán với `equals`) | Comparator chỉ so một phần |
| Khóa là enum | `EnumMap`, `EnumSet` | `HashMap<MyEnum, ...>` |
| Hằng số, cấu hình, trả ra ngoài | `List.of`, `Map.of`, `List.copyOf` | Trả list nội bộ sửa được |
| Nhiều thread | [Concurrency §6](concurrency.md#6-collection-cho-nhieu-thread) | `Collections.synchronizedXxx` khi có nhiều thread ghi |

Chi phí tra cứu: `HashMap`/`HashSet` trung bình O(1), `TreeMap` O(log n), `List.contains` O(n). Với vài chục phần tử, khác biệt không đáng kể; với hàng triệu, nó quyết định.

<span id="real-world-usage-production"></span>

## 8. Ba mẫu thực tế

<span id="1-lru-cache-voi-linkedhashmap"></span>

**Cache LRU nhỏ trong một thread.** `LinkedHashMap` với `accessOrder = true` đưa phần tử vừa đọc xuống cuối; override `removeEldestEntry` để bỏ phần tử lâu nhất khi vượt giới hạn:

```java
Map<String, Price> cache = new LinkedHashMap<>(256, 0.75f, true) {
    @Override protected boolean removeEldestEntry(Map.Entry<String, Price> e) { return size() > 200; }
};
```

Không an toàn đa luồng (cả `get` cũng sửa thứ tự). Cache dùng chung giữa các thread thì dùng thư viện cache có sẵn thay vì tự bọc khóa.

<span id="2-producer-consumer-voi-blockingqueue"></span>

**Producer và consumer.** `ArrayBlockingQueue` có giới hạn: producer bị chặn khi hàng đợi đầy, nên tốc độ ghi không vượt tốc độ xử lý mãi được. Hàng đợi không giới hạn chỉ dời lỗi từ "chậm" sang "hết bộ nhớ".

<span id="3-frequency-count-voi-merge"></span>

**Đếm tần suất.** `counts.merge(word, 1, Integer::sum)` thay cho ba dòng `get`/kiểm `null`/`put`. Với stream: `groupingBy(w -> w, counting())`. Nhiều thread cùng đếm: `ConcurrentHashMap` cộng `merge`, hoặc `computeIfAbsent(k, x -> new LongAdder()).increment()`.

<span id="trade-offs"></span>

## 9. Vì sao thiết kế như vậy

| Lựa chọn | Nguồn | Được gì | Mất gì |
|---|---|---|---|
| Method sửa đổi là "tùy chọn", có thể ném `UnsupportedOperationException` | Javadoc `Collection` | Một interface cho cả list sửa được, cố định, không sửa được | Lỗi chỉ hiện lúc chạy (lab J22) |
| `List.of`/`Map.of` cấm `null` | JEP 269, javadoc `List` | Không có câu hỏi "`null` là vắng hay là giá trị" | Cả `contains(null)` cũng ném lỗi (lab J22) |
| Thứ tự duyệt của `Map.of` ngẫu nhiên theo từng JVM | Javadoc `Map` (không cam kết thứ tự); salt trong `ImmutableCollections.java` jdk-21.0.13+9 | Code dựa vào thứ tự hỏng sớm, ngay trên máy dev | Test không ổn định nếu ai đó lỡ dựa vào thứ tự (lab J22: 4 thứ tự trong 5 lần) |
| View thay vì bản sao | Javadoc `Collections`, `List.subList` | Không chép dữ liệu | View thấy thay đổi của gốc; `subList` hỏng khi gốc bị sửa (lab J22) |
| `TreeSet` dùng `compare`, không dùng `equals` | Javadoc `TreeSet` | Một phép so sánh cho cả sắp xếp lẫn duy nhất | Comparator một phần làm mất phần tử (lab J22) |
| Iterator fail-fast chỉ "tốt nhất có thể" | Javadoc `ArrayList` | Không tốn đồng bộ hóa | Có lúc bỏ sót thay vì báo lỗi (lab J10) |
| Sequenced collections | JEP 431 | Một API cho đầu, cuối, đảo chiều | Chỉ có từ Java 21 |

## 10. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Cách xác nhận |
|---|---|---|
| `UnsupportedOperationException` khi `add` | List từ `Arrays.asList`, `List.of`, `Stream.toList()`, `Collections.unmodifiableList` | Xem list được tạo ở đâu; bọc `new ArrayList<>(...)` nếu cần sửa |
| `NullPointerException` từ `contains` hay `get` | Collection từ `List.of`/`Map.of`/`Set.of` | Kiểm nguồn tạo collection |
| `ConcurrentModificationException` trong một thread | Sửa collection trong for-each, hoặc dùng `subList` sau khi gốc bị sửa | Stack trace chỉ vào dòng duyệt; đổi sang `removeIf` |
| Phần tử biến mất khỏi `TreeSet`/`TreeMap` | Comparator trả 0 cho hai phần tử khác nhau | Gọi `compare(a, b)` với hai phần tử đó |
| Test so JSON/thứ tự fail ngẫu nhiên | Dựa vào thứ tự duyệt của `Map.of`, `Set.of`, `HashMap` | Chạy lại vài lần; đổi sang `LinkedHashMap`/`TreeMap` |
| `list.remove(1)` xóa sai phần tử | Chọn nhầm `remove(int)` | Kiểu phần tử là `Integer` |
| Ghi từ nhiều thread mất dữ liệu, không lỗi | `ArrayList`/`HashMap` dùng chung | Thay bằng collection đồng thời hoặc gom bằng `collect` |
| Danh sách trả ra ngoài bị đổi "sau lưng" | Trả view của list nội bộ | Trả `List.copyOf(...)` |

## 11. Tự giải thích theo Feynman

1. `Arrays.asList(arr).set(0, "X")` chạy được mà `add` thì không. Giải thích bằng việc nó thực sự là gì.
2. Bạn trả ra `Collections.unmodifiableList(internal)` để "bảo vệ" dữ liệu. Lab J22 cho thấy điều gì về sự bảo vệ đó?
3. Vì sao `Map.of` cố ý cho thứ tự khác nhau giữa các lần chạy, thay vì giữ một thứ tự ổn định cho dễ dùng?
4. Một `TreeSet<Order>` dùng comparator theo ngày. Bạn thêm 10 đơn trong 3 ngày và thấy size là 3. Vì sao, và sửa thế nào?
5. `ConcurrentHashMap` an toàn đa luồng, vậy vì sao lab J9 vẫn tạo trùng giá trị?
6. **Dự đoán (chưa chạy trong lab):** `new TreeSet<>(String.CASE_INSENSITIVE_ORDER)`, thêm lần lượt `"An"`, `"an"`, `"AN"`. Size là bao nhiêu, và set giữ chuỗi nào? Ghi dự đoán trước khi đọc đáp án.
7. **Phát biểu sai, hãy bác bỏ:** "Iterator của `ArrayList` là fail-fast, nên hễ list bị sửa trong lúc duyệt là chắc chắn có `ConcurrentModificationException`."
8. **Đổi một dữ kiện:** thay `Map.of(...)` bằng `new HashMap<>(Map.of(...))` rồi in khóa trong 5 JVM như lab J22. Thứ tự còn đổi giữa các lần chạy không?

**Sai câu nào thì đọc lại:** câu 1 → §3 · câu 2 → §3 · câu 3 → §4.2 · câu 4 → §5 · câu 5 → §6 · câu 6 → §5 · câu 7 → §6 · câu 8 → §4.2.

??? note "Đáp án"
    1. Nó là lớp bọc kích thước cố định quanh chính mảng `arr`: `set` ghi vào ô của mảng (mảng gốc đổi theo), còn `add`/`remove` đòi đổi kích thước mảng, điều không làm được (lab J22: `UnsupportedOperationException`).
    2. Người nhận không sửa được qua view đó, nhưng view thấy mọi thay đổi của `internal`: lab J22 thêm phần tử vào list gốc và view từ 2 thành 3 phần tử. Muốn bản không đổi, trả `List.copyOf(internal)` (vẫn là 2).
    3. Javadoc không cam kết thứ tự. Một thứ tự trông ổn định sẽ khiến code âm thầm dựa vào nó, rồi hỏng khi JDK đổi cài đặt. Salt ngẫu nhiên (chọn điểm bắt đầu và chiều duyệt) làm code đó hỏng ngay trên máy dev, khi còn rẻ để sửa (lab J22: 4 thứ tự khác nhau trong 5 lần).
    4. `TreeSet` coi hai phần tử là một khi `compare` trả 0; mọi đơn cùng ngày cho 0 nên chỉ giữ một đơn mỗi ngày. Sửa: `comparing(Order::date).thenComparing(Order::id)`, để hai đơn khác nhau không bao giờ bằng nhau theo comparator.
    5. Từng lời gọi `get`, `put` là an toàn, nhưng chuỗi "kiểm rồi ghi" thì không: hai thread cùng thấy `null` và cùng tạo giá trị. `computeIfAbsent` làm cả chuỗi trong một thao tác nguyên tử (lab J9: đúng 2.000 lần).
    6. Size 1, và set giữ `"An"`. Comparator coi ba chuỗi là bằng nhau, nên `add` thứ hai và thứ ba trả `false` và **không thay** phần tử đã có. Hệ quả thực tế: tập "duy nhất không phân biệt hoa thường" giữ cách viết của lần thêm đầu tiên. (Suy luận từ hợp đồng của `TreeSet` ở §5; lab chưa chạy ca này.)
    7. Sai: fail-fast chỉ là "cố gắng hết sức", không phải bảo đảm. Lab J10 xóa phần tử áp chót trong vòng for-each, vòng lặp kết thúc êm và bỏ sót phần tử cuối: lần kiểm `hasNext()` thấy kích thước đã khớp vị trí nên dừng trước khi kịp kiểm số lần sửa. Đừng dựa vào exception để phát hiện lỗi này; dùng `removeIf` hoặc `Iterator.remove`.
    8. Thường là không: `String.hashCode` cố định và `HashMap` không có salt, nên cùng khóa, cùng thứ tự thêm và cùng dung lượng cho cùng thứ tự ở mọi lần chạy trên cùng phiên bản JDK (các khóa chung một bucket được duyệt theo thứ tự đã thêm, nên đổi thứ tự thêm có thể đổi thứ tự duyệt). Nhưng javadoc `HashMap` cũng không cam kết thứ tự, và thứ tự có thể đổi khi thêm khóa, khi bảng resize hay khi đổi phiên bản JDK. Ổn định không có nghĩa là được dựa vào. (Suy luận, lab chưa chạy.)

**Sau khi đối chiếu:** viết lại bằng lời của bạn lời giải cho câu đã sai, rồi đổi một dữ kiện của câu hỏi (loại collection, comparator, số thread, phiên bản JDK) và dự đoán kết quả thay đổi thế nào trước khi đọc lại bài.

## 12. Thử trên máy của bạn

Lab đã chạy (lần chạy `t11-lab-2026-12-25-r10`):

```bash
python docs/java/labs/run_lab.py --run --output artifacts/runs/<run-id> --only J22
```

`CollectionApiLab` in: kết quả từng thao tác trên `Arrays.asList` và `List.of`, view so với bản sao, `subList` trước và sau khi gốc bị sửa, `TreeSet` với comparator độ dài, hai bản `remove`, luật `null` của bốn loại map, và `reversed()`. Runner chạy thêm 5 JVM để in thứ tự khóa của `Map.of`.

Tự thử thêm (chưa chạy trong lab): chạy phần thứ tự của `Map.of` với `-Xshare:off` và so với mặc định, và in thứ tự của một `HashMap` với cùng các khóa để thấy nó ổn định giữa các lần chạy dù không được cam kết.

!!! note "Java 11 khác gì"
    `List.of`/`Set.of`/`Map.of` (Java 9) và `List.copyOf` (Java 10) đã có trên Java 11, cùng các luật `null` và thứ tự ở trên. Không có: sequenced collections (Java 21), nên trên 11 lấy phần tử cuối bằng `list.get(list.size() - 1)`, đảo chiều bằng cách chép rồi `Collections.reverse`, và không có cách lấy phần tử cuối của `LinkedHashSet` mà không duyệt; `Stream.toList()` (Java 16) cũng không có. Lab J22 chạy trên JDK 21.

<span id="ghi-chu-chu-e-tiep-theo"></span>

## 13. Học tiếp

- [Collections internals](collections_internals.md): bucket, resize, cây, `ArrayDeque`, `PriorityQueue` từ bên trong.
- [Stream API](streams.md): biến đổi và gom collection.
- [Concurrency](concurrency.md): collection và công cụ cho nhiều thread.
