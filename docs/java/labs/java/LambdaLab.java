// J16: a non-capturing lambda is one shared object; a capturing lambda is a new object per evaluation,
// which escape analysis can remove only when it does not escape.
import java.lang.management.ManagementFactory;
import java.util.function.IntSupplier;
import java.util.function.Supplier;

public class LambdaLab {
    static final com.sun.management.ThreadMXBean MX = (com.sun.management.ThreadMXBean) ManagementFactory.getThreadMXBean();
    static long alloc() { return MX.getThreadAllocatedBytes(Thread.currentThread().threadId()); }
    static Supplier<String> nonCapturing() { return () -> "x"; }
    static IntSupplier capturing(int v) { return () -> v; }
    static volatile Object sink;

    public static void main(String[] args) {
        System.out.println("identity|noncapturing_same=" + (nonCapturing() == nonCapturing()) + "|capturing_same=" + (capturing(1) == capturing(1)));
        Class<?> c = nonCapturing().getClass();
        System.out.println("class|hidden=" + c.isHidden() + "|synthetic=" + c.isSynthetic() + "|name_has_lambda=" + c.getName().contains("$$Lambda"));
        int n = 1_000_000;
        for (int round = 0; round < 4; round++) {
            long t0 = alloc(); for (int k = 0; k < n; k++) sink = nonCapturing(); long nc = alloc() - t0;
            t0 = alloc(); for (int k = 0; k < n; k++) sink = capturing(k); long cap = alloc() - t0;
            t0 = alloc(); long sum = 0; for (int k = 0; k < n; k++) sum += capturing(k).getAsInt(); long local = alloc() - t0;
            System.out.println("alloc|round=" + round + "|calls=" + n + "|noncapturing_escaping_bytes=" + nc
                    + "|capturing_escaping_bytes=" + cap + "|capturing_local_bytes=" + local + "|sum=" + sum);
        }
    }
}
