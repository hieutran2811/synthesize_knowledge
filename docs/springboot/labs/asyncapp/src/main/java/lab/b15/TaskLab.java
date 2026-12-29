package lab.b15;

import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import javax.sql.DataSource;

import lab.Lab;
import net.javacrumbs.shedlock.core.LockProvider;
import net.javacrumbs.shedlock.provider.jdbctemplate.JdbcTemplateLockProvider;
import net.javacrumbs.shedlock.spring.annotation.EnableSchedulerLock;
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.SpringBootConfiguration;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.core.task.TaskRejectedException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Async;
import org.springframework.scheduling.annotation.EnableAsync;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.springframework.scheduling.support.CronExpression;

/**
 * B15: scheduling and @Async with Spring Boot 4.2 / Spring Framework 7.1. (1) The scheduler and executor Boot
 * creates. (2) One slow @Scheduled method delays every other one on the default 1-thread scheduler. (3) fixedRate
 * never overlaps itself, unless the method is also @Async. (4) A method that throws keeps being scheduled. (5) The
 * @Async executor: 8 threads and an unbounded queue, so max-size alone changes nothing; a bounded queue rejects;
 * virtual threads. (6) Exceptions from void and CompletableFuture @Async methods; self-invocation. (7) Cron
 * expressions: field count, time zone, day-of-month. (8) What context close does to a running scheduled task.
 * (9) Two instances sharing one database: duplicate runs without a lock, ShedLock, and a lockAtMostFor shorter than
 * the job.
 */
public class TaskLab {

    public static void main(String[] args) throws Exception {
        defaults(false);
        defaults(true);
        blocking(1, false);
        blocking(2, false);
        blocking(1, true);
        blockingDelayVirtual();
        overlap(false);
        overlap(true);
        failing();
        asyncPool("default");
        asyncPool("max16");
        asyncPool("max16_queue10");
        asyncPool("virtual");
        asyncErrors();
        cron();
        shutdown("default");
        shutdown("await_termination");
        shutdown("phase_timeout_1s");
        replicas("none");
        replicas("shedlock");
        replicas("shedlock_short_lock");
    }

    static String db(String name) {
        return "spring.datasource.url=jdbc:h2:mem:b15" + name + ";DB_CLOSE_DELAY=-1";
    }

    // ---------------------------------------------------------------- (1) defaults
    @SpringBootConfiguration
    @EnableAutoConfiguration
    @EnableScheduling
    @EnableAsync
    static class DefaultsApp {}

    static void defaults(boolean virtual) {
        ConfigurableApplicationContext ctx = Lab.start("B15 defaults", Lab.app(DefaultsApp.class, db("defaults" + virtual),
                "spring.threads.virtual.enabled=" + virtual));
        if (ctx == null) return;
        Object scheduler = ctx.getBean("taskScheduler");
        Object executor = ctx.getBean("applicationTaskExecutor");
        StringBuilder sb = new StringBuilder("B15 defaults virtual=" + virtual + " scheduler=" + scheduler.getClass().getSimpleName());
        if (scheduler instanceof ThreadPoolTaskScheduler s) sb.append(" scheduler_pool=").append(s.getScheduledThreadPoolExecutor().getCorePoolSize()).append(" scheduler_prefix=").append(s.getThreadNamePrefix());
        sb.append(" executor=").append(executor.getClass().getSimpleName());
        if (executor instanceof ThreadPoolTaskExecutor e) {
            sb.append(" core=").append(e.getCorePoolSize()).append(" max=").append(e.getMaxPoolSize())
                    .append(" queue=").append(e.getQueueCapacity()).append(" keep_alive_s=").append(e.getKeepAliveSeconds())
                    .append(" prefix=").append(e.getThreadNamePrefix());
        }
        System.out.println(sb);
        ctx.close();
    }

    // ---------------------------------------------------------------- (2) one slow job delays the others
    @SpringBootConfiguration
    @EnableAutoConfiguration
    @EnableScheduling
    static class SlowFastApp {
        static final AtomicInteger FAST = new AtomicInteger();
        static final AtomicInteger SLOW = new AtomicInteger();
        static final AtomicInteger SLOW_RUNNING = new AtomicInteger();
        static final AtomicInteger SLOW_PEAK = new AtomicInteger();
        static final Set<String> THREADS = ConcurrentHashMap.newKeySet();

        static void slowBody() {
            SLOW.incrementAndGet();
            SLOW_PEAK.accumulateAndGet(SLOW_RUNNING.incrementAndGet(), Math::max);
            THREADS.add(Thread.currentThread().getName());
            Lab.sleep(1000);
            SLOW_RUNNING.decrementAndGet();
        }

