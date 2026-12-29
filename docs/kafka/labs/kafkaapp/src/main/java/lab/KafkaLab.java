package lab;

import org.apache.kafka.clients.admin.Admin;
import org.apache.kafka.clients.admin.AdminClientConfig;
import org.apache.kafka.clients.admin.LogDirDescription;
import org.apache.kafka.clients.admin.NewPartitions;
import org.apache.kafka.clients.admin.NewTopic;
import org.apache.kafka.clients.admin.OffsetSpec;
import org.apache.kafka.clients.admin.ReplicaInfo;
import org.apache.kafka.clients.consumer.ConsumerConfig;
import org.apache.kafka.clients.consumer.ConsumerRebalanceListener;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.consumer.ConsumerRecords;
import org.apache.kafka.clients.consumer.KafkaConsumer;
import org.apache.kafka.clients.consumer.OffsetAndMetadata;
import org.apache.kafka.clients.producer.KafkaProducer;
import org.apache.kafka.clients.producer.ProducerConfig;
import org.apache.kafka.clients.producer.ProducerRecord;
import org.apache.kafka.clients.producer.RecordMetadata;
import org.apache.kafka.common.Metric;
import org.apache.kafka.common.MetricName;
import org.apache.kafka.common.TopicPartition;
import org.apache.kafka.common.serialization.StringDeserializer;
import org.apache.kafka.common.serialization.StringSerializer;

import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Kafka 4.4 client experiments K1-K12. Each experiment prints a "@@Kn" header and key=value lines.
 * The broker address comes from the KAFKA environment variable.
 */
public class KafkaLab {
    static final String BOOT = System.getenv().getOrDefault("KAFKA", "localhost:9092");

    public static void main(String[] args) throws Exception {
        List<String> only = args.length > 0 ? Arrays.asList(args) : List.of();
        Map<String, Callable<Void>> all = new LinkedHashMap<>();
        all.put("K1", () -> { k1Batching(); return null; });
        all.put("K2", () -> { k2Idempotence(); return null; });
        all.put("K3", () -> { k3Partitioning(); return null; });
        all.put("K4", () -> { k4MaxBlock(); return null; });
        all.put("K5", () -> { k5Compression(); return null; });
        all.put("K6", () -> { k6Transactions(); return null; });
        all.put("K7", () -> { k7CommitCrash(); return null; });
        all.put("K8", () -> { k8MaxPollInterval(); return null; });
        all.put("K9", () -> { k9Rebalance(); return null; });
        all.put("K10", () -> { k10MoreConsumers(); return null; });
        all.put("K11", () -> { k11OffsetReset(); return null; });
        all.put("K12", () -> { k12StaticMembership(); return null; });
        for (var e : all.entrySet()) {
            if (!only.isEmpty() && !only.contains(e.getKey())) continue;
            System.out.println("@@" + e.getKey());
            long wall0 = System.currentTimeMillis(), mono0 = System.nanoTime();
            try {
                e.getValue().call();
            } catch (Throwable t) {
                System.out.println("error=" + t.getClass().getName() + ": " + t.getMessage());
            }
            // the clients time timeouts with the wall clock; a jump of the VM clock shows up as a difference here
            out("_elapsed_wall_ms", System.currentTimeMillis() - wall0);
            out("_elapsed_monotonic_ms", (System.nanoTime() - mono0) / 1_000_000);
            System.out.flush();
        }
        System.out.println("@@END");
    }

    // ---------- helpers ----------
    static void out(String k, Object v) { System.out.println(k + "=" + v); }

    static Admin admin() {
        return Admin.create(Map.of(AdminClientConfig.BOOTSTRAP_SERVERS_CONFIG, BOOT));
    }

    static void topic(String name, int partitions, Map<String, String> cfg) throws Exception {
        try (Admin a = admin()) {
            a.createTopics(List.of(new NewTopic(name, partitions, (short) 1).configs(cfg))).all().get();
            // wait until every partition has a leader, so a producer started right away does not race the metadata
            long end = System.currentTimeMillis() + 30000;
            while (System.currentTimeMillis() < end) {
                var d = a.describeTopics(List.of(name)).allTopicNames().get().get(name);
                if (d.partitions().size() == partitions && d.partitions().stream().allMatch(pi -> pi.leader() != null)) break;
                Thread.sleep(100);
            }
        }
    }

