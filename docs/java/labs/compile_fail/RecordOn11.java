// Expected to FAIL with --release 11: records arrived in Java 16 (JEP 395).
public record RecordOn11(int x) {}
