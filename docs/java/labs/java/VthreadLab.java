// J5: blocking tasks on platform threads vs virtual threads; pinning by synchronized (Java 21).
import java.util.concurrent.*;
import java.util.concurrent.locks.*;

public class VthreadLab {
    static void work(String kind) throws InterruptedException {
        switch (kind) {
            case "plain" -> Thread.sleep(100);
            case "synchronized" -> { synchronized (new Object()) { Thread.sleep(100); } }   // a private monitor: no contention, only pinning
            case "lock" -> { ReentrantLock l = new ReentrantLock(); l.lock(); try { Thread.sleep(100); } finally { l.unlock(); } }
        }
    }
    static long run(ExecutorService ex, int tasks, String kind) throws Exception {
        long t0 = System.nanoTime();
        try (ex) { for (int i = 0; i < tasks; i++) ex.submit(() -> { work(kind); return null; }); }   // close() waits
        return (System.nanoTime() - t0) / 1_000_000;
    }
    public static void main(String[] a) throws Exception {
        int tasks = 10_000;
        System.out.println("vt|executor=fixed200|kind=plain|tasks=" + tasks + "|ms=" + run(Executors.newFixedThreadPool(200), tasks, "plain"));
        System.out.println("vt|executor=virtual|kind=plain|tasks=" + tasks + "|ms=" + run(Executors.newVirtualThreadPerTaskExecutor(), tasks, "plain"));
        int small = 200;   // pinning: carriers = jdk.virtualThreadScheduler.parallelism
        System.out.println("vt|executor=virtual|kind=synchronized|tasks=" + small + "|ms=" + run(Executors.newVirtualThreadPerTaskExecutor(), small, "synchronized"));
        System.out.println("vt|executor=virtual|kind=lock|tasks=" + small + "|ms=" + run(Executors.newVirtualThreadPerTaskExecutor(), small, "lock"));
        System.out.println("vt|parallelism=" + System.getProperty("jdk.virtualThreadScheduler.parallelism", "default"));
    }
}
