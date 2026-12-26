package lab;

import com.rabbitmq.client.Channel;
import com.rabbitmq.client.GetResponse;
import org.apache.kafka.clients.admin.Admin;
import org.apache.kafka.clients.admin.AdminClientConfig;
import org.apache.kafka.clients.admin.NewTopic;
import org.apache.kafka.clients.consumer.CommitFailedException;
import org.apache.kafka.clients.consumer.ConsumerConfig;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.consumer.KafkaConsumer;
import org.apache.kafka.clients.consumer.OffsetAndMetadata;
import org.apache.kafka.clients.producer.KafkaProducer;
import org.apache.kafka.clients.producer.ProducerConfig;
import org.apache.kafka.clients.producer.ProducerRecord;
import org.apache.kafka.common.TopicPartition;
import org.apache.kafka.common.serialization.StringDeserializer;
import org.apache.kafka.common.serialization.StringSerializer;
import org.springframework.amqp.core.AcknowledgeMode;
import org.springframework.amqp.core.MessageListener;
import org.springframework.amqp.core.Queue;
import org.springframework.amqp.core.QueueBuilder;
import org.springframework.amqp.rabbit.connection.CachingConnectionFactory;
import org.springframework.amqp.rabbit.connection.Connection;
import org.springframework.amqp.rabbit.core.RabbitAdmin;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.amqp.rabbit.listener.AbstractMessageListenerContainer;
import org.springframework.amqp.rabbit.listener.SimpleMessageListenerContainer;
import org.springframework.kafka.core.DefaultKafkaConsumerFactory;
import org.springframework.kafka.core.DefaultKafkaProducerFactory;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.listener.ContainerProperties;
import org.springframework.kafka.listener.DeadLetterPublishingRecoverer;
import org.springframework.kafka.listener.DefaultErrorHandler;
import org.springframework.kafka.listener.KafkaMessageListenerContainer;
import org.springframework.util.backoff.FixedBackOff;

import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Properties;
import java.util.Set;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * J43: Kafka 4.4 client and Spring Kafka/AMQP 4.2 defaults against real brokers (apache/kafka:4.4.0, rabbitmq:4.4.2).
 * Broker hosts come from KAFKA and RABBIT; the RabbitMQ user and password come from RABBIT_USER and RABBIT_PASS.
 */
public class MqLab {
    static final String BOOT = System.getenv().getOrDefault("KAFKA", "kafka:9092");

    public static void main(String[] args) throws Exception {
        kafkaDefaults();
        try (Admin admin = Admin.create(Map.of(AdminClientConfig.BOOTSTRAP_SERVERS_CONFIG, BOOT))) {
            admin.createTopics(List.of(new NewTopic("t-order", 3, (short) 1), new NewTopic("t-reset", 1, (short) 1),
                    new NewTopic("t-commit", 1, (short) 1), new NewTopic("t-poll", 1, (short) 1), new NewTopic("t-tx", 1, (short) 1),
                    new NewTopic("t-poison", 1, (short) 1), new NewTopic("t-poison2", 1, (short) 1))).all().get();
            ordering();
            offsetReset();
            commitCrash();
            pollInterval();
            transactions();
            springErrorHandler(admin);
        }
        rabbit();
        System.exit(0);
    }

    static Map<String, Object> producerProps() {
        Map<String, Object> p = new HashMap<>();
        p.put(ProducerConfig.BOOTSTRAP_SERVERS_CONFIG, BOOT);
        p.put(ProducerConfig.KEY_SERIALIZER_CLASS_CONFIG, StringSerializer.class);
        p.put(ProducerConfig.VALUE_SERIALIZER_CLASS_CONFIG, StringSerializer.class);
        return p;
    }

    static Properties consumerProps(String group, Map<String, Object> extra) {
        Properties p = new Properties();
        p.put(ConsumerConfig.BOOTSTRAP_SERVERS_CONFIG, BOOT);
        p.put(ConsumerConfig.GROUP_ID_CONFIG, group);
        p.put(ConsumerConfig.KEY_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class);
        p.put(ConsumerConfig.VALUE_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class);
        p.putAll(extra);
        return p;
    }

