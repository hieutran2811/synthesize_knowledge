package lab.b12;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

import lab.Lab;
import org.springframework.boot.SpringBootConfiguration;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.cache.annotation.EnableCaching;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Import;
import org.springframework.stereotype.Service;

/**
 * B12: the cache abstraction with Boot's default provider. Which CacheManager Boot picks, whether it has a size or
 * time limit, self-invocation, a cached null, a mutable cached value, two methods sharing a cache name and key,
 * @CacheEvict on a method that throws, and @Cacheable without @EnableCaching.
 */
public class CacheLab {

    @Service
    public static class Catalog {
        private final AtomicInteger calls = new AtomicInteger();

        /** read through a method: a field read on the CGLIB proxy sees the proxy's own, uninitialized field */
        public int calls() { return calls.get(); }

        @Cacheable("prices")
        public Integer price(long id) { calls.incrementAndGet(); return (int) id * 10; }

        public Integer priceTwiceViaThis(long id) { price(id); return price(id); }

        @Cacheable("missing")
        public String find(long id) { calls.incrementAndGet(); return null; }

        @Cacheable(cacheNames = "missing2", unless = "#result == null")
        public String findUnlessNull(long id) { calls.incrementAndGet(); return null; }

        @Cacheable("tags")
        public List<String> tags(long id) { calls.incrementAndGet(); return new ArrayList<>(List.of("a")); }

        @Cacheable("users")
        public String userName(long id) { calls.incrementAndGet(); return "user-" + id; }

        @Cacheable("users")
        public Integer userAge(long id) { calls.incrementAndGet(); return 30; }

        @CacheEvict("prices")
        public void updateFails(long id) { throw new IllegalStateException("update failed"); }

        @CacheEvict(cacheNames = "prices", beforeInvocation = true)
        public void updateFailsEvictFirst(long id) { throw new IllegalStateException("update failed"); }
    }

    @SpringBootConfiguration
    @EnableAutoConfiguration
    @EnableCaching
    @Import(Catalog.class)
    static class App {}

    @SpringBootConfiguration
    @EnableAutoConfiguration
    @Import(Catalog.class)
    static class NoEnableCaching {}

    static int delta(Catalog c, Runnable r) {
        int before = c.calls();
        r.run();
        return c.calls() - before;
    }

    static String attempt(Runnable r) {
        try {
            r.run();
            return "ok";
        } catch (RuntimeException e) {
            return e.getClass().getSimpleName();
        }
    }

    public static void main(String[] args) {
        ConfigurableApplicationContext ctx = Lab.start("B12 app", Lab.app(App.class, "spring.main.web-application-type=none"));
        if (ctx != null) {
            try {
                Catalog c = ctx.getBean(Catalog.class);
                CacheManager cm = ctx.getBean(CacheManager.class);
                System.out.println("B12 manager class=" + cm.getClass().getSimpleName() + " proxy=" + Lab.kindOf(c));
                for (long i = 0; i < 100_000; i++) c.price(i);
                Cache prices = cm.getCache("prices");
                Object store = prices.getNativeCache();
                System.out.println("B12 bound cache=" + prices.getClass().getSimpleName() + " native=" + store.getClass().getSimpleName()
                        + " entries_after_100000_keys=" + ((java.util.Map<?, ?>) store).size());
                System.out.println("B12 self via_proxy_twice=" + delta(c, () -> { c.price(-1); c.price(-1); })
                        + " via_this_twice=" + delta(c, () -> c.priceTwiceViaThis(-2)) + " (method bodies executed)");
                System.out.println("B12 null cached_null_twice=" + delta(c, () -> { c.find(1); c.find(1); })
                        + " unless_null_twice=" + delta(c, () -> { c.findUnlessNull(1); c.findUnlessNull(1); }));
                List<String> first = c.tags(1);
                first.add("added-by-caller");
                System.out.println("B12 mutable second_call=" + String.join("|", c.tags(1)) + " same_instance=" + (c.tags(1) == first));
                String name = c.userName(7);
                String age = attempt(() -> { Integer a = c.userAge(7); a.intValue(); });
                System.out.println("B12 shared_name first=" + name + " second_method=" + age);
                c.price(5);
                String thrown = attempt(() -> c.updateFails(5));
                int afterFail = delta(c, () -> c.price(5));
                attempt(() -> c.updateFailsEvictFirst(5));
                int afterEvictFirst = delta(c, () -> c.price(5));
                System.out.println("B12 evict thrown=" + thrown + " recomputed_after_failed_evict=" + afterFail
                        + " recomputed_after_before_invocation_evict=" + afterEvictFirst);
            } finally {
                ctx.close();
            }
        }
        ConfigurableApplicationContext no = Lab.start("B12 no_enable", Lab.app(NoEnableCaching.class, "spring.main.web-application-type=none"));
        if (no != null) {
            try {
                Catalog c = no.getBean(Catalog.class);
                System.out.println("B12 no_enable proxy=" + Lab.kindOf(c) + " cache_manager_beans=" + no.getBeanNamesForType(CacheManager.class).length
                        + " calls_twice=" + delta(c, () -> { c.price(1); c.price(1); }));
            } finally {
                no.close();
            }
        }
    }
}
