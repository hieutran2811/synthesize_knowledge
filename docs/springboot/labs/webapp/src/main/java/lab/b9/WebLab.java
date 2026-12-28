package lab.b9;

import java.io.IOException;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;

import lab.Lab;
import org.apache.coyote.AbstractProtocol;
import org.springframework.boot.SpringBootConfiguration;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.boot.web.server.context.WebServerApplicationContext;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.ModelAndView;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/**
 * B9: the web layer. (1) Tomcat's worker pool: 16 concurrent 300 ms requests with the default pool, with
 * server.tomcat.threads.max=4 and with virtual threads on top of that. (2) What the client receives for common
 * errors, with Boot's default error body and with spring.mvc.problemdetails.enabled=true. (3) The order in which a
 * Filter, a HandlerInterceptor and a @RestControllerAdvice see a handled and an unhandled exception.
 */
public class WebLab {

    static final List<String> TRACE = Collections.synchronizedList(new ArrayList<>());

    public record OrderReq(@NotBlank String sku, @Min(1) int qty) {}

    static class ConflictEx extends RuntimeException { ConflictEx() { super("order already paid"); } }
    static class UnhandledEx extends RuntimeException { UnhandledEx() { super("unhandled"); } }

    @RestController
    static class Api {
        @GetMapping("/slow")
        String slow() throws InterruptedException {
            Thread.sleep(300);
            Thread t = Thread.currentThread();
            return (t.isVirtual() ? "virtual:" : "platform:") + t.getName();
        }

        @GetMapping("/need")
        String need(@RequestParam int x) { return "x=" + x; }

        @GetMapping("/boom")
        String boom() { throw new IllegalStateException("secret-db-password-in-message"); }

        @PostMapping("/orders")
        String order(@Valid @RequestBody OrderReq req) { return "ok"; }

        /** constraint directly on a parameter, no @Validated on the class: Spring MVC's built-in method validation */
        @GetMapping("/qty")
        String qty(@RequestParam @Min(1) int n) { return "n=" + n; }

        @GetMapping("/conflict")
        String conflict() { TRACE.add("controller"); throw new ConflictEx(); }

        @GetMapping("/unhandled")
        String unhandled() { TRACE.add("controller"); throw new UnhandledEx(); }
    }

    /** the same constraint, but the class carries @Validated: an AOP proxy validates instead */
    @RestController
    @Validated
    static class ValidatedApi {
        @GetMapping("/vqty")
        String vqty(@RequestParam @Min(1) int n) { return "n=" + n; }
    }

    @RestControllerAdvice
    static class Advice {
        @ExceptionHandler(ConflictEx.class)
        ResponseEntity<String> conflict(ConflictEx e) {
            TRACE.add("advice");
            return ResponseEntity.status(HttpStatus.CONFLICT).body("conflict");
        }
    }

