package lab.tests;

import java.util.HashSet;
import java.util.Set;
import org.junit.jupiter.api.Test;

// JUnit creates a new instance of the test class for every test method (default lifecycle).
public class LifecycleTests {
    public static final Set<Integer> INSTANCES = new HashSet<>();
    public static int maxCounter;
    int counter;

    @Test void first() { record(); }
    @Test void second() { record(); }
    @Test void third() { record(); }

    void record() { counter++; INSTANCES.add(System.identityHashCode(this)); maxCounter = Math.max(maxCounter, counter); }
}
