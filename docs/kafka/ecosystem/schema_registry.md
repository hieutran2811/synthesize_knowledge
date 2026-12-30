---
title: "Schema Registry & Schema Evolution – Deep Dive"
topic: kafka
level: beginner-to-internals
review_status: in_review
content_updated: 2026-12-30
last_verified: null
version_scope: "Confluent Schema Registry 8.4.1 (Confluent Platform 8.4, built on Kafka 4.4) with Avro; Protobuf and JSON Schema are described, not measured; other registries are marked as different"
source_count: 9
---
# Schema Registry & Schema Evolution – Deep Dive

**Thuật ngữ:** [glossary](../glossary.md) · **Đọc trước:** [Producer](../fundamentals/producers.md) (serializer), [Storage](../internals/storage.md) (mục 7 về compaction) · **Học tiếp:** [ksqlDB](ksqldb.md), [Kafka Connect](../streams/connect.md), [Event-driven architecture](../patterns/event_driven_architecture.md)

**Bài này dành cho ai:** người thiết kế sự kiện trên Kafka mà nhiều đội cùng đọc, và người phải đổi cấu trúc sự kiện mà không làm hỏng consumer đang chạy.

**Học xong bạn làm được:**

1. Đọc 5 byte đầu của một record và nói nó dùng schema nào, tra ở đâu.
2. Biết một thay đổi schema (thêm trường, xóa trường, đổi kiểu) qua được chế độ tương thích nào, và từ đó quyết định nâng consumer hay producer trước.
3. Vận hành registry: ai được đăng ký schema, xóa schema thì record cũ còn đọc được không.

