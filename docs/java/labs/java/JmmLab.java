// J2: visibility without volatile, and lost updates without atomicity.
import java.util.concurrent.atomic.*;

public class JmmLab {
    static boolean plain;            // no volatile
    static volatile boolean vol;
    static int counter; static int syncCounter; static final AtomicInteger atomic = new AtomicInteger();
    static synchronized void syncInc() { syncCounter++; }

    static String spin(boolean useVolatile) throws Exception {
        plain = false; vol = false;
        Thread t = new Thread(() -> { long n = 0; if (useVolatile) { while (!vol) n++; } else { while (!plain) n++; } });
        t.setDaemon(true); t.start();
        Thread.sleep(500);                        // let the loop get hot and JIT-compiled
        if (useVolatile) vol = true; else plain = true;
        t.join(3000);
        return t.isAlive() ? "still_running_after_3s" : "stopped";
    }
    public static void main(String[] a) throws Exception {
        String mode = a.length > 0 ? a[0] : "all";
        if (mode.equals("all") || mode.equals("spin")) {
            System.out.println("spin|volatile=false|result=" + spin(false));
            System.out.println("spin|volatile=true|result=" + spin(true));
        }
        if (mode.equals("all") || mode.equals("count")) {
            for (int round = 0; round < 3; round++) {
                counter = 0; syncCounter = 0; atomic.set(0);
                int T = 4, N = 1_000_000;
                Thread[] ts = new Thread[T];
                for (int i = 0; i < T; i++) { ts[i] = new Thread(() -> { for (int k = 0; k < N; k++) { counter++; syncInc(); atomic.incrementAndGet(); } }); ts[i].start(); }
                for (Thread t : ts) t.join();
                System.out.println("count|round=" + round + "|expected=" + (T * N) + "|plain=" + counter + "|synchronized=" + syncCounter + "|atomic=" + atomic.get());
            }
        }
    }
}