    static KafkaProducer<String, String> producer(Map<String, Object> extra) {
        Map<String, Object> p = new HashMap<>();
        p.put(ProducerConfig.BOOTSTRAP_SERVERS_CONFIG, BOOT);
        p.put(ProducerConfig.KEY_SERIALIZER_CLASS_CONFIG, StringSerializer.class.getName());
        p.put(ProducerConfig.VALUE_SERIALIZER_CLASS_CONFIG, StringSerializer.class.getName());
        p.putAll(extra);
        return new KafkaProducer<>(p);
    }

    static KafkaConsumer<String, String> consumer(String group, Map<String, Object> extra) {
        Map<String, Object> p = new HashMap<>();
        p.put(ConsumerConfig.BOOTSTRAP_SERVERS_CONFIG, BOOT);
        if (group != null) p.put(ConsumerConfig.GROUP_ID_CONFIG, group);
        p.put(ConsumerConfig.KEY_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class.getName());
        p.put(ConsumerConfig.VALUE_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class.getName());
        p.putAll(extra);
        return new KafkaConsumer<>(p);
    }

    static double metric(KafkaProducer<?, ?> p, String name) {
        for (Map.Entry<MetricName, ? extends Metric> e : p.metrics().entrySet()) {
            if (e.getKey().name().equals(name) && e.getKey().group().equals("producer-metrics")) {
                Object v = e.getValue().metricValue();
                return v instanceof Number n ? n.doubleValue() : Double.NaN;
            }
        }
        return Double.NaN;
    }

    static String value(int size) {
        return "x".repeat(size);
    }

    static void fill(String topic, int n) throws Exception {
        try (var p = producer(Map.of())) {
            for (int i = 0; i < n; i++) p.send(new ProducerRecord<>(topic, "k" + i, "v" + i));
            p.flush();
        }
    }

    /** Reads a whole topic from the beginning without a group and returns the values. */
    static List<ConsumerRecord<String, String>> readAll(String topic, String isolation) {
        List<ConsumerRecord<String, String>> got = new ArrayList<>();
        try (var c = consumer(null, Map.of(ConsumerConfig.ISOLATION_LEVEL_CONFIG, isolation,
                ConsumerConfig.ENABLE_AUTO_COMMIT_CONFIG, false))) {
            List<TopicPartition> tps = c.partitionsFor(topic).stream().map(i -> new TopicPartition(topic, i.partition())).toList();
            c.assign(tps);
            c.seekToBeginning(tps);
            long idle = System.currentTimeMillis();
            while (System.currentTimeMillis() - idle < 3000) {
                ConsumerRecords<String, String> rs = c.poll(Duration.ofMillis(200));
                if (!rs.isEmpty()) idle = System.currentTimeMillis();
                rs.forEach(got::add);
            }
        }
        return got;
    }

