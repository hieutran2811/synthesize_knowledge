import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;
import java.lang.invoke.MethodHandle;
import java.lang.invoke.MethodHandles;
import java.lang.invoke.MethodType;
import java.lang.reflect.InvocationHandler;
import java.lang.reflect.Method;
import java.lang.reflect.ParameterizedType;
import java.lang.reflect.Proxy;
import java.lang.reflect.Type;
import java.util.ArrayList;
import java.util.List;

// J34: what reflection sees and what it costs.
//   java ReflectLab        -> retention, parameter names, generic signatures, proxies, call cost
// The runner compiles this file twice: once without and once with -parameters.
public class ReflectLab {

    @Retention(RetentionPolicy.SOURCE) @Target(ElementType.METHOD) @interface SourceOnly { }
    @Retention(RetentionPolicy.CLASS) @Target(ElementType.METHOD) @interface ClassOnly { }
    @Retention(RetentionPolicy.RUNTIME) @Target(ElementType.METHOD) @interface AtRuntime { }

    @SourceOnly @ClassOnly @AtRuntime
    public int add(int left, int right) { return left + right; }

    List<String> names = new ArrayList<>();

    static abstract class TypeRef<T> {                       // "super type token": the subclass keeps T in its signature
        Type type() { return ((ParameterizedType) getClass().getGenericSuperclass()).getActualTypeArguments()[0]; }
    }

    interface Greeter { String greet(String who); }

    static int handlerCalls;

    static final MethodHandle MH;
    static {
        try { MH = MethodHandles.lookup().findVirtual(ReflectLab.class, "add", MethodType.methodType(int.class, int.class, int.class)); }
        catch (ReflectiveOperationException e) { throw new ExceptionInInitializerError(e); }
    }

    public static void main(String[] args) throws Throwable {
        Method add = ReflectLab.class.getMethod("add", int.class, int.class);
        System.out.println("retention|visible_annotations=" + add.getAnnotations().length + "|has_runtime=" + add.isAnnotationPresent(AtRuntime.class));
        System.out.println("params|first=" + add.getParameters()[0].getName() + "|named_present=" + add.getParameters()[0].isNamePresent());

        System.out.println("generic|field_generic_type=" + ReflectLab.class.getDeclaredField("names").getGenericType().getTypeName()
                + "|runtime_class=" + new ReflectLab().names.getClass().getName()
                + "|type_token=" + new TypeRef<List<String>>() { }.type().getTypeName());

        InvocationHandler h = (proxy, m, a) -> { handlerCalls++; return m.getName().equals("greet") ? "hi " + a[0] : m.getName().equals("toString") ? "proxy" : null; };
        Greeter g = (Greeter) Proxy.newProxyInstance(ReflectLab.class.getClassLoader(), new Class<?>[]{Greeter.class}, h);
        String greet = g.greet("An");
        String str = g.toString();
        String classProxy;
        try { Proxy.newProxyInstance(ReflectLab.class.getClassLoader(), new Class<?>[]{ArrayList.class}, h); classProxy = "created"; }
        catch (IllegalArgumentException e) { classProxy = "IllegalArgumentException:" + e.getMessage(); }
        System.out.println("proxy|greet=" + greet + "|toString=" + str + "|handler_calls=" + handlerCalls + "|proxy_class=" + g.getClass().getName()
                + "|class_proxy=" + classProxy);

        ReflectLab target = new ReflectLab();
        int n = 20_000_000;
        for (int round = 0; round < 3; round++) {
            long sink = 0, t0, t1, t2, t3, t4;
            t0 = System.nanoTime();
            for (int i = 0; i < n; i++) sink += target.add(i, 1);
            t1 = System.nanoTime();
            for (int i = 0; i < n; i++) sink += (int) add.invoke(target, i, 1);
            t2 = System.nanoTime();
            for (int i = 0; i < n; i++) sink += (int) MH.invokeExact(target, i, 1);
            t3 = System.nanoTime();
            for (int i = 0; i < n / 20; i++) sink += (int) ReflectLab.class.getMethod("add", int.class, int.class).invoke(target, i, 1);
            t4 = System.nanoTime();
            System.out.printf("cost|round=%d|direct_ns_x100=%d|method_invoke_ns_x100=%d|method_handle_ns_x100=%d|lookup_each_call_ns_x100=%d|sink=%d%n",
                    round, (t1 - t0) * 100 / n, (t2 - t1) * 100 / n, (t3 - t2) * 100 / n, (t4 - t3) * 100 / (n / 20), sink % 10);
        }
    }
}
