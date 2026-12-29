package app;

import java.util.concurrent.atomic.AtomicInteger;

import org.springframework.stereotype.Component;

/** Created once per full application context: counts how many contexts the test run builds. */
@Component
public class ContextCounter {
    public static final AtomicInteger STARTED = new AtomicInteger();

    public ContextCounter() {
        System.out.println("B17CTX started total=" + STARTED.incrementAndGet());
    }
}