    static void produce(String topic, List<String[]> keyValues) throws Exception {
        try (KafkaProducer<String, String> p = new KafkaProducer<>(producerProps())) {
            for (String[] kv : keyValues) p.send(new ProducerRecord<>(topic, kv[0], kv[1])).get();
        }
    }

    /** Polls until n records arrived or the time is up. */
    static List<ConsumerRecord<String, String>> drain(KafkaConsumer<String, String> c, int n, long ms) {
        List<ConsumerRecord<String, String>> got = new ArrayList<>();
        long end = System.currentTimeMillis() + ms;
        while (got.size() < n && System.currentTimeMillis() < end) c.poll(Duration.ofMillis(200)).forEach(got::add);
        return got;
    }

    static void kafkaDefaults() {
        ProducerConfig pc = new ProducerConfig(producerProps());
        System.out.println("producer_defaults acks=" + pc.getString(ProducerConfig.ACKS_CONFIG)
                + " enable_idempotence=" + pc.getBoolean(ProducerConfig.ENABLE_IDEMPOTENCE_CONFIG)
                + " linger_ms=" + pc.getLong(ProducerConfig.LINGER_MS_CONFIG)
                + " batch_size=" + pc.getInt(ProducerConfig.BATCH_SIZE_CONFIG)
                + " max_in_flight=" + pc.getInt(ProducerConfig.MAX_IN_FLIGHT_REQUESTS_PER_CONNECTION)
                + " delivery_timeout_ms=" + pc.getInt(ProducerConfig.DELIVERY_TIMEOUT_MS_CONFIG));
        Map<String, Object> cp = new HashMap<>();
        consumerProps("x", Map.of()).forEach((k, v) -> cp.put((String) k, v));
        ConsumerConfig cc = new ConsumerConfig(cp);
        System.out.println("consumer_defaults enable_auto_commit=" + cc.getBoolean(ConsumerConfig.ENABLE_AUTO_COMMIT_CONFIG)
                + " auto_commit_interval_ms=" + cc.getInt(ConsumerConfig.AUTO_COMMIT_INTERVAL_MS_CONFIG)
                + " auto_offset_reset=" + cc.getString(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG)
                + " max_poll_records=" + cc.getInt(ConsumerConfig.MAX_POLL_RECORDS_CONFIG)
                + " max_poll_interval_ms=" + cc.getInt(ConsumerConfig.MAX_POLL_INTERVAL_MS_CONFIG)
                + " session_timeout_ms=" + cc.getInt(ConsumerConfig.SESSION_TIMEOUT_MS_CONFIG)
                + " isolation_level=" + cc.getString(ConsumerConfig.ISOLATION_LEVEL_CONFIG)
                + " group_protocol=" + cc.getString(ConsumerConfig.GROUP_PROTOCOL_CONFIG));
    }

    static void ordering() throws Exception {
        List<String[]> sent = new ArrayList<>();
        for (int i = 0; i < 30; i++) sent.add(new String[]{"k" + (i % 3), String.valueOf(i)});
        produce("t-order", sent);
        try (KafkaConsumer<String, String> c = new KafkaConsumer<>(consumerProps("g-order", Map.of(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "earliest")))) {
            c.subscribe(List.of("t-order"));
            List<ConsumerRecord<String, String>> got = drain(c, 30, 20000);
            Map<String, Integer> last = new HashMap<>();
            boolean perKey = true, global = true;
            int prev = -1;
            Set<Integer> partitions = new java.util.TreeSet<>();
            for (ConsumerRecord<String, String> r : got) {
                int v = Integer.parseInt(r.value());
                if (last.getOrDefault(r.key(), -1) > v) perKey = false;
                last.put(r.key(), v);
                if (v < prev) global = false;
                prev = v;
                partitions.add(r.partition());
            }
            StringBuilder head = new StringBuilder();
            for (int i = 0; i < Math.min(9, got.size()); i++) head.append(i == 0 ? "" : ",").append(got.get(i).value());
            System.out.println("ordering received=" + got.size() + " partitions=" + partitions.size() + " per_key_in_order=" + perKey
                    + " global_in_send_order=" + global + " first9=" + head);
        }
    }

