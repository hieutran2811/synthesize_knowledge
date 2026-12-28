package lab.b4;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.SpringBootConfiguration;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Lazy;
import org.springframework.scheduling.annotation.Async;
import org.springframework.scheduling.annotation.EnableAsync;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import lab.Lab;

/** B4: circular dependencies under Spring Boot's default (forbidden) and with spring.main.allow-circular-references=true. */
public class CycleLab {

    public static void main(String[] args) {
        if (args.length > 0 && args[0].equals("plain")) {
            plainSpring();      // separate JVM: no Spring Boot logging setup, Logback's default console output is kept
            return;
        }
        run("constructor_cycle", CtorApp.class, false);
        run("constructor_cycle", CtorApp.class, true);
        run("field_cycle", FieldApp.class, false);
        run("field_cycle", FieldApp.class, true);
        run("constructor_cycle_lazy_param", LazyApp.class, false);
        run("field_cycle_transactional", TxApp.class, true);
        run("field_cycle_async_a_first", AsyncApp.class, true);
        run("field_cycle_async_b_first", AsyncAppBFirst.class, true);
    }

    /** The same @Async cycle in a plain AnnotationConfigApplicationContext (no Spring Boot): circular references are allowed there by default. */
    static void plainSpring() {
        CREATED.clear();
        AA_DESTROYED.set(0);
        String prefix = "B4 case=plain_spring_field_cycle_async allow_circular=true";
        try {
            var ctx = new org.springframework.context.annotation.AnnotationConfigApplicationContext(PlainAsync.class);
            String kind = Lab.kind(ctx.getBean(AB.class).a);
            ctx.close();
            System.out.println(prefix + " started=true created=" + String.join(",", CREATED) + " b_sees_kind=" + kind
                    + " aa_instances=" + CREATED.stream().filter("AA"::equals).count() + " aa_destroyed_at_close=" + AA_DESTROYED.get());
        } catch (Exception e) {
            Throwable root = e;
            while (root.getCause() != null) root = root.getCause();
            String msg = String.valueOf(root.getMessage());
            System.out.println(prefix + " failed=" + root.getClass().getSimpleName() + " created=" + String.join(",", CREATED)
                    + " raw_version_message=" + msg.contains("in its raw version"));
        }
    }

    @org.springframework.context.annotation.Configuration @EnableAsync @Import({AA.class, AB.class})
    public static class PlainAsync {}

    static void run(String label, Class<?> app, boolean allow) {
        CREATED.clear();
        String prefix = "B4 case=" + label + " allow_circular=" + allow;
        ConfigurableApplicationContext ctx = Lab.start(prefix, Lab.app(app, "spring.main.web-application-type=none",
                "spring.main.allow-circular-references=" + allow, "spring.datasource.url=jdbc:h2:mem:b4" + label + allow));
        if (ctx == null) return;
        String detail = "";
        if (app == LazyApp.class) detail = " injected_kind=" + Lab.kind(ctx.getBean(LA.class).b) + " call=" + ctx.getBean(LA.class).b.hello();
        if (app == TxApp.class) detail = " b_sees_kind=" + Lab.kind(ctx.getBean(TB.class).a);
        if (app == AsyncApp.class || app == AsyncAppBFirst.class) {
            AB b = ctx.getBean(AB.class);
            detail = " created=" + String.join(",", CREATED) + " b_sees_kind=" + Lab.kind(b.a) + " a_bean_kind=" + Lab.kind(ctx.getBean(AA.class))
                    + " work_via_b_async=" + b.callWork();
        }
        System.out.println(prefix + " started=true" + detail);
        ctx.close();
    }

    @SpringBootConfiguration @EnableAutoConfiguration @Import({CA.class, CB.class})
    public static class CtorApp {}

    @Component public static class CA { public CA(CB b) {} }
    @Component public static class CB { public CB(CA a) {} }

    @SpringBootConfiguration @EnableAutoConfiguration @Import({FA.class, FB.class})
    public static class FieldApp {}

    @Component public static class FA { @Autowired FB b; }
    @Component public static class FB { @Autowired FA a; }

    @SpringBootConfiguration @EnableAutoConfiguration @Import({LA.class, LB.class})
    public static class LazyApp {}

    @Component public static class LA { final LB b; public LA(@Lazy LB b) { this.b = b; } }
    @Component public static class LB { public LB(LA a) {} public String hello() { return "ok"; } }

    @SpringBootConfiguration @EnableAutoConfiguration @Import({TA.class, TB.class})
    public static class TxApp {}

    @Component public static class TA { @Autowired TB b; @Transactional public void work() {} }
    @Component public static class TB { @Autowired TA a; }

    static final java.util.List<String> CREATED = new java.util.concurrent.CopyOnWriteArrayList<>();
    static final java.util.concurrent.atomic.AtomicInteger AA_DESTROYED = new java.util.concurrent.atomic.AtomicInteger();

    @SpringBootConfiguration @EnableAutoConfiguration @EnableAsync @Import({AA.class, AB.class})
    public static class AsyncApp {}

    @SpringBootConfiguration @EnableAutoConfiguration @EnableAsync @Import({AB.class, AA.class})
    public static class AsyncAppBFirst {}

    @Component public static class AA {
        @Autowired AB b;
        public AA() { CREATED.add("AA"); }
        @jakarta.annotation.PreDestroy void bye() { AA_DESTROYED.incrementAndGet(); }
        @Async public java.util.concurrent.CompletableFuture<String> work() {
            return java.util.concurrent.CompletableFuture.completedFuture(Thread.currentThread().getName());
        }
    }
    @Component public static class AB {
        @Autowired AA a;
        public AB() { CREATED.add("AB"); }
        boolean callWork() {
            String main = Thread.currentThread().getName();
            return !a.work().join().equals(main);
        }
    }
}
