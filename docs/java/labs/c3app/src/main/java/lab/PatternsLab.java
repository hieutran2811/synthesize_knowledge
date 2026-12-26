package lab;

import io.github.resilience4j.bulkhead.Bulkhead;
import io.github.resilience4j.bulkhead.BulkheadConfig;
import io.github.resilience4j.bulkhead.BulkheadFullException;
import io.github.resilience4j.circuitbreaker.CallNotPermittedException;
import io.github.resilience4j.circuitbreaker.CircuitBreaker;
import io.github.resilience4j.circuitbreaker.CircuitBreakerConfig;
import io.github.resilience4j.retry.Retry;
import io.github.resilience4j.retry.RetryConfig;
import io.github.resilience4j.timelimiter.TimeLimiterConfig;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.event.EventListener;
import org.springframework.core.annotation.Order;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;

/** J49: Spring application events (observer) and Resilience4j 2.4.0 defaults (circuit breaker, retry, bulkhead). */
public class PatternsLab {
    record OrderPlaced(long id) { }

    static final List<String> RAN = new CopyOnWriteArrayList<>();

    static class Listeners {
        @EventListener @Order(1) public void audit(OrderPlaced e) { RAN.add("audit@" + Thread.currentThread().getName()); }
        @EventListener @Order(2) public void email(OrderPlaced e) { RAN.add("email"); throw new IllegalStateException("smtp down"); }
        @EventListener @Order(3) public void stock(OrderPlaced e) { RAN.add("stock"); }
    }

    @Configuration
    static class Config { @Bean Listeners listeners() { return new Listeners(); } }

    public static void main(String[] args) throws Exception {
        events();
        circuitBreaker();
        retry();
        bulkhead();
        System.exit(0);
    }

    static void events() {
        try (AnnotationConfigApplicationContext ctx = new AnnotationConfigApplicationContext(Config.class)) {
            String outcome;
            try { ctx.publishEvent(new OrderPlaced(1)); outcome = "returned_normally"; }
            catch (RuntimeException e) { outcome = e.getClass().getSimpleName(); }
            System.out.println("spring_events publisher_thread=" + Thread.currentThread().getName() + " ran=" + String.join(",", RAN)
                    + " publisher_saw=" + outcome);
        }
    }

    static String call(CircuitBreaker cb, boolean fail) {
        try {
            cb.executeSupplier(() -> { if (fail) throw new IllegalStateException("downstream 500"); return "ok"; });
            return "ok";
        } catch (CallNotPermittedException e) { return "rejected"; }
        catch (IllegalStateException e) { return "failed"; }
    }

    static void circuitBreaker() throws InterruptedException {
        CircuitBreakerConfig d = CircuitBreakerConfig.ofDefaults();
        System.out.println("cb_defaults failure_rate_threshold=" + d.getFailureRateThreshold() + " minimum_calls=" + d.getMinimumNumberOfCalls()
                + " sliding_window=" + d.getSlidingWindowSize() + " window_type=" + d.getSlidingWindowType()
                + " half_open_calls=" + d.getPermittedNumberOfCallsInHalfOpenState()
                + " slow_call_threshold_s=" + d.getSlowCallDurationThreshold().toSeconds());

        CircuitBreaker def = CircuitBreaker.ofDefaults("defaults");
        for (int i = 0; i < 10; i++) call(def, true);
        String after10 = def.getState().toString();
        int calls = 10;
        while (def.getState() == CircuitBreaker.State.CLOSED && calls < 500) { call(def, true); calls++; }
        System.out.println("cb_default_all_failing state_after_10_failures=" + after10 + " calls_until_open=" + calls
                + " next_call=" + call(def, false) + " failure_rate=" + def.getMetrics().getFailureRate());

        CircuitBreaker small = CircuitBreaker.of("small", CircuitBreakerConfig.custom()
                .slidingWindowSize(10).minimumNumberOfCalls(10).waitDurationInOpenState(Duration.ofMillis(500))
                .permittedNumberOfCallsInHalfOpenState(3).build());
        List<String> states = new ArrayList<>();
        small.getEventPublisher().onStateTransition(e -> states.add(e.getStateTransition().name()));
        for (int i = 0; i < 10; i++) call(small, i % 2 == 0);        // 5 of 10 fail = 50 %
        String rejectedWhileOpen = call(small, false);
        Thread.sleep(600);
        String firstAfterWait = call(small, false);
        call(small, false); call(small, false);
        System.out.println("cb_small_window states=" + String.join(",", states) + " call_while_open=" + rejectedWhileOpen
                + " first_call_after_wait=" + firstAfterWait + " final_state=" + small.getState());
    }

    static void retry() {
        RetryConfig d = RetryConfig.ofDefaults();
        Retry r = Retry.ofDefaults("defaults");
        AtomicInteger attempts = new AtomicInteger();
        Supplier<String> alwaysBadInput = Retry.decorateSupplier(r, () -> { attempts.incrementAndGet(); throw new IllegalArgumentException("invoice number invalid"); });
        long t0 = System.nanoTime();
        String outcome;
        try { alwaysBadInput.get(); outcome = "ok"; } catch (IllegalArgumentException e) { outcome = "IllegalArgumentException"; }
        long ms = (System.nanoTime() - t0) / 1_000_000;
        System.out.println("retry_defaults max_attempts=" + d.getMaxAttempts() + " attempts_for_IllegalArgumentException=" + attempts.get()
                + " elapsed_ms=" + ms + " outcome=" + outcome + " timelimiter_default_timeout_ms=" + TimeLimiterConfig.ofDefaults().getTimeoutDuration().toMillis());
    }

    static void bulkhead() throws InterruptedException {
        BulkheadConfig d = BulkheadConfig.ofDefaults();
        Bulkhead b = Bulkhead.ofDefaults("defaults");
        AtomicInteger ok = new AtomicInteger(), rejected = new AtomicInteger();
        CountDownLatch start = new CountDownLatch(1), done = new CountDownLatch(30);
        for (int i = 0; i < 30; i++) {
            Thread.ofVirtual().start(() -> {
                try {
                    start.await();
                    b.executeSupplier(() -> { try { Thread.sleep(300); } catch (InterruptedException e) { } return "ok"; });
                    ok.incrementAndGet();
                } catch (BulkheadFullException e) { rejected.incrementAndGet(); }
                catch (InterruptedException e) { }
                finally { done.countDown(); }
            });
        }
        start.countDown();
        done.await();
        System.out.println("bulkhead_defaults max_concurrent=" + d.getMaxConcurrentCalls() + " max_wait_ms=" + d.getMaxWaitDuration().toMillis()
                + " callers=30 accepted=" + ok.get() + " rejected=" + rejected.get());
    }
}