    static void offsetReset() throws Exception {
        List<String[]> ten = new ArrayList<>();
        for (int i = 0; i < 10; i++) ten.add(new String[]{null, "m" + i});
        produce("t-reset", ten);
        int latest, earliest;
        try (KafkaConsumer<String, String> c = new KafkaConsumer<>(consumerProps("g-latest", Map.of()))) {
            c.subscribe(List.of("t-reset"));
            latest = drain(c, 10, 5000).size();
        }
        try (KafkaConsumer<String, String> c = new KafkaConsumer<>(consumerProps("g-earliest", Map.of(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "earliest")))) {
            c.subscribe(List.of("t-reset"));
            earliest = drain(c, 10, 10000).size();
        }
        System.out.println("offset_reset already_in_topic=10 new_group_default_latest_got=" + latest + " new_group_earliest_got=" + earliest);
    }

    static void commitCrash() throws Exception {
        List<String[]> ten = new ArrayList<>();
        for (int i = 0; i < 10; i++) ten.add(new String[]{null, "c" + i});
        produce("t-commit", ten);
        Map<String, Object> manual = Map.of(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "earliest", ConsumerConfig.ENABLE_AUTO_COMMIT_CONFIG, false,
                ConsumerConfig.MAX_POLL_RECORDS_CONFIG, 10);
        // A: processes all 10, but has committed only up to the 5th when it dies.
        try (KafkaConsumer<String, String> a = new KafkaConsumer<>(consumerProps("g-manual", manual))) {
            a.subscribe(List.of("t-commit"));
            drain(a, 10, 10000);
            a.commitSync(Map.of(new TopicPartition("t-commit", 0), new OffsetAndMetadata(5)));
        }
        int redelivered;
        try (KafkaConsumer<String, String> b = new KafkaConsumer<>(consumerProps("g-manual", manual))) {
            b.subscribe(List.of("t-commit"));
            redelivered = drain(b, 10, 6000).size();
        }
        // C: auto-commit on, takes 10 records, finishes only 3, then shuts down normally.
        Map<String, Object> auto = Map.of(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "earliest", ConsumerConfig.MAX_POLL_RECORDS_CONFIG, 10);
        try (KafkaConsumer<String, String> c = new KafkaConsumer<>(consumerProps("g-auto", auto))) {
            c.subscribe(List.of("t-commit"));
            drain(c, 10, 10000);   // "processes" 3 of them, then the app shuts down
        }
        int afterAuto;
        try (KafkaConsumer<String, String> d = new KafkaConsumer<>(consumerProps("g-auto", auto))) {
            d.subscribe(List.of("t-commit"));
            afterAuto = drain(d, 10, 6000).size();
        }
        System.out.println("commit manual_processed=10 committed_offset=5 next_consumer_got_again=" + redelivered
                + " | auto_commit_processed=3 of 10 next_consumer_got=" + afterAuto + " lost=" + (7 - afterAuto));
    }

    static void pollInterval() throws Exception {
        produce("t-poll", List.of(new String[]{null, "p0"}, new String[]{null, "p1"}));
        Map<String, Object> slow = Map.of(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "earliest", ConsumerConfig.ENABLE_AUTO_COMMIT_CONFIG, false,
                ConsumerConfig.MAX_POLL_RECORDS_CONFIG, 1, ConsumerConfig.MAX_POLL_INTERVAL_MS_CONFIG, 3000);
        String outcome;
        try (KafkaConsumer<String, String> c = new KafkaConsumer<>(consumerProps("g-poll", slow))) {
            c.subscribe(List.of("t-poll"));
            drain(c, 1, 10000);
            Thread.sleep(6000);   // processing takes longer than max.poll.interval.ms
            try { c.commitSync(); outcome = "committed"; }
            catch (CommitFailedException e) { outcome = "CommitFailedException"; }
            catch (Exception e) { outcome = e.getClass().getSimpleName(); }
        }
        System.out.println("poll_interval max_poll_interval_ms=3000 processing_ms=6000 commit=" + outcome);
    }

