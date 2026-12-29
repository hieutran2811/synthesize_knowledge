// Expected to FAIL: a lambda may capture only final or effectively final locals.
import java.util.function.IntSupplier;
public class EffectivelyFinal {
    static IntSupplier f() {
        int count = 0;
        count++;
        return () -> count;
    }
}
