package lab.tests;

import static org.mockito.Mockito.when;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

// MockitoExtension uses strict stubs: unused stubs and stubs called with other arguments fail the test.
@ExtendWith(MockitoExtension.class)
public class StrictStubsTests {
    public interface PriceService { int priceOf(String sku); }

    @Mock PriceService prices;

    @Test void unusedStub() {
        when(prices.priceOf("A")).thenReturn(100);
    }

    @Test void stubCalledWithOtherArgument() {
        when(prices.priceOf("A")).thenReturn(100);
        prices.priceOf("B");
    }

    @Test void stubUsed() {
        when(prices.priceOf("A")).thenReturn(100);
        if (prices.priceOf("A") != 100) throw new AssertionError();
    }
}
