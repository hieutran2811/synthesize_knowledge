package lab.b19;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import lab.Lab;
import org.springframework.boot.SpringBootConfiguration;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.boot.availability.AvailabilityChangeEvent;
import org.springframework.boot.availability.ReadinessState;
import org.springframework.context.ApplicationListener;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * B19: shutting down while a 2-second request is in flight. A request starts, the context is closed 300 ms later, a new
 * request is attempted 300 ms after that. Graceful (Boot 4 default), immediate, and graceful with a 1-second shutdown
 * phase. The in-flight request is a POST (the JDK client does not retry it on a new connection, unlike a GET), and the
 * time it ends is recorded relative to the start of close(). Readiness state changes are recorded with their time.
 */
public class GracefulLab {
    static final List<String> READINESS = new CopyOnWriteArrayList<>();
    static volatile long t0;

    @SpringBootConfiguration
    @EnableAutoConfiguration
    static class App {
        @Bean
        Slow slow() {
            return new Slow();
        }

        @Bean
        ApplicationListener<AvailabilityChangeEvent<ReadinessState>> readinessRecorder() {
            return e -> READINESS.add(e.getState() + "@" + (t0 == 0 ? "start" : (System.nanoTime() - t0) / 1_000_000 + "ms"));
        }
    }

    @RestController
    public static class Slow {
        @org.springframework.web.bind.annotation.PostMapping("/slow")
        public String slow() throws InterruptedException {
            Thread.sleep(2000);
            return "done";
        }

        @GetMapping("/fast")
        public String fast() {
            return "fast";
        }
    }

    static String call(String url, int timeoutMs) {
        return call(url, timeoutMs, false);
    }

    static String call(String url, int timeoutMs, boolean post) {
        try {
            HttpClient c = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).connectTimeout(Duration.ofMillis(timeoutMs)).build();
            HttpRequest.Builder b = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofMillis(timeoutMs));
            if (post) b.POST(HttpRequest.BodyPublishers.noBody());
            HttpResponse<String> r = c.send(b.build(), HttpResponse.BodyHandlers.ofString());
            return r.statusCode() + ":" + r.body();
        } catch (Exception e) {
            return e.getClass().getSimpleName() + "(" + Lab.oneLine(String.valueOf(e.getMessage())) + ")";
        }
    }

    public static void main(String[] args) throws Exception {
        run("graceful_default");
        run("immediate", "server.shutdown=immediate");
        run("graceful_phase_1s", "spring.lifecycle.timeout-per-shutdown-phase=1s");
    }

    static void run(String mode, String... extra) throws Exception {
        READINESS.clear();
        t0 = 0;
        String[] props = java.util.stream.Stream.concat(java.util.stream.Stream.of("spring.datasource.url=jdbc:h2:mem:b19" + mode), java.util.Arrays.stream(extra))
                .toArray(String[]::new);
        ConfigurableApplicationContext ctx = Lab.start("B19 " + mode, Lab.app(App.class, props));
        if (ctx == null) return;
        String base = "http://localhost:" + Lab.port(ctx);
        ExecutorService ex = Executors.newFixedThreadPool(3);
        long[] inflightEnd = new long[1];
        Future<String> inflight = ex.submit(() -> {
            String r = call(base + "/slow", 10_000, true);
            inflightEnd[0] = System.nanoTime();
            return r;
        });
        Thread.sleep(300);
        t0 = System.nanoTime();
        Future<Long> closer = ex.submit(() -> {
            long s = System.nanoTime();
            ctx.close();
            return (System.nanoTime() - s) / 1_000_000;
        });
        Thread.sleep(300);
        long lateStart = System.nanoTime();
        String late = call(base + "/fast", 3000);
        long lateMs = (System.nanoTime() - lateStart) / 1_000_000;
        long closeMs = closer.get();
        String first = inflight.get();
        ex.shutdown();
        System.out.println("B19 mode=" + mode + " inflight_request=" + first.replace(' ', '_')
                + " inflight_ended_ms_after_close_start=" + (inflightEnd[0] - t0) / 1_000_000 + " close_ms=" + closeMs
                + " new_request_during_shutdown=" + late.replace(' ', '_') + " new_request_ms=" + lateMs
                + " readiness=" + String.join(",", READINESS));
    }
}
