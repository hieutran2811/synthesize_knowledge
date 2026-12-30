package lab;

import org.apache.kafka.clients.admin.Admin;
import org.apache.kafka.clients.admin.AdminClientConfig;
import org.apache.kafka.clients.consumer.ConsumerConfig;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.consumer.KafkaConsumer;
import org.apache.kafka.clients.producer.KafkaProducer;
import org.apache.kafka.clients.producer.ProducerConfig;
import org.apache.kafka.clients.producer.ProducerRecord;
import org.apache.kafka.common.Metric;
import org.apache.kafka.common.MetricName;
import org.apache.kafka.common.PartitionInfo;
import org.apache.kafka.common.TopicPartition;
import org.apache.kafka.common.serialization.ByteArrayDeserializer;
import org.apache.kafka.common.serialization.Serdes;
import org.apache.kafka.common.serialization.StringDeserializer;
import org.apache.kafka.common.serialization.StringSerializer;
import org.apache.kafka.common.utils.Bytes;
import org.apache.kafka.streams.KafkaStreams;
import org.apache.kafka.streams.KeyValue;
import org.apache.kafka.streams.StoreQueryParameters;
import org.apache.kafka.streams.StreamsBuilder;
import org.apache.kafka.streams.StreamsConfig;
import org.apache.kafka.streams.Topology;
import org.apache.kafka.streams.TopologyConfig;
import org.apache.kafka.streams.errors.StreamsUncaughtExceptionHandler;
import org.apache.kafka.streams.kstream.*;
import org.apache.kafka.streams.processor.StateRestoreListener;
import org.apache.kafka.streams.state.KeyValueIterator;
import org.apache.kafka.streams.state.KeyValueStore;
import org.apache.kafka.streams.state.QueryableStoreTypes;
import org.apache.kafka.streams.state.ReadOnlyKeyValueStore;

import java.time.Duration;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Client steps for the ecosystem lab (K24-K37): Kafka Streams applications and small helpers. The Python runner
 * calls one subcommand at a time; every subcommand prints key=value lines.
 *
 *   produce  TOPIC N KEYS VALUE_PREFIX [VALUE_FORMAT]   keys k0..k{KEYS-1}; VALUE_FORMAT region = "r{i%4}:{i}", json = ksqlDB row
 *   count    TOPIC ISOLATION                           total, distinct values, nulls (no consumer group)
 *   rawhex   TOPIC N                                   first bytes of the first N values, in hex
 *   dump     TOPIC FROM N                              key and value as text from offset FROM of partition 0 ("null" = tombstone)
 *   topo    APP_ID NAMED VARIANT INPUT OUTPUT EXPECT STRICT   count by region; VARIANT b adds a filter in front
 *   eos      APP_ID GUARANTEE COMMIT_MS CRASH_AFTER PER_SECOND INPUT OUTPUT   halts the JVM after CRASH_AFTER records (0 = run until idle)
 *   window   APP_ID GRACE_MS SUPPRESS CACHE_BYTES COMMIT_MS INPUT OUTPUT    scripted event times into 10 s tumbling windows
 *   restore  APP_ID MODE INPUT EXPECT                   MODE build | keep | wipe: restore time and records restored from the changelog
 *   join     APP_ID ORDERS CUSTOMERS OUTPUT SCRIPT      stream-table inner and left join; SCRIPT yes = send the scripted records
 */
public class EcoLab {
    static final String BOOT = System.getenv().getOrDefault("KAFKA", "k1:9092");
    // one hour in the past, rounded down to 10 s so window starts are round numbers. Not in the future: brokers reject
    // timestamps more than message.timestamp.after.max.ms (1 hour since Kafka 4.0) ahead of their clock.
    static final long T0 = (System.currentTimeMillis() - 3_600_000L) / 10_000L * 10_000L;

    static void out(String k, Object v) { System.out.println(k + "=" + v); System.out.flush(); }

