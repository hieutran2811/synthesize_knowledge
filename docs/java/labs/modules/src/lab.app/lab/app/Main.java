package lab.app;

import java.util.ServiceLoader;

public class Main {
    public static void main(String[] args) {
        String greeting = ServiceLoader.load(lab.api.Greeter.class).findFirst().map(g -> g.greet("An")).orElse("none");
        String reflect;
        try {
            Class<?> c = Class.forName("lab.api.internal.Secret");
            reflect = "loaded, newInstance=" + c.getConstructor().newInstance();
        } catch (ReflectiveOperationException | RuntimeException e) {
            reflect = e.getClass().getSimpleName();
        }
        System.out.println("module|greeting=" + greeting + "|reflect_internal=" + reflect + "|app_module=" + Main.class.getModule().getName()
                + "|modules_in_layer=" + ModuleLayer.boot().modules().size());
    }
}
