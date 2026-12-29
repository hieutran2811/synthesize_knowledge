package lab.b14;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

import ch.qos.logback.classic.Level;
import lab.Lab;
import org.apache.kafka.clients.admin.NewTopic;
import org.apache.kafka.clients.producer.ProducerConfig;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.SpringBootConfiguration;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.kafka.config.ConcurrentKafkaListenerContainerFactory;
import org.springframework.kafka.config.KafkaListenerEndpointRegistry;
import org.springframework.kafka.config.TopicBuilder;
import org.springframework.kafka.core.ConsumerFactory;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.core.ProducerFactory;
import org.springframework.kafka.listener.ConcurrentMessageListenerContainer;
import org.springframework.kafka.support.SendResult;
import org.springframework.kafka.test.EmbeddedKafkaKraftBroker;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.annotation.Transactional;

/**
 * B14: Spring Kafka 4.2 under Spring Boot 4.2, against a real Kafka 4.4 broker (embedded KRaft broker in this JVM).
 * (1) What Boot configures for listeners and producers. (2) KafkaTemplate.send() is asynchronous: a failure shows up
 * only in the returned future; and with no reachable broker the call itself blocks for max.block.ms. (3) Dual write:
 * a DB transaction that rolls back after kafkaTemplate.send(): the message is still delivered. (4) Outbox: the same
 * flow through an outbox table and a poller, and a poller that fails after sending (duplicate). (5) Retries of the
 * default error handler re-run a side effect that already committed; an idempotent consumer. (6) Listener
 * concurrency above the number of partitions.
 */
public class MessagingLab {
    static String brokers;

    public static void main(String[] args) throws Exception {
        ((ch.qos.logback.classic.Logger) LoggerFactory.getLogger(org.slf4j.Logger.ROOT_LOGGER_NAME)).setLevel(Level.OFF);
        EmbeddedKafkaKraftBroker broker = new EmbeddedKafkaKraftBroker(1, 1);
        broker.afterPropertiesSet();
        brokers = broker.getBrokersAsString();
        System.out.println("B14 embedded sysprop_spring_kafka_bootstrap_servers=" + (System.getProperty("spring.kafka.bootstrap-servers") != null)
                + " sysprop_spring_embedded_kafka_brokers=" + (System.getProperty("spring.embedded.kafka.brokers") != null));
        try {
            defaults();
            sendAsync();
            sendBlocks();
            sendFuture();
            dualWrite();
            outbox();
            retry(false);
            retry(true);
            concurrency(6);
            concurrency(3);
        } finally {
            broker.destroy();
        }
    }

    static String[] props(String name, String... extra) {
        List<String> p = new ArrayList<>(List.of("spring.kafka.bootstrap-servers=" + brokers,
                "spring.kafka.consumer.group-id=g-" + name, "spring.kafka.consumer.auto-offset-reset=earliest",
                "spring.datasource.url=jdbc:h2:mem:b14" + name + ";DB_CLOSE_DELAY=-1",
                "spring.sql.init.mode=always", "spring.sql.init.schema-locations=classpath:b14.sql", "lab.topic=t-" + name));
        p.addAll(List.of(extra));
        return p.toArray(String[]::new);
    }

    // ---------------------------------------------------------------- (1) defaults
    @SpringBootConfiguration
    @EnableAutoConfiguration
    static class ListenerApp {
        @Bean
        NewTopic topic(@Value("${lab.topic}") String name) {
            return TopicBuilder.name(name).partitions(3).build();
        }

        @KafkaListener(id = "l", topics = "${lab.topic}")
        void on(String s) {}
    }

