package lab;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.Timer;
import io.micrometer.core.instrument.config.MeterFilter;
import io.micrometer.core.instrument.distribution.CountAtBucket;
import io.micrometer.core.instrument.distribution.HistogramSnapshot;
import io.micrometer.core.instrument.distribution.ValueAtPercentile;
import io.micrometer.prometheusmetrics.PrometheusConfig;
import io.micrometer.prometheusmetrics.PrometheusMeterRegistry;
import io.opentelemetry.api.trace.Span;
import io.opentelemetry.api.trace.Tracer;
import io.opentelemetry.api.trace.propagation.W3CTraceContextPropagator;
import io.opentelemetry.context.Context;
import io.opentelemetry.context.Scope;
import io.opentelemetry.sdk.testing.exporter.InMemorySpanExporter;
import io.opentelemetry.sdk.trace.SdkTracerProvider;
import io.opentelemetry.sdk.trace.export.SimpleSpanProcessor;
import io.opentelemetry.sdk.trace.samplers.Sampler;

import java.time.Duration;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.stream.Collectors;

/** J44: Micrometer 1.18 (Prometheus naming, cardinality, percentiles) and OpenTelemetry SDK 1.68 (context, propagation, sampling). */
public class ObsLab {
    public static void main(String[] args) throws Exception {
        naming();
        cardinality();
        percentiles();
        tagKeyMismatch();
        otelContext();
        sampling();
        System.exit(0);
    }

    static void naming() {
        PrometheusMeterRegistry reg = new PrometheusMeterRegistry(PrometheusConfig.DEFAULT);
        Timer.builder("http.server.requests").tag("uri", "/orders").tag("status", "200").register(reg).record(Duration.ofMillis(25));
        Counter.builder("orders.created").register(reg).increment();
        String lines = Arrays.stream(reg.scrape().split("\n"))
                .filter(l -> !l.startsWith("#") && (l.startsWith("http_server") || l.startsWith("orders_created")))
                .map(l -> l.replace(' ', '=')).collect(Collectors.joining(" | "));
        System.out.println("prometheus_names " + lines);
    }

    static long usedHeap() {
        for (int i = 0; i < 3; i++) System.gc();
        Runtime r = Runtime.getRuntime();
        return r.totalMemory() - r.freeMemory();
    }

    static void cardinality() {
        long before = usedHeap();
        PrometheusMeterRegistry reg = new PrometheusMeterRegistry(PrometheusConfig.DEFAULT);
        for (int u = 0; u < 100_000; u++) Counter.builder("orders").tag("userId", "u" + u).register(reg).increment();
        long after = usedHeap();
        int scrapeBytes = reg.scrape().length();
        System.out.println("cardinality distinct_user_tags=100000 meters=" + reg.getMeters().size()
                + " heap_mb=" + (after - before) / (1024 * 1024) + " scrape_kb=" + scrapeBytes / 1024);

        PrometheusMeterRegistry capped = new PrometheusMeterRegistry(PrometheusConfig.DEFAULT);
        capped.config().meterFilter(MeterFilter.maximumAllowableTags("orders", "userId", 100, MeterFilter.deny()));
        for (int u = 0; u < 100_000; u++) Counter.builder("orders").tag("userId", "u" + u).register(capped).increment();
        System.out.println("cardinality_capped meters=" + capped.getMeters().size() + " scrape_kb=" + capped.scrape().length() / 1024);
        reg.close();
        capped.close();
    }

    static Timer timer(io.micrometer.core.instrument.MeterRegistry r) {
        return Timer.builder("latency").publishPercentiles(0.95).publishPercentileHistogram()
                .minimumExpectedValue(Duration.ofMillis(1)).maximumExpectedValue(Duration.ofSeconds(10)).register(r);
    }

    static double p95(Timer t) {
        for (ValueAtPercentile v : t.takeSnapshot().percentileValues()) if (v.percentile() == 0.95) return v.value(TimeUnit.MILLISECONDS);
        return -1;
    }

    static void percentiles() {
        // Prometheus registry: it supports aggregable percentiles, so it keeps the histogram buckets.
        PrometheusMeterRegistry a = new PrometheusMeterRegistry(PrometheusConfig.DEFAULT), b = new PrometheusMeterRegistry(PrometheusConfig.DEFAULT),
                all = new PrometheusMeterRegistry(PrometheusConfig.DEFAULT);
        Timer ta = timer(a), tb = timer(b), tall = timer(all);
        for (int i = 0; i < 1000; i++) { ta.record(Duration.ofMillis(10)); tall.record(Duration.ofMillis(10)); }
        for (int i = 0; i < 100; i++) { tb.record(Duration.ofMillis(1000)); tall.record(Duration.ofMillis(1000)); }
        double pa = p95(ta), pb = p95(tb), pall = p95(tall);
        // What a dashboard can do with histogram buckets: add the two instances' bucket counts, then read p95.
        HistogramSnapshot sa = ta.takeSnapshot(), sb = tb.takeSnapshot();
        CountAtBucket[] ca = sa.histogramCounts(), cb = sb.histogramCounts();
        double total = sa.count() + sb.count(), bucketP95 = -1;
        for (int i = 0; i < ca.length; i++) {
            if (ca[i].count() + cb[i].count() >= 0.95 * total) { bucketP95 = ca[i].bucket(TimeUnit.MILLISECONDS); break; }
        }
        System.out.printf("percentiles instance_a_p95_ms=%.1f instance_b_p95_ms=%.1f average_of_p95_ms=%.1f true_combined_p95_ms=%.1f summed_buckets_p95_upper_ms=%.1f buckets=%d%n",
                pa, pb, (pa + pb) / 2, pall, bucketP95, ca.length);
    }

