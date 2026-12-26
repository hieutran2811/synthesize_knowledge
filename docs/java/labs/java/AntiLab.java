// J50: anti-patterns whose damage can be counted on JDK 21: locking on the wrong object, and an exception
// swallowed into null that resurfaces far away without its cause.
import java.util.ArrayList;
import java.util.List;

public class AntiLab {
    static int counter;
    static Integer boxed = 0;
    static final Object LOCK = new Object();

    interface Step { void run(); }

    static int race(Step step) throws InterruptedException {
        counter = 0; boxed = 0;
        List<Thread> ts = new ArrayList<>();
        for (int t = 0; t < 4; t++) ts.add(new Thread(() -> { for (int i = 0; i < 1_000_000; i++) step.run(); }));
        for (Thread t : ts) t.start();
        for (Thread t : ts) t.join();
        return counter;
    }

    static class Worker implements Runnable {
        public synchronized void run() { counter++; }   // locks `this`: every Worker has its own lock
    }

    static String loadCustomerName(String id) {
        try {
            throw new java.io.UncheckedIOException(new java.io.IOException("connection reset by db"));
        } catch (Exception e) {
            return null;                                  // swallowed: the cause is gone
        }
    }

    public static void main(String[] args) throws Exception {
        int expected = 4_000_000;
        for (int round = 1; round <= 3; round++) {
        int newObject = race(() -> { synchronized (new Object()) { counter++; } });
        int boxedLock;
        {
            counter = 0; boxed = 0;
            List<Thread> ts = new ArrayList<>();
            for (int t = 0; t < 4; t++) ts.add(new Thread(() -> { for (int i = 0; i < 1_000_000; i++) synchronized (boxed) { boxed++; } }));
            for (Thread t : ts) t.start();
            for (Thread t : ts) t.join();
            boxedLock = boxed;
        }
        Worker[] workers = {new Worker(), new Worker(), new Worker(), new Worker()};
        counter = 0;
        List<Thread> ts = new ArrayList<>();
        for (Worker w : workers) ts.add(new Thread(() -> { for (int i = 0; i < 1_000_000; i++) w.run(); }));
        for (Thread t : ts) t.start();
        for (Thread t : ts) t.join();
        int perInstance = counter;
        int shared = race(() -> { synchronized (LOCK) { counter++; } });
        System.out.println("wrong_lock round=" + round + " expected=" + expected + " new_object_each_time=" + newObject + " boxed_integer_field=" + boxedLock
                + " synchronized_method_per_instance=" + perInstance + " one_shared_lock=" + shared);
        }

        String outcome;
        try {
            String name = loadCustomerName("c-1");
            outcome = "length=" + name.length();
        } catch (NullPointerException e) {
            outcome = "NullPointerException cause=" + e.getCause() + " message=" + String.valueOf(e.getMessage()).replace(' ', '_');
        }
        System.out.println("swallowed " + outcome);
    }
}