    static void defaults() {
        // no auto-offset-reset here: show what Boot leaves to Kafka
        ConfigurableApplicationContext ctx = Lab.start("B14 defaults", Lab.app(ListenerApp.class,
                "spring.kafka.bootstrap-servers=" + brokers, "spring.kafka.consumer.group-id=g-defaults", "lab.topic=t-defaults",
                "spring.datasource.url=jdbc:h2:mem:b14defaults"));
        if (ctx == null) return;
        var factory = ctx.getBean(ConcurrentKafkaListenerContainerFactory.class);
        var cp = factory.getContainerProperties();
        var c = (ConcurrentMessageListenerContainer<?, ?>) ctx.getBean(KafkaListenerEndpointRegistry.class).getListenerContainer("l");
        Map<String, Object> pf = ctx.getBean(ProducerFactory.class).getConfigurationProperties();
        Map<String, Object> cf = ctx.getBean(ConsumerFactory.class).getConfigurationProperties();
        System.out.println("B14 defaults ack_mode=" + cp.getAckMode() + " concurrency=" + c.getConcurrency()
                + " sync_commits=" + cp.isSyncCommits() + " missing_topics_fatal=" + cp.isMissingTopicsFatal()
                + " observation=" + cp.isObservationEnabled()
                + " error_handler=" + (c.getCommonErrorHandler() == null ? "null" : c.getCommonErrorHandler().getClass().getSimpleName())
                + " consumer_enable_auto_commit=" + cf.getOrDefault("enable.auto.commit", "absent")
                + " consumer_auto_offset_reset=" + cf.getOrDefault("auto.offset.reset", "absent")
                + " producer_acks=" + pf.getOrDefault("acks", "absent")
                + " kafka_default_max_block_ms=" + ProducerConfig.configDef().defaultValues().get("max.block.ms")
                + " kafka_default_max_request_size=" + ProducerConfig.configDef().defaultValues().get("max.request.size"));
        ctx.close();
    }

    // ---------------------------------------------------------------- (2) send() is asynchronous
    @SpringBootConfiguration
    @EnableAutoConfiguration
    static class ProducerApp {}

    @SuppressWarnings("unchecked")
    static void sendAsync() throws Exception {
        ConfigurableApplicationContext ctx = Lab.start("B14 send_async", Lab.app(ProducerApp.class,
                props("send", "logging.level.org.springframework.kafka.support.LoggingProducerListener=error")));
        if (ctx == null) return;
        KafkaTemplate<String, String> t = ctx.getBean(KafkaTemplate.class);
        t.send("t-send", "warm-up").get(10, TimeUnit.SECONDS);
        String big = "x".repeat(2_000_000);
        boolean caught = false;
        String thrown = "none";
        CompletableFuture<SendResult<String, String>> f = null;
        long t0 = System.nanoTime();
        try {
            f = t.send("t-send", big);
        } catch (Exception e) {
            caught = true;
            thrown = e.getClass().getSimpleName() + "/" + Lab.root(e).getClass().getSimpleName();
        }
        long ms = (System.nanoTime() - t0) / 1_000_000;
        String outcome = "none";
        if (f != null) {
            try {
                f.get(10, TimeUnit.SECONDS);
                outcome = "ok";
            } catch (ExecutionException e) {
                outcome = Lab.root(e).getClass().getSimpleName();
            }
        }
        Lab.sleep(300);
        System.out.println("B14 send_async payload_bytes=" + big.length() + " returned_ms=" + ms + " caught_by_try=" + caught + " thrown=" + thrown + " future=" + outcome);
        ctx.close();
    }

    @SuppressWarnings("unchecked")
    static void sendBlocks() {
        ConfigurableApplicationContext ctx = Lab.start("B14 send_blocks", Lab.app(ProducerApp.class,
                "spring.kafka.producer.properties.max.block.ms=3000", "spring.datasource.url=jdbc:h2:mem:b14blocks"),
                "--spring.kafka.bootstrap-servers=localhost:1");
        if (ctx == null) return;
        KafkaTemplate<String, String> t = ctx.getBean(KafkaTemplate.class);
        String thrown = "none";
        String outcome = "none";
        String used = String.valueOf(ctx.getBean(ProducerFactory.class).getConfigurationProperties().get("bootstrap.servers"));
        CompletableFuture<SendResult<String, String>> f = null;
        long t0 = System.nanoTime();
        try {
            f = t.send("nowhere", "v");
        } catch (Exception e) {
            thrown = e.getClass().getSimpleName() + "/" + Lab.root(e).getClass().getSimpleName();
        }
        long ms = (System.nanoTime() - t0) / 1_000_000;
        if (f != null) {
            try {
                f.get(10, TimeUnit.SECONDS);
                outcome = "ok";
            } catch (Exception e) {
                outcome = Lab.root(e).getClass().getSimpleName();
            }
        }
        System.out.println("B14 send_blocks bootstrap=" + used.replace(" ", "") + " max_block_ms=3000 returned_ms=" + ms + " thrown=" + thrown + " future=" + outcome);
        ctx.close();
    }

