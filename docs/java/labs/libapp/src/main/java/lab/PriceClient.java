package lab;

// J27: "production" code in its own source file. Mockito's strict stubs treat a call from another source file
// differently from a call written in the test file itself.
public final class PriceClient {
    private final PriceService prices;
    public PriceClient(PriceService prices) { this.prices = prices; }
    public int quote(String sku) { return prices.priceOf(sku); }
}
