package lab;

import org.apache.kafka.clients.consumer.ConsumerConfig;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.consumer.KafkaConsumer;
import org.apache.kafka.clients.producer.KafkaProducer;
import org.apache.kafka.clients.producer.ProducerConfig;
import org.apache.kafka.clients.producer.ProducerRecord;
import org.apache.kafka.clients.producer.RecordMetadata;
import org.apache.kafka.common.PartitionInfo;
import org.apache.kafka.common.TopicPartition;
import org.apache.kafka.common.serialization.ByteArrayDeserializer;
import org.apache.kafka.common.serialization.ByteArraySerializer;
import org.apache.kafka.common.serialization.StringDeserializer;
import org.apache.kafka.common.serialization.StringSerializer;

import java.time.Duration;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Client steps for the operations lab (K38-K41). Every subcommand prints key=value lines.
 *
 *   probe  BOOT USER PASS MODE TOPIC [GROUP_OR_TXID]   MODE produce | idem | txn | consume; USER "-" = no SASL
 *   size   BOOT TOPIC RECORD_BYTES MAX_REQUEST_SIZE    one record of RECORD_BYTES; prints result
 *   fetch  BOOT TOPIC MAX_PARTITION_FETCH_BYTES        reads the topic from the start; prints count and largest record
 *   skew   BOOT TOPIC N HOT_PERCENT                    N records, HOT_PERCENT of them with key "hot"
 *   drain  BOOT TOPIC GROUP CONSUMERS MICROS_PER_RECORD   a group of CONSUMERS threads; per-consumer partitions, count, finish time
 */
public class OpsLab {
    static void out(String k, Object v) { System.out.println(k + "=" + v); System.out.flush(); }

    public static void main(String[] a) {
        try {
            switch (a[0]) {
                case "probe" -> probe(a[1], a[2], a[3], a[4], a[5], a.length > 6 ? a[6] : null);
                case "size" -> size(a[1], a[2], Integer.parseInt(a[3]), Integer.parseInt(a[4]));
                case "fetch" -> fetch(a[1], a[2], Integer.parseInt(a[3]));
                case "skew" -> skew(a[1], a[2], Integer.parseInt(a[3]), Integer.parseInt(a[4]));
                case "drain" -> drain(a[1], a[2], a[3], Integer.parseInt(a[4]), Integer.parseInt(a[5]));
                default -> throw new IllegalArgumentException(a[0]);
            }
        } catch (Throwable e) {
            out("main_error", err(e));
            System.exit(2);
        }
        System.exit(0);
    }

    static String err(Throwable e) {
        Throwable c = e;
        while (c.getCause() != null && c.getCause() != c) c = c.getCause();
        String m = String.valueOf(c.getMessage()).replace('\n', ' ');
        return c.getClass().getSimpleName() + ": " + (m.length() > 260 ? m.substring(0, 260) : m);
    }

    static Map<String, Object> base(String boot, String user, String pass) {
        Map<String, Object> p = new HashMap<>();
        p.put("bootstrap.servers", boot);
        if (user != null && !user.equals("-")) {
            p.put("security.protocol", "SASL_PLAINTEXT");
            p.put("sasl.mechanism", "SCRAM-SHA-512");
            p.put("sasl.jaas.config", "org.apache.kafka.common.security.scram.ScramLoginModule required username=\""
                    + user + "\" password=\"" + pass + "\";");
        }
        return p;
    }

