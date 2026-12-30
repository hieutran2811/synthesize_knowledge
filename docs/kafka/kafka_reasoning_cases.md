---
title: "Kafka — tình huống suy luận và ra quyết định"
topic: kafka
level: advanced
review_status: in_review
content_updated: 2026-12-30
last_verified: null
version_scope: "Apache Kafka 4.4.0, Debezium 3.8.0, Confluent Platform 8.4.1; số liệu trong đề là giả định để luyện suy luận, các cơ chế dẫn chiếu bài đã có số đo lab K1–K41"
source_count: 0
---
# Kafka: tình huống suy luận và ra quyết định

> Thuật ngữ: [Glossary](glossary.md) · Đọc sau khi xong chặng 4 của [roadmap](roadmap.md#1-uong-hoc).

**Bài này dành cho ai:** người đã đọc các bài của topic và muốn luyện bước khó nhất: từ một triệu chứng trên production, dựng nhiều giả thuyết cạnh tranh, chọn phép đo phân biệt được chúng, rồi ra quyết định có điều kiện. Mỗi tình huống cố ý trải qua nhiều bài, vì sự cố thật hiếm khi chỉ nằm trong một tầng.

**Cách dùng:** với mỗi tình huống, **tự viết** ra giấy trước khi mở phần đối chiếu: (1) ít nhất ba giả thuyết; (2) với mỗi giả thuyết, một phép đo cho kết quả **khác nhau** giữa các giả thuyết; (3) quyết định, rủi ro, tiêu chí dừng; (4) điều kiện khiến bạn đổi quyết định. Khung đầy đủ ở [khung học §9](../learning_framework.md#9-tu-trieu-chung-en-quyet-inh-co-can-cu).

Số liệu trong đề là giả định; cơ chế trỏ về các mục đã có số đo lab. Chỗ nào là suy luận chưa đo, phần đối chiếu ghi rõ.

## Tình huống A: thêm partition và consumer, lag vẫn cao, có giao dịch xử lý sai thứ tự

**Bối cảnh.** Dịch vụ thanh toán đọc topic `payments` (6 partition, key là `merchantId`) bằng một consumer group 6 thành viên, giao thức classic với assignor mặc định. Trước đợt khuyến mãi, nhóm vận hành tăng topic lên 12 partition và chạy 12 consumer. Trong đợt khuyến mãi:

- Lag tổng không giảm. `kafka-consumer-groups --describe` cho thấy gần hết lag nằm ở một partition; vài consumer có lag 0 suốt nhiều giờ.
- Hệ thống đối soát báo vài chục giao dịch "hoàn tiền được xử lý trước thanh toán", tất cả trong vòng một giờ sau khi tăng partition.
- Log consumer cứ vài phút lại có rebalance, kèm dòng `consumer poll timeout has expired` và sau đó `CommitFailedException`.
- Mỗi lần rebalance, dashboard thấy cả 12 consumer ngừng xử lý vài giây.

**Việc của bạn:** liệt kê giả thuyết, phép phân biệt, quyết định.

??? note "Đối chiếu A: giả thuyết và phép phân biệt"

    | Giả thuyết | Dự đoán nếu đúng | Phép phân biệt |
    |---|---|---|
    | H1. Một merchant lớn chiếm phần lớn lưu lượng; key `merchantId` dồn mọi giao dịch của nó vào một partition ([EDA §4.1](patterns/event_driven_architecture.md#41-key-quyet-inh-partition-partition-quyet-inh-thu-tu)) | Lag tập trung ở một partition dù có bao nhiêu consumer; thêm consumer không giúp | Đếm record theo key trên partition nóng (`kafka-console-consumer --property print.key=true` lấy mẫu). Lab K41: key chiếm 50% làm một partition nhận 65.257/120.001 record, nhóm 3 consumer mất 19,5 s thay vì 14,4 s, hai consumer ngồi không từ giây thứ 7 |
    | H2. Tăng partition làm key đổi partition; record mới của một merchant vào partition mới trong khi record cũ còn chờ ở partition cũ ([Architecture §7](fundamentals/architecture.md#7-chon-so-partition-va-phan-tai)) | Lỗi thứ tự chỉ xảy ra quanh thời điểm tăng partition, ở các merchant đổi partition, và ngừng khi partition cũ hết lag | So mốc thời gian lỗi với mốc tăng partition; tính partition cũ và mới của từng merchant bị lỗi (murmur2 theo 6 và 12). Lab K3: 6 lên 12 partition làm 531/1.000 key đổi chỗ |
    | H3. Consumer xử lý một lần `poll()` lâu hơn `max.poll.interval.ms` (giao dịch với merchant nóng chậm hơn), bị loại khỏi nhóm, rồi commit thất bại ([Consumer §7](fundamentals/consumers.md#7-khi-xu-ly-lau-hon-maxpollintervalms)) | Rebalance lặp lại theo nhịp xử lý; batch được xử lý lại sau mỗi lần | Log có `poll timeout has expired` ngay trước rebalance; đo thời gian xử lý một batch so với `max.poll.interval.ms`. Lab K8: classic cho `CommitFailedException` và xử lý lại 50 record |
    | H4. Assignor eager: mỗi rebalance bắt mọi thành viên trả hết partition ([Consumer §6.1](fundamentals/consumers.md#61-classic-eager)) | Cả nhóm dừng mỗi lần rebalance, kể cả consumer không liên quan | Xem `partition.assignment.strategy` thực tế và log `Revoke previously assigned partitions`: eager thu hồi mọi partition. Lab K9: eager trả 6/6 partition, cooperative và giao thức consumer chỉ trả 3/6 |

    H1 và H2 giải thích hai triệu chứng khác nhau và có thể cùng đúng. Phép đo đầu tiên nên là **lag theo partition kèm phân bố key trên partition nóng**: nếu một key chiếm phần lớn thì H1 đúng, và H3 thường là hệ quả (consumer của partition nóng có batch chậm nhất). H2 kiểm bằng mốc thời gian: lỗi thứ tự phải dừng sau khi partition cũ hết lag; nếu vẫn tiếp diễn, tìm nguyên nhân khác (producer retry khi idempotence bị tắt, [Producer §8](fundamentals/producers.md#8-idempotence-retry-ma-khong-tao-ban-sao)).

??? note "Đối chiếu A: quyết định, rủi ro, điều kiện đổi"

    - **Ngay:** giảm `max.poll.records` để một lần `poll()` xử lý xong trong `max.poll.interval.ms`; chuyển sang `group.protocol=consumer` (KIP-848) hoặc assignor cooperative để rebalance không dừng cả nhóm.
    - **Đổi key:** thứ tự nghiệp vụ cần là theo **giao dịch** (thanh toán rồi hoàn tiền của cùng một giao dịch), không theo merchant. Key là `paymentId` (hoặc `orderId`) giữ đúng thứ tự cần thiết và rải đều tải. Nếu thật sự cần thứ tự theo merchant, tách merchant lớn ra topic hoặc key con (`merchantId#shard`) và chấp nhận mất thứ tự giữa các shard.
    - **Lần sau tăng partition:** chọn số partition đủ dùng từ đầu ([EDA §4.2](patterns/event_driven_architecture.md#42-chon-so-partition)); nếu buộc phải tăng mà cần thứ tự, dừng producer cho tới khi consumer đọc hết phần cũ, hoặc tạo topic mới và chuyển có kiểm soát.
    - **Rủi ro:** đổi key giữa chừng cũng làm key đổi partition (giống H2); làm vào lúc lưu lượng thấp, khi lag bằng 0.
    - **Tiêu chí dừng:** giải thích được cả bốn quan sát: lag dồn một partition (H1), lỗi thứ tự quanh mốc tăng partition (H2), rebalance lặp lại (H3), cả nhóm dừng (H4).
    - **Điều kiện đổi quyết định:** nếu phân bố key đều mà lag vẫn dồn một partition, nghi consumer của partition đó chậm vì lý do khác (máy yếu, một record lỗi bị thử lại mãi); xem thời gian xử lý theo từng record.

## Tình huống B: sau sự cố mất một vùng, đơn hàng biến mất dù producer báo thành công

**Bối cảnh.** Cụm Kafka 3 broker trải trên hai vùng (AZ): broker 1 và 2 ở `az1`, broker 3 ở `az2`. Topic `orders` có RF 3, `min.insync.replicas` để mặc định. Producer của dịch vụ đặt hàng đặt `acks=1` từ lâu "cho nhanh". Tuần trước, `az1` mất điện khoảng 20 phút. Sau sự cố:

- Đối soát cuối ngày thiếu khoảng 0,2% đơn trong database đích, dù log producer ghi `send` thành công cho các đơn đó.
- Trong sự cố có lúc partition không có leader; ai đó đã bật `unclean.leader.election.enable=true` bằng `kafka-configs --entity-default` để "cứu" dịch vụ, rồi về sau sửa `server.properties` thành `false` và restart cụm.
- Consumer ghi database có log `Resetting offset for partition orders-4 to position ...` trong lúc phục hồi.
- Hôm nay chạy `kafka-configs --describe --all` thì `unclean.leader.election.enable` vẫn là `true`.

**Việc của bạn:** liệt kê giả thuyết, phép phân biệt, quyết định.

??? note "Đối chiếu B: giả thuyết và phép phân biệt"

    | Giả thuyết | Dự đoán nếu đúng | Phép phân biệt |
    |---|---|---|
    | H1. `acks=1` và `min.insync.replicas=1`: record được ACK khi chỉ leader có, leader ở `az1` chết trước khi follower chép kịp ([Replication §5](internals/replication.md#5-acks-mininsyncreplicas-va-quy-tac-strict-min-isr)) | Đơn mất là các đơn ghi trong vài giây trước sự cố, trên partition có leader ở `az1` | Lấy offset của đơn bị mất (log producer có `RecordMetadata`) và so với log end offset hiện tại. `acks=1` còn âm thầm tắt idempotence nếu không đặt tường minh (lab K2) |
    | H2. Unclean election bầu replica tụt hậu làm leader, cắt mất phần đuôi đã ACK ([Replication §7](internals/replication.md#7-unclean-leader-election-oi-du-lieu-lay-kha-nang-phuc-vu)) | Đơn mất nằm ở các offset mà leader mới không có; record mới về sau **dùng lại** chính các offset đó | Log controller có bầu unclean; so nội dung tại cùng offset trước và sau sự cố (bản sao lưu, log consumer). Lab K19: mất 50 record đã được `acks=all` xác nhận, record mới dùng lại offset 100–109 |
    | H3. Offset bị dùng lại làm consumer lệch vị trí: offset đã commit lớn hơn log end offset mới, consumer báo out of range rồi nhảy theo `auto.offset.reset` | Log `Resetting offset`; nếu reset về `latest` thì bỏ qua các record mới ghi vào khoảng offset bị dùng lại | So offset đã commit (`kafka-consumer-groups --describe`) với log end offset sau sự cố. *Suy luận từ K19 và [Consumer §5](fundamentals/consumers.md#5-bat-au-oc-tu-au-autooffsetreset-va-seek), chưa đo trực tiếp ca này* |
    | H4. Giá trị động cũ vẫn thắng file tĩnh, nên unclean vẫn bật ([Production §4](operations/production.md#4-cau-hinh-ong-gia-tri-nao-ang-thang)) | `--describe` cho nguồn `DYNAMIC_DEFAULT_BROKER_CONFIG` | Đọc cột `synonyms` trong `kafka-configs --describe --all`. Lab K39 đo thứ tự ưu tiên với `log.cleaner.threads`: động riêng broker > động mặc định cả cụm > file tĩnh > mặc định |
    | H5. Đặt replica theo rack lệch: hai trong ba bản sao nằm ở `az1`, mất `az1` là mất đa số ([Cluster operations §9](operations/cluster_operations.md#9-rackaz-at-replica-theo-mien-loi)) | Mọi partition chỉ còn một replica ở `az2`, ISR co về 1 | `kafka-topics --describe` xem replica theo broker. Lab K23 với rack az1, az1, az2: broker ở `az2` nằm trong 6/6 partition, một broker ở `az1` không dẫn partition nào |
    | H6. Quorum controller đặt lệch: đa số voter của controller nằm ở `az1` ([Cluster operations §6.3](operations/cluster_operations.md#63-controller-kraft-la-bai-toan-khac)) | Mất `az1` là mất đa số quorum: không bầu được leader mới, lệnh đổi cấu hình hay bầu leader không áp dụng được cho tới khi `az1` quay lại | `kafka-metadata-quorum describe --status` và `--replication`: voter nào ở vùng nào, leader của quorum trong lúc sự cố. Hai dấu hiệu rẻ: lệnh bật unclean hôm nay vẫn còn hiệu lực, nghĩa là lúc đó quorum vẫn ghi được metadata (chống lại H6); và khi mất quorum, `kafka-topics --describe` vẫn hiện leader cuối cùng chứ không phải `Leader: none`, vì metadata không đổi được. *Cơ chế theo Raft, lab chưa đo mất quorum* |

    Phép đo đầu tiên nên là **nguồn hiện tại của `unclean.leader.election.enable`** (H4), vì nó còn đang gây rủi ro ngay lúc này: sự cố tiếp theo sẽ lại mất dữ liệu. H6 giải thích một quan sát khác: nếu quorum mất đa số, partition "không có leader" trong sự cố là do control plane chứ không do thiếu replica, và lệnh bật unclean lúc đó không thể có tác dụng. Sau đó lấy offset của vài đơn bị mất để phân biệt H1 (offset không còn tồn tại vì đuôi log bị cắt trước khi chép) với H2 (offset tồn tại nhưng chứa record khác).

??? note "Đối chiếu B: quyết định, rủi ro, điều kiện đổi"

    - **Ngay:** xóa giá trị động: `kafka-configs --alter --entity-default --delete-config unclean.leader.election.enable`, rồi `--describe` kiểm nguồn về `STATIC_BROKER_CONFIG` hoặc mặc định. Đừng "đặt lại `false`" bằng một giá trị động khác.
    - **Độ bền:** producer `acks=all` và `enable.idempotence=true` tường minh; topic `min.insync.replicas=2`; unclean tắt. Đặt các voter của controller trên ba vùng (hoặc ba miền lỗi độc lập) để mất một vùng không mất quorum. Với RF 3 trên hai AZ, đặt ba vùng nếu có thể; nếu chỉ có hai vùng thì hiểu rằng mất vùng có hai replica sẽ làm ghi thất bại thay vì mất dữ liệu.
    - **Phục hồi dữ liệu:** dựng lại các đơn bị mất từ nguồn (database dịch vụ đặt hàng, outbox) thay vì từ Kafka; consumer đích phải idempotent để phát lại không tạo bản trùng ([EDA §6.1](patterns/event_driven_architecture.md#61-consumer-idempotent)).
    - **Rủi ro:** `min.insync.replicas=2` làm ghi thất bại khi hai broker không theo kịp (lab K16: `acks=all` lỗi `TimeoutException` khi ISR còn 1). Dịch vụ phải xử lý lỗi gửi (thử lại, outbox) thay vì coi Kafka luôn nhận.
    - **Tiêu chí dừng:** với mỗi đơn mất, chỉ ra nó mất ở H1, H2 hay H3; và `--describe` không còn giá trị động nào ngoài ý muốn.
    - **Điều kiện đổi quyết định:** nếu nghiệp vụ chấp nhận mất vài giây dữ liệu nhưng không chấp nhận ngừng ghi (ví dụ log truy cập), giữ `acks=1` và unclean cho riêng topic đó, ghi rõ trong hợp đồng topic.

## Tình huống C: CDC làm đầy đĩa Postgres, rồi phía sau nhận hàng triệu bản trùng

**Bối cảnh.** Debezium (connector Postgres) đọc bảng `orders` vào Kafka; một sink connector ghi sang kho dữ liệu. Cụm Connect 3 worker, cấu hình mặc định. Cuối tuần trước:

- Thứ Bảy, connector rơi vào `FAILED` vì một lỗi mạng tạm thời và không ai để ý. Chủ nhật, đĩa Postgres chính đầy, database ngừng nhận ghi.
- Sau khi restart connector, đĩa giải phóng dần. Nhưng ở một database khác, nơi bảng được theo dõi rất ít thay đổi, WAL vẫn tăng đều dù connector `RUNNING`.
- Thứ Hai, một worker bị OOM kill giữa giờ. Kho dữ liệu sau đó có hàng trăm nghìn dòng trùng.
- Đội phân tích phàn nàn: sự kiện xóa đơn có `before` với `status = ""` và `amount = 0`, không phải giá trị thật.

**Việc của bạn:** liệt kê giả thuyết, phép phân biệt, quyết định.

??? note "Đối chiếu C: giả thuyết và phép phân biệt"

    | Giả thuyết | Dự đoán nếu đúng | Phép phân biệt |
    |---|---|---|
    | H1. Connector dừng thì replication slot không hoạt động, Postgres giữ toàn bộ WAL từ `restart_lsn` ([Connect §9.4](streams/connect.md#94-replication-slot-giu-wal-cho-toi-khi-connector-xac-nhan)) | WAL giữ lại tăng tuyến tính theo lưu lượng ghi suốt thời gian connector dừng | `pg_replication_slots`: `active = false`, khoảng cách `pg_current_wal_lsn() - restart_lsn` tăng. Lab K27: connector dừng, 300.000 insert, slot giữ 103 MB WAL |
    | H2. Slot đứng yên khi bảng được theo dõi không có thay đổi: connector không có event nào để xác nhận vị trí, trong khi WAL của cả database vẫn tăng | Database ít thay đổi trên bảng được theo dõi nhưng ghi nhiều vào bảng khác: `active = true` mà slot vẫn tụt | Lab K27: sau khi bắt kịp và đã flush offset, `confirmed_flush_lsn` đứng yên 100 s; một thay đổi mới trên bảng làm nó nhích ngay |
    | H3. Worker chết giữa hai lần flush offset (mặc định 60 s): mọi record đã gửi sau lần flush cuối được gửi lại ([Connect §4.2](streams/connect.md#42-worker-chet-giua-hai-lan-flush)) | Số bản trùng tỉ lệ với lưu lượng trong khoảng flush; trùng theo khóa chính, cùng nội dung | Đếm bản trùng theo khóa chính và `source.lsn`. Lab K25: worker bị kill giữa chừng, mặc định gửi lại 3.491.845 record; flush mỗi 1 s còn 456.183; exactly-once source 0 bản trùng cho consumer `read_committed` |
    | H4. Sink không idempotent: ghi kiểu `INSERT` thay vì upsert theo khóa ([EDA §6.1](patterns/event_driven_architecture.md#61-consumer-idempotent)) | Mỗi lần phát lại tạo thêm dòng, kể cả do rebalance của sink | Xem chế độ ghi của sink; chạy lại một đoạn offset nhỏ trên môi trường thử và đếm dòng |
    | H5. `before` của sự kiện xóa chỉ có khóa chính vì replica identity `DEFAULT`; các cột NOT NULL được điền giá trị rỗng giả ([Connect §9.2](streams/connect.md#92-event-trong-the-nao)) | Mọi sự kiện xóa có cùng kiểu giá trị giả; sự kiện cập nhật có `before = null` | `SELECT relreplident FROM pg_class WHERE relname = 'orders'` (`d` là DEFAULT). Lab K27 cho thấy đúng hiện tượng này |

    Phép đo đầu tiên nên là **`pg_replication_slots` trên cả hai database**: `active` và khoảng WAL bị giữ phân biệt ngay H1 (slot không hoạt động) với H2 (hoạt động nhưng đứng yên). Bản trùng (H3, H4) là hai lớp chồng nhau: H3 sinh ra bản trùng ở Kafka, H4 quyết định chúng có thành dòng trùng ở kho hay không.

??? note "Đối chiếu C: quyết định, rủi ro, điều kiện đổi"

    - **Ngay:** cảnh báo trên khoảng WAL bị giữ của từng slot và trên trạng thái connector (`FAILED` phải gọi người trực); đặt `max_slot_wal_keep_size` để đĩa database không bao giờ đầy vì CDC.
    - **Slot đứng yên:** đặt `heartbeat.interval.ms` (kèm `heartbeat.action.query` ghi vào một bảng nhỏ được theo dõi, nếu database ghi chủ yếu vào bảng khác) để connector có thứ để xác nhận.
    - **Bản trùng:** sink ghi theo upsert khóa chính (H4) là lớp bảo vệ chính; giảm `offset.flush.interval.ms` hoặc bật exactly-once source chỉ giảm lượng trùng ở Kafka, và exactly-once chỉ có tác dụng khi consumer phía sau đọc `read_committed`.
    - **Sự kiện xóa:** nếu phân tích cần dòng cũ, `ALTER TABLE orders REPLICA IDENTITY FULL` (WAL lớn hơn với mỗi update và delete); nếu không, tài liệu hóa rằng `before` của delete chỉ đáng tin ở khóa chính.
    - **Rủi ro:** vượt `max_slot_wal_keep_size` làm slot vô hiệu, phải snapshot lại toàn bộ bảng; chọn giới hạn theo thời gian sửa sự cố có thể chấp nhận.
    - **Tiêu chí dừng:** giải thích được vì sao database thứ hai tốn đĩa dù connector `RUNNING` (H2), và số dòng trùng ở kho khớp bậc độ lớn với lưu lượng trong một khoảng flush (H3).
    - **Điều kiện đổi quyết định:** nếu slot vẫn tụt sau khi có heartbeat, nghi connector không theo kịp (đo lag của connector so với `pg_current_wal_lsn()`), không phải thiếu thay đổi.

## Tình huống D: dashboard đếm đơn theo phút bị về 0 sau deploy, cửa sổ ban đêm không có kết quả

**Bối cảnh.** Một ứng dụng Kafka Streams đếm đơn theo cửa sổ 1 phút và join đơn với bảng khách hàng (KTable) để gắn hạng khách. Cấu hình `processing.guarantee` mặc định. Gần đây:

- Sau bản deploy thêm một bước `filter` loại đơn thử nghiệm, bộ đếm tích lũy theo ngày về gần 0 rồi tăng lại từ đầu.
- Ban đêm lưu lượng thấp; cửa sổ cuối cùng trước giờ nghỉ không bao giờ xuất kết quả cho tới sáng hôm sau.
- Sau một lần pod bị OOM kill, topic đầu ra có hàng nghìn dòng trùng, nhưng tra cứu state store (interactive query) vẫn ra đúng số.
- Khoảng 2/3 đơn không được gắn hạng khách, bắt đầu từ khi ai đó tạo lại topic `customers` trên cụm mới.

**Việc của bạn:** liệt kê giả thuyết, phép phân biệt, quyết định.

??? note "Đối chiếu D: giả thuyết và phép phân biệt"

    | Giả thuyết | Dự đoán nếu đúng | Phép phân biệt |
    |---|---|---|
    | H1. Thêm `filter` làm tên tự sinh của store và topic nội bộ dịch đi một số; bản mới dùng store và changelog mới, rỗng ([Streams §4.2](streams/kafka_streams.md#42-ten-tu-sinh-dich-i-khi-them-mot-buoc)) | Xuất hiện topic nội bộ mới có hậu tố số lớn hơn; topic cũ vẫn còn | `kafka-topics --list` lọc theo `application.id`. Lab K28: thêm `filter` làm tên đổi từ `...0004` sang `...0005`, còn 4 topic nội bộ, tổng đầu ra 1.000 thay vì 2.000 |
    | H2. `suppress` chỉ phát kết quả khi stream time vượt cuối cửa sổ cộng grace; stream time chỉ tiến khi có record mới ([Streams §7.1–§7.2](streams/kafka_streams.md#71-stream-time-chi-tien-khi-co-record-moi)) | Cửa sổ cuối ra kết quả ngay khi record đầu tiên của buổi sáng tới | So thời điểm ghi kết quả với thời điểm record kế tiếp. Lab K30: chờ 12 s đồng hồ thật chỉ phát 1 kết quả; cửa sổ tiếp theo chỉ ra sau khi có record đẩy stream time |
    | H3. At-least-once với commit 30 s: sập giữa hai lần commit thì ghi lại đầu ra, trong khi state được khôi phục từ changelog nên vẫn đúng ([Streams §9.1](streams/kafka_streams.md#91-mot-lan-commit-gom-nhung-gi)) | Dòng trùng ở topic đầu ra tỉ lệ với lưu lượng trong một khoảng commit; state store không sai | Lab K29: sập ở record 12.000/20.000, at-least-once commit 30 s cho 11.820 bản trùng, 2 s cho 394, `exactly_once_v2` cho 0; bộ đếm trong store đúng 20.000 ở cả ba |
    | H4. Topic `customers` tạo lại với số partition khác topic đơn hàng; join dựa trên cùng số partition nhưng Streams không kiểm khi topology không có topic repartition ([Streams §8.2](streams/kafka_streams.md#82-co-partitioning-streams-khong-phai-luc-nao-cung-kiem)) | Tỉ lệ đơn không gắn được hạng gần với tỉ lệ key rơi vào partition khác nhau | `kafka-topics --describe` so số partition hai topic. Lab K32: stream 2 partition join bảng 3 partition vẫn chạy, chỉ khớp 6/20 đơn; 2/2 khớp 20/20 |

    Bốn triệu chứng có bốn nguyên nhân độc lập; không có phép đo nào phân biệt tất cả cùng lúc. Phép đo rẻ nhất trước: **danh sách topic nội bộ và số partition** (H1, H4) chỉ cần `kafka-topics`. H2 và H3 kiểm bằng cách đối chiếu thời điểm ghi đầu ra với thời điểm record vào và thời điểm pod sập.

??? note "Đối chiếu D: quyết định, rủi ro, điều kiện đổi"

    - **Tên tường minh:** đặt tên cho mọi store và thao tác có state (`Materialized.as`, `Grouped.as`, `Named.as`), và bật `ensure.explicit.internal.resource.naming` qua `new StreamsBuilder(new TopologyConfig(new StreamsConfig(props)))`. Lab K28: đặt cấu hình này chỉ trong properties của `KafkaStreams` không có tác dụng; qua `TopologyConfig` thì `build()` báo lỗi với tên tự sinh.
    - **Bản đã lỡ deploy:** state cũ còn trong changelog cũ; muốn lấy lại phải đặt tên tường minh trùng tên tự sinh cũ, hoặc chấp nhận dựng lại từ đầu bằng cách đọc lại topic nguồn.
    - **Cửa sổ ban đêm:** nếu cần kết quả đúng giờ, đừng dựa vào `suppress`; phát kết quả tạm thời rồi để phía sau ghi đè, hoặc có nguồn sự kiện đều đặn để stream time tiến.
    - **Dòng trùng:** `exactly_once_v2` (mặc định `commit.interval.ms` 100) cho phía sau đọc `read_committed`, hoặc giữ at-least-once và làm phía sau ghi đè theo khóa cửa sổ.
    - **Join:** tạo lại `customers` cùng số partition với topic đơn, hoặc để Streams repartition (đổi key qua `selectKey`), sau đó kiểm tỉ lệ khớp.
    - **Rủi ro:** `exactly_once_v2` thêm độ trễ đầu ra (chỉ thấy sau commit) và chi phí transaction; với dashboard theo phút, at-least-once cộng ghi đè theo khóa thường đủ.
    - **Tiêu chí dừng:** mỗi triệu chứng gắn với một giả thuyết có số đo; tỉ lệ gắn hạng về gần 100%.
    - **Điều kiện đổi quyết định:** nếu số partition hai topic bằng nhau mà vẫn thiếu, nghi partitioner khác nhau giữa hai producer (key cùng giá trị nhưng tuần tự hóa khác nhau), so byte của key.

## Tự đánh giá

Sau mỗi tình huống, so bài của bạn với các tiêu chí:

1. **Giả thuyết cạnh tranh:** có ít nhất ba, và mỗi cái dự đoán một điều khác với cái kia.
2. **Phép đo phân biệt:** mỗi phép đo cho kết quả khác nhau giữa các giả thuyết, không chỉ "xem log".
3. **Thứ tự đo:** phép rẻ nhất và phép chặn rủi ro đang diễn ra làm trước.
4. **Quyết định có điều kiện:** nêu được cái giá (ví dụ `min.insync.replicas=2` đổi khả năng ghi lấy độ bền) và điều kiện khiến bạn đổi ý.
5. **Phân biệt đo được và suy luận:** chỗ nào dựa trên số đo lab, chỗ nào là suy luận từ cơ chế, như các bảng đối chiếu ghi rõ.

Thiếu tiêu chí nào thì đọc lại phần tương ứng của [khung học](../learning_framework.md#9-tu-trieu-chung-en-quyet-inh-co-can-cu) và bài được dẫn trong bảng.