    /** A topic whose broker-side limit (max.message.bytes=1000) is far below the producer's max.request.size (1 MiB). */
    @SpringBootConfiguration
    @EnableAutoConfiguration
    static class FragileTopicApp {
        @Bean
        NewTopic topic(@Value("${lab.topic}") String name) {
            return TopicBuilder.name(name).config("max.message.bytes", "1000").build();
        }
    }

    @SuppressWarnings("unchecked")
    static void sendFuture() {
        ConfigurableApplicationContext ctx = Lab.start("B14 send_future", Lab.app(FragileTopicApp.class, props("fragile",
                "logging.level.org.springframework.kafka.support.LoggingProducerListener=error")));
        if (ctx == null) return;
        KafkaTemplate<String, String> t = ctx.getBean(KafkaTemplate.class);
        String thrown = "none";
        String outcome = "none";
        CompletableFuture<SendResult<String, String>> f = null;
        long t0 = System.nanoTime();
        try {
            f = t.send("t-fragile", "y".repeat(5000));
        } catch (Exception e) {
            thrown = e.getClass().getSimpleName() + "/" + Lab.root(e).getClass().getSimpleName();
        }
        long returned = (System.nanoTime() - t0) / 1_000_000;
        if (f != null) {
            try {
                f.get(20, TimeUnit.SECONDS);
                outcome = "ok";
            } catch (Exception e) {
                outcome = Lab.root(e).getClass().getSimpleName();
            }
        }
        long failed = (System.nanoTime() - t0) / 1_000_000;
        System.out.println("B14 send_future topic_max_message_bytes=1000 payload_bytes=5000 returned_ms=" + returned + " thrown=" + thrown
                + " future=" + outcome + " future_done_ms=" + failed);
        ctx.close();
    }

    // ---------------------------------------------------------------- (3) dual write
    @SpringBootConfiguration
    @EnableAutoConfiguration
    static class DualWriteApp {
        static final AtomicInteger RECEIVED = new AtomicInteger();

        @Bean
        NewTopic topic(@Value("${lab.topic}") String name) {
            return TopicBuilder.name(name).build();
        }

        @KafkaListener(id = "dw", topics = "${lab.topic}")
        void on(String s) {
            RECEIVED.incrementAndGet();
        }

        @Bean
        OrderService orderService(JdbcTemplate jdbc, KafkaTemplate<String, String> kafka, @Value("${lab.topic}") String topic) {
            return new OrderService(jdbc, kafka, topic);
        }
    }

    public static class OrderService {
        private final JdbcTemplate jdbc;
        private final KafkaTemplate<String, String> kafka;
        private final String topic;

        public OrderService(JdbcTemplate jdbc, KafkaTemplate<String, String> kafka, String topic) {
            this.jdbc = jdbc;
            this.kafka = kafka;
            this.topic = topic;
        }

        @Transactional
        public void placeThenFail(String note) {
            jdbc.update("insert into orders(note) values (?)", note);
            kafka.send(topic, note);
            throw new IllegalStateException("payment declined");
        }
    }

    static void dualWrite() {
        ConfigurableApplicationContext ctx = Lab.start("B14 dual_write", Lab.app(DualWriteApp.class, props("dw")));
        if (ctx == null) return;
        String thrown = "none";
        try {
            ctx.getBean(OrderService.class).placeThenFail("o-1");
        } catch (Exception e) {
            thrown = e.getClass().getSimpleName();
        }
        Lab.await(8000, () -> DualWriteApp.RECEIVED.get() >= 1);
        Integer rows = ctx.getBean(JdbcTemplate.class).queryForObject("select count(*) from orders", Integer.class);
        System.out.println("B14 dual_write thrown=" + thrown + " order_rows=" + rows + " messages_received=" + DualWriteApp.RECEIVED.get());
        ctx.close();
    }

