// J9: counters under contention; computeIfAbsent vs check-then-put; deadlock detection.
import java.lang.management.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

public class ContentionLab {
    static long syncCount; static synchronized void syncInc() { syncCount++; }
    static long time(int threads, Runnable body) throws Exception {
        Thread[] ts = new Thread[threads]; long t0 = System.nanoTime();
        for (int i = 0; i < threads; i++) { ts[i] = new Thread(body); ts[i].start(); }
        for (Thread t : ts) t.join();
        return (System.nanoTime() - t0) / 1_000_000;
    }
    public static void main(String[] a) throws Exception {
        int T = 8, N = 5_000_000;
        for (int round = 0; round < 3; round++) {
            AtomicLong al = new AtomicLong(); LongAdder ad = new LongAdder(); syncCount = 0;
            long tA = time(T, () -> { for (int i = 0; i < N; i++) al.incrementAndGet(); });
            long tL = time(T, () -> { for (int i = 0; i < N; i++) ad.increment(); });
            long tS = time(T, () -> { for (int i = 0; i < N; i++) syncInc(); });
            System.out.println("counter|round=" + round + "|threads=" + T + "|per_thread=" + N + "|atomiclong_ms=" + tA + "|longadder_ms=" + tL + "|synchronized_ms=" + tS
                + "|values_ok=" + (al.get() == (long) T * N && ad.sum() == (long) T * N && syncCount == (long) T * N));
        }
        // computeIfAbsent creates each value once; get-then-put on the same ConcurrentHashMap can create it several times
        for (int round = 0; round < 3; round++) {
            ConcurrentHashMap<Integer, Object> m1 = new ConcurrentHashMap<>(), m2 = new ConcurrentHashMap<>();
            AtomicInteger made1 = new AtomicInteger(), made2 = new AtomicInteger();
            CountDownLatch go = new CountDownLatch(1);
            Runnable r = () -> { try { go.await(); } catch (InterruptedException e) { }
                for (int k = 0; k < 2000; k++) {
                    m1.computeIfAbsent(k, x -> { made1.incrementAndGet(); return new Object(); });
                    if (m2.get(k) == null) { made2.incrementAndGet(); m2.put(k, new Object()); }
                } };
            Thread[] ts = new Thread[T]; for (int i = 0; i < T; i++) { ts[i] = new Thread(r); ts[i].start(); }
            go.countDown(); for (Thread t : ts) t.join();
            System.out.println("chm|round=" + round + "|keys=2000|threads=" + T + "|computeIfAbsent_creations=" + made1.get() + "|get_then_put_creations=" + made2.get());
        }
        Object A = new Object(), B = new Object();
        Thread t1 = new Thread(() -> { synchronized (A) { sleep(100); synchronized (B) { } } }, "worker-1");
        Thread t2 = new Thread(() -> { synchronized (B) { sleep(100); synchronized (A) { } } }, "worker-2");
        t1.setDaemon(true); t2.setDaemon(true); t1.start(); t2.start(); sleep(500);
        long[] ids = ManagementFactory.getThreadMXBean().findDeadlockedThreads();
        System.out.println("deadlock|detected_threads=" + (ids == null ? 0 : ids.length) + "|t1_state=" + t1.getState() + "|t2_state=" + t2.getState());
    }
    static void sleep(long ms) { try { Thread.sleep(ms); } catch (InterruptedException e) { } }
}
