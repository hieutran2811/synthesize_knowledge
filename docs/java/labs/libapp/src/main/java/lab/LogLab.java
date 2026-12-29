package lab;

import ch.qos.logback.classic.AsyncAppender;
import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.LoggerContext;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.AppenderBase;
import ch.qos.logback.core.read.ListAppender;
import java.lang.management.ManagementFactory;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;

// J26: SLF4J 2.0.20 + Logback 1.6.8. Default configuration, cost of disabled log statements, exception logging,
// AsyncAppender dropping events, MDC across thread pools and virtual threads.
public class LogLab {
    static final com.sun.management.ThreadMXBean MX = (com.sun.management.ThreadMXBean) ManagementFactory.getThreadMXBean();
    static long alloc() { return MX.getThreadAllocatedBytes(Thread.currentThread().threadId()); }

    // An appender that takes 1 ms per event, like a slow disk or a remote log endpoint.
    static final class SlowAppender extends AppenderBase<ILoggingEvent> {
        final AtomicInteger info = new AtomicInteger(), warn = new AtomicInteger();
        @Override protected void append(ILoggingEvent e) {
            try { Thread.sleep(1); } catch (InterruptedException ignored) { Thread.currentThread().interrupt(); }
            if (e.getLevel() == Level.WARN) warn.incrementAndGet(); else info.incrementAndGet();
        }
    }

    // AsyncAppender does not count what it drops. isDiscardable is asked only when less than discardingThreshold of the queue
    // is free, so counting its "true" answers counts the events dropped by the threshold (not those lost to a full queue).
    static final class CountingAsyncAppender extends AsyncAppender {
        final AtomicInteger discarded = new AtomicInteger();
        @Override protected boolean isDiscardable(ILoggingEvent e) {
            boolean d = super.isDiscardable(e);
            if (d) discarded.incrementAndGet();
            return d;
        }
    }

