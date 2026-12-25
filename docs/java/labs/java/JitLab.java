// J4: tiered compilation of a hot method, and escape analysis removing allocations.
import java.lang.management.*;

public class JitLab {
    record Point(int x, int y) { int dist() { return x * x + y * y; } }
    static int hot(int i) { Point p = new Point(i, i + 1); return p.dist(); }   // p does not escape
    public static void main(String[] a) {
        com.sun.management.ThreadMXBean mx = (com.sun.management.ThreadMXBean) ManagementFactory.getThreadMXBean();
        long tid = Thread.currentThread().threadId();
        long sum = 0;
        for (int round = 0; round < 5; round++) {
            long before = mx.getThreadAllocatedBytes(tid), t0 = System.nanoTime();
            for (int i = 0; i < 10_000_000; i++) sum += hot(i);
            long t1 = System.nanoTime(), after = mx.getThreadAllocatedBytes(tid);
            System.out.println("ea|round=" + round + "|calls=10000000|allocated_bytes=" + (after - before) + "|ms=" + (t1 - t0) / 1_000_000);
        }
        System.out.println("sum=" + sum);
    }
}