    // ---------------------------------------------------------------- (4) outbox
    @SpringBootConfiguration
    @EnableAutoConfiguration
    @EnableScheduling
    static class OutboxApp {
        static final Map<String, AtomicInteger> RECEIVED = new ConcurrentHashMap<>();
        static final AtomicBoolean CRASH_ONCE = new AtomicBoolean();

        @Bean
        NewTopic topic(@Value("${lab.topic}") String name) {
            return TopicBuilder.name(name).build();
        }

        @KafkaListener(id = "ob", topics = "${lab.topic}")
        void on(String s) {
            RECEIVED.computeIfAbsent(s, k -> new AtomicInteger()).incrementAndGet();
        }

        @Bean
        OutboxService outboxService(JdbcTemplate jdbc, @Value("${lab.topic}") String topic) {
            return new OutboxService(jdbc, topic);
        }

        @Bean
        Poller poller(JdbcTemplate jdbc, KafkaTemplate<String, String> kafka) {
            return new Poller(jdbc, kafka);
        }
    }

    public static class OutboxService {
        private final JdbcTemplate jdbc;
        private final String topic;

        public OutboxService(JdbcTemplate jdbc, String topic) {
            this.jdbc = jdbc;
            this.topic = topic;
        }

        @Transactional
        public void place(String note, boolean fail) {
            jdbc.update("insert into orders(note) values (?)", note);
            jdbc.update("insert into outbox(topic, payload) values (?, ?)", topic, note);
            if (fail) throw new IllegalStateException("payment declined");
        }
    }

    public static class Poller {
        private final JdbcTemplate jdbc;
        private final KafkaTemplate<String, String> kafka;

        public Poller(JdbcTemplate jdbc, KafkaTemplate<String, String> kafka) {
            this.jdbc = jdbc;
            this.kafka = kafka;
        }

        @Scheduled(fixedDelay = 200)
        @Transactional
        public void publish() throws Exception {
            for (Map<String, Object> row : jdbc.queryForList("select id, topic, payload from outbox where sent_at is null order by id")) {
                kafka.send((String) row.get("TOPIC"), (String) row.get("PAYLOAD")).get(5, TimeUnit.SECONDS);
                if (OutboxApp.CRASH_ONCE.getAndSet(false)) throw new IllegalStateException("crash after send, before marking sent");
                jdbc.update("update outbox set sent_at = current_timestamp where id = ?", row.get("ID"));
            }
        }
    }

    static int got(String payload) {
        AtomicInteger n = OutboxApp.RECEIVED.get(payload);
        return n == null ? 0 : n.get();
    }

    static void outbox() {
        ConfigurableApplicationContext ctx = Lab.start("B14 outbox", Lab.app(OutboxApp.class, props("ob")));
        if (ctx == null) return;
        OutboxService svc = ctx.getBean(OutboxService.class);
        JdbcTemplate jdbc = ctx.getBean(JdbcTemplate.class);
        try {
            svc.place("failed-order", true);
        } catch (Exception ignored) {
            // the business transaction rolled back
        }
        Lab.sleep(1500);
        Integer outboxAfterFail = jdbc.queryForObject("select count(*) from outbox", Integer.class);
        long t0 = System.nanoTime();
        svc.place("ok-order", false);
        Lab.await(8000, () -> got("ok-order") >= 1);
        long latency = (System.nanoTime() - t0) / 1_000_000;
        OutboxApp.CRASH_ONCE.set(true);
        svc.place("crash-order", false);
        Lab.await(8000, () -> got("crash-order") >= 2);
        Lab.sleep(800);
        Integer unsent = jdbc.queryForObject("select count(*) from outbox where sent_at is null", Integer.class);
        Integer orders = jdbc.queryForObject("select count(*) from orders", Integer.class);
        System.out.println("B14 outbox failed_tx_outbox_rows=" + outboxAfterFail + " failed_tx_received=" + got("failed-order")
                + " committed_received=" + got("ok-order") + " commit_to_receive_ms=" + latency
                + " crash_after_send_received=" + got("crash-order") + " order_rows=" + orders + " outbox_unsent=" + unsent);
        ctx.close();
    }