    // ---------- K1: batching, linger.ms and latency ----------
    static void k1Batching() throws Exception {
        for (int linger : new int[]{0, 5, 50}) {
            String t = "k1-l" + linger;
            topic(t, 1, Map.of());
            try (var p = producer(Map.of(ProducerConfig.LINGER_MS_CONFIG, linger))) {
                p.send(new ProducerRecord<>(t, "warm", "warm")).get();
                long t0 = System.nanoTime();
                for (int i = 0; i < 20_000; i++) p.send(new ProducerRecord<>(t, null, value(100)));
                p.flush();
                long ms = (System.nanoTime() - t0) / 1_000_000;
                out("linger" + linger + ".burst_20000_elapsed_ms", ms);
                out("linger" + linger + ".batch_size_avg_bytes", Math.round(metric(p, "batch-size-avg")));
                out("linger" + linger + ".records_per_request_avg", Math.round(metric(p, "records-per-request-avg")));
                out("linger" + linger + ".request_total", Math.round(metric(p, "request-total")));
            }
            try (var p = producer(Map.of(ProducerConfig.LINGER_MS_CONFIG, linger))) {
                p.send(new ProducerRecord<>(t, "warm", "warm")).get();
                List<Long> lat = new ArrayList<>();
                for (int i = 0; i < 30; i++) {
                    long t0 = System.nanoTime();
                    p.send(new ProducerRecord<>(t, null, value(100))).get();
                    lat.add((System.nanoTime() - t0) / 1_000);
                    Thread.sleep(20);
                }
                Collections.sort(lat);
                out("linger" + linger + ".single_send_get_p50_ms", String.format(Locale.ROOT, "%.1f", lat.get(15) / 1000.0));
            }
        }
        // a steady 1 record per ms: here linger.ms, not batch.size, decides how many records share a request
        for (int linger : new int[]{0, 5, 50}) {
            String t = "k1-steady-l" + linger;
            topic(t, 1, Map.of());
            try (var p = producer(Map.of(ProducerConfig.LINGER_MS_CONFIG, linger))) {
                p.send(new ProducerRecord<>(t, "warm", "warm")).get();
                long start = System.nanoTime();
                for (int i = 0; i < 3000; i++) {
                    while (System.nanoTime() - start < i * 1_000_000L) Thread.onSpinWait();
                    p.send(new ProducerRecord<>(t, null, value(100)));
                }
                p.flush();
                out("steady_l" + linger + ".records_per_request_avg", String.format(Locale.ROOT, "%.1f", metric(p, "records-per-request-avg")));
                out("steady_l" + linger + ".request_total", Math.round(metric(p, "request-total")));
                out("steady_l" + linger + ".record_queue_time_avg_ms", String.format(Locale.ROOT, "%.1f", metric(p, "record-queue-time-avg")));
            }
        }
        // in a burst batch.size is the limit; a bigger batch.size means fewer, larger requests
        topic("k1-bs128k", 1, Map.of());
        try (var p = producer(Map.of(ProducerConfig.LINGER_MS_CONFIG, 50, ProducerConfig.BATCH_SIZE_CONFIG, 131072))) {
            p.send(new ProducerRecord<>("k1-bs128k", "warm", "warm")).get();
            for (int i = 0; i < 20_000; i++) p.send(new ProducerRecord<>("k1-bs128k", null, value(100)));
            p.flush();
            out("burst_batch128k_linger50.batch_size_avg_bytes", Math.round(metric(p, "batch-size-avg")));
            out("burst_batch128k_linger50.request_total", Math.round(metric(p, "request-total")));
        }
        out("default_linger_ms", new ProducerConfig(ser()).getLong(ProducerConfig.LINGER_MS_CONFIG));
        out("default_batch_size", new ProducerConfig(ser()).getInt(ProducerConfig.BATCH_SIZE_CONFIG));
    }

    // ---------- K2: which settings switch idempotence off ----------
    static Map<String, Object> ser() {
        return Map.of(ProducerConfig.BOOTSTRAP_SERVERS_CONFIG, BOOT,
                ProducerConfig.KEY_SERIALIZER_CLASS_CONFIG, StringSerializer.class,
                ProducerConfig.VALUE_SERIALIZER_CLASS_CONFIG, StringSerializer.class);
    }

    static String idem(String label, Map<String, Object> extra) {
        Map<String, Object> m = new HashMap<>(ser());
        m.putAll(extra);
        try {
            ProducerConfig c = new ProducerConfig(m);
            return "created, enable.idempotence=" + c.getBoolean(ProducerConfig.ENABLE_IDEMPOTENCE_CONFIG)
                    + ", acks=" + c.getString(ProducerConfig.ACKS_CONFIG);
        } catch (Exception e) {
            return "rejected: " + e.getClass().getSimpleName() + ": " + e.getMessage();
        }
    }

    static void k2Idempotence() throws Exception {
        out("defaults", idem("defaults", Map.of()));
        out("acks_1_only", idem("acks1", Map.of(ProducerConfig.ACKS_CONFIG, "1")));
        out("retries_0_only", idem("retries0", Map.of(ProducerConfig.RETRIES_CONFIG, 0)));
        out("max_in_flight_10_only", idem("mif10", Map.of(ProducerConfig.MAX_IN_FLIGHT_REQUESTS_PER_CONNECTION, 10)));
        out("acks_1_with_idempotence_true", idem("acks1+idem", Map.of(ProducerConfig.ACKS_CONFIG, "1", ProducerConfig.ENABLE_IDEMPOTENCE_CONFIG, true)));
        out("max_in_flight_10_with_idempotence_false", idem("mif10-idem", Map.of(ProducerConfig.MAX_IN_FLIGHT_REQUESTS_PER_CONNECTION, 10, ProducerConfig.ENABLE_IDEMPOTENCE_CONFIG, false)));
        // write one batch with each producer so the runner can read the producerId from the log with kafka-dump-log
        topic("k2-default", 1, Map.of());
        topic("k2-acks1", 1, Map.of());
        try (var p = producer(Map.of())) { p.send(new ProducerRecord<>("k2-default", "a", "default")).get(); }
        try (var p = producer(Map.of(ProducerConfig.ACKS_CONFIG, "1"))) { p.send(new ProducerRecord<>("k2-acks1", "a", "acks1")).get(); }
        out("written", "k2-default,k2-acks1");
    }

