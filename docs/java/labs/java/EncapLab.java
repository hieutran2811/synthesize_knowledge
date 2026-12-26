import java.lang.reflect.Field;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Date;
import java.util.List;

// J31: what `private` does and does not protect.
//   - a getter that returns the internal list lets callers change the object
//   - unmodifiableList is a read-only VIEW (later changes show through), List.copyOf is a snapshot
//   - a mutable Date passed in and kept is still the caller's object
//   - reflection: private fields of your own classes are open in the class path (unnamed module);
//     final instance fields can be changed, but a constant (`final int X = 10`) is inlined by javac;
//     record fields cannot be changed even with setAccessible(true)
public class EncapLab {

    static class Order {
        private final List<String> lines = new ArrayList<>();
        void add(String l) { lines.add(l); }
        List<String> leakyLines() { return lines; }
        List<String> viewLines() { return Collections.unmodifiableList(lines); }
        List<String> copyLines() { return List.copyOf(lines); }
        int count() { return lines.size(); }
    }

    static class Booking {
        private final Date start;
        Booking(Date start) { this.start = start; }                   // no defensive copy
        Date start() { return start; }
    }

    static class Limits {
        private final int constant = 10;                              // constant variable: javac inlines it into constant()
        private final int assigned;
        Limits() { assigned = 10; }
        int constant() { return constant; }
        int assigned() { return assigned; }
    }

    record Point(int x, int y) { }

    public static void main(String[] args) throws Exception {
        Order o = new Order();
        o.add("a");
        o.leakyLines().add("added by caller");
        System.out.println("getter|count_after_caller_adds_through_getter=" + o.count());

        List<String> view = o.viewLines(), copy = o.copyLines();
        o.add("later");
        String viewAdd;
        try { view.add("x"); viewAdd = "allowed"; } catch (UnsupportedOperationException e) { viewAdd = "UnsupportedOperationException"; }
        List<String> imm = List.of("p");
        System.out.println("views|view_size_after_owner_adds=" + view.size() + "|copy_size_after_owner_adds=" + copy.size()
                + "|view_add=" + viewAdd + "|copyOf_of_immutable_is_same_instance=" + (List.copyOf(imm) == imm));

        Date d = new Date(0);
        Booking b = new Booking(d);
        d.setTime(86_400_000L);
        System.out.println("date|booking_start_changed_by_caller=" + (b.start().getTime() == 86_400_000L));

        Order victim = new Order();
        Field f = Order.class.getDeclaredField("lines");
        f.setAccessible(true);
        f.set(victim, new ArrayList<>(List.of("x", "y", "z")));
        System.out.println("reflect_private|count_after_reflective_replace=" + victim.count());

        Limits l = new Limits();
        Field fc = Limits.class.getDeclaredField("constant"), fa = Limits.class.getDeclaredField("assigned");
        fc.setAccessible(true); fa.setAccessible(true);
        fc.setInt(l, 99); fa.setInt(l, 99);
        System.out.println("reflect_final|constant_field_now=" + fc.getInt(l) + "|constant_getter_returns=" + l.constant()
                + "|assigned_getter_returns=" + l.assigned());

        Point p = new Point(1, 2);
        Field fx = Point.class.getDeclaredField("x");
        fx.setAccessible(true);
        String rec;
        try { fx.setInt(p, 42); rec = "changed x=" + p.x(); } catch (IllegalAccessException e) { rec = "IllegalAccessException"; }
        System.out.println("reflect_record|set_record_field=" + rec);
    }
}
