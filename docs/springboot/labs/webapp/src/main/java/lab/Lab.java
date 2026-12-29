package lab;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Base64;
import java.util.Map;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.springframework.boot.Banner;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.web.server.context.WebServerApplicationContext;
import org.springframework.context.ConfigurableApplicationContext;

/** Shared helpers: start a quiet Spring Boot application, print the root cause of a failed start, call it over HTTP. */
public final class Lab {
    private Lab() {}

    public static final HttpClient CLIENT = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
            .connectTimeout(Duration.ofSeconds(5)).build();

    public static SpringApplication app(Class<?> source, String... props) {
        SpringApplication app = new SpringApplication(source);
        app.setBannerMode(Banner.Mode.OFF);
        Map<String, Object> defaults = new java.util.HashMap<>(Map.of(
                "logging.level.root", "off", "spring.main.log-startup-info", "false", "server.port", "0"));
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
            System.out.println(prefix + " failed=" + root(e).getClass().getSimpleName() + " top=" + e.getClass().getSimpleName()
                    + " message=" + oneLine(root(e).getMessage()));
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

    public static int port(ConfigurableApplicationContext ctx) {
        return ((WebServerApplicationContext) ctx).getWebServer().getPort();
    }

    public record Resp(int status, String type, String body, String wwwAuthenticate) {
        /** JSON keys found anywhere in the body, sorted, joined with ',' (no JSON parser needed for these small bodies). */
        public String keys() {
            TreeSet<String> k = new TreeSet<>();
            Matcher m = Pattern.compile("\"([A-Za-z_]+)\"\\s*:").matcher(body);
            while (m.find()) k.add(m.group(1));
            return k.isEmpty() ? "-" : String.join(",", k);
        }

        public String shortType() {
            return type == null ? "-" : type.split(";")[0];
        }
    }

    public static String kindOf(Object bean) {
        String n = bean.getClass().getName();
        if (n.contains("$$SpringCGLIB$$")) return "cglib";
        if (n.startsWith("jdk.proxy") || n.contains("$Proxy")) return "jdk";
        return "plain";
    }

    public static String basic(String user, String password) {
        return "Basic " + Base64.getEncoder().encodeToString((user + ":" + password).getBytes(StandardCharsets.UTF_8));
    }

    /** method, url, JSON body (or null) and header name/value pairs. */
    public static Resp http(String method, String url, String body, String... headers) {
        try {
            HttpRequest.Builder b = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(30))
                    .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body));
            if (body != null) b.header("Content-Type", "application/json");
            for (int i = 0; i + 1 < headers.length; i += 2) b.header(headers[i], headers[i + 1]);
            HttpResponse<String> r = CLIENT.send(b.build(), HttpResponse.BodyHandlers.ofString());
            return new Resp(r.statusCode(), r.headers().firstValue("Content-Type").orElse(null), r.body(),
                    r.headers().firstValue("WWW-Authenticate").orElse("-"));
        } catch (Exception e) {
            return new Resp(-1, null, e.getClass().getSimpleName(), "-");
        }
    }
}
