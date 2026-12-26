package lab;

import com.fasterxml.jackson.annotation.JsonSubTypes;
import com.fasterxml.jackson.annotation.JsonTypeInfo;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Map;

// J36: Jackson 2.21.9 (com.fasterxml.jackson.databind) and Jackson 3.1.9 (tools.jackson.databind) side by side,
// with default settings, on the same inputs. Each line: j2=... | j3=...
public class JsonLab {

    public record Item(long id, String name) { }
    public static class Qty { public int qty; }
    public record Event(LocalDate day, Instant at) { }
    public record Money(BigDecimal amount) { }

    @JsonTypeInfo(use = JsonTypeInfo.Id.NAME, property = "type")
    @JsonSubTypes({@JsonSubTypes.Type(value = Card.class, name = "card"), @JsonSubTypes.Type(value = Bank.class, name = "bank")})
    public sealed interface Payment permits Card, Bank { }
    public record Card(String last4) implements Payment { }
    public record Bank(String name) implements Payment { }

    public enum Status { PAID; @Override public String toString() { return "paid-status"; } }
    public static class Ordered { public int zeta = 1; public int alpha = 2; }

    static final com.fasterxml.jackson.databind.ObjectMapper J2 = new com.fasterxml.jackson.databind.ObjectMapper();
    static final com.fasterxml.jackson.databind.ObjectMapper J2_TIME = new com.fasterxml.jackson.databind.ObjectMapper()
            .registerModule(new com.fasterxml.jackson.datatype.jsr310.JavaTimeModule());
    static final tools.jackson.databind.json.JsonMapper J3 = tools.jackson.databind.json.JsonMapper.builder().build();
    // A Jackson 2 mapper set up the way Spring Boot 3.5 auto-configures it (Boot how-to "Customize the Jackson ObjectMapper":
    // FAIL_ON_UNKNOWN_PROPERTIES and WRITE_DATES_AS_TIMESTAMPS disabled, JavaTimeModule registered).
    static final com.fasterxml.jackson.databind.ObjectMapper J2_BOOT3 = new com.fasterxml.jackson.databind.ObjectMapper()
            .registerModule(new com.fasterxml.jackson.datatype.jsr310.JavaTimeModule())
            .disable(com.fasterxml.jackson.databind.DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
            .disable(com.fasterxml.jackson.databind.SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);

    interface Call { Object run() throws Exception; }

    static String attempt(Call c) {
        try { return String.valueOf(c.run()).replace('|', '/').replace("=", ":"); }
        catch (Exception e) { return e.getClass().getSimpleName(); }
    }

    static void both(String key, Call j2, Call j3) { System.out.println(key + "|j2=" + attempt(j2) + "|j3=" + attempt(j3)); }

    public static void main(String[] args) throws Exception {
        both("unknown_property", () -> J2.readValue("{\"id\":1,\"name\":\"a\",\"extra\":2}", Item.class),
                () -> J3.readValue("{\"id\":1,\"name\":\"a\",\"extra\":2}", Item.class));
        both("record_roundtrip", () -> J2.readValue(J2.writeValueAsString(new Item(7, "b")), Item.class),
                () -> J3.readValue(J3.writeValueAsString(new Item(7, "b")), Item.class));
        both("missing_primitive", () -> J2.readValue("{}", Qty.class).qty, () -> J3.readValue("{}", Qty.class).qty);
        both("null_primitive", () -> J2.readValue("{\"qty\":null}", Qty.class).qty, () -> J3.readValue("{\"qty\":null}", Qty.class).qty);
        Event ev = new Event(LocalDate.of(2026, 12, 26), Instant.parse("2026-12-26T01:02:03Z"));
        both("java_time_plain", () -> J2.writeValueAsString(ev), () -> J3.writeValueAsString(ev));
        both("java_time_module", () -> J2_TIME.writeValueAsString(ev), () -> J3.writeValueAsString(ev));
        both("float_into_object", () -> J2.readValue("{\"amount\":0.1}", Map.class).get("amount").getClass().getSimpleName(),
                () -> J3.readValue("{\"amount\":0.1}", Map.class).get("amount").getClass().getSimpleName());
        both("bigdecimal_scale", () -> J2.writeValueAsString(new Money(new BigDecimal("1.10"))), () -> J3.writeValueAsString(new Money(new BigDecimal("1.10"))));
        both("big_long", () -> J2.writeValueAsString(Map.of("id", 9007199254740993L)), () -> J3.writeValueAsString(Map.of("id", 9007199254740993L)));
        both("poly_known", () -> J2.readValue("{\"type\":\"card\",\"last4\":\"4242\"}", Payment.class),
                () -> J3.readValue("{\"type\":\"card\",\"last4\":\"4242\"}", Payment.class));
        both("poly_unknown", () -> J2.readValue("{\"type\":\"wire\",\"name\":\"x\"}", Payment.class),
                () -> J3.readValue("{\"type\":\"wire\",\"name\":\"x\"}", Payment.class));
        both("poly_written", () -> J2.writeValueAsString(new Card("1111")), () -> J3.writeValueAsString(new Card("1111")));
        both("enum_write", () -> J2.writeValueAsString(Status.PAID), () -> J3.writeValueAsString(Status.PAID));
        // print name(), not toString(): Status.toString() is "paid-status"
        both("enum_read_name", () -> J2.readValue("\"PAID\"", Status.class).name(), () -> J3.readValue("\"PAID\"", Status.class).name());
        both("property_order", () -> J2.writeValueAsString(new Ordered()), () -> J3.writeValueAsString(new Ordered()));
        both("trailing_tokens", () -> J2.readValue("{\"id\":1,\"name\":\"a\"} {\"id\":2}", Item.class),
                () -> J3.readValue("{\"id\":1,\"name\":\"a\"} {\"id\":2}", Item.class));
        both("boot3_like_unknown_property", () -> J2_BOOT3.readValue("{\"id\":1,\"name\":\"a\",\"extra\":2}", Item.class),
                () -> J3.readValue("{\"id\":1,\"name\":\"a\",\"extra\":2}", Item.class));
        both("boot3_like_dates", () -> J2_BOOT3.writeValueAsString(ev), () -> J3.writeValueAsString(ev));
        both("boot3_like_null_primitive", () -> J2_BOOT3.readValue("{\"qty\":null}", Qty.class).qty, () -> J3.readValue("{\"qty\":null}", Qty.class).qty);

        var c2 = com.fasterxml.jackson.core.StreamReadConstraints.defaults();
        var c3 = tools.jackson.core.StreamReadConstraints.defaults();
        System.out.println("limits|j2_number=" + c2.getMaxNumberLength() + "|j3_number=" + c3.getMaxNumberLength()
                + "|j2_string=" + c2.getMaxStringLength() + "|j3_string=" + c3.getMaxStringLength()
                + "|j2_depth=" + c2.getMaxNestingDepth() + "|j3_depth=" + c3.getMaxNestingDepth()
                + "|j2_document=" + c2.getMaxDocumentLength() + "|j3_document=" + c3.getMaxDocumentLength());
        String longNumber = "{\"amount\":" + "9".repeat(1001) + "}";
        both("number_1001_digits", () -> J2.readValue(longNumber, Money.class), () -> J3.readValue(longNumber, Money.class));
        String deep = "[".repeat(1001) + "]".repeat(1001);
        both("nesting_1001", () -> J2.readTree(deep).size(), () -> J3.readTree(deep).size());
        String deep501 = "[".repeat(501) + "]".repeat(501);
        both("nesting_501", () -> J2.readTree(deep501).size(), () -> J3.readTree(deep501).size());

        Item item = new Item(1, "x");
        for (int round = 0; round < 3; round++) {
            int n = 20_000;
            long t0 = System.nanoTime();
            for (int i = 0; i < n; i++) J2.writeValueAsString(item);
            long t1 = System.nanoTime();
            for (int i = 0; i < n; i++) new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(item);
            long t2 = System.nanoTime();
            for (int i = 0; i < n; i++) J3.writeValueAsString(item);
            long t3 = System.nanoTime();
            for (int i = 0; i < n; i++) tools.jackson.databind.json.JsonMapper.builder().build().writeValueAsString(item);
            long t4 = System.nanoTime();
            System.out.printf("mapper_reuse|round=%d|j2_shared_us_x10=%d|j2_new_each_us_x10=%d|j3_shared_us_x10=%d|j3_new_each_us_x10=%d%n",
                    round, (t1 - t0) / n / 100, (t2 - t1) / n / 100, (t3 - t2) / n / 100, (t4 - t3) / n / 100);
        }
    }
}
