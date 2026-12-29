package lab.tests;

import static org.mockito.Mockito.when;

import lab.PriceClient;
import lab.PriceService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

// MockitoExtension uses strict stubs. A stub that is never used fails the test at the end. A stub called with another
// argument is reported differently depending on where the call is written: from code in another source file Mockito
// throws PotentialStubbingProblem at the call; from the test file itself it skips that check (it assumes test code).
@ExtendWith(MockitoExtension.class)
public class StrictStubsTests {
    public static volatile String sameFileReturned = "not_called";

    @Mock PriceService prices;

    @Test void unusedStub() {
        when(prices.priceOf("A")).thenReturn(100);
    }

    @Test void otherArgumentCalledInTestFile() {
        when(prices.priceOf("A")).thenReturn(100);
        sameFileReturned = String.valueOf(prices.priceOf("B"));
    }

    @Test void otherArgumentCalledFromProductionCode() {
        when(prices.priceOf("A")).thenReturn(100);
        new PriceClient(prices).quote("B");
    }

    @Test void stubUsed() {
        when(prices.priceOf("A")).thenReturn(100);
        if (new PriceClient(prices).quote("A") != 100) throw new AssertionError();
    }
}
