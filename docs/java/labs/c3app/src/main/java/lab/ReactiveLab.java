package lab;

import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Schedulers;
import reactor.test.StepVerifier;
import reactor.util.concurrent.Queues;

import java.lang.management.ManagementFactory;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

/** J45: Reactor 3.9 behaviour that decides whether reactive code is correct: laziness, resubscription, threads, backpressure. */
public class ReactiveLab {
    static final AtomicInteger CALLS = new AtomicInteger();

    static int work() { return CALLS.incrementAndGet(); }

    public static void main(String[] args) throws Exception {
        System.out.println("reactor_defaults parallel_threads=" + Schedulers.DEFAULT_POOL_SIZE
                + " bounded_elastic_threads=" + Schedulers.DEFAULT_BOUNDED_ELASTIC_SIZE
                + " flatmap_concurrency=" + Queues.SMALL_BUFFER_SIZE + " cpus=" + Runtime.getRuntime().availableProcessors());

        // Laziness: Mono.just runs its argument now; fromCallable runs it per subscription.
        CALLS.set(0);
        Mono<Integer> eager = Mono.just(work());
        int afterJust = CALLS.get();
        Mono<Integer> lazy = Mono.fromCallable(ReactiveLab::work);
        int afterAssembly = CALLS.get();
        lazy.block(); lazy.block();
        System.out.println("laziness just_calls_before_subscribe=" + afterJust + " fromCallable_calls_before_subscribe=" + (afterAssembly - afterJust)
                + " after_two_subscribes=" + (CALLS.get() - afterAssembly) + " eager_value_reused=" + eager.block());

        // retry() subscribes again, so the side effect upstream runs again.
        AtomicInteger charges = new AtomicInteger();
        Mono<String> charge = Mono.fromCallable(() -> {
            if (charges.incrementAndGet() < 3) throw new IllegalStateException("gateway timeout");
            return "charged";
        });
        String retried = charge.retry(2).block();
        AtomicInteger cachedRuns = new AtomicInteger();
        Mono<Integer> cached = Mono.fromCallable(cachedRuns::incrementAndGet).cache();
        cached.block(); cached.block(); cached.block();
        System.out.println("resubscribe retry2_result=" + retried + " charge_calls=" + charges.get() + " cache_three_subscribers_runs=" + cachedRuns.get());

        // Which thread runs what.
        List<String> threads = new CopyOnWriteArrayList<>();
        Flux.just(1).map(i -> { threads.add("map1@" + Thread.currentThread().getName()); return i; })
                .subscribeOn(Schedulers.boundedElastic())
                .publishOn(Schedulers.parallel())
                .map(i -> { threads.add("map2@" + Thread.currentThread().getName()); return i; }).blockLast();
        System.out.println("threads " + String.join(" ", threads));

        // block() on a non-blocking thread: only rejected when it would actually have to wait.
        String scalar, waiting;
        try { Mono.fromCallable(() -> Mono.just(1).block()).subscribeOn(Schedulers.parallel()).block(); scalar = "allowed"; }
        catch (IllegalStateException e) { scalar = "IllegalStateException"; }
        try { Mono.fromCallable(() -> Mono.delay(Duration.ofMillis(10)).block()).subscribeOn(Schedulers.parallel()).block(); waiting = "allowed"; }
        catch (IllegalStateException e) { waiting = "IllegalStateException:" + e.getMessage().replace(' ', '_'); }
        System.out.println("block_in_parallel value_ready=" + scalar + " must_wait=" + waiting);

        // 100 calls that each wait 100 ms: blocking on parallel, blocking on boundedElastic, non-blocking delay.
        System.out.println("blocking_100x100ms parallel_ms=" + time(() -> Flux.range(0, 100).flatMap(i ->
                        Mono.fromCallable(() -> { Thread.sleep(100); return i; }).subscribeOn(Schedulers.parallel())).blockLast())
                + " bounded_elastic_ms=" + time(() -> Flux.range(0, 100).flatMap(i ->
                        Mono.fromCallable(() -> { Thread.sleep(100); return i; }).subscribeOn(Schedulers.boundedElastic())).blockLast())
                + " non_blocking_delay_ms=" + time(() -> Flux.range(0, 100).flatMap(i -> Mono.delay(Duration.ofMillis(100))).blockLast()));

        // flatMap interleaves, concatMap keeps order; flatMap caps how many inner publishers run at once.
        List<Integer> fm = Flux.range(1, 6).flatMap(i -> Mono.just(i).delayElement(Duration.ofMillis((7 - i) * 20L))).collectList().block();
        List<Integer> cm = Flux.range(1, 6).concatMap(i -> Mono.just(i).delayElement(Duration.ofMillis((7 - i) * 20L))).collectList().block();
        AtomicInteger live = new AtomicInteger(), peak = new AtomicInteger();
        Flux.range(1, 1000).flatMap(i -> Mono.delay(Duration.ofMillis(50))
                .doOnSubscribe(s -> peak.accumulateAndGet(live.incrementAndGet(), Math::max))
                .doOnTerminate(live::decrementAndGet)).blockLast();   // before the signal travels on and more is requested
        System.out.println("ordering flatMap=" + fm + " concatMap=" + cm + " flatMap_peak_concurrent_inner=" + peak.get());

        // Backpressure: what the source is asked for.
        List<Long> unbounded = new ArrayList<>(), viaPublishOn = new CopyOnWriteArrayList<>(), viaLimit = new CopyOnWriteArrayList<>();
        Flux.range(1, 1000).doOnRequest(unbounded::add).blockLast();
        Flux.range(1, 1000).doOnRequest(viaPublishOn::add).publishOn(Schedulers.single()).blockLast();
        Flux.range(1, 100).doOnRequest(viaLimit::add).limitRate(10).blockLast();
        System.out.println("requests plain=" + unbounded + " publishOn_first4=" + viaPublishOn.subList(0, 4) + " publishOn_count=" + viaPublishOn.size()
                + " limitRate10_first4=" + viaLimit.subList(0, 4));

        // A source that cannot slow down (a timer) feeding a slow consumer.
        String overflow;
        try {
            Flux.interval(Duration.ofMillis(1)).publishOn(Schedulers.single(), 16).map(i -> { sleep(10); return i; }).take(50).blockLast();
            overflow = "completed";
        } catch (RuntimeException e) { overflow = e.getClass().getSimpleName() + ":" + e.getMessage().split(" due")[0].replace(' ', '_'); }
        AtomicLong dropped = new AtomicLong();
        Long lastKept = Flux.interval(Duration.ofMillis(1)).onBackpressureDrop(d -> dropped.incrementAndGet())
                .publishOn(Schedulers.single(), 16).map(i -> { sleep(10); return i; }).take(50).blockLast();
        System.out.println("overflow interval_with_slow_consumer=" + overflow + " with_onBackpressureDrop_dropped=" + dropped.get() + " last_kept_tick=" + lastKept);

        // An error ends the sequence.
        List<Integer> resumed = Flux.range(1, 5).map(i -> 10 / (i - 3)).onErrorResume(e -> Mono.empty()).collectList().block();
        List<Integer> continued = Flux.range(1, 5).map(i -> 10 / (i - 3)).onErrorContinue((e, v) -> { }).collectList().block();
        System.out.println("errors onErrorResume=" + resumed + " onErrorContinue=" + continued);

        // Virtual time: a one-hour delay tested without waiting an hour.
        long vt = time(() -> StepVerifier.withVirtualTime(() -> Mono.delay(Duration.ofHours(1))).expectSubscription()
                .thenAwait(Duration.ofHours(1)).expectNext(0L).verifyComplete());
        System.out.println("virtual_time one_hour_delay_test_ms=" + vt);

        // 10,000 concurrent waits of 100 ms: reactive delay, virtual threads, a 200-thread pool.
        var mx = ManagementFactory.getThreadMXBean();
        mx.resetPeakThreadCount();
        long reactive = time(() -> Flux.range(0, 10_000).flatMap(i -> Mono.delay(Duration.ofMillis(100)), 10_000).blockLast());
        int reactivePeak = mx.getPeakThreadCount();
        mx.resetPeakThreadCount();
        long virtual = time(() -> runAll(Executors.newVirtualThreadPerTaskExecutor()));
        int virtualPeak = mx.getPeakThreadCount();
        mx.resetPeakThreadCount();
        long pool = time(() -> runAll(Executors.newFixedThreadPool(200)));
        int poolPeak = mx.getPeakThreadCount();
        System.out.println("concurrency_10000x100ms reactive_ms=" + reactive + " peak_platform_threads=" + reactivePeak
                + " | virtual_ms=" + virtual + " peak_platform_threads=" + virtualPeak
                + " | pool200_ms=" + pool + " peak_platform_threads=" + poolPeak);
        System.exit(0);
    }

    static void sleep(long ms) { try { Thread.sleep(ms); } catch (InterruptedException e) { throw new RuntimeException(e); } }

    static void runAll(ExecutorService ex) {
        try (ex) {
            List<Future<?>> fs = new ArrayList<>();
            for (int i = 0; i < 10_000; i++) fs.add(ex.submit(() -> sleep(100)));
            for (Future<?> f : fs) f.get();
        } catch (Exception e) { throw new RuntimeException(e); }
    }

    static long time(Runnable r) {
        long t0 = System.nanoTime();
        r.run();
        return (System.nanoTime() - t0) / 1_000_000;
    }
}
