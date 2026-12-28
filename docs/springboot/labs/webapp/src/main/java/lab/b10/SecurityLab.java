package lab.b10;

import java.util.List;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicReference;

import lab.Lab;
import org.springframework.boot.SpringBootConfiguration;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.boot.security.autoconfigure.SecurityProperties;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.concurrent.DelegatingSecurityContextExecutor;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.authority.AuthorityUtils;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.factory.PasswordEncoderFactories;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.provisioning.InMemoryUserDetailsManager;
import org.springframework.security.web.FilterChainProxy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.stereotype.Service;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * B10: Spring Security 7.2. (1) What Boot's default configuration does: generated password, 401 with a challenge,
 * CSRF on POST even with HTTP Basic, the filters in the chain. (2) Rule order: the first matching rule wins, and a
 * rule after anyRequest() fails at startup. (3) hasRole versus a bare authority, 401 versus 403. (4) @PreAuthorize
 * without @EnableMethodSecurity, with it, and through self-invocation. (5) The SecurityContext in another thread.
 * (6) The default PasswordEncoder and BCrypt's 72-byte limit.
 */
public class SecurityLab {

    @RestController
    static class Api {
        @GetMapping("/hello") String hello() { return "hello"; }
        @PostMapping("/hello") String post() { return "posted"; }
        @GetMapping("/admin") String admin() { return "admin"; }
        @GetMapping("/admin/public") String adminPublic() { return "admin-public"; }
    }

    /** Boot's defaults: no SecurityFilterChain and no UserDetailsService of our own */
    @SpringBootConfiguration
    @EnableAutoConfiguration
    @Import(Api.class)
    static class DefaultApp {}

    static UserDetailsService users() {
        PasswordEncoder enc = PasswordEncoderFactories.createDelegatingPasswordEncoder();
        return new InMemoryUserDetailsManager(
                User.withUsername("alice").password(enc.encode("pw")).roles("ADMIN").build(),          // authority ROLE_ADMIN
                User.withUsername("bob").password(enc.encode("pw")).authorities("ADMIN").build(),      // authority ADMIN, no prefix
                User.withUsername("carol").password(enc.encode("pw")).roles("USER").build());
    }

    /** a specific rule written after a broader one */
    @SpringBootConfiguration
    @EnableAutoConfiguration
    @Import(Api.class)
    static class BroadFirst {
        @Bean UserDetailsService uds() { return users(); }

        @Bean
        SecurityFilterChain chain(HttpSecurity http) throws Exception {
            return http.authorizeHttpRequests(a -> a
                            .requestMatchers("/admin/**").hasRole("ADMIN")
                            .requestMatchers("/admin/public").permitAll()
                            .anyRequest().authenticated())
                    .httpBasic(Customizer.withDefaults()).build();
        }
    }

    @SpringBootConfiguration
    @EnableAutoConfiguration
    @Import(Api.class)
    static class SpecificFirst {
        @Bean UserDetailsService uds() { return users(); }

        @Bean
        SecurityFilterChain chain(HttpSecurity http) throws Exception {
            return http.authorizeHttpRequests(a -> a
                            .requestMatchers("/admin/public").permitAll()
                            .requestMatchers("/admin/**").hasRole("ADMIN")
                            .anyRequest().authenticated())
                    .httpBasic(Customizer.withDefaults()).build();
        }
    }

    /** SpecificFirst plus a rule that lets the /error dispatch through: shows where the CSRF 401 comes from */
    @SpringBootConfiguration
    @EnableAutoConfiguration
    @Import(Api.class)
    static class ErrorOpen {
        @Bean UserDetailsService uds() { return users(); }

        @Bean
        SecurityFilterChain chain(HttpSecurity http) throws Exception {
            return http.authorizeHttpRequests(a -> a
                            .requestMatchers("/error").permitAll()
                            .requestMatchers("/admin/public").permitAll()
                            .requestMatchers("/admin/**").hasRole("ADMIN")
                            .anyRequest().authenticated())
                    .httpBasic(Customizer.withDefaults()).build();
        }
    }

    @SpringBootConfiguration
    @EnableAutoConfiguration
    @Import(Api.class)
    static class AnyRequestFirst {
        @Bean UserDetailsService uds() { return users(); }