    static void transactions() throws Exception {
        Map<String, Object> tp = producerProps();
        tp.put(ProducerConfig.TRANSACTIONAL_ID_CONFIG, "lab-tx");
        try (KafkaProducer<String, String> p = new KafkaProducer<>(tp)) {
            p.initTransactions();
            p.beginTransaction();
            for (int i = 0; i < 5; i++) p.send(new ProducerRecord<>("t-tx", "aborted" + i));
            p.flush();
            p.abortTransaction();
            p.beginTransaction();
            for (int i = 0; i < 3; i++) p.send(new ProducerRecord<>("t-tx", "committed" + i));
            p.commitTransaction();
        }
        int unc, com;
        try (KafkaConsumer<String, String> c = new KafkaConsumer<>(consumerProps("g-tx-u", Map.of(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "earliest")))) {
            c.subscribe(List.of("t-tx"));
            unc = drain(c, 8, 8000).size();
        }
        try (KafkaConsumer<String, String> c = new KafkaConsumer<>(consumerProps("g-tx-c", Map.of(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "earliest",
                ConsumerConfig.ISOLATION_LEVEL_CONFIG, "read_committed")))) {
            c.subscribe(List.of("t-tx"));
            com = drain(c, 8, 8000).size();
        }
        System.out.println("transactions aborted=5 committed=3 default_isolation_read=" + unc + " read_committed_read=" + com);
    }

    static void springErrorHandler(Admin admin) throws Exception {
        produce("t-poison", List.of(new String[]{null, "a"}, new String[]{null, "poison"}, new String[]{null, "b"}));
        produce("t-poison2", List.of(new String[]{null, "a"}, new String[]{null, "poison"}, new String[]{null, "b"}));
        Map<String, Object> cprops = new HashMap<>();
        consumerProps("unused", Map.of(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "earliest")).forEach((k, v) -> cprops.put((String) k, v));
        cprops.remove(ConsumerConfig.GROUP_ID_CONFIG);

        for (int variant = 1; variant <= 2; variant++) {
            String topic = variant == 1 ? "t-poison" : "t-poison2", group = "g-spring" + variant;
            AtomicInteger poisonAttempts = new AtomicInteger();
            List<String> processed = new CopyOnWriteArrayList<>();
            ContainerProperties props = new ContainerProperties(topic);
            props.setGroupId(group);
            props.setMessageListener((org.springframework.kafka.listener.MessageListener<String, String>) r -> {
                if (r.value().equals("poison")) { poisonAttempts.incrementAndGet(); throw new IllegalStateException("bad record"); }
                processed.add(r.value());
            });
            KafkaMessageListenerContainer<String, String> container = new KafkaMessageListenerContainer<>(new DefaultKafkaConsumerFactory<>(cprops), props);
            DefaultErrorHandler handler = variant == 1 ? new DefaultErrorHandler()
                    : new DefaultErrorHandler(new DeadLetterPublishingRecoverer(new KafkaTemplate<>(new DefaultKafkaProducerFactory<>(producerProps()))),
                    new FixedBackOff(0, 2));
            container.setCommonErrorHandler(handler);
            container.start();
            long end = System.currentTimeMillis() + 30000;
            while (!processed.contains("b") && System.currentTimeMillis() < end) Thread.sleep(100);
            Thread.sleep(1500);   // let the container commit
            container.stop();
            OffsetAndMetadata om = admin.listConsumerGroupOffsets(group).partitionsToOffsetAndMetadata().get().get(new TopicPartition(topic, 0));
            long committed = om == null ? -1 : om.offset();
            String dlt = "none";
            int dltCount = 0;
            if (variant == 2) {
                for (String t : admin.listTopics().names().get()) if (t.startsWith("t-poison2") && !t.equals("t-poison2")) dlt = t;
                if (!dlt.equals("none")) try (KafkaConsumer<String, String> c = new KafkaConsumer<>(consumerProps("g-dlt", Map.of(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "earliest")))) {
                    c.subscribe(List.of(dlt));
                    dltCount = drain(c, 1, 10000).size();
                }
            }
            System.out.println("spring_kafka handler=" + (variant == 1 ? "DefaultErrorHandler()" : "DLPR+FixedBackOff(0,2)")
                    + " poison_attempts=" + poisonAttempts.get() + " processed=" + String.join(",", processed)
                    + " committed_offset=" + committed + " dlt_topic=" + dlt + " dlt_records=" + dltCount);
        }
    }

