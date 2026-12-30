package lab;

import org.apache.kafka.clients.admin.Admin;
import org.apache.kafka.clients.admin.AdminClientConfig;
import org.apache.kafka.clients.admin.TopicDescription;
import org.apache.kafka.clients.consumer.ConsumerConfig;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.consumer.KafkaConsumer;
import org.apache.kafka.clients.producer.KafkaProducer;
import org.apache.kafka.clients.producer.ProducerConfig;
import org.apache.kafka.clients.producer.ProducerRecord;
import org.apache.kafka.common.Metric;
import org.apache.kafka.common.MetricName;
import org.apache.kafka.common.PartitionInfo;
import org.apache.kafka.common.Node;
import org.apache.kafka.common.TopicPartition;
import org.apache.kafka.common.TopicPartitionInfo;
import org.apache.kafka.common.serialization.StringDeserializer;
import org.apache.kafka.common.serialization.StringSerializer;

import java.time.Duration;
import java.util.*;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

/**
 * One-shot client steps for the cluster lab (K13-K23). The Python runner calls one subcommand at a time and
 * changes the cluster (stop, pause, kill brokers) between calls. Every subcommand prints key=value lines.
 *
 *   produce  TOPIC N ACKS DELIVERY_TIMEOUT_MS KEY_PREFIX [VALUE_BYTES] [TOMBSTONE]
 *   steady   TOPIC PER_SECOND SECONDS ACKS DELIVERY_TIMEOUT_MS   (prints "ready" first, then a per-second timeline)
 *   consume  TOPIC ISOLATION                                     (assign + seekToBeginning, no consumer group)
 *   rackfetch TOPIC RACK|-                                       (bytes fetched from each broker)
 *   watch    TOPIC SECONDS                                       (prints "ready", then leader/ISR/ELR of partition 0 on every change)
 *   scenario TOPIC PER_SECOND SECONDS ACKS DELIVERY_TIMEOUT_MS   (steady + watch + stdin markers on ONE clock)
 *   flood    TOPIC SECONDS CLIENT_ID [MAX_MB_PER_S]              (sends 1 KB records, capped if given; bytes acknowledged per second)
 */
public class ClusterClient {
    static final String BOOT = System.getenv().getOrDefault("KAFKA", "b1:9092,b2:9092,b3:9092");

    static void out(String k, Object v) { System.out.println(k + "=" + v); }

    public static void main(String[] a) throws Exception {
        switch (a[0]) {
            case "produce" -> produce(a[1], Integer.parseInt(a[2]), a[3], Integer.parseInt(a[4]), a[5],
                    a.length > 6 ? Integer.parseInt(a[6]) : 100, a.length > 7 && a[7].equals("tombstone"));
            case "steady" -> steady(a[1], Integer.parseInt(a[2]), Integer.parseInt(a[3]), a[4], Integer.parseInt(a[5]));
            case "consume" -> consume(a[1], a[2]);
            case "rackfetch" -> rackfetch(a[1], a[2]);
            case "watch" -> watch(a[1], Integer.parseInt(a[2]));
            case "scenario" -> scenario(a[1], Integer.parseInt(a[2]), Integer.parseInt(a[3]), a[4], Integer.parseInt(a[5]));
            case "flood" -> flood(a[1], Integer.parseInt(a[2]), a[3], a.length > 4 ? Integer.parseInt(a[4]) : 0);
            default -> throw new IllegalArgumentException(a[0]);
        }
        System.out.flush();
    }

    static KafkaProducer<String, String> producer(String acks, int deliveryTimeoutMs) {
        Map<String, Object> p = new HashMap<>();
        p.put(ProducerConfig.BOOTSTRAP_SERVERS_CONFIG, BOOT);
        p.put(ProducerConfig.KEY_SERIALIZER_CLASS_CONFIG, StringSerializer.class.getName());
        p.put(ProducerConfig.VALUE_SERIALIZER_CLASS_CONFIG, StringSerializer.class.getName());
        p.put(ProducerConfig.ACKS_CONFIG, acks);
        // acks=1/0 would be rejected together with an explicit enable.idempotence=true; leave it at its default
        p.put(ProducerConfig.DELIVERY_TIMEOUT_MS_CONFIG, deliveryTimeoutMs);
        p.put(ProducerConfig.REQUEST_TIMEOUT_MS_CONFIG, Math.min(30000, deliveryTimeoutMs - 10));
        p.put(ProducerConfig.MAX_BLOCK_MS_CONFIG, 20000);
        return new KafkaProducer<>(p);
    }

    static String value(int size) {
        return "v".repeat(Math.max(1, size));
    }

