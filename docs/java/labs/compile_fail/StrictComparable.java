// Expected to FAIL: LocalDate is Comparable<ChronoLocalDate>, not Comparable<LocalDate>,
// so it does not satisfy <T extends Comparable<T>>; <T extends Comparable<? super T>> accepts it.
import java.time.LocalDate;
import java.util.List;
public class StrictComparable {
    static <T extends Comparable<T>> T strict(List<T> l) { return l.get(0); }
    static <T extends Comparable<? super T>> T loose(List<T> l) { return l.get(0); }
    static void use(List<LocalDate> dates) {
        loose(dates);       // compiles
        strict(dates);      // error: method strict cannot be applied to given types
    }
}