    // ---------------- K38 ----------------
    static void probe(String boot, String user, String pass, String mode, String topic, String extra) {
        Map<String, Object> p = base(boot, user, pass);
        try {
            switch (mode) {
                case "produce", "idem", "txn" -> {
                    p.put(ProducerConfig.KEY_SERIALIZER_CLASS_CONFIG, StringSerializer.class.getName());
                    p.put(ProducerConfig.VALUE_SERIALIZER_CLASS_CONFIG, StringSerializer.class.getName());
                    p.put(ProducerConfig.MAX_BLOCK_MS_CONFIG, 15000);
                    p.put(ProducerConfig.DELIVERY_TIMEOUT_MS_CONFIG, 15000);
                    p.put(ProducerConfig.REQUEST_TIMEOUT_MS_CONFIG, 10000);
                    if (mode.equals("produce")) p.put(ProducerConfig.ENABLE_IDEMPOTENCE_CONFIG, false);
                    if (mode.equals("txn")) p.put(ProducerConfig.TRANSACTIONAL_ID_CONFIG, extra);
                    try (KafkaProducer<String, String> pr = new KafkaProducer<>(p)) {
                        if (mode.equals("txn")) { pr.initTransactions(); pr.beginTransaction(); }
                        pr.send(new ProducerRecord<>(topic, "k", "v")).get();
                        if (mode.equals("txn")) pr.commitTransaction();
                    }
                }
                case "consume" -> {
                    p.put(ConsumerConfig.KEY_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class.getName());
                    p.put(ConsumerConfig.VALUE_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class.getName());
                    p.put(ConsumerConfig.GROUP_ID_CONFIG, extra);
                    p.put(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "earliest");
                    p.put(ConsumerConfig.ENABLE_AUTO_COMMIT_CONFIG, false);
                    try (KafkaConsumer<String, String> c = new KafkaConsumer<>(p)) {
                        c.subscribe(List.of(topic));
                        int n = 0;
                        long t = System.currentTimeMillis();
                        while (n == 0 && System.currentTimeMillis() - t < 15000) n += c.poll(Duration.ofMillis(500)).count();
                        out("records", n);
                        c.commitSync(Duration.ofSeconds(10));
                    }
                }
                default -> throw new IllegalArgumentException(mode);
            }
            out("result", "ok");
        } catch (Exception e) {
            out("result", err(e));
        }
    }

    // ---------------- K40 ----------------
    static void size(String boot, String topic, int bytes, int maxRequest) {
        Map<String, Object> p = base(boot, "-", null);
        p.put(ProducerConfig.KEY_SERIALIZER_CLASS_CONFIG, ByteArraySerializer.class.getName());
        p.put(ProducerConfig.VALUE_SERIALIZER_CLASS_CONFIG, ByteArraySerializer.class.getName());
        p.put(ProducerConfig.MAX_REQUEST_SIZE_CONFIG, maxRequest);
        p.put(ProducerConfig.DELIVERY_TIMEOUT_MS_CONFIG, 20000);
        p.put(ProducerConfig.REQUEST_TIMEOUT_MS_CONFIG, 10000);
        byte[] value = new byte[bytes];
        new Random(42).nextBytes(value);                // incompressible
        try (KafkaProducer<byte[], byte[]> pr = new KafkaProducer<>(p)) {
            RecordMetadata md = pr.send(new ProducerRecord<>(topic, value)).get();
            out("result", "ok");
            out("offset", md.offset());
        } catch (Exception e) {
            out("result", err(e));
        }
    }

    static void fetch(String boot, String topic, int maxPartitionFetch) {
        Map<String, Object> p = base(boot, "-", null);
        p.put(ConsumerConfig.KEY_DESERIALIZER_CLASS_CONFIG, ByteArrayDeserializer.class.getName());
        p.put(ConsumerConfig.VALUE_DESERIALIZER_CLASS_CONFIG, ByteArrayDeserializer.class.getName());
        p.put(ConsumerConfig.MAX_PARTITION_FETCH_BYTES_CONFIG, maxPartitionFetch);
        try (KafkaConsumer<byte[], byte[]> c = new KafkaConsumer<>(p)) {
            TopicPartition tp = new TopicPartition(topic, 0);
            c.assign(List.of(tp));
            c.seekToBeginning(List.of(tp));
            long end = c.endOffsets(List.of(tp)).get(tp);
            int n = 0, largest = 0;
            long t = System.currentTimeMillis();
            while (c.position(tp) < end && System.currentTimeMillis() - t < 20000)
                for (ConsumerRecord<byte[], byte[]> r : c.poll(Duration.ofMillis(500))) { n++; largest = Math.max(largest, r.value().length); }
            out("records", n);
            out("largest_bytes", largest);
            out("result", "ok");
        } catch (Exception e) {
            out("result", err(e));
        }
    }