    static String err(Throwable e) {
        Throwable c = e.getCause() != null ? e.getCause() : e;
        String m = String.valueOf(c.getMessage()).replace('\n', ' ');
        return c.getClass().getSimpleName() + ": " + (m.length() > 200 ? m.substring(0, 200) : m);
    }

    static void produce(String topic, int n, String acks, int dt, String prefix, int size, boolean tombstone) throws Exception {
        long t0 = System.nanoTime();
        AtomicInteger ok = new AtomicInteger(), fail = new AtomicInteger();
        AtomicReference<String> first = new AtomicReference<>("");
        AtomicReference<Long> lastOffset = new AtomicReference<>(-1L);
        String v = value(size);
        try (KafkaProducer<String, String> p = producer(acks, dt)) {
            for (int i = 0; i < n; i++) {
                p.send(new ProducerRecord<>(topic, prefix + "-" + i, tombstone ? null : v), (md, e) -> {
                    if (e == null) { ok.incrementAndGet(); lastOffset.accumulateAndGet(md.offset(), Math::max); }
                    else { fail.incrementAndGet(); first.compareAndSet("", err(e)); }
                });
            }
            p.flush();
        }
        out("ok", ok.get());
        out("failed", fail.get());
        out("first_error", first.get());
        out("last_offset", lastOffset.get());
        out("elapsed_ms", (System.nanoTime() - t0) / 1_000_000);
    }

    /** Sends PER_SECOND records a second for SECONDS seconds; one line per second: t=<s> ok fail maxLatencyMs. */
    static void steady(String topic, int perSec, int seconds, String acks, int dt) throws Exception {
        int slots = seconds + dt / 1000 + 5;
        AtomicInteger[] ok = new AtomicInteger[slots], fail = new AtomicInteger[slots];
        long[] maxLat = new long[slots];
        for (int i = 0; i < slots; i++) { ok[i] = new AtomicInteger(); fail[i] = new AtomicInteger(); }
        ConcurrentLinkedQueue<Long> lat = new ConcurrentLinkedQueue<>();
        AtomicReference<String> first = new AtomicReference<>("");
        try (KafkaProducer<String, String> p = producer(acks, dt)) {
            p.partitionsFor(topic);          // metadata before the clock starts
            System.out.println("ready");
            System.out.flush();
            long t0 = System.nanoTime(), gapNs = 1_000_000_000L / perSec;
            int i = 0;
            while (System.nanoTime() - t0 < seconds * 1_000_000_000L) {
                long due = t0 + i * gapNs;
                long now = System.nanoTime();
                if (due > now) TimeUnit.NANOSECONDS.sleep(due - now);
                final long sent = System.nanoTime();
                final int slot = (int) ((sent - t0) / 1_000_000_000L);   // bucketed by send time
                p.send(new ProducerRecord<>(topic, "s-" + i, "x"), (md, e) -> {
                    long l = (System.nanoTime() - sent) / 1_000_000;
                    if (e == null) { ok[slot].incrementAndGet(); lat.add(l); }
                    else { fail[slot].incrementAndGet(); first.compareAndSet("", err(e)); }
                    synchronized (maxLat) { maxLat[slot] = Math.max(maxLat[slot], l); }
                });
                i++;
            }
            p.flush();
            out("sent", i);
        }
        List<Long> l = new ArrayList<>(lat);
        Collections.sort(l);
        int okAll = 0, failAll = 0;
        for (int s = 0; s < seconds; s++) {
            okAll += ok[s].get();
            failAll += fail[s].get();
            System.out.println("t" + s + "=" + ok[s].get() + "/" + fail[s].get() + "/" + maxLat[s]);
        }
        out("ok", okAll);
        out("failed", failAll);
        out("first_error", first.get());
        out("p50_ms", l.isEmpty() ? -1 : l.get(l.size() / 2));
        out("p99_ms", l.isEmpty() ? -1 : l.get((int) (l.size() * 0.99)));
        out("max_ms", l.isEmpty() ? -1 : l.get(l.size() - 1));
        out("over_1000ms", l.stream().filter(x -> x > 1000).count());
    }

    static KafkaConsumer<String, String> consumer(Map<String, Object> extra) {
        Map<String, Object> c = new HashMap<>();
        c.put(ConsumerConfig.BOOTSTRAP_SERVERS_CONFIG, BOOT);
        c.put(ConsumerConfig.KEY_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class.getName());
        c.put(ConsumerConfig.VALUE_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class.getName());
        c.put(ConsumerConfig.ENABLE_AUTO_COMMIT_CONFIG, false);
        c.putAll(extra);
        return new KafkaConsumer<>(c);
    }

