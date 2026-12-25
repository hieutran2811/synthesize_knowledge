package lab.tests;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;

// Two tests share a static list: the second passes only if the first ran before it.
public class OrderDependentTests {
    static final List<String> ITEMS = new ArrayList<>();
    public static final List<String> RAN = new ArrayList<>();

    @Test void a_addsItem() { RAN.add("a_addsItem"); ITEMS.add("x"); }

    @Test void b_seesOneItem() { RAN.add("b_seesOneItem"); assertEquals(1, ITEMS.size()); }

    @Test void c_independent() { RAN.add("c_independent"); assertEquals(2, 1 + 1); }

    public static void reset() { ITEMS.clear(); RAN.clear(); }
}