        @Bean
        SecurityFilterChain chain(HttpSecurity http) throws Exception {
            return http.authorizeHttpRequests(a -> a
                            .anyRequest().authenticated()
                            .requestMatchers("/admin/public").permitAll())
                    .httpBasic(Customizer.withDefaults()).build();
        }
    }

    @Service
    static class Reports {
        @PreAuthorize("hasRole('ADMIN')")
        public String secret() { return "secret"; }

        public String viaThis() { return secret(); }
    }

    @SpringBootConfiguration
    @EnableAutoConfiguration
    @Import(Reports.class)
    static class NoMethodSecurity {}

    @SpringBootConfiguration
    @EnableAutoConfiguration
    @EnableMethodSecurity
    @Import(Reports.class)
    static class WithMethodSecurity {}

    static void defaults() {
        ConfigurableApplicationContext ctx = Lab.start("B10 defaults", Lab.app(DefaultApp.class));
        if (ctx == null) return;
        try {
            String base = "http://localhost:" + Lab.port(ctx);
            SecurityProperties.User u = ctx.getBean(SecurityProperties.class).getUser();
            String auth = Lab.basic(u.getName(), u.getPassword());
            Lab.Resp anon = Lab.http("GET", base + "/hello", null);
            Lab.Resp get = Lab.http("GET", base + "/hello", null, "Authorization", auth);
            Lab.Resp post = Lab.http("POST", base + "/hello", "{}", "Authorization", auth);
            Lab.Resp wrong = Lab.http("GET", base + "/hello", null, "Authorization", Lab.basic(u.getName(), "wrong"));
            System.out.println("B10 defaults user=" + u.getName() + " password_generated=" + u.isPasswordGenerated()
                    + " password_length=" + u.getPassword().length()
                    + " anonymous_get=" + anon.status() + " challenge=" + anon.wwwAuthenticate().replace(' ', '_')
                    + " basic_get=" + get.status() + " basic_post_without_csrf=" + post.status() + " wrong_password=" + wrong.status());
            List<String> names = ctx.getBean(FilterChainProxy.class).getFilterChains().get(0).getFilters().stream()
                    .map(f -> f.getClass().getSimpleName()).toList();
            System.out.println("B10 filters count=" + names.size() + " order=" + String.join(",", names));
        } finally {
            ctx.close();
        }
    }

    static void rules() {
        for (Class<?> cfg : new Class<?>[] {BroadFirst.class, SpecificFirst.class, ErrorOpen.class}) {
            ConfigurableApplicationContext ctx = Lab.start("B10 rules case=" + cfg.getSimpleName(), Lab.app(cfg));
            if (ctx == null) continue;
            try {
                String base = "http://localhost:" + Lab.port(ctx);
                System.out.println("B10 rules case=" + cfg.getSimpleName()
                        + " admin_public_anonymous=" + Lab.http("GET", base + "/admin/public", null).status()
                        + " admin_public_carol=" + Lab.http("GET", base + "/admin/public", null, "Authorization", Lab.basic("carol", "pw")).status()
                        + " admin_anonymous=" + Lab.http("GET", base + "/admin", null).status()
                        + " admin_alice_role=" + Lab.http("GET", base + "/admin", null, "Authorization", Lab.basic("alice", "pw")).status()
                        + " admin_bob_bare_authority=" + Lab.http("GET", base + "/admin", null, "Authorization", Lab.basic("bob", "pw")).status()
                        + " admin_carol_user=" + Lab.http("GET", base + "/admin", null, "Authorization", Lab.basic("carol", "pw")).status()
                        + " hello_bad_password=" + Lab.http("GET", base + "/hello", null, "Authorization", Lab.basic("carol", "x")).status()
                        + " post_carol_without_csrf=" + Lab.http("POST", base + "/hello", "{}", "Authorization", Lab.basic("carol", "pw")).status());
            } finally {
                ctx.close();
            }
        }
        ConfigurableApplicationContext bad = Lab.start("B10 rules case=AnyRequestFirst", Lab.app(AnyRequestFirst.class));
        if (bad != null) {
            System.out.println("B10 rules case=AnyRequestFirst started=true");
            bad.close();
        }
    }

    static String call(Reports r, boolean self) {
        try {
            return self ? r.viaThis() : r.secret();
        } catch (RuntimeException e) {
            return e.getClass().getSimpleName();
        }
    }