    static void consume(String topic, String isolation) {
        try (KafkaConsumer<String, String> c = consumer(Map.of(ConsumerConfig.ISOLATION_LEVEL_CONFIG, isolation))) {
            List<TopicPartition> tps = new ArrayList<>();
            for (PartitionInfo pi : c.partitionsFor(topic)) tps.add(new TopicPartition(topic, pi.partition()));
            c.assign(tps);
            c.seekToBeginning(tps);
            Map<TopicPartition, Long> begin = c.beginningOffsets(tps), end = c.endOffsets(tps);
            int count = 0, tomb = 0, gaps = 0;
            Map<String, Integer> perKey = new HashMap<>();
            Map<Integer, Long> lastOff = new HashMap<>();
            long minOff = Long.MAX_VALUE, maxOff = -1;
            long idleSince = System.currentTimeMillis();
            while (System.currentTimeMillis() - idleSince < 4000) {
                var recs = c.poll(Duration.ofMillis(300));
                if (!recs.isEmpty()) idleSince = System.currentTimeMillis();
                for (ConsumerRecord<String, String> r : recs) {
                    count++;
                    if (r.value() == null) tomb++;
                    perKey.merge(r.key(), 1, Integer::sum);
                    Long prev = lastOff.put(r.partition(), r.offset());
                    if (prev != null && r.offset() != prev + 1) gaps++;
                    minOff = Math.min(minOff, r.offset());
                    maxOff = Math.max(maxOff, r.offset());
                }
            }
            out("count", count);
            out("distinct_keys", perKey.size());
            out("keys_seen_more_than_once", perKey.values().stream().filter(x -> x > 1).count());
            out("tombstones", tomb);
            out("offset_gaps", gaps);
            out("min_offset", minOff == Long.MAX_VALUE ? -1 : minOff);
            out("max_offset", maxOff);
            out("beginning_offsets", begin.values().stream().mapToLong(Long::longValue).sum());
            out("end_offsets", end.values().stream().mapToLong(Long::longValue).sum());
            // records per key prefix: the runner compares them with what each step wrote
            for (String prefix : List.of("a", "b", "c", "d")) {
                long n = perKey.keySet().stream().filter(k -> k != null && k.startsWith(prefix + "-")).count();
                if (n > 0) out("prefix_" + prefix, n);
            }
        }
    }

    static void rackfetch(String topic, String rack) {
        Map<String, Object> extra = new HashMap<>();
        if (!rack.equals("-")) extra.put(ConsumerConfig.CLIENT_RACK_CONFIG, rack);
        try (KafkaConsumer<String, String> c = consumer(extra)) {
            List<TopicPartition> tps = new ArrayList<>();
            for (PartitionInfo pi : c.partitionsFor(topic)) tps.add(new TopicPartition(topic, pi.partition()));
            c.assign(tps);
            c.seekToBeginning(tps);
            int count = 0;
            long idleSince = System.currentTimeMillis();
            while (System.currentTimeMillis() - idleSince < 4000) {
                var recs = c.poll(Duration.ofMillis(300));
                if (!recs.isEmpty()) idleSince = System.currentTimeMillis();
                count += recs.count();
            }
            out("count", count);
            for (Map.Entry<MetricName, ? extends Metric> e : c.metrics().entrySet()) {
                MetricName m = e.getKey();
                if (m.group().equals("consumer-node-metrics") && m.name().equals("incoming-byte-total")) {
                    String node = m.tags().get("node-id");
                    double v = ((Number) e.getValue().metricValue()).doubleValue();
                    // node--1 is the bootstrap connection; the coordinator would be a huge id; data brokers are node-1..3
                    if (node.matches("node-[0-9]+")) out("bytes_" + node.replace("node-", "b"), (long) v);
                }
            }
        }
    }

    static String ids(List<Node> nodes) {
        return nodes.stream().map(n -> String.valueOf(n.id())).sorted().reduce((x, y) -> x + "," + y).orElse("");
    }

