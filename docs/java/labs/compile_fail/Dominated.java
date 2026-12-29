// Expected to FAIL on JDK 21: a more general pattern before a specific one.
public class Dominated {
    static String f(Object o) {
        return switch (o) {
            case CharSequence cs -> "chars";
            case String s -> "string";
            default -> "other";
        };
    }
}
