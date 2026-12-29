// J17: streams are lazy; sorted() is a barrier; boxing costs allocation; collectors have strict contracts;
// side effects in parallel streams lose data.
import java.lang.management.ManagementFactory;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import java.util.stream.Stream;

public class StreamLab {
    static final com.sun.management.ThreadMXBean MX = (com.sun.management.ThreadMXBean) ManagementFactory.getThreadMXBean();
    static long alloc() { return MX.getThreadAllocatedBytes(Thread.currentThread().threadId()); }

    public static void main(String[] args) {
        int n = 1_000_000;
        AtomicInteger calls = new AtomicInteger();
        var first = IntStream.range(0, n).boxed().map(x -> { calls.incrementAndGet(); return x * 2; }).filter(x -> x > 10).findFirst();
        System.out.println("lazy|elements=" + n + "|map_calls=" + calls.get() + "|result=" + first.orElse(-1));
        calls.set(0);
        var firstSorted = IntStream.range(0, n).boxed().map(x -> { calls.incrementAndGet(); return x * 2; }).sorted().filter(x -> x > 10).findFirst();
        System.out.println("lazy_sorted|elements=" + n + "|map_calls=" + calls.get() + "|result=" + firstSorted.orElse(-1));

        int m = 10_000_000;
        for (int round = 0; round < 4; round++) {
            long t0 = System.nanoTime(), a0 = alloc();
            long boxed = Stream.iterate(0L, x -> x + 1).limit(m).reduce(0L, Long::sum);
            long tb = System.nanoTime() - t0, ab = alloc() - a0;
            t0 = System.nanoTime(); a0 = alloc();
            long prim = IntStream.range(0, m).asLongStream().sum();
            long tp = System.nanoTime() - t0, ap = alloc() - a0;
            t0 = System.nanoTime(); a0 = alloc();
            long loop = 0; for (int k = 0; k < m; k++) loop += k;
            long tl = System.nanoTime() - t0, al = alloc() - a0;
            System.out.println("boxing|round=" + round + "|n=" + m + "|boxed_ms=" + tb / 1_000_000 + "|boxed_bytes=" + ab
                    + "|primitive_ms=" + tp / 1_000_000 + "|primitive_bytes=" + ap + "|loop_ms=" + tl / 1_000_000 + "|loop_bytes=" + al
                    + "|same=" + (prim == loop && boxed == loop));
        }

        try { Stream.of("a", "b", "a").collect(Collectors.toMap(s -> s, s -> 1)); System.out.println("tomap|duplicate_ok=true"); }
        catch (IllegalStateException e) { System.out.println("tomap|illegal_state=true|msg=" + e.getMessage()); }
        List<String> fixed = Stream.of("a").toList();
        try { fixed.add("b"); System.out.println("tolist|stream_toList_mutable=true"); }
        catch (UnsupportedOperationException e) { System.out.println("tolist|stream_toList_mutable=false|collectors_toList_class=" + Stream.of("a").collect(Collectors.toList()).getClass().getSimpleName()); }

        for (int round = 0; round < 5; round++) {
            List<Integer> shared = new ArrayList<>();
            String outcome;
            try { IntStream.range(0, 100_000).parallel().forEach(shared::add); outcome = "size_" + shared.size(); }
            catch (RuntimeException e) { outcome = e.getClass().getSimpleName(); }
            int safe = IntStream.range(0, 100_000).parallel().boxed().toList().size();
            System.out.println("parallel_side_effect|round=" + round + "|expected=100000|foreach_add=" + outcome + "|collect=" + safe);
        }

        for (int size : new int[]{1_000, 10_000_000}) {
            for (int round = 0; round < 3; round++) {
                long t0 = System.nanoTime(); double s1 = IntStream.range(0, size).mapToDouble(Math::sqrt).sum(); long seq = System.nanoTime() - t0;
                t0 = System.nanoTime(); double s2 = IntStream.range(0, size).parallel().mapToDouble(Math::sqrt).sum(); long par = System.nanoTime() - t0;
                System.out.println("parallel_speed|size=" + size + "|round=" + round + "|seq_us=" + seq / 1000 + "|par_us=" + par / 1000
                        + "|cpus=" + Runtime.getRuntime().availableProcessors() + "|close=" + (Math.abs(s1 - s2) < 1e-6 * s1));
            }
        }
    }
}