    static class TraceFilter extends OncePerRequestFilter {
        @Override
        protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain) throws ServletException, IOException {
            boolean traced = req.getRequestURI().equals("/conflict") || req.getRequestURI().equals("/unhandled");
            if (traced) TRACE.add("filter.before");
            try {
                chain.doFilter(req, res);
                if (traced) TRACE.add("filter.after:status=" + res.getStatus());
            } catch (ServletException | RuntimeException e) {
                if (traced) TRACE.add("filter.exception:" + e.getClass().getSimpleName() + "/" + Lab.root(e).getClass().getSimpleName());
                throw e;
            }
        }
    }

    static class TraceInterceptor implements HandlerInterceptor {
        @Override
        public boolean preHandle(HttpServletRequest req, HttpServletResponse res, Object handler) { TRACE.add("interceptor.preHandle"); return true; }

        @Override
        public void postHandle(HttpServletRequest req, HttpServletResponse res, Object handler, ModelAndView mv) { TRACE.add("interceptor.postHandle"); }

        @Override
        public void afterCompletion(HttpServletRequest req, HttpServletResponse res, Object handler, Exception ex) {
            TRACE.add("interceptor.afterCompletion:ex=" + (ex == null ? "null" : ex.getClass().getSimpleName()));
        }
    }

    @SpringBootConfiguration
    @EnableAutoConfiguration
    @Import({Api.class, ValidatedApi.class, Advice.class})
    static class WebApp implements WebMvcConfigurer {
        @Bean
        SecurityFilterChain open(HttpSecurity http) throws Exception {
            return http.authorizeHttpRequests(a -> a.anyRequest().permitAll()).csrf(c -> c.disable()).build();
        }

        @Bean
        TraceFilter traceFilter() { return new TraceFilter(); }

        @Override
        public void addInterceptors(InterceptorRegistry registry) {
            registry.addInterceptor(new TraceInterceptor()).addPathPatterns("/conflict", "/unhandled");
        }
    }

    static void threads(String label, String... props) throws Exception {
        ConfigurableApplicationContext ctx = Lab.start("B9 threads case=" + label, Lab.app(WebApp.class, props));
        if (ctx == null) return;
        try {
            String base = "http://localhost:" + Lab.port(ctx);
            Lab.http("GET", base + "/slow", null);        // warm up: first request initializes the DispatcherServlet
            Object ws = ((WebServerApplicationContext) ctx).getWebServer();
            Method gt = ws.getClass().getMethod("getTomcat");
            org.apache.catalina.startup.Tomcat tomcat = (org.apache.catalina.startup.Tomcat) gt.invoke(ws);
            AbstractProtocol<?> p = (AbstractProtocol<?>) tomcat.getConnector().getProtocolHandler();
            int n = 16;
            Set<String> names = ConcurrentHashMap.newKeySet();
            long t0 = System.nanoTime();
            try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
                List<Future<Lab.Resp>> fs = new ArrayList<>();
                for (int i = 0; i < n; i++) fs.add(pool.submit(() -> Lab.http("GET", base + "/slow", null)));
                for (Future<Lab.Resp> f : fs) names.add(f.get().body());
            }
            long ms = (System.nanoTime() - t0) / 1_000_000;
            boolean virtual = names.stream().allMatch(s -> s.startsWith("virtual:"));
            System.out.println("B9 threads case=" + label + " requests=" + n + " sleep_ms=300 elapsed_ms=" + ms
                    + " distinct_threads=" + names.size() + " virtual=" + virtual
                    + " maxThreads=" + p.getMaxThreads() + " minSpareThreads=" + p.getMinSpareThreads()
                    + " acceptCount=" + p.getAcceptCount() + " maxConnections=" + p.getMaxConnections()
                    + " connectionTimeout=" + p.getConnectionTimeout() + " keepAliveTimeout=" + p.getKeepAliveTimeout()
                    + " executor=" + (p.getExecutor() == null ? "null" : p.getExecutor().getClass().getSimpleName()));
        } finally {
            ctx.close();
        }
    }

    static void errors(String label, String... props) {
        ConfigurableApplicationContext ctx = Lab.start("B9 errors mode=" + label, Lab.app(WebApp.class, props));
        if (ctx == null) return;
        try {
            String base = "http://localhost:" + Lab.port(ctx);
            String[][] calls = {
                    {"missing_param", "GET", "/need", null},
                    {"type_mismatch", "GET", "/need?x=abc", null},
                    {"exception", "GET", "/boom", null},
                    {"invalid_body", "POST", "/orders", "{\"sku\":\"\",\"qty\":0}"},
                    {"malformed_json", "POST", "/orders", "{\"sku\":"},
                    {"param_constraint", "GET", "/qty?n=0", null},
                    {"param_constraint_validated_class", "GET", "/vqty?n=0", null},
                    {"advice_handled", "GET", "/conflict", null},
                    {"not_found", "GET", "/nope", null},
            };
            for (String[] c : calls) {
                Lab.Resp r = Lab.http(c[1], base + c[2], c[3]);
                System.out.println("B9 errors mode=" + label + " case=" + c[0] + " status=" + r.status() + " type=" + r.shortType()
                        + " keys=" + r.keys() + " leaks_message=" + r.body().contains("secret-db-password")
                        + " has_validation_message=" + (r.body().contains("must be") || r.body().contains("must not"))
                        + " names_param=" + r.body().contains("'x'"));
            }
        } finally {
            ctx.close();
        }
    }

    static void order() {
        ConfigurableApplicationContext ctx = Lab.start("B9 order", Lab.app(WebApp.class));
        if (ctx == null) return;
        try {
            String base = "http://localhost:" + Lab.port(ctx);
            for (String path : new String[] {"/conflict", "/unhandled"}) {
                TRACE.clear();
                Lab.Resp r = Lab.http("GET", base + path, null);
                System.out.println("B9 order case=" + path.substring(1) + " status=" + r.status() + " trace=" + String.join(">", TRACE));
            }
        } finally {
            ctx.close();
        }
    }

    public static void main(String[] args) throws Exception {
        threads("default");
        threads("max4", "server.tomcat.threads.max=4");
        threads("max4_virtual", "server.tomcat.threads.max=4", "spring.threads.virtual.enabled=true");
        errors("default");
        errors("problemdetails", "spring.mvc.problemdetails.enabled=true");
        order();
    }
}
