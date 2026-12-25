// J15: generics are erased at run time; the compiler inserts casts, so heap pollution fails far from its cause.
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.List;

public class GenericsLab {
    static final class Money implements Comparable<Money> {
        final long cents;
        Money(long c) { cents = c; }
        public int compareTo(Money o) { return Long.compare(cents, o.cents); }
    }
    static class Holder { List<String> names; }

    @SuppressWarnings({"unchecked", "rawtypes"})
    public static void main(String[] args) throws Exception {
        List<String> s = new ArrayList<>();
        List<Integer> i = new ArrayList<>();
        System.out.println("erasure|same_class=" + (s.getClass() == i.getClass()) + "|class=" + s.getClass().getName());

        List raw = s;
        raw.add(42);                                   // unchecked: accepted at compile time and at run time
        System.out.println("pollution|size_after_raw_add=" + s.size());
        Object asObject = s.get(0);                    // no cast inserted: works
        System.out.println("pollution|read_as_object_ok=true|value=" + asObject);
        try {
            String x = s.get(0);                       // compiler-inserted checkcast String fails here
            System.out.println("pollution|read_as_string_ok=" + x);
        } catch (ClassCastException e) {
            StackTraceElement top = e.getStackTrace()[0];
            System.out.println("pollution|cce_at_read=true|at=" + top.getMethodName() + ":" + top.getLineNumber()
                    + "|msg=" + e.getMessage().replace('|', '/'));
        }

        for (Method m : Money.class.getDeclaredMethods())
            if (m.getName().equals("compareTo"))
                System.out.println("bridge|param=" + m.getParameterTypes()[0].getSimpleName() + "|bridge=" + m.isBridge() + "|synthetic=" + m.isSynthetic());

        Object[] arr = new String[1];                  // arrays are covariant and check at run time
        try { arr[0] = 1; System.out.println("array|stored=true"); }
        catch (ArrayStoreException e) { System.out.println("array|array_store_exception=true|msg=" + e.getMessage()); }

        Field f = Holder.class.getDeclaredField("names");  // declarations keep their generic signature
        System.out.println("signature|field_generic_type=" + f.getGenericType().getTypeName());
    }
}
