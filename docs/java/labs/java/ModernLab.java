// J18: records, sealed types and pattern matching on JDK 21: what the compiler generates and what it checks.
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.ObjectInputStream;
import java.io.ObjectOutputStream;
import java.io.Serializable;
import java.util.Arrays;
import java.util.concurrent.atomic.AtomicInteger;

public class ModernLab {
    record Point(int x, int y) {}
    static final AtomicInteger RANGE_CTOR = new AtomicInteger();
    record Range(int lo, int hi) implements Serializable {
        Range {                                        // compact canonical constructor
            RANGE_CTOR.incrementAndGet();
            if (lo > hi) throw new IllegalArgumentException("lo > hi: " + lo + " > " + hi);
        }
    }
    record Tags(String[] values) {}
    record Box(Object o) {}
    record SBox(CharSequence c) {}
    sealed interface Shape permits Circle, Square {}
    record Circle(double r) implements Shape {}
    record Square(double side) implements Shape {}

    static double area(Shape s) {                      // exhaustive: no default needed
        return switch (s) {
            case Circle c -> Math.PI * c.r() * c.r();
            case Square q -> q.side() * q.side();
        };
    }
    static String describe(Object o) {
        return switch (o) {
            case null -> "null";
            case Point(int x, int y) when x == y -> "diagonal point " + x;
            case Point(int x, int y) -> "point " + x + "," + y;
            case String s -> "string of " + s.length();
            default -> "other";
        };
    }

    public static void main(String[] args) throws Exception {
        Point a = new Point(1, 2), b = new Point(1, 2);
        System.out.println("record|equals=" + a.equals(b) + "|same_hash=" + (a.hashCode() == b.hashCode()) + "|toString=" + a);
        try { new Range(5, 1); System.out.println("record|validation=none"); }
        catch (IllegalArgumentException e) { System.out.println("record|compact_ctor_rejects=true|msg=" + e.getMessage()); }
        Tags t1 = new Tags(new String[]{"a"}), t2 = new Tags(new String[]{"a"});
        System.out.println("record_array|equals=" + t1.equals(t2) + "|arrays_equal=" + Arrays.equals(t1.values(), t2.values()));
        t1.values()[0] = "changed";
        System.out.println("record_array|mutated_through_accessor=" + t1.values()[0]);

        int before = RANGE_CTOR.get();
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        try (ObjectOutputStream oos = new ObjectOutputStream(bos)) { oos.writeObject(new Range(1, 5)); }
        Object back;
        try (ObjectInputStream ois = new ObjectInputStream(new ByteArrayInputStream(bos.toByteArray()))) { back = ois.readObject(); }
        System.out.println("record_serial|ctor_calls_write_then_read=" + (RANGE_CTOR.get() - before) + "|back=" + back);

        System.out.println("sealed|is_sealed=" + Shape.class.isSealed() + "|permitted=" + Arrays.stream(Shape.class.getPermittedSubclasses()).map(Class::getSimpleName).toList());
        System.out.println("switch|area_square_2=" + area(new Square(2)));
        try { area(null); System.out.println("switch|null_handled=true"); }
        catch (NullPointerException e) { System.out.println("switch|null_without_case_null=NullPointerException"); }
        System.out.println("pattern|" + describe(new Point(3, 3)) + "|" + describe(new Point(1, 2)) + "|" + describe("abc") + "|" + describe(null) + "|" + describe(4.2));
        Object box = new Box(null), sbox = new SBox(null);     // a null component inside a record
        System.out.println("nested_null|box_object=" + (box instanceof Box(Object o)) + "|box_var=" + (box instanceof Box(var o))
                + "|box_string=" + (box instanceof Box(String x)) + "|sbox_charsequence=" + (sbox instanceof SBox(CharSequence c))
                + "|sbox_string=" + (sbox instanceof SBox(String x)));
        System.out.println("reflect|components=" + Arrays.stream(Point.class.getRecordComponents()).map(rc -> rc.getType() + " " + rc.getName()).toList()
                + "|is_final=" + java.lang.reflect.Modifier.isFinal(Point.class.getModifiers()) + "|super=" + Point.class.getSuperclass().getSimpleName());
    }
}