    /** Polls the partition-0 state every 200 ms; one line per change: w<ms since ready>=leader:L isr:... elr:... */
    static void watch(String topic, int seconds) throws Exception {
        Map<String, Object> cfg = Map.of(AdminClientConfig.BOOTSTRAP_SERVERS_CONFIG, BOOT,
                AdminClientConfig.REQUEST_TIMEOUT_MS_CONFIG, 1500, AdminClientConfig.DEFAULT_API_TIMEOUT_MS_CONFIG, 2000);
        try (Admin admin = Admin.create(cfg)) {
            admin.describeTopics(List.of(topic)).allTopicNames().get();
            System.out.println("ready");
            System.out.flush();
            long t0 = System.nanoTime();
            String last = "";
            while (System.nanoTime() - t0 < seconds * 1_000_000_000L) {
                String now;
                try {
                    TopicDescription d = admin.describeTopics(List.of(topic)).allTopicNames().get(3, TimeUnit.SECONDS).get(topic);
                    TopicPartitionInfo p = d.partitions().get(0);
                    now = "leader:" + (p.leader() == null ? "none" : p.leader().id()) + " isr:" + ids(p.isr())
                            + " elr:" + ids(p.elr()) + " lastKnownElr:" + ids(p.lastKnownElr());
                } catch (Exception e) {
                    now = "error:" + e.getClass().getSimpleName();
                }
                if (!now.equals(last)) {
                    System.out.println("w" + (System.nanoTime() - t0) / 1_000_000 + "=" + now);
                    System.out.flush();
                    last = now;
                }
                Thread.sleep(200);
            }
        }
    }

    /**
     * steady producer + partition watch + event markers, all timed from one t0 so they can be compared:
     * the runner writes a label to stdin right before it pauses/kills/stops a broker; this prints m<ms>=label.
     * Output: w<ms>=state, m<ms>=label, t<s>=ok/fail/maxLatency, slow_first_ms / slow_last_ms (send time of sends over 500 ms).
     */
    static void scenario(String topic, int perSec, int seconds, String acks, int dt) throws Exception {
        Map<String, Object> cfg = Map.of(AdminClientConfig.BOOTSTRAP_SERVERS_CONFIG, BOOT,
                AdminClientConfig.REQUEST_TIMEOUT_MS_CONFIG, 1500, AdminClientConfig.DEFAULT_API_TIMEOUT_MS_CONFIG, 2000);
        int slots = seconds + dt / 1000 + 5;
        AtomicInteger[] ok = new AtomicInteger[slots], fail = new AtomicInteger[slots];
        long[] maxLat = new long[slots];
        for (int i = 0; i < slots; i++) { ok[i] = new AtomicInteger(); fail[i] = new AtomicInteger(); }
        ConcurrentLinkedQueue<Long> lat = new ConcurrentLinkedQueue<>();
        ConcurrentLinkedQueue<String> lines = new ConcurrentLinkedQueue<>();
        AtomicReference<String> first = new AtomicReference<>("");
        long[] slow = {Long.MAX_VALUE, -1};
        try (Admin admin = Admin.create(cfg); KafkaProducer<String, String> p = producer(acks, dt)) {
            admin.describeTopics(List.of(topic)).allTopicNames().get();
            p.partitionsFor(topic);
            final long t0 = System.nanoTime();
            System.out.println("ready");
            System.out.flush();
            java.util.function.LongSupplier ms = () -> (System.nanoTime() - t0) / 1_000_000;
            Thread marks = new Thread(() -> {
                try (var in = new java.io.BufferedReader(new java.io.InputStreamReader(System.in))) {
                    String l;
                    while ((l = in.readLine()) != null) lines.add("m" + ms.getAsLong() + "=" + l.trim());
                } catch (Exception ignored) { }
            });
            marks.setDaemon(true);
            marks.start();
            Thread watcher = new Thread(() -> {
                String last = "";
                while (ms.getAsLong() < (seconds + 10) * 1000L) {
                    String now;
                    try {
                        TopicPartitionInfo pi = admin.describeTopics(List.of(topic)).allTopicNames().get(3, TimeUnit.SECONDS).get(topic).partitions().get(0);
                        now = "leader:" + (pi.leader() == null ? "none" : pi.leader().id()) + " isr:" + ids(pi.isr()) + " elr:" + ids(pi.elr());
                    } catch (Exception e) {
                        now = "error:" + e.getClass().getSimpleName();
                    }
                    if (!now.equals(last)) { lines.add("w" + ms.getAsLong() + "=" + now); last = now; }
                    try { Thread.sleep(200); } catch (InterruptedException e) { return; }
                }
            });
            watcher.setDaemon(true);
            watcher.start();
            long gapNs = 1_000_000_000L / perSec;
            int i = 0;
            while (System.nanoTime() - t0 < seconds * 1_000_000_000L) {
                long due = t0 + i * gapNs, now = System.nanoTime();
                if (due > now) TimeUnit.NANOSECONDS.sleep(due - now);
                final long sent = System.nanoTime();
                final long sentMs = (sent - t0) / 1_000_000;
                final int slot = (int) (sentMs / 1000);
                p.send(new ProducerRecord<>(topic, "s-" + i, "x"), (md, e) -> {
                    long l = (System.nanoTime() - sent) / 1_000_000;
                    if (e == null) { ok[slot].incrementAndGet(); lat.add(l); }
                    else { fail[slot].incrementAndGet(); first.compareAndSet("", err(e)); }
                    synchronized (maxLat) {
                        maxLat[slot] = Math.max(maxLat[slot], l);
                        if (l > 500) { slow[0] = Math.min(slow[0], sentMs); slow[1] = Math.max(slow[1], sentMs); }
                    }
                });
                i++;
            }
            p.flush();
            Thread.sleep(Math.max(0, (seconds + 10) * 1000L - ms.getAsLong()));
            out("sent", i);
        }
        lines.forEach(System.out::println);
        List<Long> l = new ArrayList<>(lat);
        Collections.sort(l);
        int okAll = 0, failAll = 0;
        for (int s = 0; s < seconds; s++) {
            okAll += ok[s].get();
            failAll += fail[s].get();
            System.out.println("t" + s + "=" + ok[s].get() + "/" + fail[s].get() + "/" + maxLat[s]);
        }
        out("ok", okAll);
        out("failed", failAll);
        out("first_error", first.get());
        out("p50_ms", l.isEmpty() ? -1 : l.get(l.size() / 2));
        out("p99_ms", l.isEmpty() ? -1 : l.get((int) (l.size() * 0.99)));
        out("max_ms", l.isEmpty() ? -1 : l.get(l.size() - 1));
        out("over_1000ms", l.stream().filter(x -> x > 1000).count());
        out("slow_first_ms", slow[1] < 0 ? -1 : slow[0]);
        out("slow_last_ms", slow[1]);
    }