    // ---------- K3: key hashing, adding partitions, null keys ----------
    static void k3Partitioning() throws Exception {
        topic("k3", 6, Map.of());
        Map<String, Integer> before = new HashMap<>();
        try (var p = producer(Map.of())) {
            for (int i = 0; i < 1000; i++) {
                String k = "customer-" + i;
                before.put(k, p.send(new ProducerRecord<>("k3", k, "v")).get().partition());
            }
            String k = "customer-42";
            Set<Integer> same = new HashSet<>();
            for (int i = 0; i < 20; i++) same.add(p.send(new ProducerRecord<>("k3", k, "again" + i)).get().partition());
            out("same_key_20_sends_distinct_partitions", same.size());
        }
        try (Admin a = admin()) {
            a.createPartitions(Map.of("k3", NewPartitions.increaseTo(12))).all().get();
        }
        Thread.sleep(2000);
        int moved = 0;
        try (var p = producer(Map.of())) {
            for (var e : before.entrySet()) {
                int now = p.send(new ProducerRecord<>("k3", e.getKey(), "v2")).get().partition();
                if (now != e.getValue()) moved++;
            }
        }
        out("keys_moved_after_6_to_12_partitions", moved + "/1000");

        topic("k3n", 6, Map.of());
        // delivery.timeout.ms 35 s instead of 120 s (it must be >= linger.ms + request.timeout.ms): r2, r3 and smoke5 saw one partition's batch never sent (cause not found);
        // a failed send is counted instead of aborting the measurement
        try (var p = producer(Map.of(ProducerConfig.DELIVERY_TIMEOUT_MS_CONFIG, 35000))) {
            List<Future<RecordMetadata>> fs = new ArrayList<>();
            for (int i = 0; i < 6000; i++) fs.add(p.send(new ProducerRecord<>("k3n", null, value(100))));
            p.flush();
            int[] per = new int[6];
            int runs = 0, prev = -1, failed = 0, acked = 0;
            String failure = "";
            for (Future<RecordMetadata> f : fs) {
                int part;
                try {
                    part = f.get().partition();
                } catch (ExecutionException e) {
                    failed++;
                    failure = e.getCause().getClass().getSimpleName() + ": " + firstLine(e.getCause().getMessage());
                    continue;
                }
                acked++;
                per[part]++;
                if (part != prev) runs++;
                prev = part;
            }
            out("null_key_per_partition", Arrays.toString(per));
            out("null_key_runs", runs);
            out("null_key_avg_run_length", acked / Math.max(1, runs));
            out("null_key_failed_sends", failed);
            if (failed > 0) out("null_key_failure", failure);
        }
    }

    // ---------- K4: send() blocks for max.block.ms when metadata is missing ----------
    static void k4MaxBlock() throws Exception {
        try (var p = producer(Map.of(ProducerConfig.MAX_BLOCK_MS_CONFIG, 3000))) {
            long t0 = System.nanoTime(), w0 = System.currentTimeMillis();
            Future<RecordMetadata> f = p.send(new ProducerRecord<>("k4-missing-topic", "k", "v"));
            long sendMs = (System.nanoTime() - t0) / 1_000_000;
            out("send_call_returned_after_ms", sendMs);
            // the producer times max.block.ms with the wall clock, so a VM clock jump shortens the measured wait
            out("send_call_returned_after_wall_ms", System.currentTimeMillis() - w0);
            try {
                f.get();
                out("future", "succeeded");
            } catch (ExecutionException e) {
                out("future_failed_with", e.getCause().getClass().getName() + ": " + e.getCause().getMessage());
            }
        }
    }

