// J46: what creational patterns guarantee on JDK 21: singleton under reflection and serialization,
// lazy holder initialization order, clone() sharing state, and instances cached by static factories.
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.ObjectInputStream;
import java.io.ObjectOutputStream;
import java.io.Serializable;
import java.lang.reflect.Constructor;
import java.lang.reflect.InvocationTargetException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Optional;

public class CreationalLab {
    static final List<String> LOG = new ArrayList<>();

    /** Initialization-on-demand holder: the instance is created when get() first runs. */
    static class Holder implements Serializable {
        private Holder() { LOG.add("Holder()"); }
        private static class Inner {
            static { LOG.add("Inner.<clinit>"); }
            static final Holder INSTANCE = new Holder();
        }
        static void touch() { LOG.add("Holder.touch"); }
        static Holder get() { return Inner.INSTANCE; }
    }

    /** The same holder hardened against a second constructor call and against deserialization. */
    static class Guarded implements Serializable {
        private static final Guarded INSTANCE = new Guarded();
        private Guarded() { if (INSTANCE != null) throw new IllegalStateException("second instance"); }
        static Guarded get() { return INSTANCE; }
        private Object readResolve() { return INSTANCE; }
    }

    enum EnumSingleton { INSTANCE }

    static class Order implements Cloneable {
        List<String> items = new ArrayList<>();
        Order() { }
        Order(Order other) { this.items = new ArrayList<>(other.items); }   // copy constructor: deep enough
        @Override public Order clone() {
            try { return (Order) super.clone(); } catch (CloneNotSupportedException e) { throw new AssertionError(e); }
        }
    }

    @SuppressWarnings("unchecked")
    static <T> T roundTrip(T o) throws Exception {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ObjectOutputStream out = new ObjectOutputStream(bytes)) { out.writeObject(o); }
        try (ObjectInputStream in = new ObjectInputStream(new ByteArrayInputStream(bytes.toByteArray()))) { return (T) in.readObject(); }
    }

    static String reflect(Class<?> type, Class<?>... params) {
        try {
            Constructor<?> c = type.getDeclaredConstructor(params);
            c.setAccessible(true);
            Object[] args = params.length == 2 ? new Object[]{"COPY", 1} : new Object[0];
            Object second = c.newInstance(args);
            return "created_second_instance";
        } catch (InvocationTargetException e) {
            return "blocked_by_constructor:" + e.getCause().getClass().getSimpleName();
        } catch (Exception e) {
            return e.getClass().getSimpleName() + ":" + String.valueOf(e.getMessage()).replace(' ', '_');
        }
    }

    public static void main(String[] args) throws Exception {
        System.out.println("java_version=" + System.getProperty("java.version"));

        Holder.touch();
        String beforeGet = String.join(",", LOG);
        Holder first = Holder.get();
        Holder again = Holder.get();
        System.out.println("holder_lazy log_after_touch=" + beforeGet + " log_after_get=" + String.join(",", LOG) + " same=" + (first == again));

        System.out.println("singleton_reflection holder=" + reflect(Holder.class) + " guarded=" + reflect(Guarded.class)
                + " enum=" + reflect(EnumSingleton.class, String.class, int.class));
        System.out.println("singleton_serialization holder_same=" + (roundTrip(Holder.get()) == Holder.get())
                + " guarded_readResolve_same=" + (roundTrip(Guarded.get()) == Guarded.get())
                + " enum_same=" + (roundTrip(EnumSingleton.INSTANCE) == EnumSingleton.INSTANCE));

        Order original = new Order();
        original.items.add("a");
        Order cloned = original.clone();
        cloned.items.add("b");
        Order copied = new Order(original);
        copied.items.add("c");
        System.out.println("prototype clone_shares_list=" + (cloned.items == original.items) + " original_after_clone_edit=" + original.items
                + " copy_shares_list=" + (copied.items == original.items));

        Integer a127 = 127, b127 = 127, a128 = 128, b128 = 128;
        System.out.println("static_factory integer_127_same=" + (a127 == b127) + " integer_128_same=" + (a128 == b128)
                + " list_of_empty_same=" + (List.of() == List.of()) + " empty_list_same=" + (Collections.emptyList() == Collections.emptyList())
                + " optional_empty_same=" + (Optional.empty() == Optional.empty()) + " new_arraylist_same=" + (new ArrayList<>() == new ArrayList<>()));
    }
}
