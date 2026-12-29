// Expected to FAIL with --release 11: Stream.toList() arrived in Java 16.
import java.util.List;
import java.util.stream.Stream;
public class ToListOn11 {
    List<String> f() { return Stream.of("a").toList(); }
}