    // ---------- K5: compression codecs, bytes on the broker ----------
    static void k5Compression() throws Exception {
        String[] codecs = {"none", "gzip", "snappy", "lz4", "zstd"};
        int n = 50_000;
        Random r = new Random(7);
        List<String> values = new ArrayList<>();
        String[] status = {"NEW", "PAID", "SHIPPED", "CANCELLED"};
        for (int i = 0; i < n; i++) {
            values.add(String.format(Locale.ROOT,
                    "{\"orderId\":%d,\"customerId\":\"customer-%d\",\"status\":\"%s\",\"amount\":%.2f,\"currency\":\"VND\",\"channel\":\"web\",\"createdAt\":\"2026-12-29T10:%02d:%02dZ\"}",
                    1_000_000 + i, r.nextInt(5000), status[r.nextInt(4)], r.nextDouble() * 1_000_000, r.nextInt(60), r.nextInt(60)));
        }
        long raw = values.stream().mapToLong(String::length).sum();
        out("records", n);
        out("raw_value_bytes", raw);
        for (String c : codecs) {
            String t = "k5-" + c;
            topic(t, 1, Map.of());
            try (var p = producer(Map.of(ProducerConfig.COMPRESSION_TYPE_CONFIG, c))) {
                long t0 = System.nanoTime();
                for (String v : values) p.send(new ProducerRecord<>(t, null, v));
                p.flush();
                out(c + ".produce_ms", (System.nanoTime() - t0) / 1_000_000);
                out(c + ".compression_rate_avg", String.format(Locale.ROOT, "%.3f", metric(p, "compression-rate-avg")));
            }
        }
        Thread.sleep(1000);
        try (Admin a = admin()) {
            Map<Integer, Map<String, LogDirDescription>> d = a.describeLogDirs(List.of(1)).allDescriptions().get();
            for (LogDirDescription ld : d.get(1).values()) {
                for (Map.Entry<TopicPartition, ReplicaInfo> e : ld.replicaInfos().entrySet()) {
                    if (e.getKey().topic().startsWith("k5-")) out(e.getKey().topic().substring(3) + ".log_bytes", e.getValue().size());
                }
            }
        }
    }

    // ---------- K6: transactions, control markers, last stable offset ----------
    static void k6Transactions() throws Exception {
        topic("k6", 1, Map.of());
        try (var p = producer(Map.of(ProducerConfig.TRANSACTIONAL_ID_CONFIG, "k6-tx"))) {
            p.initTransactions();
            for (String outcome : new String[]{"commit", "abort", "commit"}) {
                p.beginTransaction();
                for (int i = 0; i < 10; i++) p.send(new ProducerRecord<>("k6", "k", outcome + "-" + i));
                p.flush();
                if (outcome.equals("commit")) p.commitTransaction(); else p.abortTransaction();
            }
        }
        var unc = readAll("k6", "read_uncommitted");
        var com = readAll("k6", "read_committed");
        out("read_uncommitted_records", unc.size());
        out("read_committed_records", com.size());
        out("read_committed_offsets", com.stream().map(ConsumerRecord::offset).toList());
        try (Admin a = admin()) {
            TopicPartition tp = new TopicPartition("k6", 0);
            out("end_offset", a.listOffsets(Map.of(tp, OffsetSpec.latest())).partitionResult(tp).get().offset());
        }
        // an open transaction holds back read_committed consumers, even for records written later outside any transaction
        topic("k6b", 1, Map.of());
        var tx = producer(Map.of(ProducerConfig.TRANSACTIONAL_ID_CONFIG, "k6b-tx"));
        tx.initTransactions();
        tx.beginTransaction();
        for (int i = 0; i < 5; i++) tx.send(new ProducerRecord<>("k6b", "k", "open-" + i));
        tx.flush();
        try (var p = producer(Map.of())) {
            for (int i = 0; i < 5; i++) p.send(new ProducerRecord<>("k6b", "k", "plain-" + i)).get();
        }
        out("open_tx.read_uncommitted_records", readAll("k6b", "read_uncommitted").size());
        out("open_tx.read_committed_records", readAll("k6b", "read_committed").size());
        tx.abortTransaction();
        tx.close();
        out("after_abort.read_committed_records", readAll("k6b", "read_committed").size());
    }

    // ---------- K7: where the commit sits decides loss or duplication ----------
    static Map<String, Object> crashy() {
        return Map.of(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "earliest",
                ConsumerConfig.MAX_POLL_RECORDS_CONFIG, 100,
                ConsumerConfig.MAX_POLL_INTERVAL_MS_CONFIG, 4000,
                ConsumerConfig.SESSION_TIMEOUT_MS_CONFIG, 6000,
                ConsumerConfig.HEARTBEAT_INTERVAL_MS_CONFIG, 1000);
    }

