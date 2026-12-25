// J8: ThreadPoolExecutor grows past core size only when the queue rejects; common pool size.
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

public class PoolLab {
    static String run(String name, BlockingQueue<Runnable> q, int tasks) throws Exception {
        ThreadPoolExecutor ex = new ThreadPoolExecutor(2, 10, 30, TimeUnit.SECONDS, q);
        AtomicInteger rejected = new AtomicInteger();
        long t0 = System.nanoTime();
        for (int i = 0; i < tasks; i++) {
            try { ex.execute(() -> { try { Thread.sleep(200); } catch (InterruptedException e) { } }); }
            catch (RejectedExecutionException e) { rejected.incrementAndGet(); }
        }
        int poolAfterSubmit = ex.getPoolSize(), queued = ex.getQueue().size();
        ex.shutdown(); ex.awaitTermination(1, TimeUnit.MINUTES);
        return "pool|queue=" + name + "|tasks=" + tasks + "|core=2|max=10|threads_after_submit=" + poolAfterSubmit + "|largest=" + ex.getLargestPoolSize()
            + "|queued_after_submit=" + queued + "|rejected=" + rejected.get() + "|ms=" + (System.nanoTime() - t0) / 1_000_000;
    }
    public static void main(String[] a) throws Exception {
        System.out.println(run("LinkedBlockingQueue_unbounded", new LinkedBlockingQueue<>(), 50));
        System.out.println(run("ArrayBlockingQueue_10", new ArrayBlockingQueue<>(10), 50));
        System.out.println(run("SynchronousQueue", new SynchronousQueue<>(), 50));
        String t = CompletableFuture.supplyAsync(() -> Thread.currentThread().getName()).get();
        System.out.println("common|available_processors=" + Runtime.getRuntime().availableProcessors() + "|common_pool_parallelism=" + ForkJoinPool.commonPool().getParallelism()
            + "|supplyAsync_thread=" + t.replace('|', '/'));
    }
}
