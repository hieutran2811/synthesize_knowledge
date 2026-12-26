import java.lang.ref.Reference;
import java.lang.ref.WeakReference;
import java.lang.reflect.Field;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Supplier;

// J33: what javac adds to nested classes, and when a nested object keeps its outer object alive.
// Compiles on JDK 11 and 21; the lab compiles it with each javac and compares the hidden fields.
public class InnerLeakLab {
    final byte[] big = new byte[64 << 20];   // 64 MB, so a retained outer object is obvious
    int counter = 7;

    class UsesOuter { int read() { return counter; } }
    class IgnoresOuter { int one() { return 1; } }
    class SerializableIgnores implements java.io.Serializable { int one() { return 1; } }   // JDK-8277965: kept for serialization
    class SerialWithUid implements java.io.Serializable { private static final long serialVersionUID = 1L; int one() { return 1; } }
    static class StaticNested { int one() { return 1; } }

    Runnable anonymousIgnoring() { return new Runnable() { public void run() { } }; }
    Runnable anonymousCapturing(String name) { return new Runnable() { public void run() { if (name.isEmpty()) System.out.print(""); } }; }
    Runnable lambdaIgnoring() { return () -> { }; }
    Runnable lambdaUsing() { return () -> { if (counter == -1) System.out.print(""); }; }

    String thisInLambda() { Supplier<String> s = () -> this.getClass().getName(); return s.get(); }
    String thisInAnonymous() { return new Supplier<String>() { public String get() { return this.getClass().getName(); } }.get(); }

    static List<String> fields(Class<?> c) {
        List<String> names = new ArrayList<>();
        for (Field f : c.getDeclaredFields()) names.add(f.getName() + (f.isSynthetic() ? "(synthetic)" : ""));
        return names;
    }

    static Object make(InnerLeakLab outer, String kind) {
        switch (kind) {
            case "uses_outer": return outer.new UsesOuter();
            case "ignores_outer": return outer.new IgnoresOuter();
            case "serializable_ignores_outer": return outer.new SerializableIgnores();
            case "static_nested": return new StaticNested();
            case "anonymous_ignoring": return outer.anonymousIgnoring();
            case "lambda_ignoring": return outer.lambdaIgnoring();
            case "lambda_using": return outer.lambdaUsing();
            default: throw new IllegalArgumentException(kind);
        }
    }

    static String retained(String kind) throws InterruptedException {
        InnerLeakLab outer = new InnerLeakLab();
        WeakReference<InnerLeakLab> ref = new WeakReference<>(outer);
        Object kept = make(outer, kind);
        outer = null;
        for (int i = 0; i < 5 && ref.get() != null; i++) { System.gc(); Thread.sleep(50); }
        String r = ref.get() == null ? "collected" : "retained";
        Reference.reachabilityFence(kept);        // the nested object is still in use here
        return r;
    }

    public static void main(String[] args) throws Exception {
        InnerLeakLab o = new InnerLeakLab();
        System.out.println("fields|UsesOuter=" + fields(UsesOuter.class) + "|IgnoresOuter=" + fields(IgnoresOuter.class) + "|SerializableIgnores=" + fields(SerializableIgnores.class) + "|SerialWithUid=" + fields(SerialWithUid.class)
                + "|StaticNested=" + fields(StaticNested.class) + "|anonymous_ignoring=" + fields(o.anonymousIgnoring().getClass())
                + "|anonymous_capturing=" + fields(o.anonymousCapturing("n").getClass()));
        System.out.println("this|in_lambda=" + o.thisInLambda() + "|in_anonymous=" + o.thisInAnonymous());
        o = null;
        StringBuilder sb = new StringBuilder("leak");
        for (String k : new String[]{"uses_outer", "ignores_outer", "serializable_ignores_outer", "static_nested", "anonymous_ignoring", "lambda_ignoring", "lambda_using"})
            sb.append('|').append(k).append('=').append(retained(k));
        System.out.println(sb);
        System.out.println("java|version=" + System.getProperty("java.specification.version"));
    }
}