    public static void main(String[] a) {
        try {
            run(a);
        } catch (Throwable e) {
            out("main_error", err(e));     // Streams threads are not daemons: exit explicitly or the JVM hangs
            System.out.flush();
            System.exit(2);
        }
        System.out.flush();
        System.exit(0);
    }

    static void run(String[] a) throws Exception {
        switch (a[0]) {
            case "produce" -> produce(a[1], Integer.parseInt(a[2]), Integer.parseInt(a[3]), a[4], a.length > 5 ? a[5] : "plain");
            case "count" -> count(a[1], a[2]);
            case "countints" -> countints(a[1], a[2]);
            case "rawhex" -> rawhex(a[1], Integer.parseInt(a[2]));
            case "dump" -> dump(a[1], Long.parseLong(a[2]), Integer.parseInt(a[3]));
            case "topo" -> topo(a[1], Boolean.parseBoolean(a[2]), a[3], a[4], a[5], Integer.parseInt(a[6]), a[7]);
            case "eos" -> eos(a[1], a[2], Long.parseLong(a[3]), Integer.parseInt(a[4]), Integer.parseInt(a[5]), a[6], a[7]);
            case "window" -> window(a[1], Long.parseLong(a[2]), Boolean.parseBoolean(a[3]), Long.parseLong(a[4]), Long.parseLong(a[5]), a[6], a[7]);
            case "restore" -> restore(a[1], a[2], a[3], Integer.parseInt(a[4]));
            case "join" -> join(a[1], a[2], a[3], a[4], a[5].equals("no") ? null : a[5]);
            default -> throw new IllegalArgumentException(a[0]);
        }
    }

    // ---------------- helpers ----------------
    static KafkaProducer<String, String> producer() {
        Map<String, Object> p = new HashMap<>();
        p.put(ProducerConfig.BOOTSTRAP_SERVERS_CONFIG, BOOT);
        p.put(ProducerConfig.KEY_SERIALIZER_CLASS_CONFIG, StringSerializer.class.getName());
        p.put(ProducerConfig.VALUE_SERIALIZER_CLASS_CONFIG, StringSerializer.class.getName());
        return new KafkaProducer<>(p);
    }

    static String err(Throwable e) {
        Throwable c = e;
        while (c.getCause() != null && c.getCause() != c) c = c.getCause();
        String m = String.valueOf(c.getMessage()).replace('\n', ' ');
        return c.getClass().getSimpleName() + ": " + (m.length() > 300 ? m.substring(0, 300) : m);
    }

    static void produce(String topic, int n, int keys, String prefix, String format) throws Exception {
        try (KafkaProducer<String, String> p = producer()) {
            for (int i = 0; i < n; i++) {
                String key = "k" + (i % keys);
                String value = switch (format) {
                    case "region" -> "r" + (i % 4) + ":" + prefix + i;
                    case "json" -> "{\"REGION\":\"r" + (i % 4) + "\",\"AMOUNT\":" + (i % 100) + "}";
                    default -> prefix + i;
                };
                p.send(new ProducerRecord<>(topic, key, value));
            }
            p.flush();
        }
        out("produced", n);
    }

    static KafkaConsumer<byte[], byte[]> rawConsumer(String isolation) {
        Map<String, Object> c = new HashMap<>();
        c.put(ConsumerConfig.BOOTSTRAP_SERVERS_CONFIG, BOOT);
        c.put(ConsumerConfig.KEY_DESERIALIZER_CLASS_CONFIG, ByteArrayDeserializer.class.getName());
        c.put(ConsumerConfig.VALUE_DESERIALIZER_CLASS_CONFIG, ByteArrayDeserializer.class.getName());
        c.put(ConsumerConfig.ISOLATION_LEVEL_CONFIG, isolation);
        c.put(ConsumerConfig.ENABLE_AUTO_COMMIT_CONFIG, false);
        return new KafkaConsumer<>(c);
    }

