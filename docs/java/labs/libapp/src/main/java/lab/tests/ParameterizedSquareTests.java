package lab.tests;

import static org.junit.jupiter.api.Assertions.assertEquals;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

// One method, three rows: three test executions in the report.
public class ParameterizedSquareTests {
    @ParameterizedTest
    @CsvSource({"1,1", "2,4", "3,9"})
    void square(int x, int expected) { assertEquals(expected, x * x); }
}
