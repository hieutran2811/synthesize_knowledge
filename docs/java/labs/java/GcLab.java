// J3: same allocation workload under different collectors; pauses come from -Xlog:gc.
import java.util.*;

public class GcLab {
    public static void main(String[] a) {
        int seconds = Integer.parseInt(a.length > 0 ? a[0] : "10");
        int live = Integer.parseInt(a.length > 1 ? a[1] : "200000");   // live set: entries of 1 KB (200k ≈ 200 MB)
        Object[] window = new Object[live];
        Random r = new Random(1);
        long ops = 0, end = System.nanoTime() + seconds * 1_000_000_000L;
        while (System.nanoTime() < end) {
            for (int i = 0; i < 1000; i++) {
                byte[] b = new byte[1024];
                b[0] = (byte) i;
                window[r.nextInt(live)] = b;                 // replaces an old entry: it becomes garbage
                if ((i & 7) == 0) { byte[] tmp = new byte[256]; tmp[1] = 1; }   // short-lived garbage
            }
            ops += 1000;
        }
        System.out.println("gc|ops=" + ops + "|seconds=" + seconds + "|ops_per_s=" + ops / seconds);
    }
}