    static List<ConsumerRecord<byte[], byte[]>> readAll(String topic, String isolation, int max) {
        List<ConsumerRecord<byte[], byte[]>> rows = new ArrayList<>();
        try (KafkaConsumer<byte[], byte[]> c = rawConsumer(isolation)) {
            List<TopicPartition> tps = new ArrayList<>();
            for (PartitionInfo pi : c.partitionsFor(topic, Duration.ofSeconds(20))) tps.add(new TopicPartition(topic, pi.partition()));
            c.assign(tps);
            c.seekToBeginning(tps);
            Map<TopicPartition, Long> end = c.endOffsets(tps);
            long idleSince = System.currentTimeMillis();
            while (System.currentTimeMillis() - idleSince < 5000 && rows.size() < max) {
                var recs = c.poll(Duration.ofMillis(500));
                if (!recs.isEmpty()) idleSince = System.currentTimeMillis();
                recs.forEach(rows::add);
                boolean done = true;
                for (TopicPartition tp : tps) if (c.position(tp) < end.get(tp)) done = false;
                if (done && recs.isEmpty()) break;
            }
        }
        return rows;
    }

    static void count(String topic, String isolation) {
        var rows = readAll(topic, isolation, Integer.MAX_VALUE);
        Set<String> distinct = new HashSet<>();
        int nulls = 0;
        for (var r : rows) {
            if (r.value() == null) nulls++;
            else distinct.add(new String(r.value()));
        }
        out("total", rows.size());
        out("distinct", distinct.size());
        out("nulls", nulls);
    }

    /** Values are decimal line numbers 1..N: counts total and distinct with a BitSet, without keeping the records. */
    static void countints(String topic, String isolation) {
        BitSet seen = new BitSet();
        long total = 0, nulls = 0;
        try (KafkaConsumer<byte[], byte[]> c = rawConsumer(isolation)) {
            List<TopicPartition> tps = new ArrayList<>();
            for (PartitionInfo pi : c.partitionsFor(topic, Duration.ofSeconds(20))) tps.add(new TopicPartition(topic, pi.partition()));
            c.assign(tps);
            c.seekToBeginning(tps);
            Map<TopicPartition, Long> end = c.endOffsets(tps);
            long idleSince = System.currentTimeMillis();
            while (System.currentTimeMillis() - idleSince < 5000) {
                var recs = c.poll(Duration.ofMillis(500));
                if (!recs.isEmpty()) idleSince = System.currentTimeMillis();
                for (var r : recs) {
                    total++;
                    if (r.value() == null) { nulls++; continue; }
                    seen.set(Integer.parseInt(new String(r.value()).trim()));
                }
                boolean done = true;
                for (TopicPartition tp : tps) if (c.position(tp) < end.get(tp)) done = false;
                if (done && recs.isEmpty()) break;
            }
        }
        out("total", total);
        out("distinct", seen.cardinality());
        out("nulls", nulls);
    }

    static void rawhex(String topic, int n) {
        var rows = readAll(topic, "read_uncommitted", n);
        for (int i = 0; i < rows.size(); i++) {
            byte[] v = rows.get(i).value();
            StringBuilder sb = new StringBuilder();
            for (int j = 0; j < Math.min(16, v == null ? 0 : v.length); j++) sb.append(String.format("%02x", v[j]));
            out("v" + i, sb + " len=" + (v == null ? -1 : v.length));
        }
    }

    static void dump(String topic, long from, int n) {
        try (KafkaConsumer<byte[], byte[]> c = rawConsumer("read_uncommitted")) {
            TopicPartition tp = new TopicPartition(topic, 0);
            c.assign(List.of(tp));
            c.seek(tp, from);
            int i = 0;
            long t = System.currentTimeMillis();
            while (i < n && System.currentTimeMillis() - t < 15000) {
                for (var r : c.poll(Duration.ofMillis(500))) {
                    if (i >= n) break;
                    String k = r.key() == null ? "null" : new String(r.key());
                    String v = r.value() == null ? "null" : new String(r.value());
                    out("r" + r.offset(), k + "\t" + v);
                    i++;
                }
            }
        }
    }

