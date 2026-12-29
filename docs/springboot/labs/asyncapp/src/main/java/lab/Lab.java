package lab;

import java.util.HashMap;
import java.util.Map;
import java.util.function.BooleanSupplier;

import org.springframework.boot.Banner;
import org.springframework.boot.SpringApplication;
import org.springframework.context.ConfigurableApplicationContext;

/** Shared helpers: start a quiet Spring Boot application, print the root cause of a failed start, wait for a condition. */
public final class Lab {
    private Lab() {}

    public static SpringApplication app(Class<?> source, String... props) {
        SpringApplication app = new SpringApplication(source);
        app.setBannerMode(Banner.Mode.OFF);
        Map<String, Object> defaults = new HashMap<>(Map.of(
                "logging.level.root", "off", "spring.main.log-startup-info", "false",
                "spring.jpa.open-in-view", "false", "spring.batch.job.enabled", "false"));
        for (String p : props) {
            String[] kv = p.split("=", 2);
            defaults.put(kv[0], kv[1]);
        }
        app.setDefaultProperties(defaults);
        return app;
    }

    /** Runs the application; on failure prints "<prefix> failed=<root exception> message=<first line>" and returns null. */
    public static ConfigurableApplicationContext start(String prefix, SpringApplication app, String... args) {
        try {
            return app.run(args);
        } catch (Throwable e) {
            System.out.println(prefix + " failed=" + root(e).getClass().getSimpleName() + " message=" + oneLine(root(e).getMessage()));
            return null;
        }
    }

    public static Throwable root(Throwable e) {
        Throwable r = e;
        while (r.getCause() != null && r.getCause() != r) r = r.getCause();
        return r;
    }

    /** First line, spaces replaced by '_', at most 160 characters: safe inside "key=value" output. */
    public static String oneLine(String s) {
        String m = String.valueOf(s).lines().findFirst().orElse("").replace(' ', '_');
        return m.length() > 160 ? m.substring(0, 160) : m;
    }

    /** Polls every 50 ms until the condition holds or the timeout passes; returns whether it held. */
    public static boolean await(long timeoutMs, BooleanSupplier condition) {
        long end = System.currentTimeMillis() + timeoutMs;
        while (System.currentTimeMillis() < end) {
            if (condition.getAsBoolean()) return true;
            sleep(50);
        }
        return condition.getAsBoolean();
    }

    public static void sleep(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
