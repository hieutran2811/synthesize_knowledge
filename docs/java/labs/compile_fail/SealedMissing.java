// Expected to FAIL on JDK 21: the switch does not cover every permitted subtype.
public class SealedMissing {
    sealed interface Shape permits Circle, Square, Triangle {}
    record Circle(double r) implements Shape {}
    record Square(double s) implements Shape {}
    record Triangle(double b, double h) implements Shape {}
    static double area(Shape s) {
        return switch (s) {
            case Circle c -> Math.PI * c.r() * c.r();
            case Square q -> q.s() * q.s();
        };
    }
}
