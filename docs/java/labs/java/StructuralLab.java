// J47: structural patterns on JDK 21 and 11: a JDK dynamic proxy and self-invocation, proxies of classes,
// flyweight caching measured in allocated bytes, and the order of composed decorators.
// Kept compilable on JDK 11 (no records, no pattern matching).
import java.lang.management.ManagementFactory;
import java.lang.reflect.Proxy;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Function;

public class StructuralLab {
    interface OrderService { void place(); void audit(); }

    static class OrderServiceImpl implements OrderService {
        public void place() { audit(); }      // calls through `this`, not through the proxy
        public void audit() { }
    }

    static long allocated() {
        return ((com.sun.management.ThreadMXBean) ManagementFactory.getThreadMXBean()).getThreadAllocatedBytes(Thread.currentThread().getId());
    }

    public static void main(String[] args) {
        System.out.println("java_version=" + System.getProperty("java.version"));

        List<String> seen = new ArrayList<>();
        OrderService target = new OrderServiceImpl();
        OrderService proxy = (OrderService) Proxy.newProxyInstance(StructuralLab.class.getClassLoader(), new Class<?>[]{OrderService.class},
                (p, m, a) -> { seen.add(m.getName()); return m.invoke(target, a); });
        proxy.place();
        String afterPlace = String.join(",", seen);
        proxy.audit();
        System.out.println("proxy intercepted_after_place=" + afterPlace + " intercepted_after_audit=" + String.join(",", seen)
                + " class=" + proxy.getClass().getName() + " is_impl=" + (proxy instanceof OrderServiceImpl));

        String classProxy;
        try {
            Proxy.newProxyInstance(StructuralLab.class.getClassLoader(), new Class<?>[]{OrderServiceImpl.class}, (p, m, a) -> null);
            classProxy = "created";
        } catch (IllegalArgumentException e) { classProxy = "IllegalArgumentException:" + e.getMessage().replace(' ', '_'); }
        System.out.println("proxy_of_class " + classProxy);

        // Flyweight: Integer.valueOf caches -128..127. Store into an array so escape analysis cannot remove the boxes.
        Integer[] slots = new Integer[1_000_000];
        for (int round = 0; round < 3; round++) {
            long t0 = allocated();
            for (int i = 0; i < slots.length; i++) slots[i] = Integer.valueOf(i % 100);
            long cached = allocated() - t0;
            t0 = allocated();
            for (int i = 0; i < slots.length; i++) slots[i] = Integer.valueOf(1000 + i % 100);
            long fresh = allocated() - t0;
            if (round == 2) System.out.println("flyweight boxes=1000000 cached_range_bytes=" + cached + " outside_cache_bytes=" + fresh
                    + " distinct_values=100");
        }

        Long[] longs = new Long[1_000_000];
        for (int round = 0; round < 3; round++) {
            long t0 = allocated();
            for (int i = 0; i < longs.length; i++) longs[i] = Long.valueOf(i % 100);
            long cached = allocated() - t0;
            t0 = allocated();
            for (int i = 0; i < longs.length; i++) longs[i] = Long.valueOf(1000 + i % 100);
            long fresh = allocated() - t0;
            if (round == 2) System.out.println("flyweight_long boxes=1000000 cached_range_bytes=" + cached + " outside_cache_bytes=" + fresh);
        }

        Function<String, String> trim = String::trim, upper = String::toUpperCase, tag = s -> "[" + s + "]";
        System.out.println("decorator_order trim_then_upper_then_tag='" + trim.andThen(upper).andThen(tag).apply("  vat ")
                + "' tag_then_trim='" + tag.andThen(trim).apply("  vat ") + "' compose_runs_argument_first='" + tag.compose(trim).apply("  vat ") + "'");
    }
}
