// J10: ArrayList growth, HashMap resize points, fail-fast iterators, ArrayList vs LinkedList access.
// Needs --add-opens java.base/java.util=ALL-UNNAMED.
import java.lang.reflect.*;
import java.util.*;

public class CollectionsLab {
    static int cap(ArrayList<?> l) throws Exception { Field f = ArrayList.class.getDeclaredField("elementData"); f.setAccessible(true); return ((Object[]) f.get(l)).length; }
    static int table(HashMap<?, ?> m) throws Exception { Field f = HashMap.class.getDeclaredField("table"); f.setAccessible(true); Object[] t = (Object[]) f.get(m); return t == null ? 0 : t.length; }
    public static void main(String[] a) throws Exception {
        ArrayList<Integer> l = new ArrayList<>(); StringBuilder caps = new StringBuilder(); int last = -1;
        caps.append(cap(l));
        for (int i = 0; i < 200; i++) { l.add(i); int c = cap(l); if (c != last) { caps.append(",").append(c); last = c; } }
        System.out.println("arraylist|capacities=" + caps);
        HashMap<Integer, Integer> m = new HashMap<>(); StringBuilder rs = new StringBuilder(); int lt = -1;
        for (int i = 1; i <= 200; i++) { m.put(i, i); int t = table(m); if (t != lt) { rs.append(rs.length() == 0 ? "" : ",").append("size" + i + "->table" + t); lt = t; } }
        System.out.println("hashmap|resizes=" + rs);
        HashMap<Integer, Integer> pre = new HashMap<>(200 * 4 / 3 + 1); int before = table(pre); for (int i = 0; i < 200; i++) pre.put(i, i);
        System.out.println("hashmap_presized|requested=" + (200 * 4 / 3 + 1) + "|table_after_200=" + table(pre) + "|table_before=" + before);
        List<Integer> list = new ArrayList<>(List.of(1, 2, 3, 4));
        try { for (Integer x : list) if (x == 2) list.remove(x); System.out.println("cme|thrown=false|list=" + list); }
        catch (ConcurrentModificationException e) { System.out.println("cme|thrown=true"); }
        List<Integer> list2 = new ArrayList<>(List.of(1, 2, 3, 4));
        for (Integer x : list2) if (x == 3) list2.remove(x);       // removing the second-to-last element: no exception, last element skipped
        System.out.println("cme_silent|list=" + list2.toString().replace(", ", ";"));
        for (int round = 0; round < 3; round++) {
            int N = 100_000; ArrayList<Integer> al = new ArrayList<>(); LinkedList<Integer> ll = new LinkedList<>();
            for (int i = 0; i < N; i++) { al.add(i); ll.add(i); }
            long t0 = System.nanoTime(); long s = 0; for (int i = 0; i < 2000; i++) s += al.get(N / 2);
            long t1 = System.nanoTime(); for (int i = 0; i < 2000; i++) s += ll.get(N / 2);
            long t2 = System.nanoTime(); for (int x : al) s += x;
            long t3 = System.nanoTime(); for (int x : ll) s += x;
            long t4 = System.nanoTime();
            System.out.println("list|round=" + round + "|n=" + N + "|arraylist_get_middle_x2000_us=" + (t1 - t0) / 1000 + "|linkedlist_get_middle_x2000_us=" + (t2 - t1) / 1000
                + "|arraylist_iterate_us=" + (t3 - t2) / 1000 + "|linkedlist_iterate_us=" + (t4 - t3) / 1000 + "|s=" + s);
        }
    }
}