        @Scheduled(fixedRate = 100)
        void slowReport() {
            slowBody();
        }

        @Scheduled(fixedRate = 100)
        void heartbeat() {
            FAST.incrementAndGet();
            THREADS.add(Thread.currentThread().getName());
        }
    }

    /** The same two jobs with fixedDelay instead of fixedRate. */
    @SpringBootConfiguration
    @EnableAutoConfiguration
    @EnableScheduling
    static class SlowFastDelayApp {
        @Scheduled(fixedDelay = 100)
        void slowReport() {
            SlowFastApp.slowBody();
        }

        @Scheduled(fixedDelay = 100)
        void heartbeat() {
            SlowFastApp.FAST.incrementAndGet();
            SlowFastApp.THREADS.add(Thread.currentThread().getName());
        }
    }

    static void resetSlowFast() {
        SlowFastApp.FAST.set(0);
        SlowFastApp.SLOW.set(0);
        SlowFastApp.SLOW_RUNNING.set(0);
        SlowFastApp.SLOW_PEAK.set(0);
        SlowFastApp.THREADS.clear();
    }

    static void blocking(int pool, boolean virtual) {
        resetSlowFast();
        ConfigurableApplicationContext ctx = Lab.start("B15 blocking", Lab.app(SlowFastApp.class, db("block" + pool + virtual),
                "spring.task.scheduling.pool.size=" + pool, "spring.threads.virtual.enabled=" + virtual));
        if (ctx == null) return;
        String scheduler = ctx.getBean("taskScheduler").getClass().getSimpleName();
        Lab.sleep(3000);
        ctx.close();
        System.out.println("B15 blocking trigger=fixedRate pool=" + (virtual ? "virtual" : String.valueOf(pool)) + " scheduler=" + scheduler
                + " window_ms=3000 heartbeat_runs=" + SlowFastApp.FAST.get() + " slow_runs=" + SlowFastApp.SLOW.get()
                + " slow_max_concurrent=" + SlowFastApp.SLOW_PEAK.get() + " threads=" + SlowFastApp.THREADS.size());
    }

    static void blockingDelayVirtual() {
        resetSlowFast();
        ConfigurableApplicationContext ctx = Lab.start("B15 blocking", Lab.app(SlowFastDelayApp.class, db("blockdelay"),
                "spring.threads.virtual.enabled=true"));
        if (ctx == null) return;
        String scheduler = ctx.getBean("taskScheduler").getClass().getSimpleName();
        Lab.sleep(3000);
        ctx.close();
        System.out.println("B15 blocking trigger=fixedDelay pool=virtual scheduler=" + scheduler
                + " window_ms=3000 heartbeat_runs=" + SlowFastApp.FAST.get() + " slow_runs=" + SlowFastApp.SLOW.get()
                + " slow_max_concurrent=" + SlowFastApp.SLOW_PEAK.get() + " threads=" + SlowFastApp.THREADS.size());
    }

    // ---------------------------------------------------------------- (3) fixedRate overlap
    static final AtomicInteger RUNNING = new AtomicInteger();
    static final AtomicInteger PEAK = new AtomicInteger();
    static final AtomicInteger RUNS = new AtomicInteger();

    static void enter() {
        RUNS.incrementAndGet();
        PEAK.accumulateAndGet(RUNNING.incrementAndGet(), Math::max);
    }

    static void reset() {
        RUNNING.set(0);
        PEAK.set(0);
        RUNS.set(0);
    }

    public static class SerialJob {
        @Scheduled(fixedRate = 200)
        public void run() {
            enter();
            Lab.sleep(500);
            RUNNING.decrementAndGet();
        }
    }

    public static class AsyncJob {
        @Async
        @Scheduled(fixedRate = 200)
        public void run() {
            enter();
            Lab.sleep(500);
            RUNNING.decrementAndGet();
        }
    }

    @SpringBootConfiguration
    @EnableAutoConfiguration
    @EnableScheduling
    static class SerialApp {
        @Bean
        SerialJob job() {
            return new SerialJob();
        }
    }

    @SpringBootConfiguration
    @EnableAutoConfiguration
    @EnableScheduling
    @EnableAsync
    static class AsyncApp {
        @Bean
        AsyncJob job() {
            return new AsyncJob();
        }
    }