    static List<ConsumerRecord<String, String>> pollSome(KafkaConsumer<String, String> c) {
        long end = System.currentTimeMillis() + 15000;
        while (System.currentTimeMillis() < end) {
            var rs = c.poll(Duration.ofMillis(300));
            if (!rs.isEmpty()) {
                List<ConsumerRecord<String, String>> l = new ArrayList<>();
                rs.forEach(l::add);
                return l;
            }
        }
        return List.of();
    }

    static void k7Case(String name, String commitMode) throws Exception {
        String topic = "k7-" + name, group = "g7-" + name;
        topic(topic, 1, Map.of());
        fill(topic, 1000);
        Map<String, Object> a = new HashMap<>(crashy());
        a.put(ConsumerConfig.ENABLE_AUTO_COMMIT_CONFIG, commitMode.equals("auto"));
        Set<String> processedByA = new HashSet<>();
        var ca = consumer(group, a);
        ca.subscribe(List.of(topic));
        var first = pollSome(ca);
        switch (commitMode) {
            case "auto" -> first.forEach(r -> processedByA.add(r.value()));             // processed, auto-commit not yet due
            case "commit-first" -> ca.commitSync();                                       // committed, then crash before processing
            case "process-then-commit" -> {
                first.forEach(r -> processedByA.add(r.value()));
                ca.commitSync();
                pollSome(ca).forEach(r -> processedByA.add(r.value()));                   // second batch processed, crash before its commit
            }
        }
        // "crash": stop calling poll and never close; the member is removed after max.poll.interval.ms
        Thread.sleep(9000);
        Set<String> seenByB = new HashSet<>();
        try (var cb = consumer(group, Map.of(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "earliest", ConsumerConfig.ENABLE_AUTO_COMMIT_CONFIG, false))) {
            cb.subscribe(List.of(topic));
            long idle = System.currentTimeMillis();
            while (System.currentTimeMillis() - idle < 5000) {
                var rs = cb.poll(Duration.ofMillis(300));
                if (!rs.isEmpty()) idle = System.currentTimeMillis();
                rs.forEach(r -> seenByB.add(r.value()));
            }
        }
        try { ca.close(Duration.ZERO); } catch (Exception ignored) { }
        Set<String> dup = new HashSet<>(processedByA);
        dup.retainAll(seenByB);
        Set<String> union = new HashSet<>(processedByA);
        union.addAll(seenByB);
        out(name + ".first_poll_records", first.size());
        out(name + ".processed_by_A", processedByA.size());
        out(name + ".processed_twice", dup.size());
        out(name + ".never_processed", 1000 - union.size());
    }

    static void k7CommitCrash() throws Exception {
        k7Case("auto", "auto");
        k7Case("commitfirst", "commit-first");
        k7Case("processfirst", "process-then-commit");
    }

    // ---------- K8: processing longer than max.poll.interval.ms ----------
    static void k8MaxPollInterval() throws Exception {
        for (String proto : new String[]{"classic", "consumer"}) {
            String topic = "k8-" + proto;
            topic(topic, 1, Map.of());
            fill(topic, 50);
            Map<String, Object> m = new HashMap<>();
            m.put(ConsumerConfig.GROUP_PROTOCOL_CONFIG, proto);
            m.put(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "earliest");
            m.put(ConsumerConfig.ENABLE_AUTO_COMMIT_CONFIG, false);
            m.put(ConsumerConfig.MAX_POLL_INTERVAL_MS_CONFIG, 3000);
            AtomicInteger revoked = new AtomicInteger(), lost = new AtomicInteger();
            try (var c = consumer("g8-" + proto, m)) {
                c.subscribe(List.of(topic), new ConsumerRebalanceListener() {
                    public void onPartitionsRevoked(Collection<TopicPartition> p) { if (!p.isEmpty()) revoked.incrementAndGet(); }
                    public void onPartitionsAssigned(Collection<TopicPartition> p) { }
                    public void onPartitionsLost(Collection<TopicPartition> p) { if (!p.isEmpty()) lost.incrementAndGet(); }
                });
                var recs = pollSome(c);
                Thread.sleep(6000);   // "slow processing"
                try {
                    c.commitSync();
                    out(proto + ".commit", "succeeded");
                } catch (Exception e) {
                    out(proto + ".commit_failed_with", e.getClass().getName() + ": " + firstLine(e.getMessage()));
                }
                var again = pollSome(c);
                out(proto + ".first_poll_records", recs.size());
                out(proto + ".next_poll_records", again.size());
                out(proto + ".next_poll_first_offset", again.isEmpty() ? -1 : again.get(0).offset());
                out(proto + ".onPartitionsRevoked_calls", revoked.get());
                out(proto + ".onPartitionsLost_calls", lost.get());
            }
        }
    }

