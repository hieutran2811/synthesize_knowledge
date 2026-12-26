import java.lang.reflect.Field;
import java.util.ArrayList;

// J31: deep reflection into the JDK itself. JDK 9-16 allowed it from the class path with a warning;
// JDK 16 made denial the default (JEP 396) and JDK 17 removed the switch (JEP 403).
// Compiles on JDK 11 and 21. Run with and without --add-opens java.base/java.util=ALL-UNNAMED.
public class JdkReflectLab {
    public static void main(String[] args) {
        String result;
        try {
            Field f = ArrayList.class.getDeclaredField("elementData");
            f.setAccessible(true);
            Object[] data = (Object[]) f.get(new ArrayList<String>(17));
            result = "opened_capacity_" + data.length;
        } catch (RuntimeException | ReflectiveOperationException e) {
            result = e.getClass().getSimpleName();
        }
        System.out.println("jdk_reflect|arraylist_elementData=" + result + "|java=" + System.getProperty("java.specification.version"));
    }
}