    // ---------------- K41 ----------------
    static void skew(String boot, String topic, int n, int hotPercent) throws Exception {
        Map<String, Object> p = base(boot, "-", null);
        p.put(ProducerConfig.KEY_SERIALIZER_CLASS_CONFIG, StringSerializer.class.getName());
        p.put(ProducerConfig.VALUE_SERIALIZER_CLASS_CONFIG, StringSerializer.class.getName());
        Random rnd = new Random(7);
        Map<Integer, Long> perPartition = new TreeMap<>();
        int hotPartition = -1;
        try (KafkaProducer<String, String> pr = new KafkaProducer<>(p)) {
            List<java.util.concurrent.Future<RecordMetadata>> fs = new ArrayList<>();
            for (int i = 0; i < n; i++) {
                String key = rnd.nextInt(100) < hotPercent ? "hot" : "u" + rnd.nextInt(100_000);
                fs.add(pr.send(new ProducerRecord<>(topic, key, "v" + i)));
            }
            pr.flush();
            for (var f : fs) perPartition.merge(f.get().partition(), 1L, Long::sum);
            hotPartition = pr.partitionsFor(topic).size() > 0
                    ? pr.send(new ProducerRecord<>(topic, "hot", "probe")).get().partition() : -1;
        }
        out("per_partition", perPartition);
        out("hot_partition", hotPartition);
    }

    static void drain(String boot, String topic, String group, int consumers, int microsPerRecord) throws Exception {
        long t0 = System.currentTimeMillis();
        Map<String, Object> results = new ConcurrentHashMap<>();
        AtomicLong lastRecordAt = new AtomicLong();
        CountDownLatch done = new CountDownLatch(consumers);
        long end;
        Map<String, Object> pc = base(boot, "-", null);
        pc.put(ConsumerConfig.KEY_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class.getName());
        pc.put(ConsumerConfig.VALUE_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class.getName());
        try (KafkaConsumer<String, String> probe = new KafkaConsumer<>(pc)) {
            List<TopicPartition> tps = new ArrayList<>();
            for (PartitionInfo pi : probe.partitionsFor(topic)) tps.add(new TopicPartition(topic, pi.partition()));
            end = probe.endOffsets(tps).values().stream().mapToLong(Long::longValue).sum();
        }
        AtomicLong total = new AtomicLong();
        for (int i = 0; i < consumers; i++) {
            final int id = i;
            new Thread(() -> {
                Map<String, Object> p = new HashMap<>(pc);
                p.put(ConsumerConfig.GROUP_ID_CONFIG, group);
                p.put(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "earliest");
                p.put(ConsumerConfig.MAX_POLL_RECORDS_CONFIG, 200);
                long count = 0, lastAt = 0;
                Set<Integer> parts = new TreeSet<>();
                try (KafkaConsumer<String, String> c = new KafkaConsumer<>(p)) {
                    c.subscribe(List.of(topic));
                    long idleSince = System.currentTimeMillis();
                    while (System.currentTimeMillis() - idleSince < 8000 && total.get() < end) {
                        var recs = c.poll(Duration.ofMillis(200));
                        if (!recs.isEmpty()) idleSince = System.currentTimeMillis();
                        for (var r : recs) {
                            long until = System.nanoTime() + microsPerRecord * 1000L;
                            while (System.nanoTime() < until) Thread.onSpinWait();
                            count++;
                            parts.add(r.partition());
                            lastAt = System.currentTimeMillis() - t0;
                            total.incrementAndGet();
                        }
                    }
                    // keep polling a little so the group stays stable until everyone is done
                    while (total.get() < end && System.currentTimeMillis() - t0 < 300_000) c.poll(Duration.ofMillis(200));
                }
                results.put("c" + id, "partitions=" + parts + " records=" + count + " last_record_ms=" + lastAt);
                done.countDown();
            }).start();
        }
        done.await();
        new TreeMap<>(results).forEach(OpsLab::out);
        out("total", total.get());
        out("end_offsets_sum", end);
        out("wall_ms", System.currentTimeMillis() - t0);
    }
}
