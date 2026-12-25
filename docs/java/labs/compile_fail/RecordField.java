// Expected to FAIL on JDK 21: records cannot declare instance fields.
public record RecordField(int x) {
    private int cache;
}
