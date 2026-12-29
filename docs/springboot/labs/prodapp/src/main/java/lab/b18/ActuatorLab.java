package lab.b18;

import java.util.Arrays;

import io.micrometer.core.instrument.MeterRegistry;
import lab.Lab;
import org.springframework.boot.SpringBootConfiguration;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.boot.health.contributor.Health;
import org.springframework.boot.health.contributor.HealthIndicator;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/**
 * B18: Spring Boot 4.2 Actuator. (1) What is exposed by default. (2) Health: components, a failing custom check, what
 * the liveness and readiness groups contain. (3) /actuator/env and secrets. (4) Prometheus output: the URI template
 * tag, histogram buckets off and on, and the series a high-cardinality tag creates.
 */
public class ActuatorLab {

    @SpringBootConfiguration
    @EnableAutoConfiguration
    static class App {
        @Bean
        PaymentHealth paymentHealth() {
            return new PaymentHealth();
        }

        @Bean
        OrderApi orderApi(MeterRegistry registry) {
            return new OrderApi(registry);
        }
    }

    /** A check of a downstream dependency (a payment provider) that the lab can switch off. */
    public static class PaymentHealth implements HealthIndicator {
        static volatile boolean up = true;

        @Override
        public Health health() {
            return up ? Health.up().build() : Health.down().withDetail("reason", "timeout").build();
        }
    }

    @RestController
    public static class OrderApi {
        private final MeterRegistry registry;

        public OrderApi(MeterRegistry registry) {
            this.registry = registry;
        }

        @GetMapping("/orders/{id}")
        public String order(@PathVariable String id) {
            return id;
        }

        @GetMapping("/viewed/{id}")
        public String viewed(@PathVariable String id) {
            registry.counter("orders.viewed", "order", id).increment();   // a tag per order id: one series per id
            return id;
        }
    }

    public static void main(String[] args) {
        defaults();
        health();
        readinessIncludesPayment();
        env();
        metrics(false);
        metrics(true);
    }

    static ConfigurableApplicationContext start(String name, String... props) {
        PaymentHealth.up = true;
        return Lab.start("B18 " + name, Lab.app(App.class, props));
    }

    static String base(ConfigurableApplicationContext ctx) {
        return "http://localhost:" + Lab.port(ctx);
    }

    static void defaults() {
        ConfigurableApplicationContext ctx = start("defaults", "spring.datasource.url=jdbc:h2:mem:b18a");
        if (ctx == null) return;
        String b = base(ctx);
        Lab.Resp links = Lab.http("GET", b + "/actuator", null);
        Lab.Resp health = Lab.http("GET", b + "/actuator/health", null);
        System.out.println("B18 case=defaults actuator_links=" + linkNames(links.body())
                + " health_status=" + health.status() + " health_body=" + health.body().replace(" ", "")
                + " liveness=" + Lab.http("GET", b + "/actuator/health/liveness", null).status()
                + " env=" + Lab.http("GET", b + "/actuator/env", null).status()
                + " metrics=" + Lab.http("GET", b + "/actuator/metrics", null).status()
                + " prometheus=" + Lab.http("GET", b + "/actuator/prometheus", null).status());
        ctx.close();
    }

    /** Names of the _links object returned by /actuator. */
    static String linkNames(String body) {
        java.util.TreeSet<String> names = new java.util.TreeSet<>();
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("\"([A-Za-z-]+)\"\\s*:\\s*\\{\\s*\"href\"").matcher(body);
        while (m.find()) names.add(m.group(1));
        return String.join(",", names);
    }

    static String statusOf(String body) {
        // the top-level status is the last "status" in the body (components come first)
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("\"status\"\\s*:\\s*\"([A-Z_]+)\"").matcher(body);
        String last = "-";
        while (m.find()) last = m.group(1);
        return last;
    }

