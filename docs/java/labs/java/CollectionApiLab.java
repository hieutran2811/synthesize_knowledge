// J22: collection API contracts that surprise people: fixed-size and immutable lists, views, null handling,
// comparator-defined uniqueness, remove(int) vs remove(Object), Map.of iteration order, sequenced collections.
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.concurrent.ConcurrentHashMap;

public class CollectionApiLab {
    static String attempt(Runnable r) {
        try { r.run(); return "ok"; } catch (RuntimeException e) { return e.getClass().getSimpleName(); }
    }

    public static void main(String[] args) {
        if (args.length > 0 && args[0].equals("order")) {     // run in two separate JVMs and compare
            Map<String, Integer> m = Map.of("a", 1, "b", 2, "c", 3, "d", 4, "e", 5, "f", 6, "g", 7, "h", 8);
            System.out.println("mapof_order|keys=" + String.join("", m.keySet()));
            return;
        }

        String[] arr = {"x", "y", "z"};
        List<String> asList = Arrays.asList(arr);
        String setRes = attempt(() -> asList.set(0, "X"));
        System.out.println("arrays_aslist|set=" + setRes + "|array_changed=" + arr[0].equals("X")
                + "|add=" + attempt(() -> asList.add("w")) + "|remove=" + attempt(() -> asList.remove(0)));

        List<String> of = List.of("a", "b");
        System.out.println("list_of|add=" + attempt(() -> of.add("c")) + "|set=" + attempt(() -> of.set(0, "z"))
                + "|null_element=" + attempt(() -> List.of("a", null)) + "|contains_null=" + attempt(() -> of.contains(null))
                + "|arraylist_contains_null=" + attempt(() -> new ArrayList<>(of).contains(null)));

        List<String> backing = new ArrayList<>(List.of("a", "b"));
        List<String> view = Collections.unmodifiableList(backing);
        List<String> copy = List.copyOf(backing);
        backing.add("c");
        System.out.println("views|unmodifiable_view_size=" + view.size() + "|copyOf_size=" + copy.size()
                + "|view_add=" + attempt(() -> view.add("d")));

        List<Integer> parent = new ArrayList<>(List.of(1, 2, 3, 4, 5));
        List<Integer> sub = parent.subList(1, 3);
        sub.set(0, 20);
        boolean writeThrough = parent.get(1) == 20;
        sub.clear();                                   // structural change through the view: allowed
        int afterClear = parent.size();
        parent.add(6);                                 // structural change to the parent
        System.out.println("sublist|write_through=" + writeThrough + "|parent_size_after_sub_clear=" + afterClear
                + "|use_sub_after_parent_change=" + attempt(() -> sub.size()));

        Set<String> byLength = new TreeSet<>(Comparator.comparingInt(String::length));
        byLength.addAll(List.of("ab", "cd", "efg"));
        System.out.println("treeset_comparator|size=" + byLength.size() + "|contents=" + String.join(",", byLength)
                + "|contains_zz=" + byLength.contains("zz"));

        List<Integer> nums = new ArrayList<>(List.of(10, 20, 30));
        nums.remove(1);                                // index 1
        List<Integer> nums2 = new ArrayList<>(List.of(10, 20, 30));
        nums2.remove(Integer.valueOf(1));              // the value 1: not present
        System.out.println("remove_overload|remove_int_1=" + nums + "|remove_Integer_1=" + nums2);

        System.out.println("nulls|hashmap_null_key=" + attempt(() -> new HashMap<String, Integer>().put(null, 1))
                + "|treemap_null_key=" + attempt(() -> new TreeMap<String, Integer>().put(null, 1))
                + "|chm_null_value=" + attempt(() -> new ConcurrentHashMap<String, Integer>().put("k", null))
                + "|mapof_null_value=" + attempt(() -> Map.of("k", (Integer) null)));

        Map<String, Integer> hm = new HashMap<>();
        hm.put("k", null);
        System.out.println("get_null_ambiguity|get_present_null=" + hm.get("k") + "|get_absent=" + hm.get("zz")
                + "|containsKey_present=" + hm.containsKey("k") + "|getOrDefault_present_null=" + hm.getOrDefault("k", -1));

        LinkedHashSet<String> seq = new LinkedHashSet<>(List.of("a", "b", "c"));
        var rev = seq.reversed();
        seq.add("d");
        System.out.println("sequenced|first=" + seq.getFirst() + "|last=" + seq.getLast() + "|reversed_is_view_sees_d=" + rev.getFirst().equals("d")
                + "|list_getLast=" + List.of(1, 2, 3).getLast());
    }
}
