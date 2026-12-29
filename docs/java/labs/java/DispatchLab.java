import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

// J29: what the compiler decides (overloads, fields, static methods) and what the JVM decides at run time
// (overridden methods), plus the cost of a call site that sees 1, 2, 3 or 4 receiver classes.
//   java DispatchLab                  -> semantics lines
//   java DispatchLab dispatch K KIND  -> ns per call for K receiver classes, KIND = iface | abstract
public class DispatchLab {

    // ---------------------------------------------------------------- overloading: chosen by javac from static types
    static String f(Object o) { return "Object"; }
    static String f(String s) { return "String"; }
    static String g(long x) { return "long"; }
    static String g(Integer x) { return "Integer"; }
    static String h(Object o) { return "Object"; }
    static String h(int... xs) { return "varargs"; }

    // ---------------------------------------------------------------- fields, static methods, constructors
    static class Parent {
        String name = "parent";
        String getName() { return name; }
        static String who() { return "Parent.who"; }
        private String secret() { return "Parent.secret"; }
        String callSecret() { return secret(); }
        Parent copy() { return new Parent(); }
        Parent() { init(); }
        void init() { }
    }

    static class Child extends Parent {
        String name = "child";
        List<String> items = new ArrayList<>();
        String seenInInit;
        @Override String getName() { return name; }
        static String who() { return "Child.who"; }
        private String secret() { return "Child.secret"; }      // not an override: private methods are not inherited
        @Override Child copy() { return new Child(); }          // covariant return: javac adds a bridge method
        @Override void init() { seenInInit = "items=" + items; } // runs inside Parent(), before Child's field initializers
    }

    // ---------------------------------------------------------------- dispatch cost
    interface Shape { double area(); }
    static final class Sq implements Shape { final double s; Sq(double s) { this.s = s; } public double area() { return s * s; } }
    static final class Ci implements Shape { final double r; Ci(double r) { this.r = r; } public double area() { return 3.0 * r * r; } }
    static final class Re implements Shape { final double w; Re(double w) { this.w = w; } public double area() { return w * 2.0; } }
    static final class Tr implements Shape { final double b; Tr(double b) { this.b = b; } public double area() { return b * 0.5; } }

    static abstract class AShape { abstract double area(); }
    static final class ASq extends AShape { final double s; ASq(double s) { this.s = s; } double area() { return s * s; } }
    static final class ACi extends AShape { final double r; ACi(double r) { this.r = r; } double area() { return 3.0 * r * r; } }
    static final class ARe extends AShape { final double w; ARe(double w) { this.w = w; } double area() { return w * 2.0; } }
    static final class ATr extends AShape { final double b; ATr(double b) { this.b = b; } double area() { return b * 0.5; } }

    static double sumIface(Shape[] a) { double t = 0; for (Shape s : a) t += s.area(); return t; }
    static double sumAbstract(AShape[] a) { double t = 0; for (AShape s : a) t += s.area(); return t; }

    static void dispatch(int k, String kind) {
        int n = 1 << 20;
        double sink = 0;
        long best = Long.MAX_VALUE;
        if (kind.equals("iface")) {
            Shape[] a = new Shape[n];
            for (int i = 0; i < n; i++) {
                double v = i % 7 + 1;
                switch (i % k) { case 0 -> a[i] = new Sq(v); case 1 -> a[i] = new Ci(v); case 2 -> a[i] = new Re(v); default -> a[i] = new Tr(v); }
            }
            for (int w = 0; w < 30; w++) sink += sumIface(a);
            for (int r = 0; r < 15; r++) { long t0 = System.nanoTime(); sink += sumIface(a); best = Math.min(best, System.nanoTime() - t0); }
        } else {
            AShape[] a = new AShape[n];
            for (int i = 0; i < n; i++) {
                double v = i % 7 + 1;
                switch (i % k) { case 0 -> a[i] = new ASq(v); case 1 -> a[i] = new ACi(v); case 2 -> a[i] = new ARe(v); default -> a[i] = new ATr(v); }
            }
            for (int w = 0; w < 30; w++) sink += sumAbstract(a);
            for (int r = 0; r < 15; r++) { long t0 = System.nanoTime(); sink += sumAbstract(a); best = Math.min(best, System.nanoTime() - t0); }
        }
        System.out.printf("dispatch|kind=%s|types=%d|ns_per_call_x100=%d|sink=%d%n", kind, k, Math.round(best * 100.0 / n), (long) sink % 1000);
    }

    public static void main(String[] args) {
        if (args.length > 0 && args[0].equals("dispatch")) { dispatch(Integer.parseInt(args[1]), args[2]); return; }

        Object o = "x";
        System.out.println("overload|static_type_object=" + f(o) + "|null_arg=" + f(null) + "|int_to_long_or_Integer=" + g(1)
                + "|int_to_Object_or_varargs=" + h(1));

        Parent p = new Child();
        Child c = (Child) p;
        System.out.println("fields|field_via_parent_ref=" + p.name + "|field_via_child_ref=" + c.name + "|method_via_parent_ref=" + p.getName());
        System.out.println("static|who_via_parent_ref=" + callWho(p) + "|private_called_from_parent=" + p.callSecret());
        System.out.println("ctor|child_field_seen_in_overridden_init=" + c.seenInInit + "|after_ctor=items=" + c.items);

        long copies = Arrays.stream(Child.class.getDeclaredMethods()).filter(m -> m.getName().equals("copy")).count();
        String bridge = Arrays.stream(Child.class.getDeclaredMethods()).filter(m -> m.getName().equals("copy") && m.isBridge())
                .map(Method::getReturnType).map(Class::getSimpleName).findFirst().orElse("none");
        System.out.println("bridge|copy_methods_in_child=" + copies + "|bridge_returns=" + bridge);
    }

    @SuppressWarnings("static-access")
    static String callWho(Parent p) { return p.who(); }   // static call: javac picks Parent.who from the static type
}