    static void overlap(boolean async) {
        reset();
        ConfigurableApplicationContext ctx = Lab.start("B15 overlap", Lab.app(async ? AsyncApp.class : SerialApp.class,
                db("overlap" + async), "spring.task.scheduling.pool.size=4"));
        if (ctx == null) return;
        Lab.sleep(2500);
        ctx.close();
        System.out.println("B15 overlap fixed_rate_ms=200 job_ms=500 scheduler_pool=4 async=" + async
                + " window_ms=2500 runs=" + RUNS.get() + " max_concurrent=" + PEAK.get());
    }

    // ---------------------------------------------------------------- (4) a job that throws
    @SpringBootConfiguration
    @EnableAutoConfiguration
    @EnableScheduling
    static class FailingApp {
        static final AtomicInteger RUNS = new AtomicInteger();

        @Scheduled(fixedDelay = 100)
        void sync() {
            RUNS.incrementAndGet();
            throw new IllegalStateException("remote API down");
        }
    }

    static void failing() {
        ConfigurableApplicationContext ctx = Lab.start("B15 failing", Lab.app(FailingApp.class, db("failing")));
        if (ctx == null) return;
        Lab.sleep(1500);
        ctx.close();
        System.out.println("B15 failing fixed_delay_ms=100 window_ms=1500 runs=" + FailingApp.RUNS.get());
    }

    // ---------------------------------------------------------------- (5) the @Async executor
    public static class Worker {
        static final Set<String> THREADS = ConcurrentHashMap.newKeySet();

        @Async
        public void work(CountDownLatch done) {
            THREADS.add(Thread.currentThread().getName());
            enter();
            Lab.sleep(200);
            RUNNING.decrementAndGet();
            done.countDown();
        }

        @Async
        public void fireAndForget() {
            throw new IllegalStateException("void async failed");
        }

        @Async
        public CompletableFuture<String> compute() {
            throw new IllegalStateException("future async failed");
        }

        public String outer() {
            return inner();
        }

        @Async
        public String inner() {
            return Thread.currentThread().getName();
        }
    }

    @SpringBootConfiguration
    @EnableAutoConfiguration
    @EnableAsync
    static class WorkerApp {
        @Bean
        Worker worker() {
            return new Worker();
        }
    }

    static void asyncPool(String mode) throws Exception {
        reset();
        Worker.THREADS.clear();
        List<String> p = new ArrayList<>(List.of(db("async" + mode)));
        switch (mode) {
            case "max16" -> p.add("spring.task.execution.pool.max-size=16");
            case "max16_queue10" -> {
                p.add("spring.task.execution.pool.max-size=16");
                p.add("spring.task.execution.pool.queue-capacity=10");
            }
            case "virtual" -> p.add("spring.threads.virtual.enabled=true");
            default -> {}
        }
        ConfigurableApplicationContext ctx = Lab.start("B15 async", Lab.app(WorkerApp.class, p.toArray(String[]::new)));
        if (ctx == null) return;
        Worker w = ctx.getBean(Worker.class);
        int tasks = 40;
        CountDownLatch done = new CountDownLatch(tasks);
        int rejected = 0;
        long t0 = System.nanoTime();
        for (int i = 0; i < tasks; i++) {
            try {
                w.work(done);
            } catch (TaskRejectedException e) {
                rejected++;
                done.countDown();
            }
        }
        done.await(30, TimeUnit.SECONDS);
        long ms = (System.nanoTime() - t0) / 1_000_000;
        System.out.println("B15 async mode=" + mode + " tasks=" + tasks + " task_ms=200 elapsed_ms=" + ms + " rejected=" + rejected
                + " max_concurrent=" + PEAK.get() + " threads_seen=" + Worker.THREADS.size());
        ctx.close();
    }

    static void asyncErrors() throws Exception {
        ConfigurableApplicationContext ctx = Lab.start("B15 async_errors", Lab.app(WorkerApp.class, db("asyncerr"),
                "logging.level.org.springframework.aop.interceptor.SimpleAsyncUncaughtExceptionHandler=error"));
        if (ctx == null) return;
        Worker w = ctx.getBean(Worker.class);
        String voidCaller = "returned";
        try {
            w.fireAndForget();
        } catch (Exception e) {
            voidCaller = "threw_" + e.getClass().getSimpleName();
        }
        String futureCaller = "returned";
        String future = "none";
        try {
            CompletableFuture<String> f = w.compute();
            try {
                f.get(5, TimeUnit.SECONDS);
                future = "ok";
            } catch (Exception e) {
                future = Lab.root(e).getClass().getSimpleName();
            }
        } catch (Exception e) {
            futureCaller = "threw_" + e.getClass().getSimpleName();
        }
        Lab.sleep(500);
        System.out.println("B15 async_errors void_caller=" + voidCaller + " future_caller=" + futureCaller + " future=" + future
                + " self_invocation_thread=" + w.outer() + " caller_thread=" + Thread.currentThread().getName());
        ctx.close();
    }