    static void tagKeyMismatch() {
        PrometheusMeterRegistry reg = new PrometheusMeterRegistry(PrometheusConfig.DEFAULT);
        Counter.builder("jobs").tag("status", "ok").register(reg).increment();
        String outcome;
        try {
            Counter.builder("jobs").tag("status", "ok").tag("region", "hn").register(reg).increment();
            outcome = "registered";
        } catch (RuntimeException e) { outcome = e.getClass().getSimpleName(); }
        long lines = Arrays.stream(reg.scrape().split("\n")).filter(l -> l.startsWith("jobs_total")).count();
        System.out.println("tag_key_mismatch second_registration=" + outcome + " jobs_total_lines_in_scrape=" + lines
                + " meters=" + reg.getMeters().size());
    }

    static void otelContext() throws Exception {
        InMemorySpanExporter exporter = InMemorySpanExporter.create();
        SdkTracerProvider provider = SdkTracerProvider.builder().addSpanProcessor(SimpleSpanProcessor.create(exporter)).build();
        System.out.println("otel_default_sampler " + SdkTracerProvider.builder().build().getSampler().getDescription().replace(' ', '_'));
        Tracer tracer = provider.get("lab");
        ExecutorService plain = Executors.newFixedThreadPool(2);
        ExecutorService vt = Executors.newVirtualThreadPerTaskExecutor();
        Map<String, String> result = new HashMap<>();
        Span parent = tracer.spanBuilder("request").startSpan();
        String parentTrace = parent.getSpanContext().getTraceId();
        try (Scope ignored = parent.makeCurrent()) {
            result.put("same_thread", child(tracer, parentTrace));
            result.put("plain_executor", plain.submit(() -> child(tracer, parentTrace)).get());
            result.put("wrapped_executor", Context.taskWrapping(plain).submit(() -> child(tracer, parentTrace)).get());
            result.put("completable_future", CompletableFuture.supplyAsync(() -> child(tracer, parentTrace)).get());
            result.put("virtual_thread", vt.submit(() -> child(tracer, parentTrace)).get());
            Map<String, String> headers = new HashMap<>();
            W3CTraceContextPropagator.getInstance().inject(Context.current(), headers, Map::put);
            System.out.println("traceparent " + headers.get("traceparent") + " parent_trace=" + parentTrace);
        } finally { parent.end(); }
        System.out.println("otel_context " + result.entrySet().stream().sorted(Map.Entry.comparingByKey())
                .map(e -> e.getKey() + "=" + e.getValue()).collect(Collectors.joining(" ")));
        plain.shutdown(); vt.shutdown(); provider.close();
    }

    /** Starts a child span where it runs and says whether it joined the request's trace. */
    static String child(Tracer tracer, String parentTrace) {
        Span s = tracer.spanBuilder("db.query").startSpan();
        String trace = s.getSpanContext().getTraceId();
        s.end();
        return trace.equals(parentTrace) ? "same_trace" : "new_trace";
    }

    static void sampling() {
        InMemorySpanExporter exporter = InMemorySpanExporter.create();
        SdkTracerProvider provider = SdkTracerProvider.builder().setSampler(Sampler.parentBased(Sampler.traceIdRatioBased(0.1)))
                .addSpanProcessor(SimpleSpanProcessor.create(exporter)).build();
        Tracer tracer = provider.get("lab");
        int roots = 10_000, sampledRoots = 0, childrenOfUnsampled = 0, sampledChildrenOfUnsampled = 0;
        for (int i = 0; i < roots; i++) {
            Span root = tracer.spanBuilder("request").startSpan();
            boolean sampled = root.getSpanContext().isSampled();
            if (sampled) sampledRoots++;
            try (Scope ignored = root.makeCurrent()) {
                Span c = tracer.spanBuilder("db").startSpan();
                if (!sampled) { childrenOfUnsampled++; if (c.getSpanContext().isSampled()) sampledChildrenOfUnsampled++; }
                c.end();
            }
            root.end();
        }
        System.out.println("sampling ratio=0.1 roots=" + roots + " sampled_roots=" + sampledRoots + " exported_spans=" + exporter.getFinishedSpanItems().size()
                + " children_of_unsampled=" + childrenOfUnsampled + " of_which_sampled=" + sampledChildrenOfUnsampled);
        provider.close();
    }
}