    public static void main(String[] args) throws Exception {
        LoggerContext ctx = (LoggerContext) LoggerFactory.getILoggerFactory();
        Logger root = ctx.getLogger(org.slf4j.Logger.ROOT_LOGGER_NAME);
        System.out.println("default_config|root_level=" + root.getEffectiveLevel() + "|appenders=" + (root.iteratorForAppenders().hasNext() ? root.iteratorForAppenders().next().getClass().getSimpleName() : "none"));

        // From here on: root at INFO, events captured in memory, nothing printed.
        root.detachAndStopAllAppenders();
        root.setLevel(Level.INFO);
        ListAppender<ILoggingEvent> list = new ListAppender<>();
        list.setContext(ctx);
        list.start();
        root.addAppender(list);
        org.slf4j.Logger log = LoggerFactory.getLogger("lab.orders");

        // 1. Disabled DEBUG statements: what they still cost.
        int n = 1_000_000;
        for (int round = 0; round < 3; round++) {
            long t0 = System.nanoTime(), a0 = alloc();
            for (int i = 0; i < n; i++) log.debug("order " + i + " total " + (i * 1000L));
            long tc = System.nanoTime() - t0, ac = alloc() - a0;
            t0 = System.nanoTime(); a0 = alloc();
            for (int i = 0; i < n; i++) log.debug("order {} total {}", i, i * 1000L);
            long tp = System.nanoTime() - t0, ap = alloc() - a0;
            t0 = System.nanoTime(); a0 = alloc();
            for (int i = 0; i < n; i++) if (log.isDebugEnabled()) log.debug("order {} total {}", i, i * 1000L);
            long tg = System.nanoTime() - t0, ag = alloc() - a0;
            t0 = System.nanoTime(); a0 = alloc();
            for (int i = 0; i < n; i++) { final int id = i; log.atDebug().setMessage("order {} total {}").addArgument(() -> id).addArgument(() -> id * 1000L).log(); }
            long tf = System.nanoTime() - t0, af = alloc() - a0;
            System.out.println("disabled_debug|round=" + round + "|calls=" + n
                    + "|concat_ms=" + tc / 1_000_000 + "|concat_bytes=" + ac
                    + "|placeholders_ms=" + tp / 1_000_000 + "|placeholders_bytes=" + ap
                    + "|guarded_ms=" + tg / 1_000_000 + "|guarded_bytes=" + ag
                    + "|fluent_supplier_ms=" + tf / 1_000_000 + "|fluent_supplier_bytes=" + af);
        }

        // 2. Exceptions: only a Throwable passed as the last argument keeps the stack trace.
        Exception ex = new IllegalStateException("db down");
        list.list.clear();
        log.error("failed order {}", 42, ex);
        log.error("failed order 42: " + ex);
        log.error("failed order {}: {}", 42, ex.getMessage());
        StringBuilder sb = new StringBuilder("exception_logging");
        String[] names = {"throwable_last_arg", "concatenated", "message_only"};
        for (int i = 0; i < 3; i++) {
            ILoggingEvent e = list.list.get(i);
            sb.append("|").append(names[i]).append("_has_stack_trace=").append(e.getThrowableProxy() != null);
        }
        System.out.println(sb);

        // 3. AsyncAppender in front of a slow appender: 2,000 INFO then 20 WARN as fast as possible.
        // A warm-up pass first (not reported), then two rounds with the configurations in different orders.
        String[][] plan = {{"warmup"}, {"default", "discardingThreshold0", "neverBlock"}, {"neverBlock", "discardingThreshold0", "default"}};
        for (int round = 0; round < plan.length; round++) for (String cfg : plan[round]) {
            Logger l = ctx.getLogger("lab.async." + cfg + "." + round);
            l.setAdditive(false);
            l.setLevel(Level.INFO);
            SlowAppender slow = new SlowAppender();
            slow.setContext(ctx);
            slow.start();
            CountingAsyncAppender async = new CountingAsyncAppender();
            async.setContext(ctx);
            if (cfg.equals("discardingThreshold0")) async.setDiscardingThreshold(0);
            if (cfg.equals("neverBlock")) async.setNeverBlock(true);
            async.setMaxFlushTime(60_000);
            async.addAppender(slow);
            async.start();
            l.addAppender(async);
            long t0 = System.nanoTime();
            for (int i = 0; i < 2000; i++) l.info("info {}", i);
            for (int i = 0; i < 20; i++) l.warn("warn {}", i);
            long callerMs = (System.nanoTime() - t0) / 1_000_000;
            async.stop();                                   // waits for the queue to drain (maxFlushTime)
            if (round == 0) continue;
            int written = slow.info.get() + slow.warn.get();
            System.out.println("async|round=" + round + "|config=" + cfg + "|queue_size=" + async.getQueueSize() + "|caller_ms=" + callerMs
                    + "|info_sent=2000|info_written=" + slow.info.get() + "|warn_sent=20|warn_written=" + slow.warn.get()
                    + "|discarded_by_threshold=" + async.discarded.get() + "|lost_other=" + (2020 - written - async.discarded.get()));
        }

        // 4. MDC is per thread.
        MDC.put("requestId", "r-1");
        ExecutorService pool = Executors.newSingleThreadExecutor();
        String inPool = pool.submit(() -> String.valueOf(MDC.get("requestId"))).get();
        pool.submit(() -> MDC.put("user", "alice")).get();                       // task 1 forgets to clear
        String leaked = pool.submit(() -> String.valueOf(MDC.get("user"))).get(); // task 2, same pooled thread
        pool.shutdown();
        AtomicReference<String> inVirtual = new AtomicReference<>();
        Thread vt = Thread.ofVirtual().start(() -> inVirtual.set(String.valueOf(MDC.get("requestId"))));
        vt.join();
        var copy = MDC.getCopyOfContextMap();
        ExecutorService pool2 = Executors.newSingleThreadExecutor();
        String propagated = pool2.submit(() -> { MDC.setContextMap(copy); try { return MDC.get("requestId"); } finally { MDC.clear(); } }).get();
        pool2.shutdown();
        pool2.awaitTermination(5, TimeUnit.SECONDS);
        System.out.println("mdc|caller=" + MDC.get("requestId") + "|in_pool_thread=" + inPool + "|leaked_to_next_task=" + leaked
                + "|in_virtual_thread=" + inVirtual.get() + "|copied_explicitly=" + propagated);
    }
}