    static Properties streamsProps(String appId) {
        Properties p = new Properties();
        p.put(StreamsConfig.APPLICATION_ID_CONFIG, appId);
        p.put(StreamsConfig.BOOTSTRAP_SERVERS_CONFIG, BOOT);
        p.put(StreamsConfig.STATE_DIR_CONFIG, "/tmp/streams-state");
        p.put(StreamsConfig.DEFAULT_KEY_SERDE_CLASS_CONFIG, Serdes.StringSerde.class);
        p.put(StreamsConfig.DEFAULT_VALUE_SERDE_CLASS_CONFIG, Serdes.StringSerde.class);
        return p;
    }

    /** Starts the app and waits for RUNNING; returns ms to RUNNING or -1. Prints state transitions and fatal errors. */
    static long startAndWait(KafkaStreams s, AtomicReference<String> fatal, long timeoutMs) throws InterruptedException {
        long t = System.currentTimeMillis();
        AtomicLong runningAt = new AtomicLong(-1);
        s.setStateListener((now, old) -> {
            out("state" + (System.currentTimeMillis() - t), old + "->" + now);
            if (now == KafkaStreams.State.RUNNING && runningAt.get() < 0) runningAt.set(System.currentTimeMillis() - t);
        });
        s.setUncaughtExceptionHandler(e -> {
            fatal.set(err(e));
            out("fatal", err(e));
            return StreamsUncaughtExceptionHandler.StreamThreadExceptionResponse.SHUTDOWN_CLIENT;
        });
        try {
            s.start();
        } catch (Exception e) {
            fatal.set(err(e));
            out("start_error", err(e));
            return -1;
        }
        while (System.currentTimeMillis() - t < timeoutMs && runningAt.get() < 0 && fatal.get() == null
                && s.state() != KafkaStreams.State.ERROR && s.state() != KafkaStreams.State.NOT_RUNNING) Thread.sleep(50);
        return runningAt.get();
    }

    static void internalTopics(String appId) throws Exception {
        try (Admin ad = Admin.create(Map.of(AdminClientConfig.BOOTSTRAP_SERVERS_CONFIG, BOOT))) {
            List<String> names = new ArrayList<>(ad.listTopics().names().get());
            Collections.sort(names);
            List<String> mine = names.stream().filter(n -> n.startsWith(appId + "-")).toList();
            out("internal_topics", String.join(",", mine));
            out("internal_topic_count", mine.size());
        }
    }

    static Map<String, String> latestByKey(String topic) {
        Map<String, String> m = new TreeMap<>();
        for (var r : readAll(topic, "read_uncommitted", Integer.MAX_VALUE))
            m.put(new String(r.key()), r.value() == null ? null : new String(r.value()));
        return m;
    }

    static void waitFor(AtomicInteger counter, int expect, long timeoutMs) throws InterruptedException {
        long t = System.currentTimeMillis();
        while (counter.get() < expect && System.currentTimeMillis() - t < timeoutMs) Thread.sleep(100);
    }

    static void waitIdle(AtomicInteger counter, long idleMs, long timeoutMs) throws InterruptedException {
        long t = System.currentTimeMillis(), lastChange = t;
        int last = counter.get();
        while (System.currentTimeMillis() - t < timeoutMs) {
            Thread.sleep(200);
            int now = counter.get();
            if (now != last) { last = now; lastChange = System.currentTimeMillis(); }
            else if (System.currentTimeMillis() - lastChange > idleMs) return;
        }
    }

    static double metric(KafkaStreams s, String name) {
        double sum = 0;
        for (Map.Entry<MetricName, ? extends Metric> e : s.metrics().entrySet())
            if (e.getKey().name().equals(name) && e.getValue().metricValue() instanceof Number n) sum += n.doubleValue();
        return sum;
    }

