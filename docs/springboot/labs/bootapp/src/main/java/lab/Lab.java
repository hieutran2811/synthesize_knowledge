package lab;

import java.util.Map;

import org.springframework.boot.Banner;
import org.springframework.boot.SpringApplication;
import org.springframework.context.ConfigurableApplicationContext;

/** Shared helpers: start a quiet Spring Boot application and print the root cause of a failed start. */
public final class Lab {
    private Lab() {}

    public static SpringApplication app(Class<?> source, String... props) {
        SpringApplication app = new SpringApplication(source);
        app.setBannerMode(Banner.Mode.OFF);
        Map<String, Object> defaults = new java.util.HashMap<>(Map.of(
                "logging.level.root", "off", "spring.main.log-startup-info", "false"));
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
            Throwable root = e;
            while (root.getCause() != null && root.getCause() != root) root = root.getCause();
            String msg = String.valueOf(root.getMessage()).lines().findFirst().orElse("").replace(' ', '_');
            if (msg.length() > 160) msg = msg.substring(0, 160);
            System.out.println(prefix + " failed=" + root.getClass().getSimpleName() + " top=" + e.getClass().getSimpleName() + " message=" + msg);
            return null;
        }
    }

    public static String kind(Object bean) {
        String n = bean.getClass().getName();
        if (n.contains("$$SpringCGLIB$$")) return "cglib";
        if (n.startsWith("jdk.proxy") || n.contains("$Proxy")) return "jdk";
        return "plain";
    }
}
