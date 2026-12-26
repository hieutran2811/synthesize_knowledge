import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InvalidObjectException;
import java.io.ObjectInputStream;
import java.io.ObjectOutputStream;
import java.io.Serializable;
import java.nio.ByteBuffer;
import java.util.List;

// J35: Java serialization as a hidden constructor.
//   - transient and static fields are not written
//   - the constructor of a Serializable class does not run; the no-arg constructor of the first
//     non-serializable superclass does
//   - editing the bytes of a valid stream produces an object its constructor would reject,
//     unless readObject re-checks the invariant
//   - size of the serialized form vs a JSON text of the same data
public class SerialLab {

    static int baseCtorCalls, rangeCtorCalls;

    static class Base {                                   // not Serializable: its no-arg constructor runs on deserialization
        Base() { baseCtorCalls++; }
    }

    static class Range extends Base implements Serializable {
        private static final long serialVersionUID = 1L;
        final int lo, hi;
        transient String cache = "computed";
        static String shared = "static";
        Range(int lo, int hi) {
            if (lo > hi) throw new IllegalArgumentException("lo > hi");
            rangeCtorCalls++;
            this.lo = lo; this.hi = hi;
        }
    }

    static class CheckedRange implements Serializable {
        private static final long serialVersionUID = 1L;
        final int lo, hi;
        CheckedRange(int lo, int hi) { if (lo > hi) throw new IllegalArgumentException("lo > hi"); this.lo = lo; this.hi = hi; }
        private void readObject(ObjectInputStream in) throws IOException, ClassNotFoundException {
            in.defaultReadObject();
            if (lo > hi) throw new InvalidObjectException("lo > hi");
        }
    }

    record Line(String sku, int qty, long priceCents) implements Serializable { }
    record Order(long id, String customer, List<Line> lines) implements Serializable { }

    static byte[] write(Object o) throws IOException {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        try (ObjectOutputStream out = new ObjectOutputStream(bos)) { out.writeObject(o); }
        return bos.toByteArray();
    }

    static Object read(byte[] b) throws IOException, ClassNotFoundException {
        try (ObjectInputStream in = new ObjectInputStream(new ByteArrayInputStream(b))) { return in.readObject(); }
    }

    /** Primitive field values end the stream, written in name order (hi, then lo): the last 4 bytes are lo. */
    static byte[] patchLastInt(byte[] b, int value) {
        byte[] c = b.clone();
        ByteBuffer.wrap(c, c.length - 4, 4).putInt(value);
        return c;
    }

    public static void main(String[] args) throws Exception {
        Range r = new Range(1, 2);
        int ctorBefore = rangeCtorCalls, baseBefore = baseCtorCalls;
        byte[] bytes = write(r);
        Range.shared = "changed after write";
        Range back = (Range) read(bytes);
        System.out.println("fields|transient_after=" + back.cache + "|static_after=" + Range.shared + "|lo=" + back.lo + "|hi=" + back.hi);
        System.out.println("ctor|range_ctor_calls_during_read=" + (rangeCtorCalls - ctorBefore) + "|base_ctor_calls_during_read=" + (baseCtorCalls - baseBefore));

        Range forged = (Range) read(patchLastInt(bytes, 100));
        System.out.println("forged|lo=" + forged.lo + "|hi=" + forged.hi + "|invariant_holds=" + (forged.lo <= forged.hi));

        byte[] cb = write(new CheckedRange(1, 2));
        String checked;
        try { CheckedRange c = (CheckedRange) read(patchLastInt(cb, 100)); checked = "accepted lo=" + c.lo; }
        catch (InvalidObjectException e) { checked = "InvalidObjectException:" + e.getMessage(); }
        System.out.println("forged_checked|result=" + checked);

        Order o = new Order(1001, "Nguyen Van An", List.of(new Line("SKU-1", 2, 150000), new Line("SKU-2", 1, 99000), new Line("SKU-3", 5, 12000)));
        String json = "{\"id\":1001,\"customer\":\"Nguyen Van An\",\"lines\":[{\"sku\":\"SKU-1\",\"qty\":2,\"priceCents\":150000},"
                + "{\"sku\":\"SKU-2\",\"qty\":1,\"priceCents\":99000},{\"sku\":\"SKU-3\",\"qty\":5,\"priceCents\":12000}]}";
        byte[] ob = write(o);
        System.out.println("size|java_serialization_bytes=" + ob.length + "|json_bytes=" + json.getBytes(java.nio.charset.StandardCharsets.UTF_8).length
                + "|stream_mentions_class_names=" + new String(ob, java.nio.charset.StandardCharsets.ISO_8859_1).contains("SerialLab$Line"));
    }
}
