// J20 (part 2): G1 string deduplication. 500,000 distinct String objects with the same content are kept alive;
// with -XX:+UseStringDeduplication the collector makes them share one byte[] after they survive a few GCs.
import java.lang.management.ManagementFactory;
import java.util.ArrayList;
import java.util.List;

public class DedupLab {
    public static void main(String[] args) throws Exception {
        List<String> keep = new ArrayList<>();
        String base = "customer-status-ACTIVE-0123456789";
        for (int i = 0; i < 500_000; i++) keep.add(new String(base.toCharArray()));
        var mem = ManagementFactory.getMemoryMXBean();
        System.gc();
        long before = mem.getHeapMemoryUsage().getUsed();
        for (int i = 0; i < 6; i++) { System.gc(); Thread.sleep(300); }   // age the strings past the dedup threshold
        long after = mem.getHeapMemoryUsage().getUsed();
        boolean shared = keep.get(0) != keep.get(1) && keep.get(0).equals(keep.get(1));
        System.out.println("dedup|strings=" + keep.size() + "|heap_used_first_gc_kb=" + before / 1024 + "|heap_used_after_6_gcs_kb=" + after / 1024
                + "|still_distinct_objects=" + shared);
    }
}