**Nguồn:** [Schema Registry overview](https://docs.confluent.io/platform/current/schema-registry/fundamentals/index.html), [Formats, serializers and deserializers](https://docs.confluent.io/platform/current/schema-registry/fundamentals/serdes-develop/index.html), [Schema evolution and compatibility](https://docs.confluent.io/platform/current/schema-registry/fundamentals/schema-evolution.html), [Schema Registry API](https://docs.confluent.io/platform/current/schema-registry/develop/api.html), [Schema deletion guidelines](https://docs.confluent.io/platform/current/schema-registry/schema-deletion-guidelines.html), [Schema Registry configuration](https://docs.confluent.io/platform/current/schema-registry/installation/config.html), [Avro 1.12 specification: schema resolution](https://avro.apache.org/docs/1.12.0/specification/#schema-resolution), lab K33–K35 (`artifacts/runs/t03-eco-2026-12-30-r1`).

<span id="what-schema-registry-la-gi"></span>

## 1. Bài toán: producer đổi cấu trúc, consumer vỡ

Kafka không quan tâm record chứa gì: với broker, value chỉ là một dãy byte. Hợp đồng "value là JSON có trường `id` kiểu số, `amount` kiểu số thực" chỉ nằm trong đầu các lập trình viên. Một ngày đội producer đổi `amount` thành chuỗi, hoặc bỏ một trường; consumer của ba đội khác vỡ, và record lỗi đã nằm trong topic, không rút lại được.

**Schema Registry** đặt hợp đồng đó ra giữa:

- **Schema** mô tả cấu trúc dữ liệu (tên trường, kiểu, giá trị mặc định), viết bằng Avro, Protobuf hoặc JSON Schema.
- Registry lưu các schema, đánh phiên bản, và **từ chối** phiên bản mới nếu nó phá vỡ quy tắc tương thích đã chọn.
- Serializer của producer gắn vào mỗi record một **ID schema** (4 byte) thay vì gửi kèm cả schema. Deserializer của consumer đọc ID, tra registry, rồi giải mã.

<span id="why-tai-sao-can-schema-registry"></span>

Lợi ích cụ thể:

- Thay đổi phá vỡ bị chặn **trước** khi có record nào được ghi (lab K35: producer bị từ chối khi đăng ký schema không tương thích).
- Record nhỏ hơn: Avro nhị phân không lặp tên trường trong mỗi record như JSON.
- Nhiều ngôn ngữ sinh code từ cùng một schema.

Giới hạn: registry kiểm **cấu trúc**, không kiểm nghiệp vụ (`amount > 0`, `currency` hợp lệ). Và broker không hỏi registry trước khi nhận record: producer dùng serializer khác vẫn ghi được byte tùy ý vào topic.

<span id="components-kien-truc-va-ranh-gioi-implementation"></span>

## 2. Registry lưu mọi thứ trong một topic Kafka

Confluent Schema Registry không có database riêng. Mọi schema, phiên bản, cấu hình tương thích được ghi vào topic **`_schemas`** (compact, 1 partition để giữ thứ tự). Mỗi instance registry đọc topic này vào bộ nhớ khi khởi động. Chạy nhiều instance thì một instance là **primary** (bầu qua cơ chế group của Kafka) nhận mọi lệnh ghi; các instance khác chuyển tiếp lệnh ghi tới primary và tự trả lời lệnh đọc.

`kafkastore.topic.replication.factor` mặc định 3, nhưng registry tự hạ xuống bằng số broker đang sống khi tạo topic. Lab K33 trên cụm một broker: registry khởi động sau 4,7 giây và tạo `_schemas` với 1 partition, RF 1, `cleanup.policy=compact`. Trên cụm thật, kiểm `_schemas` có RF 3 thật sự: nếu lúc tạo chỉ có một broker sống, topic sẽ mãi RF 1.

Registry khác (Apicurio, AWS Glue Schema Registry) lưu ở chỗ khác và có định dạng byte riêng; phần còn lại của bài nói về Confluent Schema Registry.

<span id="subject-version-va-schema-id"></span>

## 3. Subject, version, schema ID

- **Subject**: một chuỗi lịch sử schema, và là phạm vi áp quy tắc tương thích. Mặc định tên subject là `<topic>-value` và `<topic>-key`.
- **Version**: số thứ tự 1, 2, 3… của schema trong **một** subject.
- **Schema ID**: số định danh **toàn cục** của một nội dung schema. Cùng nội dung thì cùng ID, dù nằm ở subject nào.

Lab K33: đăng ký schema `Order` vào `k33-value` được ID 1; đăng ký đúng schema đó vào `k33b-value` vẫn ID 1; một schema khác vào `k33c-value` được ID 2.

```text
subject k33-value   version 1 ──► ID 1  ◄── version 1   subject k33b-value
subject k33c-value  version 1 ──► ID 2
```

Hệ quả: version cho biết subject đã đổi hợp đồng bao nhiêu lần; ID cho biết record được ghi bằng schema nào. Không suy cái này từ cái kia, và không so ID để biết schema nào mới hơn.

<span id="confluent-wire-format"></span>

## 4. Wire format: 5 byte đầu mỗi record

Serializer của Confluent ghi record theo bố cục:

```text
byte 0      : magic byte = 0x00 (phiên bản định dạng)
byte 1..4   : schema ID, 4 byte big-endian
byte 5..    : dữ liệu Avro nhị phân (Protobuf thêm danh sách message index trước dữ liệu)
```

Lab K33 ghi record `{"id": 1, "amount": 9.5}` bằng `kafka-avro-console-producer` rồi đọc byte thô:

```text
00 00000001 02 0000000000002340        (14 byte)
```

Byte `00` là magic byte; `00000001` là ID 1; `02` là `id` = 1 theo mã zigzag varint của Avro (1 thành 2); 8 byte cuối là 9,5 dạng double little-endian (`0x4023000000000000` đảo thứ tự byte). Tổng 14 byte cho hai trường.

Không có tên trường nào trong record: muốn biết `02` là `id` phải có schema. Đó là lý do mất schema (mục 10) nghĩa là mất khả năng đọc record.

<span id="how-serializer-deserializer-va-pipeline"></span>

## 5. Đường đi khi produce và consume

**Producer** (`KafkaAvroSerializer`) với mỗi kiểu schema mới gặp:

1. Suy ra schema từ object (hoặc dùng schema được cấu hình).
2. Nếu `auto.register.schemas=true` (**mặc định**): gửi `POST /subjects/<subject>/versions`. Registry kiểm tương thích với subject; qua thì trả ID (tạo version mới nếu nội dung mới), không qua thì trả HTTP 409 và `send` thất bại.
3. Nếu `auto.register.schemas=false`: chỉ tra ID của schema đã đăng ký; chưa có thì lỗi. Thêm `use.latest.version=true` để dùng phiên bản mới nhất của subject thay vì schema suy từ object.
4. Ghi ID vào cache; các record sau cùng schema không gọi registry nữa.

**Consumer** (`KafkaAvroDeserializer`): đọc ID ở byte 1–4, tra `GET /schemas/ids/<id>` (có cache), giải mã bằng schema đó làm **writer schema**. Nếu `specific.avro.reader=true` thì chuyển sang class sinh sẵn (reader schema) theo luật giải quyết schema của Avro.

Lab K35 với `auto.register.schemas` mặc định: producer dùng schema thêm trường không có giá trị mặc định bị từ chối (`SerializationException: Error registering Avro schema`, gốc là HTTP 409 không tương thích; lệnh produce thoát mã 1); producer dùng schema thêm trường có giá trị mặc định thì thành công và subject lặng lẽ có thêm version 2 (`GET /subjects/k35-value/versions` trả `[1, 2]`). Không ai duyệt version 2 đó.

!!! warning "Dễ nhầm"
    `auto.register.schemas=true` nghĩa là mọi ứng dụng có quyền ghi vào registry đều có thể đổi hợp đồng của topic, chỉ cần thay đổi đó qua được kiểm tra tương thích. Ở production nên tắt ở producer, đăng ký schema qua pipeline CI có người duyệt, và phân quyền để ứng dụng chỉ được đọc.

Registry chết thì sao: record dùng schema đã có trong cache vẫn ghi/đọc được; schema mới hoặc ứng dụng vừa khởi động (cache rỗng) thì thất bại.

<span id="schema-normalization"></span>

### 5.1 Normalization

Hai schema chỉ khác thứ tự thuộc tính JSON hoặc khoảng trắng vẫn là hai chuỗi khác nhau. `normalize.schemas=true` (ở client, hoặc `normalize=true` ở API) chuẩn hóa trước khi tra hoặc đăng ký, để chúng được nhận là một. Normalization không sửa thay đổi phá vỡ, chỉ làm định danh ổn định hơn.

<span id="how-compatibility-modes"></span>

## 6. Tương thích: ai đọc dữ liệu của ai

Avro giải mã bằng hai schema: **writer schema** (schema lúc ghi, lấy từ ID trong record) và **reader schema** (schema mà consumer đang dùng). Hai schema khác nhau vẫn đọc được nếu Avro "giải quyết" được: trường reader có mà writer không có thì lấy giá trị mặc định; trường writer có mà reader không có thì bỏ qua; kiểu số được nâng (`int`→`long`→`float`→`double`).

Chế độ tương thích là câu hỏi "ai sẽ đọc dữ liệu của ai":

| Chế độ | Bảo đảm | Thứ tự nâng cấp |
|---|---|---|
| `BACKWARD` (**mặc định**) | Consumer dùng schema **mới** đọc được dữ liệu ghi bằng schema **trước đó** | Consumer trước, producer sau |
| `FORWARD` | Consumer dùng schema **trước đó** đọc được dữ liệu ghi bằng schema **mới** | Producer trước, consumer sau |
| `FULL` | Cả hai | Thứ tự nào cũng được |
| `*_TRANSITIVE` | Như trên nhưng với **mọi** phiên bản cũ, không chỉ phiên bản ngay trước | Khi còn dữ liệu rất cũ cần đọc lại |
| `NONE` | Không kiểm | Chỉ khi có cơ chế khác |

Lab K34: `GET /config` trả `{"compatibilityLevel": "BACKWARD"}`.

<span id="bang-tien-hoa-avro"></span>

### 6.1 Bảng tiến hóa Avro (đo bằng API `/compatibility`)

Lab K34 lấy v1 = `{id: long, amount: double}` rồi kiểm từng thay đổi với ba chế độ:

| Thay đổi so với v1 | `BACKWARD` | `FORWARD` | `FULL` |
|---|:---:|:---:|:---:|
| Thêm trường có mặc định | ✅ | ✅ | ✅ |
| Thêm trường không mặc định | ❌ | ✅ | ❌ |
| Xóa trường không mặc định | ✅ | ❌ | ❌ |
| Đổi tên trường | ❌ | ❌ | ❌ |
| Đổi kiểu `long` → `double` | ✅ | ❌ | ❌ |
| Đổi kiểu `double` → `long` | ❌ | ✅ | ❌ |

Khi từ chối, registry nói lý do: `READER_FIELD_MISSING_DEFAULT_VALUE` ("The field 'currency' … in the new schema has no default value and is missing in the old schema") cho thêm trường không mặc định và đổi tên, `TYPE_MISMATCH` ("reader type: LONG not compatible with writer type: DOUBLE") cho `double` → `long`.

Đọc bảng bằng luật giải quyết schema: thêm trường không có giá trị mặc định thì consumer mới (reader có trường đó) đọc dữ liệu cũ (writer không có) không biết điền gì: phá `BACKWARD`. Xóa trường không có giá trị mặc định thì consumer cũ (reader cần trường) đọc dữ liệu mới (writer không có): phá `FORWARD`. Đổi tên là xóa một trường và thêm một trường cùng lúc, trừ khi khai `aliases`.

Quy tắc thực tế: **mọi trường thêm vào và mọi trường có thể bị xóa đều phải có giá trị mặc định**. Khi đó thay đổi qua được `FULL`.

### 6.2 Vì sao cần `_TRANSITIVE`

Chế độ không transitive chỉ so với phiên bản **mới nhất**. Một chuỗi thay đổi từng bước đều hợp lệ vẫn có thể phá vỡ với phiên bản cũ hơn. Lab K34:

- v1: `{id}`
- v2: `{id, b: string = "x"}` (thêm trường có mặc định)
- v3: `{id, b: string}` (bỏ giá trị mặc định của `b`)

| | v1 | v2 | v3 |
|---|---|---|---|
| Subject `BACKWARD` | ✅ ID 2 | ✅ ID 3 | ✅ ID 4 |
| Subject `BACKWARD_TRANSITIVE` | ✅ ID 2 | ✅ ID 3 | ❌ HTTP 409, `READER_FIELD_MISSING_DEFAULT_VALUE` so với version 1 |

v3 đọc được dữ liệu v2 (có `b`) nên qua `BACKWARD`. Nhưng v3 đọc dữ liệu v1 (không có `b`, và v3 không còn mặc định) thì không được. Nếu topic còn record v1 (retention dài, compact, hoặc phải đọc lại từ đầu), consumer v3 sẽ vỡ. Topic giữ dữ liệu lâu thì dùng `BACKWARD_TRANSITIVE`.

Với Protobuf: không bao giờ dùng lại số thứ tự trường đã xóa, khai `reserved`; Confluent khuyến nghị `BACKWARD_TRANSITIVE` cho Protobuf vì thêm kiểu message mới không qua được `FORWARD`. Với JSON Schema: kết quả phụ thuộc mô hình mở/đóng (`additionalProperties`).

```bash
# kiểm trước khi đăng ký, trong CI
curl -X POST "http://sr:8081/compatibility/subjects/orders-value/versions/latest?verbose=true" \
  -H "Content-Type: application/vnd.schemaregistry.v1+json" -d @candidate.json
# đặt chế độ cho một subject
curl -X PUT http://sr:8081/config/orders-value -H "Content-Type: application/vnd.schemaregistry.v1+json" \
  -d '{"compatibility":"BACKWARD_TRANSITIVE"}'
```

<span id="how-subject-naming-strategies"></span>

## 7. Subject naming strategy

Strategy quyết định schema nào nằm chung một subject, tức "thi chung" một bộ luật tương thích:

| Strategy | Subject | Khi nào |
|---|---|---|
| `TopicNameStrategy` (mặc định) | `<topic>-value` | Một topic chứa một loại sự kiện |
| `RecordNameStrategy` | `<tên đầy đủ của record>` | Một loại sự kiện đi qua nhiều topic, muốn một lịch sử chung |
| `TopicRecordNameStrategy` | `<topic>-<tên record>` | Một topic chứa nhiều loại sự kiện, mỗi loại tiến hóa riêng |

```properties
value.subject.name.strategy=io.confluent.kafka.serializers.subject.TopicRecordNameStrategy
```

Đổi strategy giữa chừng tạo subject mới, bỏ qua lịch sử kiểm tra của subject cũ: coi đó là một lần chuyển đổi có kế hoạch. Nhiều loại sự kiện trong một topic còn có cách khác là một schema union dùng schema reference.

<span id="how-schema-references"></span>

## 8. Schema reference

Schema `Order` có thể tham chiếu `Address` đã đăng ký ở subject khác thay vì chép lại định nghĩa:

```json
{
  "schemaType": "AVRO",
  "references": [{"name": "lab.Address", "subject": "address-value", "version": 2}],
  "schema": "{\"type\":\"record\",\"name\":\"Order\",\"fields\":[{\"name\":\"ship_to\",\"type\":\"lab.Address\"}]}"
}
```

Reference ghim đúng một version. Pipeline phải đăng ký schema con trước schema cha, và kiểm `GET /subjects/address-value/versions/2/referencedby` trước khi xóa schema con.

<span id="compare-avro-protobuf-va-json-schema"></span>

## 9. Avro, Protobuf, JSON Schema

| | Avro | Protobuf | JSON Schema |
|---|---|---|---|
| Dữ liệu trên Kafka | Nhị phân, không tên trường | Nhị phân, đánh số trường | JSON văn bản |
| Đọc cần schema? | Bắt buộc (không có số thứ tự trường) | Đọc thô được theo số trường | Không |
| Tiến hóa an toàn | Giá trị mặc định, aliases, nâng kiểu số | Số trường cố định, `reserved` | Phụ thuộc `additionalProperties` |
| Sinh code | Có | Có, đa ngôn ngữ tốt nhất | Tùy công cụ |
| Hợp khi | Hệ dữ liệu trên Kafka, Connect, ksqlDB | Đã dùng gRPC/Protobuf | API vốn là JSON, cần đọc bằng mắt |

Kích thước thực tế phụ thuộc dữ liệu và nén theo batch của producer; đo với dữ liệu thật trước khi chọn vì "nhỏ nhất".

<span id="lifecycle-soft-delete-hard-delete-va-luu-tru-lau-dai"></span>

## 10. Xóa schema: soft delete và hard delete

| | Soft delete | Hard delete (`?permanent=true`) |
|---|---|---|
| Điều kiện | | Phải soft delete trước |
| Subject/version còn liệt kê | Không | Không |
| Tra theo ID còn được | Có | Không (nếu không subject nào khác dùng cùng nội dung) |
| Đăng ký lại cùng nội dung | Trả lại ID cũ, thành version mới | ID mới, trừ khi subject khác vẫn giữ cùng nội dung (muốn giữ ID cũ phải đăng ký ở chế độ IMPORT với ID chỉ định) |

Lab K35 (subject `k35-value`, 2 version, topic có 2 record):

| Bước | Kết quả |
|---|---|
| Hard delete khi chưa soft delete | HTTP 404, mã 40405: `Subject 'k35-value' was not deleted first before being permanently deleted` |
| Soft delete | HTTP 200, trả `[1, 2]` |
| Sau soft delete: liệt kê version | HTTP 404, mã 40401 (subject không tồn tại) |
| Sau soft delete: `GET /schemas/ids/5` (ID của v1) | HTTP 200: vẫn tra được |
| Sau soft delete: consumer đọc 2 record cũ | Đọc được cả 2 |
| Đăng ký lại v1 sau soft delete | ID 5 (đúng ID cũ), thành version 3 |
| Hard delete | HTTP 200, trả `[1, 2, 3]` |
| Sau hard delete: `GET /schemas/ids/5` | HTTP 404, mã 40403 `Schema 5 not found` |
| Sau hard delete: consumer đọc 2 record cũ | Dừng ngay ở record đầu: `SerializationException: Error retrieving Avro value schema for id … id=5` |

Record trong Kafka vẫn còn nguyên sau hard delete, nhưng không còn ai giải mã được. Vì thế:

- Chỉ hard delete khi chắc không còn record nào (kể cả DLQ, bản sao ở cụm khác, file backup) dùng ID đó.
- Xóa schema **không** xóa dữ liệu cá nhân trong record. Yêu cầu xóa dữ liệu phải xử lý ở dữ liệu (tombstone + compaction, retention, mã hóa rồi hủy khóa).
- Xóa một version có thể làm version cũ hơn thành "mới nhất", đổi mốc so sánh của chế độ không transitive.

Một chi tiết từ việc ID toàn cục theo nội dung: hard delete một subject không xóa nội dung schema nếu subject khác vẫn dùng nó (lab K35 cố ý dùng schema riêng để tránh trường hợp này).

<span id="operations-ha-dr-va-security"></span>

## 11. Vận hành

<span id="high-availability-va-disaster-recovery"></span>

**Sẵn sàng và khôi phục:**

- Nhiều instance sau load balancer, cùng `schema.registry.group.id`, cùng cụm Kafka. Chỉ primary nhận lệnh ghi; primary chết thì instance khác được bầu.
- `_schemas` phải có RF 3 thật (mục 2) và **không bao giờ** đặt `cleanup.policy=delete`: mất topic này là mất mọi schema.
- Chép dữ liệu sang cụm khác (MM2) thì ID trong record phải còn ý nghĩa ở cụm đích: hoặc dùng chung một registry, hoặc chép registry giữ nguyên ID (Schema Linking, chế độ IMPORT). Hai registry độc lập cấp ID khác nhau cho cùng schema.
- Theo dõi: tỉ lệ lỗi và độ trễ API, số lần bị từ chối vì không tương thích, độ trễ đọc `_schemas`.

<span id="security"></span>

**Bảo mật:**

- TLS cho client tới registry; xác thực (Basic, mTLS, OAuth) và phân quyền: CI được đăng ký, ứng dụng chỉ được đọc, rất ít người được xóa hoặc đổi chế độ tương thích.
- ACL Kafka cho tài khoản registry trên `_schemas`.
- Schema tiết lộ cấu trúc nghiệp vụ (tên trường, kiểu); coi metadata registry là tài sản cần bảo vệ.

## 12. Vì sao thiết kế như vậy

| Lựa chọn | Lợi | Giá |
|---|---|---|
| ID 4 byte trong record thay vì cả schema | Record nhỏ; đổi schema không đổi định dạng byte | Đọc record phải tra được registry; mất schema là mất dữ liệu (lab K35) |
| ID toàn cục theo nội dung | Cùng schema dùng chung ID qua mọi subject (lab K33) | Hard delete không xóa nội dung đang được subject khác dùng |
| Lưu trong topic compact `_schemas` | Không cần database riêng; khôi phục bằng đọc lại topic | Độ bền bằng RF của topic; RF tự hạ khi ít broker (lab K33) |
| Kiểm tương thích lúc đăng ký | Chặn thay đổi phá vỡ trước khi có record | Mặc định chỉ so với phiên bản mới nhất (lab K34) |
| `auto.register.schemas=true` mặc định | Dễ bắt đầu | Ứng dụng tự đổi hợp đồng không qua duyệt (lab K35) |

<span id="trade-offs"></span>

## 13. Chọn cấu hình

| Mục tiêu | Cấu hình | Cái giá |
|---|---|---|
| Đổi schema không làm vỡ consumer đọc lại dữ liệu cũ | `BACKWARD_TRANSITIVE`, mọi trường có giá trị mặc định | Không bao giờ bỏ được mặc định của trường cũ |
| Nâng producer và consumer theo thứ tự tùy ý | `FULL_TRANSITIVE` | Chỉ thêm/xóa trường có mặc định |
| Hợp đồng có người duyệt | Producer `auto.register.schemas=false`, CI đăng ký, ứng dụng chỉ đọc | Thêm bước trong pipeline |
| Luôn dùng schema mới nhất đã duyệt | `use.latest.version=true` + `latest.compatibility.strict=true` | Đổi version là đổi hành vi producer ngay lập tức |
| Nhiều loại sự kiện một topic | `TopicRecordNameStrategy` hoặc union với reference | Consumer phải xử lý nhiều kiểu |

<span id="real-world-checklist-trien-khai"></span>

## 14. Bảng chẩn đoán

| Triệu chứng | Nguyên nhân thường gặp | Kiểm tra |
|---|---|---|
| Producer lỗi 409 khi gửi | Schema mới không tương thích với subject | `POST /compatibility/...?verbose=true` |
| Consumer lỗi "Schema not found" / 40403 | ID đã bị hard delete, hoặc record từ cụm khác dùng registry khác | `GET /schemas/ids/<id>`; nguồn của record |
| Consumer lỗi "Unknown magic byte" | Record không ghi bằng serializer của Confluent | 5 byte đầu của record |
| Subject có version không ai biết | `auto.register.schemas=true` ở một producer | `GET /subjects/<s>/versions`, ai có quyền ghi |
| Consumer cũ vỡ sau khi producer nâng cấp | Chế độ `BACKWARD` nhưng nâng producer trước | Thứ tự nâng cấp theo chế độ |
| Đọc lại từ đầu thì vỡ, đọc mới thì không | Chuỗi thay đổi chỉ qua chế độ không transitive | Đổi sang `*_TRANSITIVE`, kiểm lại với mọi version |
| Ứng dụng mới khởi động lỗi khi registry bảo trì | Cache rỗng | Sẵn sàng của registry |

Trình tự thêm trường `currency` vào `orders-value` an toàn:

1. Viết v2 với `currency` có giá trị mặc định; CI gọi API kiểm tương thích.
2. CI đăng ký v2 (producer không tự đăng ký).
3. Nâng consumer trước (chế độ `BACKWARD`): consumer mới đọc record v1 với `currency` = mặc định.
4. Nâng producer.
5. Theo dõi lỗi giải mã và lag; quay lui ứng dụng không cần xóa schema.

## 15. Kiểm tra hiểu bài (Feynman)

1. Giải thích cho người mới vì sao một record Avro không thể đọc được nếu mất schema.
2. Lab K33: vì sao hai subject khác nhau lại trả cùng ID?
3. Chế độ `BACKWARD`, thêm trường không có giá trị mặc định. Registry nói gì, và vì sao?
4. Chế độ `FORWARD`. Nâng producer hay consumer trước?
5. Vì sao lab K34 cho v3 qua `BACKWARD` nhưng không qua `BACKWARD_TRANSITIVE`?
6. **Dự đoán (chưa chạy trong lab):** producer đặt `auto.register.schemas=false` và `use.latest.version=false`, gửi record với schema chưa đăng ký. Chuyện gì xảy ra?
7. **Phát biểu sai:** "Hard delete schema là cách xóa dữ liệu cá nhân khỏi Kafka." Sai ở đâu?
8. **Đổi một dữ kiện:** lab K35, nếu schema của `k35` trùng nội dung với schema đã đăng ký ở `k33-value`, sau hard delete `k35-value` thì consumer có còn đọc được record cũ không?

**Sai câu nào thì đọc lại:** câu 1 → mục 4; câu 2 → mục 3; câu 3, 4, 5 → mục 6; câu 6 → mục 5; câu 7, 8 → mục 10.

??? note "Đáp án"
    1. Avro nhị phân không ghi tên trường hay kiểu: chỉ là các giá trị nối nhau. Phải có schema mới biết byte nào là trường nào, dài bao nhiêu. *(Đo được: lab K33, record chỉ 14 byte cho hai trường.)*
    2. ID là của **nội dung** schema, toàn cục; version mới là của subject. Cùng nội dung thì cùng ID. *(Đo được: lab K33.)*
    3. Không tương thích: consumer dùng schema mới đọc dữ liệu cũ không có trường đó và không có giá trị mặc định để điền. *(Đo được: lab K34.)*
    4. Producer trước: `FORWARD` bảo đảm consumer cũ đọc được dữ liệu mới. *(Cơ chế.)*
    5. Không transitive chỉ so với v2 (có `b`), nên v3 đọc được. Transitive so cả với v1 (không có `b`), v3 không có mặc định để điền. *(Đo được: lab K34.)*
    6. Serializer tra ID của schema đó, không thấy và không được đăng ký, nên `send` thất bại với lỗi từ registry. *(Suy luận từ tài liệu serializer; lab chỉ đo `auto.register.schemas` mặc định.)*
    7. Hard delete xóa schema, không xóa record. Record vẫn nằm trong topic, chỉ là không còn giải mã được bằng registry đó; ai có schema (bản sao, cache, code sinh sẵn) vẫn đọc được. *(Đo được: lab K35, record vẫn còn trong topic.)*
    8. Có: ID là của nội dung, `k33-value` vẫn dùng nội dung đó nên `GET /schemas/ids/<id>` vẫn trả về. *(Suy luận từ cơ chế ID theo nội dung; lab K35 cố ý tránh trường hợp này.)*

**Sau khi đối chiếu:** nếu sai câu 3 hoặc 5, chạy lại K34 và đọc `matrix` trong `result.json`.

## 16. Thử trên máy

```bash
python docs/kafka/labs/run_eco_lab.py --run --only K33,K34,K35 --output artifacts/runs/<run-id>
```

Thử thêm một ứng viên vào `candidates` của K34, ví dụ đổi `amount` từ `double` sang `["null","double"]`, để xem union với `null` qua chế độ nào.

!!! note "Registry khác khác gì"
    - Định dạng 5 byte (magic `0x00` + ID 4 byte) là của serializer Confluent, không phải chuẩn chung. Apicurio Registry và AWS Glue Schema Registry có serializer và định dạng byte riêng; Apicurio có thêm lớp API tương thích Confluent.
    - Mặc định `BACKWARD` là của Confluent Schema Registry; registry khác có thể mặc định khác.

<span id="nguon-chinh-thuc"></span>

<span id="ghi-chu-chu-e-tiep-theo"></span>

## Học tiếp

- [ksqlDB](ksqldb.md): dùng schema trong registry để suy ra cột.
- [Kafka Connect](../streams/connect.md): converter Avro/Protobuf dùng registry.
- [Event-driven architecture](../patterns/event_driven_architecture.md): thiết kế sự kiện và hợp đồng giữa các đội.
- [Java messaging](../../java/core/messaging.md): cấu hình serializer trong Spring.
