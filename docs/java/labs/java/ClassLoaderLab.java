// J7: class identity per loader, initialization on forName vs loadClass, and class unloading.
import java.lang.management.*;
import java.net.*;
import java.nio.file.*;

public class ClassLoaderLab {
    public static class Plugin { static { System.out.println("init|Plugin static initializer ran"); } public String hello() { return "hi"; } }
    public static class Lazy { static { System.out.println("init|Lazy static initializer ran"); } }

    public static void main(String[] a) throws Exception {
        URL[] cp = { Path.of("/tmp/c").toUri().toURL() };
        ClassLoader platform = ClassLoader.getPlatformClassLoader();   // parent that cannot see /tmp/c: no delegation to the app loader
        System.out.println("loaders|app=" + ClassLoaderLab.class.getClassLoader().getName() + "|parent=" + ClassLoaderLab.class.getClassLoader().getParent().getName()
            + "|string_loader=" + String.class.getClassLoader());

        Class<?> l1 = ClassLoaderLab.class.getClassLoader().loadClass("ClassLoaderLab$Lazy");
        System.out.println("step|loadClass Lazy done (no init line above means not initialized)");
        Class.forName("ClassLoaderLab$Lazy");
        System.out.println("step|forName Lazy done");

        URLClassLoader A = new URLClassLoader("A", cp, platform), B = new URLClassLoader("B", cp, platform);
        Class<?> pa = A.loadClass("ClassLoaderLab$Plugin"), pb = B.loadClass("ClassLoaderLab$Plugin");
        Object oa = pa.getDeclaredConstructor().newInstance();
        System.out.println("identity|same_name=" + pa.getName().equals(pb.getName()) + "|same_class=" + (pa == pb) + "|a_loader=" + pa.getClassLoader().getName());
        try { pb.cast(oa); System.out.println("cast|ok"); } catch (ClassCastException e) { System.out.println("cast|ClassCastException|" + e.getMessage()); }

        ClassLoadingMXBean mx = ManagementFactory.getClassLoadingMXBean();
        long before = mx.getUnloadedClassCount();
        pa = pb = null; oa = null; A.close(); B.close(); A = B = null;
        for (int i = 0; i < 5; i++) { System.gc(); Thread.sleep(100); }
        System.out.println("unload|unloaded_delta=" + (mx.getUnloadedClassCount() - before) + "|loaded_total=" + mx.getTotalLoadedClassCount() + "|loaded_now=" + mx.getLoadedClassCount());
    }
}
