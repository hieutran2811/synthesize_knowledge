// J21: what breaks when the equals/hashCode/compareTo contracts are broken.
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.TreeSet;

public class ObjectLab {
    // equals overridden, hashCode not.
    static final class NoHash {
        final String code;
        NoHash(String code) { this.code = code; }
        @Override public boolean equals(Object o) { return o instanceof NoHash n && n.code.equals(code); }
    }

    // Correct equals/hashCode but a mutable field used in both.
    static final class MutableKey {
        String code;
        MutableKey(String code) { this.code = code; }
        @Override public boolean equals(Object o) { return o instanceof MutableKey k && k.code.equals(code); }
        @Override public int hashCode() { return code.hashCode(); }
    }

    // Symmetry trap: subclass adds a field and compares it, parent uses instanceof.
    static class Point {
        final int x, y;
        Point(int x, int y) { this.x = x; this.y = y; }
        @Override public boolean equals(Object o) { return o instanceof Point p && p.x == x && p.y == y; }
        @Override public int hashCode() { return Objects.hash(x, y); }
    }
    static class ColorPoint extends Point {
        final String color;
        ColorPoint(int x, int y, String color) { super(x, y); this.color = color; }
        @Override public boolean equals(Object o) { return o instanceof ColorPoint c && super.equals(c) && c.color.equals(color); }
    }

    // Entity whose id is assigned on save; hashCode uses the id.
    static final class Entity {
        Long id;
        @Override public boolean equals(Object o) { return o instanceof Entity e && Objects.equals(e.id, id); }
        @Override public int hashCode() { return Objects.hashCode(id); }
    }

    static final class Shallow implements Cloneable {
        List<String> tags = new ArrayList<>(List.of("a"));
        @Override public Shallow clone() {
            try { return (Shallow) super.clone(); } catch (CloneNotSupportedException e) { throw new AssertionError(e); }
        }
    }

    public static void main(String[] args) {
        Set<NoHash> s1 = new HashSet<>();
        s1.add(new NoHash("A")); s1.add(new NoHash("A"));
        System.out.println("no_hashcode|equal=" + new NoHash("A").equals(new NoHash("A")) + "|hashset_size=" + s1.size()
                + "|contains_new_equal=" + s1.contains(new NoHash("A")));

        Set<MutableKey> s2 = new HashSet<>();
        MutableKey k = new MutableKey("A");
        s2.add(k);
        k.code = "B";
        boolean contains = s2.contains(k), removed = s2.remove(k);
        boolean iterFound = false; for (MutableKey x : s2) if (x == k) iterFound = true;
        System.out.println("mutable_key|contains_after_change=" + contains + "|remove_after_change=" + removed + "|size=" + s2.size()
                + "|still_seen_by_iterator=" + iterFound);

        Point p = new Point(1, 2);
        ColorPoint cp = new ColorPoint(1, 2, "red");
        List<Point> pts = List.of(cp);
        List<Point> pts2 = List.of(p);
        System.out.println("symmetry|p_equals_cp=" + p.equals(cp) + "|cp_equals_p=" + cp.equals(p)
                + "|list_of_cp_contains_p=" + pts.contains(p) + "|list_of_p_contains_cp=" + pts2.contains(cp));

        Integer[] nums = {Integer.MIN_VALUE, 1, -1, Integer.MAX_VALUE, 0};
        Integer[] bySub = nums.clone();
        Arrays.sort(bySub, (a, b) -> a - b);
        Integer[] byCompare = nums.clone();
        Arrays.sort(byCompare, Comparator.naturalOrder());
        System.out.println("comparator_overflow|subtract_sorted=" + Arrays.toString(bySub).replace(" ", "")
                + "|compare_sorted=" + Arrays.toString(byCompare).replace(" ", "")
                + "|subtract_says_MIN_gt_1=" + ((Integer.MIN_VALUE - 1) > 0));

        BigDecimal one = new BigDecimal("1.0"), oneOO = new BigDecimal("1.00");
        Set<BigDecimal> hs = new HashSet<>(List.of(one, oneOO));
        Set<BigDecimal> ts = new TreeSet<>(List.of(one, oneOO));
        System.out.println("bigdecimal|equals=" + one.equals(oneOO) + "|compareTo=" + one.compareTo(oneOO)
                + "|hashset_size=" + hs.size() + "|treeset_size=" + ts.size()
                + "|equal_after_stripTrailingZeros=" + one.stripTrailingZeros().equals(oneOO.stripTrailingZeros()));

        Set<Entity> es = new HashSet<>();
        Entity e = new Entity();
        es.add(e);          // before save: id == null
        e.id = 42L;         // the database assigns the id
        System.out.println("entity_id_hash|contains_after_id_assigned=" + es.contains(e) + "|size=" + es.size());

        Shallow a = new Shallow();
        Shallow b = a.clone();
        b.tags.add("b");
        System.out.println("clone|same_list_object=" + (a.tags == b.tags) + "|original_sees_change=" + a.tags.contains("b"));

        Object o1 = new Object(), o2 = new Object();
        System.out.println("identity_hash|default_equals_is_identity=" + !o1.equals(o2)
                + "|integer_cache_127=" + (Integer.valueOf(127) == Integer.valueOf(127))
                + "|integer_cache_128=" + (Integer.valueOf(128) == Integer.valueOf(128)));
    }
}
