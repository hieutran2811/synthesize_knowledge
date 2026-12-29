package lab.b21;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

import lab.Lab;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.SpringBootConfiguration;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.cloud.client.loadbalancer.LoadBalanced;
import org.springframework.cloud.context.config.annotation.RefreshScope;
import org.springframework.cloud.loadbalancer.support.LoadBalancerClientFactory;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.client.RestClient;

/**
 * B21: Spring Cloud 2026.0.1 on Spring Boot 4.2.1. (1) A property in an imported file changes and /actuator/refresh is
 * called: which beans see the new value. (2) A @LoadBalanced RestClient over two instances listed in configuration
 * (simple discovery), then one instance stops.
 */
public class CloudLab {

    @ConfigurationProperties("app")
    public static class BeanProps {
        private String greeting;

        public String getGreeting() {
            return greeting;
        }

        public void setGreeting(String greeting) {
            this.greeting = greeting;
        }
    }

    @ConfigurationProperties("app")
    public record RecordProps(String greeting) {}

    public static class Holder {
        private final String value;

        public Holder(String value) {
            this.value = value;
        }

        public String value() {
            return value;
        }
    }

    @SpringBootConfiguration
    @EnableAutoConfiguration
    @EnableConfigurationProperties({BeanProps.class, RecordProps.class})
    static class RefreshApp {
        @Bean
        Holder plain(@Value("${app.greeting}") String greeting) {
            return new Holder(greeting);
        }

        @Bean
        @RefreshScope
        Holder scoped(@Value("${app.greeting}") String greeting) {
            return new Holder(greeting);
        }
    }

    public static void main(String[] args) throws Exception {
        refresh();
        loadBalancer();
    }

    static String values(ConfigurableApplicationContext ctx) {
        return "value_singleton=" + ctx.getBean("plain", Holder.class).value()
                + " refresh_scope=" + ctx.getBean("scoped", Holder.class).value()
                + " properties_javabean=" + ctx.getBean(BeanProps.class).getGreeting()
                + " properties_record=" + ctx.getBean(RecordProps.class).greeting()
                + " environment=" + ctx.getEnvironment().getProperty("app.greeting");
    }

    static void refresh() throws Exception {
        Path cfg = Path.of("/tmp/cfg/app.properties");
        Files.createDirectories(cfg.getParent());
        Files.writeString(cfg, "app.greeting=hello\n");
        ConfigurableApplicationContext ctx = Lab.start("B21 refresh", Lab.app(RefreshApp.class,
                "spring.config.import=optional:file:/tmp/cfg/app.properties", "management.endpoints.web.exposure.include=refresh"));
        if (ctx == null) return;
        System.out.println("B21 refresh phase=before " + values(ctx));
        Files.writeString(cfg, "app.greeting=bonjour\n");
        System.out.println("B21 refresh phase=file_changed_no_refresh " + values(ctx));
        Lab.Resp r = Lab.http("POST", "http://localhost:" + Lab.port(ctx) + "/actuator/refresh", null);
        System.out.println("B21 refresh phase=after_refresh refresh_status=" + r.status() + " changed_keys=" + r.body().replace(" ", "") + " " + values(ctx));
        ctx.close();
    }

    // ------------------------------------------------------------------ load balancing
    @SpringBootConfiguration
    @EnableAutoConfiguration
    static class Backend {
        @Bean
        Who who(@Value("${lab.name}") String name) {
            return new Who(name);
        }
    }

    @RestController
    public static class Who {
        private final String name;

        public Who(String name) {
            this.name = name;
        }

        @GetMapping("/who")
        public String who() {
            return name;
        }
    }

    @SpringBootConfiguration
    @EnableAutoConfiguration
    static class Client {
        @Bean
        @LoadBalanced
        RestClient.Builder loadBalancedBuilder() {
            return RestClient.builder();
        }
    }

    static Map<String, Integer> calls(RestClient rc, int n) {
        Map<String, Integer> seen = new TreeMap<>();
        for (int i = 0; i < n; i++) {
            String who;
            try {
                who = rc.get().uri("http://backend/who").retrieve().body(String.class);
            } catch (Exception e) {
                who = "error_" + Lab.root(e).getClass().getSimpleName();
            }
            seen.merge(who, 1, Integer::sum);
        }
        return seen;
    }

    static void loadBalancer() {
        ConfigurableApplicationContext a = Lab.start("B21 lb", Lab.app(Backend.class, "lab.name=A"));
        ConfigurableApplicationContext b = Lab.start("B21 lb", Lab.app(Backend.class, "lab.name=B"));
        if (a == null || b == null) return;
        ConfigurableApplicationContext client = Lab.start("B21 lb", Lab.app(Client.class, "spring.main.web-application-type=none",
                "spring.cloud.discovery.client.simple.instances.backend[0].uri=http://localhost:" + Lab.port(a),
                "spring.cloud.discovery.client.simple.instances.backend[1].uri=http://localhost:" + Lab.port(b)));
        if (client == null) return;
        RestClient rc = client.getBean(RestClient.Builder.class).build();
        String balancer = client.getBean(LoadBalancerClientFactory.class).getInstance("backend").getClass().getSimpleName();
        Map<String, Integer> both = calls(rc, 6);
        b.close();
        Map<String, Integer> oneDown = calls(rc, 6);
        List<String> parts = new ArrayList<>();
        both.forEach((k, v) -> parts.add(k + ":" + v));
        List<String> parts2 = new ArrayList<>();
        oneDown.forEach((k, v) -> parts2.add(k + ":" + v));
        System.out.println("B21 lb balancer=" + balancer + " two_up_6_calls=" + String.join(",", parts)
                + " instance_B_stopped_6_calls=" + String.join(",", parts2));
        client.close();
        a.close();
    }
}