    static String firstLine(String s) {
        if (s == null) return "";
        int i = s.indexOf(". ");
        return i > 0 ? s.substring(0, i + 1) : s;
    }

    // ---------- K9: what a joining member costs under each protocol ----------
    record Ev(String who, String kind, int n, long t) { }

    static class Member implements Runnable {
        final String name; final KafkaConsumer<String, String> c; final String topic;
        final Queue<Ev> evs; final long t0; final AtomicBoolean stop = new AtomicBoolean();
        volatile Set<TopicPartition> owned = Set.of();
        final AtomicInteger records = new AtomicInteger();
        Member(String name, KafkaConsumer<String, String> c, String topic, Queue<Ev> evs, long t0) {
            this.name = name; this.c = c; this.topic = topic; this.evs = evs; this.t0 = t0;
        }
        public void run() {
            c.subscribe(List.of(topic), new ConsumerRebalanceListener() {
                public void onPartitionsRevoked(Collection<TopicPartition> p) {
                    if (!p.isEmpty()) evs.add(new Ev(name, "revoked", p.size(), System.currentTimeMillis() - t0));
                }
                public void onPartitionsAssigned(Collection<TopicPartition> p) {
                    evs.add(new Ev(name, "assigned", p.size(), System.currentTimeMillis() - t0));
                }
            });
            while (!stop.get()) {
                var rs = c.poll(Duration.ofMillis(100));
                records.addAndGet(rs.count());
                owned = new HashSet<>(c.assignment());
            }
            c.close(Duration.ofSeconds(5));
        }
    }

    static Map<String, Object> mode(String m) {
        return switch (m) {
            case "eager" -> Map.of(ConsumerConfig.PARTITION_ASSIGNMENT_STRATEGY_CONFIG, "org.apache.kafka.clients.consumer.RangeAssignor");
            case "cooperative" -> Map.of(ConsumerConfig.PARTITION_ASSIGNMENT_STRATEGY_CONFIG, "org.apache.kafka.clients.consumer.CooperativeStickyAssignor");
            default -> Map.of(ConsumerConfig.GROUP_PROTOCOL_CONFIG, "consumer");
        };
    }

    static boolean waitFor(java.util.function.BooleanSupplier ok, long ms) throws InterruptedException {
        long end = System.currentTimeMillis() + ms;
        while (System.currentTimeMillis() < end) { if (ok.getAsBoolean()) return true; Thread.sleep(50); }
        return false;
    }

    static void k9Rebalance() throws Exception {
        for (String m : new String[]{"eager", "cooperative", "consumer"}) {
            String topic = "k9-" + m, group = "g9-" + m;
            topic(topic, 6, Map.of());
            ExecutorService ex = Executors.newCachedThreadPool();
            Queue<Ev> evs = new ConcurrentLinkedQueue<>();
            long[] t0 = {System.currentTimeMillis()};
            Member a = new Member("A", consumer(group, mode(m)), topic, evs, t0[0]);
            ex.submit(a);
            boolean aReady = waitFor(() -> a.owned.size() == 6, 30000);
            Thread.sleep(1000);
            evs.clear();
            long tb = System.currentTimeMillis();
            Member b = new Member("B", consumer(group, mode(m)), topic, evs, tb);
            // A's timestamps are re-based to B's start through the event list below
            Member a2 = a;
            ex.submit(b);
            boolean stable = waitFor(() -> a2.owned.size() == 3 && b.owned.size() == 3, 30000);
            Thread.sleep(2000);
            out(m + ".a_had_all_6_first", aReady);
            out(m + ".stable_3_and_3", stable);
            List<String> list = new ArrayList<>();
            for (Ev e : evs) {
                long t = e.who().equals("A") ? e.t() - (tb - t0[0]) : e.t();
                list.add(e.who() + ":" + e.kind() + "(" + e.n() + ")@" + t + "ms");
            }
            out(m + ".events_after_B_starts", list);
            int aRevoked = evs.stream().filter(e -> e.who().equals("A") && e.kind().equals("revoked")).mapToInt(Ev::n).sum();
            out(m + ".partitions_A_gave_up", aRevoked);
            a.stop.set(true); b.stop.set(true);
            ex.shutdown();
            ex.awaitTermination(20, TimeUnit.SECONDS);
        }
    }

