// J25: what each kind of Error looks like and what the JVM does after it. One mode per JVM run (the runner
// picks heap/metaspace/thread limits per mode): heap, gc_overhead, metaspace, array, threads, survive, init,
// executor, scheduled, soe.
import java.lang.invoke.MethodHandles;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

public class ErrorLab {
    static String msg(Throwable t) { return t.getClass().getSimpleName() + ":" + String.valueOf(t.getMessage()).replace("|", "/").replace("=", ":"); }

    static class Bad {
        static final int VALUE = Integer.parseInt(System.getProperty("lab.missing", "not-a-number"));
    }

    static int depth;
    static void recurse() { depth++; recurse(); }

    public static void main(String[] args) throws Exception {
        String mode = args[0];
        switch (mode) {
            case "heap" -> {
                int kb = args.length > 1 ? Integer.parseInt(args[1]) : 1024;     // chunk size: 1 MB chunks are humongous for G1 with 1 MB regions
                List<byte[]> keep = new ArrayList<>();
                try { while (true) keep.add(new byte[kb * 1024]); }
                catch (OutOfMemoryError e) {
                    int n = keep.size(); keep = null;
                    System.out.println("oom|kind=heap|chunk_kb=" + kb + "|kb_before_error=" + (long) n * kb + "|max_heap_kb=" + Runtime.getRuntime().maxMemory() / 1024 + "|error=" + msg(e));
                }
            }
            case "gc_overhead" -> {
                Map<Integer, String> keep = new HashMap<>();
                int i = 0;
                try { while (true) { keep.put(i, "value-" + i); i++; } }
                catch (OutOfMemoryError e) { int n = keep.size(); keep = null; System.out.println("oom|kind=gc_overhead|entries=" + n + "|error=" + msg(e)); }
            }
            case "metaspace" -> {
                byte[] bytes;
                try (var in = ErrorLab.class.getResourceAsStream("MetaTiny.class")) { bytes = in.readAllBytes(); }
                List<Class<?>> keep = new ArrayList<>();
                try { while (true) keep.add(MethodHandles.lookup().defineHiddenClass(bytes, false).lookupClass()); }
                catch (OutOfMemoryError e) { int n = keep.size(); keep = null; System.out.println("oom|kind=metaspace|classes=" + n + "|error=" + msg(e)); }
            }
            case "array" -> {
                try { int[] a = new int[Integer.MAX_VALUE]; System.out.println("oom|kind=array|error=none|len=" + a.length); }
                catch (OutOfMemoryError e) { System.out.println("oom|kind=array|error=" + msg(e)); }
            }
            case "threads" -> {
                int n = 0;
                try {
                    while (true) {
                        Thread t = new Thread(() -> { try { Thread.sleep(60_000); } catch (InterruptedException ignored) { } });
                        t.setDaemon(true);
                        t.start();
                        n++;
                    }
                } catch (OutOfMemoryError e) { System.out.println("oom|kind=threads|started=" + n + "|error=" + msg(e)); }
            }
            case "survive" -> {
                // A worker thread fills the heap and dies with OOM; does the JVM (and main) keep going?
                AtomicInteger handled = new AtomicInteger();
                Thread.setDefaultUncaughtExceptionHandler((t, e) -> { handled.incrementAndGet(); System.out.println("uncaught|thread=" + t.getName() + "|error=" + msg(e)); });
                Thread worker = new Thread(() -> { List<byte[]> keep = new ArrayList<>(); while (true) keep.add(new byte[1 << 20]); }, "worker");
                worker.start();
                worker.join();
                byte[] after = new byte[8 << 20];           // the worker's garbage is collectable now
                System.out.println("survive|worker_alive=" + worker.isAlive() + "|uncaught_handler_calls=" + handled.get()
                        + "|main_allocated_8mb_after=" + (after.length == 8 << 20) + "|jvm_still_running=true");
            }
            case "init" -> {
                String first, second, secondCause;
                try { System.out.println(Bad.VALUE); first = "none"; } catch (Throwable t) { first = msg(t) + "/cause:" + (t.getCause() == null ? "none" : t.getCause().getClass().getSimpleName()); }
                try { System.out.println(Bad.VALUE); second = "none"; secondCause = "none"; }
                catch (Throwable t) { second = msg(t); secondCause = t.getCause() == null ? "none" : t.getCause().getClass().getSimpleName(); }
                System.out.println("init|first_access=" + first + "|second_access=" + second + "|second_cause=" + secondCause);
            }
            case "executor" -> {
                AtomicInteger uncaught = new AtomicInteger();
                Thread.setDefaultUncaughtExceptionHandler((t, e) -> uncaught.incrementAndGet());
                ExecutorService pool = Executors.newFixedThreadPool(2);
                Future<?> f = pool.submit(() -> { throw new AssertionError("from submit"); });
                Thread.sleep(300);
                int afterSubmit = uncaught.get();
                pool.execute(() -> { throw new AssertionError("from execute"); });
                Thread.sleep(300);
                int afterExecute = uncaught.get();
                CompletableFuture<Void> cf = CompletableFuture.runAsync(() -> { throw new AssertionError("from runAsync"); });
                Thread.sleep(300);
                int afterRunAsync = uncaught.get();
                String getResult;
                try { f.get(); getResult = "none"; } catch (Exception e) { getResult = e.getClass().getSimpleName() + "/cause:" + e.getCause().getClass().getSimpleName(); }
                pool.shutdown();
                pool.awaitTermination(5, TimeUnit.SECONDS);
                System.out.println("executor|uncaught_after_submit=" + afterSubmit + "|uncaught_after_execute=" + (afterExecute - afterSubmit)
                        + "|uncaught_after_runAsync=" + (afterRunAsync - afterExecute) + "|submit_future_done=" + f.isDone()
                        + "|runAsync_completed_exceptionally=" + cf.isCompletedExceptionally() + "|future_get=" + getResult);
            }
            case "scheduled" -> {
                // A periodic task that throws once: later runs are suppressed and nothing is logged (ScheduledExecutorService javadoc).
                AtomicInteger uncaught = new AtomicInteger(), runs = new AtomicInteger(), guardedRuns = new AtomicInteger();
                Thread.setDefaultUncaughtExceptionHandler((t, e) -> uncaught.incrementAndGet());
                ScheduledExecutorService ses = Executors.newScheduledThreadPool(2);
                ScheduledFuture<?> bare = ses.scheduleAtFixedRate(() -> {
                    if (runs.incrementAndGet() == 3) throw new AssertionError("third run");
                }, 0, 20, TimeUnit.MILLISECONDS);
                ScheduledFuture<?> guarded = ses.scheduleAtFixedRate(() -> {
                    try { if (guardedRuns.incrementAndGet() == 3) throw new AssertionError("third run"); }
                    catch (Throwable t) { /* log it here */ }
                }, 0, 20, TimeUnit.MILLISECONDS);
                Thread.sleep(500);
                int bareRuns = runs.get(), guardRuns = guardedRuns.get();
                ses.shutdownNow();
                System.out.println("scheduled|bare_runs_in_500ms=" + bareRuns + "|bare_done=" + bare.isDone() + "|guarded_runs_in_500ms=" + guardRuns
                        + "|guarded_done=" + guarded.isDone() + "|uncaught=" + uncaught.get());
            }
            case "soe" -> {
                try { recurse(); } catch (StackOverflowError e) { System.out.println("soe|depth=" + depth + "|caught=true"); }
                depth = 0;
                try { recurse(); } catch (StackOverflowError e) { System.out.println("soe|second_depth=" + depth + "|thread_usable_after=true"); }
            }
            default -> throw new IllegalArgumentException(mode);
        }
    }
}

// Loaded as hidden classes in the metaspace mode: one tiny class definition per call.
class MetaTiny {
    int a, b, c;
    int sum() { return a + b + c; }
}
