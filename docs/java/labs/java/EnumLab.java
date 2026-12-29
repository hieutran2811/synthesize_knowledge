import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.ObjectInputStream;
import java.io.ObjectOutputStream;
import java.io.Serializable;
import java.lang.management.ManagementFactory;
import java.util.EnumMap;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.Map;

// J32: what an enum is at run time.
//   java EnumLab        -> semantics, values() allocation, EnumSet/EnumMap, serialization, reflection
//   java EnumLab hash N -> identity hash codes of constants after N other identity hashes were requested
public class EnumLab {

    enum Status { NEW, PAID, SHIPPED, CANCELLED }

    enum Op {
        PLUS { int apply(int a, int b) { return a + b; } },
        TIMES { int apply(int a, int b) { return a * b; } };
        abstract int apply(int a, int b);
    }

    enum Big { E0, E1, E2, E3, E4, E5, E6, E7, E8, E9, E10, E11, E12, E13, E14, E15, E16, E17, E18, E19, E20, E21, E22, E23, E24,
        E25, E26, E27, E28, E29, E30, E31, E32, E33, E34, E35, E36, E37, E38, E39, E40, E41, E42, E43, E44, E45, E46, E47, E48, E49,
        E50, E51, E52, E53, E54, E55, E56, E57, E58, E59, E60, E61, E62, E63, E64 }

    static final class ClassSingleton implements Serializable {
        static final ClassSingleton INSTANCE = new ClassSingleton();
        private ClassSingleton() { }
    }

    static final class ResolvedSingleton implements Serializable {
        static final ResolvedSingleton INSTANCE = new ResolvedSingleton();
        private ResolvedSingleton() { }
        private Object readResolve() { return INSTANCE; }
    }

    static volatile Object escape;

    static long allocated() {
        return ((com.sun.management.ThreadMXBean) ManagementFactory.getThreadMXBean()).getThreadAllocatedBytes(Thread.currentThread().getId());
    }

    @SuppressWarnings("unchecked")
    static <T> T roundTrip(T obj) throws Exception {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        try (ObjectOutputStream out = new ObjectOutputStream(bos)) { out.writeObject(obj); }
        try (ObjectInputStream in = new ObjectInputStream(new ByteArrayInputStream(bos.toByteArray()))) { return (T) in.readObject(); }
    }

    static String label(Status s) {
        switch (s) {            // classic enum switch: javac builds a lookup table keyed by ordinal() at run time
            case NEW: return "new";
            case PAID: return "paid";
            default: return "other";
        }
    }

    public static void main(String[] args) throws Exception {
        if (args.length > 0 && args[0].equals("hash")) {
            int before = args.length > 1 ? Integer.parseInt(args[1]) : 0;
            for (int i = 0; i < before; i++) new Object().hashCode();     // other identity hashes requested first
            System.out.println("hash|before=" + before + "|NEW=" + Status.NEW.hashCode() + "|PAID=" + Status.PAID.hashCode()
                    + "|hashmap_order=" + new HashMap<>(Map.of(Status.NEW, 1, Status.PAID, 2, Status.SHIPPED, 3, Status.CANCELLED, 4)).keySet()
                    + "|enummap_order=" + new EnumMap<>(Map.of(Status.NEW, 1, Status.PAID, 2, Status.SHIPPED, 3, Status.CANCELLED, 4)).keySet());
            return;
        }
        System.out.println("basics|is_enum_subclass=" + (Status.class.getSuperclass() == Enum.class) + "|is_final=" + java.lang.reflect.Modifier.isFinal(Status.class.getModifiers())
                + "|values_same_array=" + (Status.values() == Status.values()) + "|ordinal_PAID=" + Status.PAID.ordinal()
                + "|compare_NEW_PAID=" + Status.NEW.compareTo(Status.PAID) + "|label_PAID=" + label(Status.PAID));
        String vo;
        try { Status.valueOf("paid"); vo = "ok"; } catch (IllegalArgumentException e) { vo = e.getClass().getSimpleName() + ":" + e.getMessage(); }
        System.out.println("valueof|lowercase=" + vo);

        System.out.println("body|plus_class=" + Op.PLUS.getClass().getName() + "|declaring=" + Op.PLUS.getDeclaringClass().getName()
                + "|plus_is_Op=" + (Op.PLUS instanceof Op) + "|apply=" + Op.TIMES.apply(6, 7) + "|enumset_of_bodies=" + EnumSet.allOf(Op.class));

        for (int round = 0; round < 3; round++) {
            long a0 = allocated();
            for (int i = 0; i < 1_000_000; i++) escape = Status.values();
            long a1 = allocated();
            int sum = 0;
            for (int i = 0; i < 1_000_000; i++) sum += Status.values().length;
            long a2 = allocated();
            System.out.println("values_alloc|round=" + round + "|escaping_bytes_per_call=" + (a1 - a0) / 1_000_000 + "|local_bytes_per_call_x1000="
                    + (a2 - a1) / 1_000 + "|sum=" + sum);
        }

        System.out.println("enumset|small_impl=" + EnumSet.noneOf(Status.class).getClass().getSimpleName() + "|big_impl="
                + EnumSet.noneOf(Big.class).getClass().getSimpleName() + "|big_constants=" + Big.values().length);

        EnumMap<Status, Integer> em = new EnumMap<>(Status.class);
        HashMap<Status, Integer> hm = new HashMap<>();
        for (Status s : Status.values()) { em.put(s, s.ordinal()); hm.put(s, s.ordinal()); }
        Status[] keys = Status.values();
        for (int round = 0; round < 3; round++) {
            long sink = 0;
            long t0 = System.nanoTime();
            for (int i = 0; i < 20_000_000; i++) sink += em.get(keys[i & 3]);
            long t1 = System.nanoTime();
            for (int i = 0; i < 20_000_000; i++) sink += hm.get(keys[i & 3]);
            long t2 = System.nanoTime();
            System.out.println("enummap|round=" + round + "|enummap_ms=" + (t1 - t0) / 1_000_000 + "|hashmap_ms=" + (t2 - t1) / 1_000_000 + "|sink=" + sink % 10);
        }

        System.out.println("serial|enum_same_instance=" + (roundTrip(Status.PAID) == Status.PAID)
                + "|class_singleton_same_instance=" + (roundTrip(ClassSingleton.INSTANCE) == ClassSingleton.INSTANCE)
                + "|readResolve_singleton_same_instance=" + (roundTrip(ResolvedSingleton.INSTANCE) == ResolvedSingleton.INSTANCE));

        String refl;
        try {
            var ctor = Status.class.getDeclaredConstructor(String.class, int.class);
            ctor.setAccessible(true);
            ctor.newInstance("HACK", 9);
            refl = "created";
        } catch (IllegalArgumentException e) {
            refl = "IllegalArgumentException:" + e.getMessage();
        }
        System.out.println("reflect|new_enum_constant=" + refl);
    }
}