    static void rabbit() throws Exception {
        CachingConnectionFactory cf = new CachingConnectionFactory(System.getenv().getOrDefault("RABBIT", "rabbit"));
        cf.setUsername(System.getenv("RABBIT_USER"));
        cf.setPassword(System.getenv("RABBIT_PASS"));
        RabbitAdmin admin = new RabbitAdmin(cf);
        admin.declareQueue(new Queue("q.loop"));
        admin.declareQueue(new Queue("q.dlx.dlq"));
        admin.declareQueue(QueueBuilder.durable("q.dlx").deadLetterExchange("").deadLetterRoutingKey("q.dlx.dlq").build());
        admin.declareQueue(new Queue("q.manual"));
        RabbitTemplate template = new RabbitTemplate(cf);

        SimpleMessageListenerContainer probe = new SimpleMessageListenerContainer(cf);
        System.out.println("rabbit_defaults prefetch=" + AbstractMessageListenerContainer.DEFAULT_PREFETCH_COUNT
                + " ack_mode=" + probe.getAcknowledgeMode());

        for (int variant = 1; variant <= 2; variant++) {
            String q = variant == 1 ? "q.loop" : "q.dlx";
            template.convertAndSend("", q, "poison");
            AtomicInteger deliveries = new AtomicInteger();
            SimpleMessageListenerContainer c = new SimpleMessageListenerContainer(cf);
            c.setQueueNames(q);
            if (variant == 2) c.setDefaultRequeueRejected(false);
            c.setMessageListener((MessageListener) m -> { deliveries.incrementAndGet(); throw new IllegalStateException("bad message"); });
            c.start();
            Thread.sleep(3000);
            c.stop();
            String extra = variant == 2 ? " dlq_messages=" + admin.getQueueInfo("q.dlx.dlq").getMessageCount() : "";
            System.out.println("rabbit_poison requeue_rejected=" + (variant == 1 ? "default" : "false") + " deliveries_in_3s=" + deliveries.get()
                    + " left_in_queue=" + admin.getQueueInfo(q).getMessageCount() + extra);
            admin.purgeQueue(q, false);
        }

        // Manual ack: take 5, ack 2, lose the connection. The other 3 come back marked redelivered.
        for (int i = 0; i < 5; i++) template.convertAndSend("", "q.manual", "job" + i);
        Connection conn = cf.createConnection();
        Channel ch = conn.createChannel(false);
        ch.basicQos(10);
        List<Long> tags = new CopyOnWriteArrayList<>();
        ch.basicConsume("q.manual", false, (tag, d) -> tags.add(d.getEnvelope().getDeliveryTag()), tag -> { });
        long end = System.currentTimeMillis() + 5000;
        while (tags.size() < 5 && System.currentTimeMillis() < end) Thread.sleep(50);
        ch.basicAck(tags.get(0), false);
        ch.basicAck(tags.get(1), false);
        ch.abort();
        cf.resetConnection();
        Thread.sleep(500);
        int back = 0, flagged = 0;
        Channel ch2 = cf.createConnection().createChannel(false);
        GetResponse r;
        while ((r = ch2.basicGet("q.manual", true)) != null) { back++; if (r.getEnvelope().isRedeliver()) flagged++; }
        System.out.println("rabbit_unacked received=" + tags.size() + " acked=2 came_back=" + back + " redelivered_flag=" + flagged);
        ch2.close();

        // Unroutable message: the default template neither fails nor tells you.
        String outcome;
        try { template.convertAndSend("", "no.such.queue", "lost"); outcome = "returned_normally"; }
        catch (Exception e) { outcome = e.getClass().getSimpleName(); }
        CachingConnectionFactory rcf = new CachingConnectionFactory(System.getenv().getOrDefault("RABBIT", "rabbit"));
        rcf.setUsername(System.getenv("RABBIT_USER"));
        rcf.setPassword(System.getenv("RABBIT_PASS"));
        rcf.setPublisherReturns(true);
        RabbitTemplate mandatory = new RabbitTemplate(rcf);
        mandatory.setMandatory(true);
        AtomicInteger returned = new AtomicInteger();
        mandatory.setReturnsCallback(ret -> returned.incrementAndGet());
        mandatory.convertAndSend("", "no.such.queue", "lost");
        Thread.sleep(1500);
        System.out.println("rabbit_unroutable default_send=" + outcome + " mandatory_returns=" + returned.get());
        rcf.destroy();
        cf.destroy();
    }
}