    // ---------------------------------------------------------------- (7) cron
    static String parse(String expr) {
        try {
            CronExpression.parse(expr);
            return "ok";
        } catch (IllegalArgumentException e) {
            return "IllegalArgumentException";
        }
    }

    static void cron() {
        ZonedDateTime base = ZonedDateTime.of(2026, 12, 29, 0, 0, 0, 0, ZoneId.of("UTC"));
        CronExpression at2 = CronExpression.parse("0 0 2 * * *");
        ZonedDateTime nextUtc = at2.next(base);
        ZonedDateTime nextVn = at2.next(base.withZoneSameInstant(ZoneId.of("Asia/Ho_Chi_Minh")));
        ZonedDateTime sat = ZonedDateTime.of(2027, 1, 2, 12, 0, 0, 0, ZoneId.of("UTC"));
        ZonedDateTime weekday = CronExpression.parse("0 0 2 * * MON-FRI").next(sat);
        ZonedDateTime jan31 = ZonedDateTime.of(2027, 1, 31, 12, 0, 0, 0, ZoneId.of("UTC"));
        ZonedDateTime day31 = CronExpression.parse("0 0 0 31 * *").next(jan31);
        ZonedDateTime lastDay = CronExpression.parse("0 0 0 L * *").next(jan31);
        System.out.println("B15 cron jvm_zone=" + ZoneId.systemDefault()
                + " five_fields_0_2_*_*_*=" + parse("0 2 * * *")
                + " six_fields_0_0_2_*_*_*=" + parse("0 0 2 * * *")
                + " question_mark_0_0_2_?_*_*=" + parse("0 0 2 ? * *")
                + " quartz_seven_fields=" + parse("0 0 2 * * ? 2027")
                + " macro_daily=" + parse("@daily")
                + " next_0200_from_2026-12-29T00:00Z_zone_UTC=" + nextUtc.toInstant()
                + " next_0200_zone_Asia/Ho_Chi_Minh=" + nextVn.toInstant()
                + " next_weekday_0200_from_saturday=" + weekday.toLocalDate() + "_" + weekday.getDayOfWeek()
                + " next_day31_after_jan31=" + day31.toLocalDate()
                + " next_L_after_jan31=" + lastDay.toLocalDate());
    }

    // ---------------------------------------------------------------- (8) context close during a run
    @SpringBootConfiguration
    @EnableAutoConfiguration
    @EnableScheduling
    static class ShutdownApp {
        static volatile String outcome = "not_started";
        static volatile long started;

        @Scheduled(fixedDelay = 60_000)
        void longJob() {
            started = System.nanoTime();
            outcome = "running";
            try {
                Thread.sleep(3000);
                outcome = "completed";
            } catch (InterruptedException e) {
                outcome = "interrupted_after_ms_" + (System.nanoTime() - started) / 1_000_000;
            }
        }
    }

    static void shutdown(String mode) {
        ShutdownApp.outcome = "not_started";
        List<String> p = new ArrayList<>(List.of(db("shutdown" + mode)));
        if (mode.equals("await_termination")) {
            p.add("spring.task.scheduling.shutdown.await-termination=true");
            p.add("spring.task.scheduling.shutdown.await-termination-period=10s");
        }
        if (mode.equals("phase_timeout_1s")) p.add("spring.lifecycle.timeout-per-shutdown-phase=1s");
        ConfigurableApplicationContext ctx = Lab.start("B15 shutdown", Lab.app(ShutdownApp.class, p.toArray(String[]::new)));
        if (ctx == null) return;
        Lab.await(3000, () -> "running".equals(ShutdownApp.outcome));
        Lab.sleep(500);
        long t0 = System.nanoTime();
        ctx.close();
        long closeMs = (System.nanoTime() - t0) / 1_000_000;
        Lab.sleep(3000);
        System.out.println("B15 shutdown mode=" + mode + " job_ms=3000 close_called_after_ms=500 close_ms=" + closeMs
                + " job_outcome=" + ShutdownApp.outcome);
    }

    // ---------------------------------------------------------------- (9) two instances, one database
    public static class Report {
        private final JdbcTemplate jdbc;
        private final String instance;