    // ---------------- K28: topology and internal resource names ----------------
    /** STRICT: false | props (flag only in the KafkaStreams properties) | builder (also through the StreamsBuilder's TopologyConfig). */
    static void topo(String appId, boolean named, String variant, String in, String output, int expect, String strict) throws Exception {
        Properties p = streamsProps(appId);
        p.put(StreamsConfig.COMMIT_INTERVAL_MS_CONFIG, 1000);
        if (!strict.equals("false")) p.put("ensure.explicit.internal.resource.naming", "true");
        AtomicInteger seen = new AtomicInteger();
        StreamsBuilder b = strict.equals("builder") ? new StreamsBuilder(new TopologyConfig(new StreamsConfig(p))) : new StreamsBuilder();
        KStream<String, String> s = b.stream(in, Consumed.with(Serdes.String(), Serdes.String()));
        s = s.peek((k, v) -> seen.incrementAndGet());
        if (variant.equals("b")) s = s.filter((k, v) -> v != null);       // one new step in front of the aggregation
        KStream<String, String> byRegion = s.selectKey((k, v) -> v.split(":")[0]);
        KTable<String, Long> counts;
        if (named) {
            counts = byRegion.groupByKey(Grouped.with("by-region", Serdes.String(), Serdes.String()))
                    .count(Named.as("count-by-region"),
                           Materialized.<String, Long, KeyValueStore<Bytes, byte[]>>as("counts-by-region")
                                   .withKeySerde(Serdes.String()).withValueSerde(Serdes.Long()));
        } else {
            counts = byRegion.groupByKey(Grouped.with(Serdes.String(), Serdes.String()))
                    .count(Materialized.with(Serdes.String(), Serdes.Long()));
        }
        counts.toStream().mapValues(v -> Long.toString(v)).to(output, Produced.with(Serdes.String(), Serdes.String()));
        Topology t;
        try {
            t = b.build(p);
        } catch (Exception e) {
            out("build_error", err(e));
            return;
        }
        String desc = t.describe().toString();
        Set<String> stores = new TreeSet<>();
        for (var m : java.util.regex.Pattern.compile("stores: \\[([^\\]]*)\\]").matcher(desc).results().toList())
            if (!m.group(1).isBlank()) stores.addAll(Arrays.asList(m.group(1).split(", ")));
        out("stores", String.join(",", stores));
        AtomicReference<String> fatal = new AtomicReference<>();
        KafkaStreams ks;
        try {
            ks = new KafkaStreams(t, p);
        } catch (Exception e) {
            out("build_error", err(e));
            return;
        }
        long ms = startAndWait(ks, fatal, 60000);
        out("running_after_ms", ms);
        if (ms >= 0) {
            waitFor(seen, expect, 60000);
            Thread.sleep(3000);                      // two commit intervals: the counts reach the output topic
        }
        out("processed", seen.get());
        ks.close(Duration.ofSeconds(20));
        internalTopics(appId);
        Map<String, String> latest = latestByKey(output);
        out("output_latest", latest);
        out("output_latest_sum", latest.values().stream().filter(Objects::nonNull).mapToLong(Long::parseLong).sum());
    }

