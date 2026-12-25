// J6: cost of creating exceptions with and without a stack trace; OmitStackTraceInFastThrow.
public class ExceptionLab {
    static final class Cheap extends RuntimeException { Cheap() { super("x", null, false, false); } }
    static int depth(int n, boolean cheap) { if (n == 0) { throw cheap ? new Cheap() : new RuntimeException("x"); } return depth(n - 1, cheap) + 1; }
    public static void main(String[] a) {
        for (int round = 0; round < 3; round++) {
            for (boolean cheap : new boolean[]{false, true}) {
                int N = 200_000; long t0 = System.nanoTime(); int caught = 0;
                for (int i = 0; i < N; i++) { try { depth(50, cheap); } catch (RuntimeException e) { caught++; } }
                long ns = (System.nanoTime() - t0) / N;
                System.out.println("exc|round=" + round + "|stack_trace=" + !cheap + "|depth=50|ns_per_throw=" + ns + "|caught=" + caught);
            }
        }
        int empty = 0, total = 0, firstEmptyAt = -1; String s = null;
        for (int i = 0; i < 200_000; i++) {
            try { s.length(); } catch (NullPointerException e) { total++; if (e.getStackTrace().length == 0) { if (firstEmptyAt < 0) firstEmptyAt = i; empty++; } }
        }
        System.out.println("npe|total=" + total + "|empty_stack=" + empty + "|first_empty_at=" + firstEmptyAt);
    }
}