        public Report(JdbcTemplate jdbc, String instance) {
            this.jdbc = jdbc;
            this.instance = instance;
        }

        @Scheduled(cron = "* * * * * *")
        public void everySecond() {
            jdbc.update("insert into runs(instance, sec) values (?, ?)", instance, System.currentTimeMillis() / 1000);
        }
    }

    public static class LockedReport extends Report {
        public LockedReport(JdbcTemplate jdbc, String instance) {
            super(jdbc, instance);
        }

        @Override
        @Scheduled(cron = "* * * * * *")
        @SchedulerLock(name = "report", lockAtLeastFor = "500ms", lockAtMostFor = "10s")
        public void everySecond() {
            super.everySecond();
        }
    }

    /** A 1500 ms job that runs every 100 ms (fixedDelay) on each instance, with a lock that expires after 500 ms. */
    public static class SlowLockedJob {
        @Scheduled(fixedDelay = 100)
        @SchedulerLock(name = "slow", lockAtMostFor = "500ms")
        public void run() {
            enter();
            Lab.sleep(1500);
            RUNNING.decrementAndGet();
        }
    }

    @SpringBootConfiguration
    @EnableAutoConfiguration
    @EnableScheduling
    static class NoLockApp {
        @Bean
        Report report(JdbcTemplate jdbc, @Value("${lab.instance}") String instance) {
            return new Report(jdbc, instance);
        }
    }

    @SpringBootConfiguration
    @EnableAutoConfiguration
    @EnableScheduling
    @EnableSchedulerLock(defaultLockAtMostFor = "10s")
    static class LockApp {
        @Bean
        LockProvider lockProvider(DataSource ds) {
            return new JdbcTemplateLockProvider(JdbcTemplateLockProvider.Configuration.builder()
                    .withJdbcTemplate(new JdbcTemplate(ds)).usingDbTime().build());
        }

        @Bean
        LockedReport report(JdbcTemplate jdbc, @Value("${lab.instance}") String instance) {
            return new LockedReport(jdbc, instance);
        }
    }

    @SpringBootConfiguration
    @EnableAutoConfiguration
    @EnableScheduling
    @EnableSchedulerLock(defaultLockAtMostFor = "10s")
    static class ShortLockApp {
        @Bean
        LockProvider lockProvider(DataSource ds) {
            return new JdbcTemplateLockProvider(JdbcTemplateLockProvider.Configuration.builder()
                    .withJdbcTemplate(new JdbcTemplate(ds)).usingDbTime().build());
        }

        @Bean
        SlowLockedJob job() {
            return new SlowLockedJob();
        }
    }

    static void replicas(String mode) {
        reset();
        Class<?> source = switch (mode) {
            case "shedlock" -> LockApp.class;
            case "shedlock_short_lock" -> ShortLockApp.class;
            default -> NoLockApp.class;
        };
        String[] common = {db("shared" + mode), "spring.sql.init.mode=always", "spring.sql.init.schema-locations=classpath:b15.sql"};
        List<String> a = new ArrayList<>(List.of(common));
        a.add("lab.instance=A");
        List<String> b = new ArrayList<>(List.of(common));
        b.add("lab.instance=B");
        ConfigurableApplicationContext ca = Lab.start("B15 replicas", Lab.app(source, a.toArray(String[]::new)));
        ConfigurableApplicationContext cb = Lab.start("B15 replicas", Lab.app(source, b.toArray(String[]::new)));
        if (ca == null || cb == null) return;
        Lab.sleep(4500);
        if (mode.equals("shedlock_short_lock")) {
            cb.close();
            ca.close();
            System.out.println("B15 replicas mode=" + mode + " instances=2 job_ms=1500 lock_at_most_for_ms=500 window_ms=4500"
                    + " runs=" + RUNS.get() + " max_concurrent_across_instances=" + PEAK.get());
            return;
        }
        Map<String, Object> r = ca.getBean(JdbcTemplate.class).queryForMap("select count(*) as total, count(distinct sec) as seconds,"
                + " sum(case when instance = 'A' then 1 else 0 end) as a, sum(case when instance = 'B' then 1 else 0 end) as b from runs");
        cb.close();
        ca.close();
        System.out.println("B15 replicas mode=" + mode + " instances=2 cron=every_second window_ms=4500 runs=" + r.get("TOTAL")
                + " distinct_seconds=" + r.get("SECONDS") + " by_A=" + r.get("A") + " by_B=" + r.get("B"));
    }
}