    // ---------------- K29: at-least-once vs exactly-once across a crash ----------------
    static void eos(String appId, String guarantee, long commitMs, int crashAfter, int perSecond, String in, String output) throws Exception {
        Properties p = streamsProps(appId);
        p.put(StreamsConfig.PROCESSING_GUARANTEE_CONFIG, guarantee);
        if (commitMs > 0) p.put(StreamsConfig.COMMIT_INTERVAL_MS_CONFIG, commitMs);
        AtomicInteger seen = new AtomicInteger();
        long sleepNanos = perSecond > 0 ? 1_000_000_000L / perSecond : 0;
        StreamsBuilder b = new StreamsBuilder();
        KStream<String, String> s = b.stream(in, Consumed.with(Serdes.String(), Serdes.String()))
                .peek((k, v) -> {
                    int n = seen.incrementAndGet();
                    if (crashAfter > 0 && n >= crashAfter) {
                        out("crash_at", n);
                        Runtime.getRuntime().halt(1);           // no close, no commit: like kill -9
                    }
                    if (sleepNanos > 0) {
                        long until = System.nanoTime() + sleepNanos;
                        while (System.nanoTime() < until) Thread.onSpinWait();
                    }
                });
        s.to(output, Produced.with(Serdes.String(), Serdes.String()));
        s.groupByKey().count(Materialized.<String, Long, KeyValueStore<Bytes, byte[]>>as("eos-counts")
                .withKeySerde(Serdes.String()).withValueSerde(Serdes.Long()));
        KafkaStreams ks = new KafkaStreams(b.build(), p);
        AtomicReference<String> fatal = new AtomicReference<>();
        out("running_after_ms", startAndWait(ks, fatal, 60000));
        out("commit_interval_ms", new StreamsConfig(p).getLong(StreamsConfig.COMMIT_INTERVAL_MS_CONFIG));
        if (crashAfter > 0) {
            Thread.sleep(120000);                     // the peek above halts the JVM first
            out("crash", "not reached");
        }
        waitIdle(seen, 8000, 180000);
        Thread.sleep(Math.max(commitMs, 100) + 3000);
        long sum = 0;
        try {
            ReadOnlyKeyValueStore<String, Long> store = ks.store(StoreQueryParameters.fromNameAndType("eos-counts", QueryableStoreTypes.keyValueStore()));
            try (KeyValueIterator<String, Long> it = store.all()) { while (it.hasNext()) sum += it.next().value; }
        } catch (Exception e) { out("store_error", err(e)); }
        out("processed_this_run", seen.get());
        out("store_sum", sum);
        ks.close(Duration.ofSeconds(30));
    }

    // ---------------- K30: event time, grace and suppress ----------------
    static void window(String appId, long graceMs, boolean suppress, long cacheBytes, long commitMs, String in, String output) throws Exception {
        Properties p = streamsProps(appId);
        p.put(StreamsConfig.STATESTORE_CACHE_MAX_BYTES_CONFIG, cacheBytes);
        if (commitMs > 0) p.put(StreamsConfig.COMMIT_INTERVAL_MS_CONFIG, commitMs);
        StreamsBuilder b = new StreamsBuilder();
        KTable<Windowed<String>, Long> counts = b.stream(in, Consumed.with(Serdes.String(), Serdes.String()))
                .groupByKey()
                .windowedBy(TimeWindows.ofSizeAndGrace(Duration.ofSeconds(10), Duration.ofMillis(graceMs)))
                .count(Materialized.with(Serdes.String(), Serdes.Long()));
        if (suppress) counts = counts.suppress(Suppressed.untilWindowCloses(Suppressed.BufferConfig.unbounded()));
        counts.toStream()
                .map((wk, v) -> KeyValue.pair(wk.key() + "@" + (wk.window().start() - T0) / 1000, v == null ? "null" : Long.toString(v)))
                .to(output, Produced.with(Serdes.String(), Serdes.String()));
        KafkaStreams ks = new KafkaStreams(b.build(), p);
        AtomicReference<String> fatal = new AtomicReference<>();
        out("running_after_ms", startAndWait(ks, fatal, 60000));
        // collect the output while the script runs
        long start = System.currentTimeMillis();
        List<String> seenOut = Collections.synchronizedList(new ArrayList<>());
        Thread reader = new Thread(() -> {
            Map<String, Object> c = new HashMap<>();
            c.put(ConsumerConfig.BOOTSTRAP_SERVERS_CONFIG, BOOT);
            c.put(ConsumerConfig.KEY_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class.getName());
            c.put(ConsumerConfig.VALUE_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class.getName());
            try (KafkaConsumer<String, String> cons = new KafkaConsumer<>(c)) {
                TopicPartition tp = new TopicPartition(output, 0);
                cons.assign(List.of(tp));
                cons.seekToBeginning(List.of(tp));
                while (!Thread.currentThread().isInterrupted()) {
                    for (var r : cons.poll(Duration.ofMillis(200))) {
                        String line = (System.currentTimeMillis() - start) + " " + r.key() + "=" + r.value();
                        seenOut.add(line);
                    }
                }
            } catch (Exception ignored) { }
        });
        reader.start();
        // event times in seconds after T0, sent 0.5 s apart; key "a", one partition
        long[] script = {1, 2, 3, 12, 4, 16, 5};
        try (KafkaProducer<String, String> pr = producer()) {
            for (int i = 0; i < script.length; i++) {
                pr.send(new ProducerRecord<>(in, 0, T0 + script[i] * 1000, "a", "e" + (i + 1) + "@" + script[i])).get();
                out("sent" + (System.currentTimeMillis() - start), "e" + (i + 1) + "@" + script[i]);
                Thread.sleep(500);
            }
            long commitEff = commitMs > 0 ? commitMs : 30000;        // 30 s is the at-least-once default
            Thread.sleep(Math.max(12000, commitEff + 6000));    // wall-clock time passes; stream time does not
            out("before_advance_outputs", seenOut.size());
            out("dropped_before_advance", metric(ks, "dropped-records-total"));
            pr.send(new ProducerRecord<>(in, 0, T0 + 40_000, "a", "e8@40")).get();
            out("sent" + (System.currentTimeMillis() - start), "e8@40");
            Thread.sleep(Math.max(6000, commitEff + 6000));
        }
        out("dropped_records_total", metric(ks, "dropped-records-total"));
        reader.interrupt();
        reader.join(5000);
        for (int i = 0; i < seenOut.size(); i++) out("o" + i, seenOut.get(i));
        out("outputs", seenOut.size());
        ks.close(Duration.ofSeconds(20));
    }