    // ---------- K10: more consumers than partitions ----------
    static void k10MoreConsumers() throws Exception {
        String topic = "k10", group = "g10";
        topic(topic, 3, Map.of());
        ExecutorService ex = Executors.newCachedThreadPool();
        List<Member> ms = new ArrayList<>();
        Queue<Ev> evs = new ConcurrentLinkedQueue<>();
        for (int i = 0; i < 5; i++) {
            Member m = new Member("C" + i, consumer(group, Map.of(ConsumerConfig.GROUP_PROTOCOL_CONFIG, "consumer")), topic, evs, System.currentTimeMillis());
            ms.add(m);
            ex.submit(m);
        }
        waitFor(() -> ms.stream().mapToInt(m -> m.owned.size()).sum() == 3, 30000);
        Thread.sleep(3000);
        List<Integer> sizes = new ArrayList<>(ms.stream().map(m -> m.owned.size()).toList());
        sizes.sort(Comparator.reverseOrder());
        out("partitions_per_consumer", sizes);
        ms.forEach(m -> m.stop.set(true));
        ex.shutdown();
        ex.awaitTermination(20, TimeUnit.SECONDS);
    }

    // ---------- K11: auto.offset.reset=latest for a brand-new group ----------
    static void k11OffsetReset() throws Exception {
        topic("k11", 1, Map.of());
        fill("k11", 100);
        try (var c = consumer("g11", Map.of())) {
            c.subscribe(List.of("k11"));
            int before = 0;
            long end = System.currentTimeMillis() + 6000;
            while (System.currentTimeMillis() < end) before += c.poll(Duration.ofMillis(200)).count();
            fill("k11", 10);
            int after = 0;
            end = System.currentTimeMillis() + 4000;
            while (System.currentTimeMillis() < end) after += c.poll(Duration.ofMillis(200)).count();
            out("auto_offset_reset", "not set (client default)");
            out("records_written_before_first_join", 100);
            out("read_of_those", before);
            out("read_of_10_written_after", after);
        }
    }

    // ---------- K12: static membership and restarts ----------
    static void k12StaticMembership() throws Exception {
        for (boolean isStatic : new boolean[]{false, true}) {
            String tag = isStatic ? "static" : "dynamic";
            String topic = "k12-" + tag, group = "g12-" + tag;
            topic(topic, 4, Map.of());
            ExecutorService ex = Executors.newCachedThreadPool();
            Queue<Ev> evs = new ConcurrentLinkedQueue<>();
            long t0 = System.currentTimeMillis();
            Map<String, Object> base = new HashMap<>(Map.of(ConsumerConfig.SESSION_TIMEOUT_MS_CONFIG, 15000,
                    ConsumerConfig.PARTITION_ASSIGNMENT_STRATEGY_CONFIG, "org.apache.kafka.clients.consumer.RangeAssignor"));
            Map<String, Object> ma = new HashMap<>(base), mb = new HashMap<>(base);
            if (isStatic) { ma.put(ConsumerConfig.GROUP_INSTANCE_ID_CONFIG, "a"); mb.put(ConsumerConfig.GROUP_INSTANCE_ID_CONFIG, "b"); }
            Member a = new Member("A", consumer(group, ma), topic, evs, t0);
            Member b = new Member("B", consumer(group, mb), topic, evs, t0);
            ex.submit(a); ex.submit(b);
            waitFor(() -> a.owned.size() == 2 && b.owned.size() == 2, 30000);
            Thread.sleep(2000);
            evs.clear();
            b.stop.set(true);                         // B "restarts": closes, comes back 3 s later
            waitFor(() -> false, 3000);
            Member b2 = new Member("B", consumer(group, mb), topic, evs, t0);
            ex.submit(b2);
            waitFor(() -> b2.owned.size() == 2, 30000);
            Thread.sleep(3000);
            long aRevokes = evs.stream().filter(e -> e.who().equals("A") && e.kind().equals("revoked")).count();
            out(tag + ".A_revocations_during_B_restart", aRevokes);
            out(tag + ".A_partitions_at_end", a.owned.size());
            out(tag + ".B_partitions_at_end", b2.owned.size());
            a.stop.set(true); b2.stop.set(true);
            ex.shutdown();
            ex.awaitTermination(30, TimeUnit.SECONDS);
        }
    }
}
