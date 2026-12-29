// J14: where CompletableFuture.runAsync (no executor) and parallelStream run, by CPU count. Java 8 syntax so it also builds on JDK 11.
import java.util.*;
import java.util.concurrent.*;
import java.util.stream.*;

public class AsyncLab {
    static void sleep200() { try { Thread.sleep(200); } catch (InterruptedException e) { Thread.currentThread().interrupt(); } }
    public static void main(String[] a) throws Exception {
        Set<String> names = ConcurrentHashMap.newKeySet();
        long t0 = System.nanoTime();
        List<CompletableFuture<Void>> fs = new ArrayList<>();
        for (int i = 0; i < 20; i++) fs.add(CompletableFuture.runAsync(() -> { names.add(Thread.currentThread().getName()); sleep200(); }));
        CompletableFuture.allOf(fs.toArray(new CompletableFuture[0])).join();
        long cfMs = (System.nanoTime() - t0) / 1_000_000;
        boolean commonWorkers = names.stream().allMatch(n -> n.startsWith("ForkJoinPool.commonPool-worker"));
        System.out.println("async|cpus=" + Runtime.getRuntime().availableProcessors() + "|common_parallelism=" + ForkJoinPool.getCommonPoolParallelism()
            + "|tasks=20|distinct_threads=" + names.size() + "|all_common_pool_workers=" + commonWorkers + "|ms=" + cfMs);
        Set<String> ps = ConcurrentHashMap.newKeySet();
        long t1 = System.nanoTime();
        IntStream.range(0, 20).parallel().forEach(i -> { ps.add(Thread.currentThread().getName()); sleep200(); });
        long psMs = (System.nanoTime() - t1) / 1_000_000;
        System.out.println("pstream|cpus=" + Runtime.getRuntime().availableProcessors() + "|tasks=20|distinct_threads=" + ps.size()
            + "|includes_main=" + ps.contains("main") + "|ms=" + psMs);
    }
}