    // ---------------- K31: state restore from the changelog ----------------
    static void restore(String appId, String mode, String in, int expect) throws Exception {
        Properties p = streamsProps(appId);
        p.put(StreamsConfig.COMMIT_INTERVAL_MS_CONFIG, 1000);
        AtomicInteger seen = new AtomicInteger();
        StreamsBuilder b = new StreamsBuilder();
        b.stream(in, Consumed.with(Serdes.String(), Serdes.String()))
                .peek((k, v) -> seen.incrementAndGet())
                .groupByKey()
                .count(Materialized.<String, Long, KeyValueStore<Bytes, byte[]>>as("restore-counts")
                        .withKeySerde(Serdes.String()).withValueSerde(Serdes.Long()));
        KafkaStreams ks = new KafkaStreams(b.build(), p);
        if (mode.equals("wipe")) ks.cleanUp();                // deletes this app's local state directory
        AtomicLong restored = new AtomicLong(), restoreStart = new AtomicLong(-1), restoreEnd = new AtomicLong(-1);
        long t = System.currentTimeMillis();
        ks.setGlobalStateRestoreListener(new StateRestoreListener() {
            public void onRestoreStart(TopicPartition tp, String store, long from, long to) {
                restoreStart.compareAndSet(-1, System.currentTimeMillis() - t);
                out("restore_range", tp + " " + from + ".." + to);
            }
            public void onBatchRestored(TopicPartition tp, String store, long end, long n) { }
            public void onRestoreEnd(TopicPartition tp, String store, long total) {
                restored.addAndGet(total);
                restoreEnd.set(System.currentTimeMillis() - t);
            }
        });
        AtomicReference<String> fatal = new AtomicReference<>();
        out("running_after_ms", startAndWait(ks, fatal, 300000));
        if (mode.equals("build")) {
            waitFor(seen, expect, 300000);
            Thread.sleep(3000);
        }
        long rows = 0;
        try {
            ReadOnlyKeyValueStore<String, Long> store = ks.store(StoreQueryParameters.fromNameAndType("restore-counts", QueryableStoreTypes.keyValueStore()));
            rows = store.approximateNumEntries();
        } catch (Exception e) { out("store_error", err(e)); }
        out("processed", seen.get());
        out("restored_records", restored.get());
        out("restore_start_ms", restoreStart.get());
        out("restore_end_ms", restoreEnd.get());
        out("store_entries_approx", rows);
        ks.close(Duration.ofSeconds(30));
    }

