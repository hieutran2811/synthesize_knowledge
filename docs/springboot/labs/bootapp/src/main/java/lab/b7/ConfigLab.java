package lab.b7;

import java.time.Duration;
import java.time.temporal.ChronoUnit;

import jakarta.validation.constraints.Min;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.SpringBootConfiguration;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.convert.DurationUnit;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.core.env.ConfigurableEnvironment;
import org.springframework.core.env.PropertySource;
import org.springframework.validation.annotation.Validated;

import lab.Lab;

/** B7: which property source wins, relaxed binding from environment variables, Duration units, failing binds.
 *  The runner starts this program several times with different layers (file, env, -D, --arg). Argument 0 picks the case. */
public class ConfigLab {

    public static void main(String[] args) {
        String label = args.length > 0 ? args[0] : "layers";
        String mode = label.contains(":") ? label.substring(0, label.indexOf(':')) : label;
        String[] rest = java.util.Arrays.copyOfRange(args, Math.min(1, args.length), args.length);
        Class<?> app = switch (mode) {
            case "missing_value" -> MissingValueApp.class;
            default -> App.class;
        };
        // "defaults": lab.source set with SpringApplication.setDefaultProperties, the lowest layer of all
        String[] props = mode.equals("defaults") ? new String[] {"spring.main.web-application-type=none", "lab.source=defaultProperties"}
                : new String[] {"spring.main.web-application-type=none"};
        ConfigurableApplicationContext ctx = Lab.start("B7 case=" + label, Lab.app(app, props), rest);
        if (ctx == null) return;
        ConfigurableEnvironment env = ctx.getEnvironment();
        Retry r = ctx.getBean(Retry.class);
        StringBuilder order = new StringBuilder();
        for (PropertySource<?> ps : env.getPropertySources()) {
            if (ps.containsProperty("lab.source") && !ps.getName().equals("configurationProperties"))
                order.append(order.length() == 0 ? "" : ",").append(tag(ps.getName()));
        }
        System.out.println("B7 case=" + label + " lab.source=" + env.getProperty("lab.source") + " max_attempts=" + r.maxAttempts()
                + " timeout=" + r.timeout() + " timeout_seconds=" + r.timeoutSeconds() + " profiles=" + String.join(",", env.getActiveProfiles())
                + " sources_with_lab.source=" + order);
        ctx.close();
    }

    /** Short names for the property sources that carry lab.source, highest priority first. */
    static String tag(String name) {
        if (name.equals("commandLineArgs")) return "cli";
        if (name.equals("systemProperties")) return "sysprop";
        if (name.equals("systemEnvironment")) return "env";
        String where = name.contains("file [") ? "file" : name.contains("classpath") ? "classpath" : "other";
        return where + (name.contains("application-prod") ? ":application-prod" : ":application");
    }

    @ConfigurationProperties("lab.retry")
    @Validated
    public record Retry(@Min(1) int maxAttempts, Duration timeout, @DurationUnit(ChronoUnit.SECONDS) Duration timeoutSeconds) {}

    @SpringBootConfiguration @EnableAutoConfiguration @EnableConfigurationProperties(Retry.class)
    public static class App {}

    @SpringBootConfiguration @EnableAutoConfiguration @EnableConfigurationProperties(Retry.class)
    public static class MissingValueApp {
        @Value("${lab.payment.url}")
        String paymentUrl;
    }
}