    // ---------------------------------------------------------------- (5) retries repeat a committed side effect
    @SpringBootConfiguration
    @EnableAutoConfiguration
    static class RetryApp {
        static final AtomicInteger ATTEMPTS = new AtomicInteger();
        static volatile boolean idempotent;
        private final Ledger ledger;

        RetryApp(Ledger ledger) {
            this.ledger = ledger;
        }

        @Bean
        NewTopic topic(@Value("${lab.topic}") String name) {
            return TopicBuilder.name(name).build();
        }

        @KafkaListener(id = "pay", topics = "${lab.topic}")
        void on(String key) {
            ledger.record(key, idempotent);
            if (ATTEMPTS.incrementAndGet() <= 2) throw new IllegalStateException("downstream timeout");
        }
    }

    @SpringBootConfiguration
    static class LedgerConfig {
        @Bean
        Ledger ledger(JdbcTemplate jdbc) {
            return new Ledger(jdbc);
        }
    }

    public static class Ledger {
        private final JdbcTemplate jdbc;

        public Ledger(JdbcTemplate jdbc) {
            this.jdbc = jdbc;
        }

        @Transactional
        public void record(String key, boolean idempotent) {
            if (idempotent) {
                try {
                    jdbc.update("insert into processed(msg_key) values (?)", key);
                } catch (DuplicateKeyException already) {
                    return;
                }
            }
            jdbc.update("insert into ledger(msg_key) values (?)", key);
        }
    }

    @SuppressWarnings("unchecked")
    static void retry(boolean idempotent) throws Exception {
        RetryApp.ATTEMPTS.set(0);
        RetryApp.idempotent = idempotent;
        String name = idempotent ? "idem" : "naive";
        var app = Lab.app(RetryApp.class, props(name));
        app.addPrimarySources(List.of(LedgerConfig.class));
        ConfigurableApplicationContext ctx = Lab.start("B14 retry", app);
        if (ctx == null) return;
        ctx.getBean(KafkaTemplate.class).send("t-" + name, "payment-42").get(10, TimeUnit.SECONDS);
        Lab.await(10000, () -> RetryApp.ATTEMPTS.get() >= 3);
        Lab.sleep(1000);
        Integer rows = ctx.getBean(JdbcTemplate.class).queryForObject("select count(*) from ledger", Integer.class);
        System.out.println("B14 retry mode=" + name + " attempts=" + RetryApp.ATTEMPTS.get() + " ledger_rows=" + rows);
        ctx.close();
    }

    // ---------------------------------------------------------------- (6) concurrency vs partitions
    static void concurrency(int n) {
        ConfigurableApplicationContext ctx = Lab.start("B14 concurrency", Lab.app(ListenerApp.class,
                props("conc" + n, "spring.kafka.listener.concurrency=" + n)));
        if (ctx == null) return;
        var c = (ConcurrentMessageListenerContainer<?, ?>) ctx.getBean(KafkaListenerEndpointRegistry.class).getListenerContainer("l");
        Lab.await(20000, () -> c.getContainers().stream().mapToInt(k -> k.getAssignedPartitions() == null ? 0 : k.getAssignedPartitions().size()).sum() == 3);
        List<Integer> assigned = new ArrayList<>(c.getContainers().stream()
                .map(k -> k.getAssignedPartitions() == null ? 0 : k.getAssignedPartitions().size()).toList());
        assigned.sort((a, b) -> b - a);
        System.out.println("B14 concurrency partitions=3 configured=" + n + " consumers=" + c.getContainers().size()
                + " assigned=" + assigned.toString().replace(" ", "").replace("[", "").replace("]", ""));
        ctx.close();
    }
}