    /** Sends 1,000-byte records as fast as the producer allows for SECONDS; prints bytes acknowledged in each second. */
    static void flood(String topic, int seconds, String clientId, int maxMbPerSec) throws Exception {
        Map<String, Object> p = new HashMap<>();
        p.put(ProducerConfig.BOOTSTRAP_SERVERS_CONFIG, BOOT);
        p.put(ProducerConfig.KEY_SERIALIZER_CLASS_CONFIG, StringSerializer.class.getName());
        p.put(ProducerConfig.VALUE_SERIALIZER_CLASS_CONFIG, StringSerializer.class.getName());
        p.put(ProducerConfig.CLIENT_ID_CONFIG, clientId);
        p.put(ProducerConfig.ACKS_CONFIG, "1");
        p.put(ProducerConfig.LINGER_MS_CONFIG, 5);
        p.put(ProducerConfig.BATCH_SIZE_CONFIG, 65536);
        p.put(ProducerConfig.BUFFER_MEMORY_CONFIG, 8 * 1024 * 1024);
        p.put(ProducerConfig.MAX_BLOCK_MS_CONFIG, 120000);
        p.put(ProducerConfig.DELIVERY_TIMEOUT_MS_CONFIG, 300000);
        p.put(ProducerConfig.REQUEST_TIMEOUT_MS_CONFIG, 120000);
        AtomicInteger[] acked = new AtomicInteger[seconds + 400];
        for (int i = 0; i < acked.length; i++) acked[i] = new AtomicInteger();
        String v = value(1000);
        double throttle;
        try (KafkaProducer<String, String> prod = new KafkaProducer<>(p)) {
            prod.partitionsFor(topic);
            long t0 = System.nanoTime();
            int i = 0;
            long gapNs = maxMbPerSec > 0 ? 1_000_000_000L / (maxMbPerSec * 1000L) : 0;   // 1,000 records of 1 KB per MB
            while (System.nanoTime() - t0 < seconds * 1_000_000_000L) {
                if (gapNs > 0) {
                    long due = t0 + i * gapNs, now = System.nanoTime();
                    if (due > now) TimeUnit.NANOSECONDS.sleep(due - now);
                }
                prod.send(new ProducerRecord<>(topic, null, v), (md, e) -> {
                    if (e == null) acked[(int) Math.min(acked.length - 1, (System.nanoTime() - t0) / 1_000_000_000L)].addAndGet(1000);
                });
                i++;
            }
            throttle = 0;
            for (var e : prod.metrics().entrySet())
                if (e.getKey().name().equals("produce-throttle-time-max") && e.getKey().group().equals("producer-metrics"))
                    throttle = ((Number) e.getValue().metricValue()).doubleValue();
            out("produce_throttle_time_max_ms", (long) throttle);
            out("sent", i);
        }
        long total = 0;
        for (int s = 0; s < seconds; s++) { System.out.println("s" + s + "=" + acked[s].get()); total += acked[s].get(); }
        out("acked_within_window_bytes", total);
    }
}
