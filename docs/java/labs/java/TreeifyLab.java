// J1: when does a HashMap bin become a red-black tree? Needs --add-opens java.base/java.util=ALL-UNNAMED.
import java.lang.reflect.*;
import java.util.*;

public class TreeifyLab {
    record Same(int id) implements Comparable<Same> {              // every key collides
        @Override public int hashCode() { return 42; }
        public int compareTo(Same o) { return Integer.compare(id, o.id); }
    }
    static final class SameNoCmp {                                  // collides, not Comparable
        final int id; SameNoCmp(int id) { this.id = id; }
        @Override public int hashCode() { return 42; }
        @Override public boolean equals(Object o) { return o instanceof SameNoCmp s && s.id == id; }
    }
    static Object[] table(HashMap<?, ?> m) throws Exception {
        Field f = HashMap.class.getDeclaredField("table"); f.setAccessible(true); return (Object[]) f.get(m);
    }
    static String binKind(HashMap<?, ?> m) throws Exception {
        for (Object n : table(m)) if (n != null) return n.getClass().getSimpleName();
        return "empty";
    }
    public static void main(String[] a) throws Exception {
        HashMap<Same, Integer> m = new HashMap<>();
        for (int i = 1; i <= 12; i++) {
            m.put(new Same(i), i);
            System.out.println("grow|size=" + i + "|table=" + table(m).length + "|bin=" + binKind(m));
        }
        HashMap<Same, Integer> big = new HashMap<>(64);              // table already 64: treeify at the 9th colliding key
        for (int i = 1; i <= 9; i++) { big.put(new Same(i), i); System.out.println("presized|size=" + i + "|table=" + table(big).length + "|bin=" + binKind(big)); }
        // lookup cost: 20,000 colliding keys, Comparable (tree, O(log n)) vs not Comparable (tree but must search both sides)
        for (int round = 0; round < 3; round++) {
            HashMap<Same, Integer> c = new HashMap<>(); HashMap<SameNoCmp, Integer> n = new HashMap<>();
            int N = 20_000; for (int i = 0; i < N; i++) { c.put(new Same(i), i); n.put(new SameNoCmp(i), i); }
            long t0 = System.nanoTime(); long s = 0; for (int i = 0; i < N; i++) s += c.get(new Same(i));
            long t1 = System.nanoTime(); for (int i = 0; i < N; i++) s += n.get(new SameNoCmp(i));
            long t2 = System.nanoTime();
            System.out.println("lookup|round=" + round + "|n=" + N + "|comparable_us=" + (t1 - t0) / 1000 + "|not_comparable_us=" + (t2 - t1) / 1000 + "|sum=" + s);
        }
    }
}