    static void health() {
        ConfigurableApplicationContext ctx = start("health", "spring.datasource.url=jdbc:h2:mem:b18b",
                "management.endpoint.health.probes.enabled=true", "management.endpoint.health.show-components=always");
        if (ctx == null) return;
        String b = base(ctx);
        Lab.Resp h = Lab.http("GET", b + "/actuator/health", null);
        String comps = Arrays.stream(new String[] {"db", "diskSpace", "livenessState", "readinessState", "paymentHealth", "ping", "ssl"})
                .filter(k -> h.body().contains("\"" + k + "\"")).reduce((x, y) -> x + "," + y).orElse("-");
        Lab.Resp live = Lab.http("GET", b + "/actuator/health/liveness", null);
        Lab.Resp ready = Lab.http("GET", b + "/actuator/health/readiness", null);
        System.out.println("B18 case=health_up health_status=" + h.status() + " components=" + comps
                + " liveness=" + live.status() + ":" + statusOf(live.body()) + " readiness=" + ready.status() + ":" + statusOf(ready.body()));
        PaymentHealth.up = false;
        Lab.Resp h2 = Lab.http("GET", b + "/actuator/health", null);
        Lab.Resp live2 = Lab.http("GET", b + "/actuator/health/liveness", null);
        Lab.Resp ready2 = Lab.http("GET", b + "/actuator/health/readiness", null);
        System.out.println("B18 case=payment_down health=" + h2.status() + ":" + statusOf(h2.body())
                + " liveness=" + live2.status() + ":" + statusOf(live2.body()) + " readiness=" + ready2.status() + ":" + statusOf(ready2.body())
                + " details_shown=" + h2.body().contains("timeout"));
        ctx.close();
    }

    static void readinessIncludesPayment() {
        ConfigurableApplicationContext ctx = start("readiness_group", "spring.datasource.url=jdbc:h2:mem:b18c",
                "management.endpoint.health.probes.enabled=true",
                "management.endpoint.health.group.readiness.include=readinessState,paymentHealth");
        if (ctx == null) return;
        PaymentHealth.up = false;
        String b = base(ctx);
        Lab.Resp live = Lab.http("GET", b + "/actuator/health/liveness", null);
        Lab.Resp ready = Lab.http("GET", b + "/actuator/health/readiness", null);
        System.out.println("B18 case=readiness_includes_payment liveness=" + live.status() + ":" + statusOf(live.body())
                + " readiness=" + ready.status() + ":" + statusOf(ready.body()));
        ctx.close();
    }

    static void env() {
        ConfigurableApplicationContext ctx = start("env", "spring.datasource.url=jdbc:h2:mem:b18d",
                "management.endpoints.web.exposure.include=env", "app.db-password=hunter2-secret", "app.region=hanoi");
        if (ctx == null) return;
        String b = base(ctx);
        Lab.Resp pw = Lab.http("GET", b + "/actuator/env/app.db-password", null);
        Lab.Resp region = Lab.http("GET", b + "/actuator/env/app.region", null);
        System.out.println("B18 case=env status=" + pw.status() + " password_visible=" + pw.body().contains("hunter2-secret")
                + " password_masked=" + pw.body().contains("******") + " plain_value_visible=" + region.body().contains("hanoi")
                + " plain_value_masked=" + region.body().contains("******"));
        ctx.close();
    }

    static long lines(String body, String startsWith, String contains) {
        return body.lines().filter(l -> l.startsWith(startsWith) && l.contains(contains)).count();
    }

    static void metrics(boolean histogram) {
        String[] props = histogram
                ? new String[] {"spring.datasource.url=jdbc:h2:mem:b18f", "management.endpoints.web.exposure.include=prometheus",
                                "management.metrics.distribution.percentiles-histogram.http.server.requests=true"}
                : new String[] {"spring.datasource.url=jdbc:h2:mem:b18e", "management.endpoints.web.exposure.include=prometheus"};
        ConfigurableApplicationContext ctx = start("metrics", props);
        if (ctx == null) return;
        String b = base(ctx);
        for (int i = 1; i <= 50; i++) Lab.http("GET", b + "/orders/" + i, null);
        if (!histogram) for (int i = 1; i <= 1000; i++) Lab.http("GET", b + "/viewed/" + i, null);
        String p = Lab.http("GET", b + "/actuator/prometheus", null).body();
        System.out.println("B18 case=metrics histogram=" + histogram
                + " orders_count_series=" + lines(p, "http_server_requests_seconds_count{", "/orders/")
                + " orders_series_use_template=" + (lines(p, "http_server_requests_seconds_count{", "uri=\"/orders/{id}\"") == 1)
                + " orders_bucket_lines=" + lines(p, "http_server_requests_seconds_bucket{", "uri=\"/orders/{id}\"")
                + " viewed_series=" + lines(p, "orders_viewed_total{", "order=")
                + " prometheus_bytes=" + p.length());
        ctx.close();
    }
}