    static void methodSecurity() {
        for (Class<?> cfg : new Class<?>[] {NoMethodSecurity.class, WithMethodSecurity.class}) {
            ConfigurableApplicationContext ctx = Lab.start("B10 method case=" + cfg.getSimpleName(),
                    Lab.app(cfg, "spring.main.web-application-type=none"));
            if (ctx == null) continue;
            try {
                Reports r = ctx.getBean(Reports.class);
                SecurityContextHolder.getContext().setAuthentication(UsernamePasswordAuthenticationToken.authenticated(
                        "carol", "n/a", AuthorityUtils.createAuthorityList("ROLE_USER")));
                String direct = call(r, false), self = call(r, true);
                SecurityContextHolder.clearContext();
                String anonymous = call(r, false);
                System.out.println("B10 method case=" + cfg.getSimpleName() + " proxy=" + Lab.kindOf(r)
                        + " user_direct=" + direct + " user_via_this=" + self + " no_authentication=" + anonymous);
            } finally {
                SecurityContextHolder.clearContext();
                ctx.close();
            }
        }
    }

    static void threads() throws Exception {
        SecurityContextHolder.getContext().setAuthentication(UsernamePasswordAuthenticationToken.authenticated(
                "alice", "n/a", AuthorityUtils.createAuthorityList("ROLE_ADMIN")));
        AtomicReference<String> plainThread = new AtomicReference<>(), pool = new AtomicReference<>(), wrapped = new AtomicReference<>();
        Thread t = new Thread(() -> plainThread.set(name()));
        t.start();
        t.join();
        var raw = Executors.newFixedThreadPool(1);
        raw.submit(() -> pool.set(name())).get();
        Executor delegating = new DelegatingSecurityContextExecutor(raw);
        var done = new java.util.concurrent.CountDownLatch(1);
        delegating.execute(() -> { wrapped.set(name()); done.countDown(); });
        done.await();
        raw.shutdown();
        System.out.println("B10 threads strategy=" + SecurityContextHolder.getContextHolderStrategy().getClass().getSimpleName()
                + " caller=" + name() + " new_thread=" + plainThread.get() + " pool=" + pool.get() + " delegating_executor=" + wrapped.get());
        SecurityContextHolder.clearContext();
    }

    static String name() {
        var a = SecurityContextHolder.getContext().getAuthentication();
        return a == null ? "null" : a.getName();
    }

    static void passwords() {
        PasswordEncoder enc = PasswordEncoderFactories.createDelegatingPasswordEncoder();
        String h = enc.encode("pw");
        int n = 10;
        long t0 = System.nanoTime();
        for (int i = 0; i < n; i++) enc.encode("pw" + i);
        long perMs = (System.nanoTime() - t0) / n / 1_000_000;
        BCryptPasswordEncoder bc = new BCryptPasswordEncoder();
        String a72 = "a".repeat(72);
        String r72;
        try {
            r72 = String.valueOf(bc.matches(a72 + "X", bc.encode(a72 + "Y")));
        } catch (RuntimeException e) {
            r72 = e.getClass().getSimpleName();
        }
        String r73;
        try {
            bc.encode("a".repeat(73));
            r73 = "encoded";
        } catch (RuntimeException e) {
            r73 = e.getClass().getSimpleName() + ":" + Lab.oneLine(e.getMessage());
        }
        String noPrefix;
        try {
            noPrefix = String.valueOf(enc.matches("pw", "pw"));
        } catch (RuntimeException e) {
            noPrefix = e.getClass().getSimpleName();
        }
        System.out.println("B10 passwords prefix=" + h.substring(0, h.indexOf('}') + 1) + " bcrypt_header=" + h.substring(h.indexOf('}') + 1, h.indexOf('}') + 8)
                + " encode_ms=" + perMs + " same_input_same_hash=" + enc.encode("pw").equals(h) + " matches=" + enc.matches("pw", h)
                + " stored_without_prefix=" + noPrefix + " noop_prefix=" + enc.matches("pw", "{noop}pw")
                + " len73_differing_at_byte73=" + r72 + " encode_73_bytes=" + r73);
    }

    public static void main(String[] args) throws Exception {
        defaults();
        rules();
        methodSecurity();
        threads();
        passwords();
    }
}
