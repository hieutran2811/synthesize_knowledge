// Expected to FAIL with --release 17: pattern matching for switch became final in Java 21 (JEP 441).
public class SwitchPatternOn17 {
    static String f(Object o) {
        return switch (o) {
            case String s -> "string";
            default -> "other";
        };
    }
}