    // ---------------- K32: stream-table join timing and co-partitioning ----------------
    static void join(String appId, String orders, String customers, String output, String script) throws Exception {
        Properties p = streamsProps(appId);
        p.put(StreamsConfig.COMMIT_INTERVAL_MS_CONFIG, 500);
        p.put(StreamsConfig.STATESTORE_CACHE_MAX_BYTES_CONFIG, 0L);
        StreamsBuilder b = new StreamsBuilder();
        KStream<String, String> o = b.stream(orders, Consumed.with(Serdes.String(), Serdes.String()));
        KTable<String, String> c = b.table(customers, Consumed.with(Serdes.String(), Serdes.String()));
        o.join(c, (ov, cv) -> "inner:" + ov + "+" + cv).to(output, Produced.with(Serdes.String(), Serdes.String()));
        o.leftJoin(c, (ov, cv) -> "left:" + ov + "+" + cv).to(output, Produced.with(Serdes.String(), Serdes.String()));
        KafkaStreams ks = new KafkaStreams(b.build(), p);
        AtomicReference<String> fatal = new AtomicReference<>();
        long ms = startAndWait(ks, fatal, 45000);
        out("running_after_ms", ms);
        out("final_state", ks.state());
        if (fatal.get() != null) out("fatal_error", fatal.get());
        if (ms < 0 || script == null) { ks.close(Duration.ofSeconds(10)); return; }
        if (script.equals("keys")) {
            // 20 customers first, then one order per customer: with co-partitioned topics every order finds its customer
            try (KafkaProducer<String, String> pr = producer()) {
                for (int i = 0; i < 20; i++) pr.send(new ProducerRecord<>(customers, null, T0 + i, "c" + i, "name" + i)).get();
                Thread.sleep(3000);
                for (int i = 0; i < 20; i++) pr.send(new ProducerRecord<>(orders, null, T0 + 1000 + i, "c" + i, "o" + i)).get();
            }
            Thread.sleep(5000);
            out("state_after_script", ks.state());
            ks.close(Duration.ofSeconds(10));
            List<String> vals = new ArrayList<>();
            for (var r : readAll(output, "read_uncommitted", 1000)) vals.add(r.value() == null ? "null" : new String(r.value()));
            out("inner_matched", vals.stream().filter(v -> v.startsWith("inner:")).count());
            out("left_with_null", vals.stream().filter(v -> v.startsWith("left:") && v.endsWith("+null")).count());
            out("left_total", vals.stream().filter(v -> v.startsWith("left:")).count());
            return;
        }
        String[][] steps = {{orders, "o1"}, {customers, "Alice"}, {orders, "o2"}, {customers, "Alice-2"}, {orders, "o3"}, {customers, null}, {orders, "o4"}};
        try (KafkaProducer<String, String> pr = producer()) {
            for (int i = 0; i < steps.length; i++) {
                pr.send(new ProducerRecord<>(steps[i][0], null, T0 + (i + 1) * 1000L, "c1", steps[i][1])).get();
                Thread.sleep(1500);
            }
        }
        Thread.sleep(3000);
        ks.close(Duration.ofSeconds(10));
        var rows = readAll(output, "read_uncommitted", 100);
        List<String> vals = new ArrayList<>();
        for (var r : rows) vals.add(r.value() == null ? "null" : new String(r.value()));
        out("join_output", String.join(" | ", vals));
    }
}
