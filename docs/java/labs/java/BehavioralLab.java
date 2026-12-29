// J48: behavioral patterns on JDK 21: observer leaks (strong listeners), lost weak listeners, a throwing listener
// stopping the rest, and the cost of a sealed-type pattern switch by case position vs a virtual call.
import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Consumer;

public class BehavioralLab {
    static class Bus {
        final List<Consumer<String>> listeners = new ArrayList<>();
        Runnable subscribe(Consumer<String> l) { listeners.add(l); return () -> listeners.remove(l); }
        void publish(String e) { for (Consumer<String> l : listeners) l.accept(e); }
    }

    static class WeakBus {
        final List<WeakReference<Consumer<String>>> listeners = new ArrayList<>();
        void subscribe(Consumer<String> l) { listeners.add(new WeakReference<>(l)); }
        int publish(String e) {
            int delivered = 0;
            for (WeakReference<Consumer<String>> r : listeners) { Consumer<String> l = r.get(); if (l != null) { l.accept(e); delivered++; } }
            return delivered;
        }
    }

    static class Screen {
        final byte[] state = new byte[256 * 1024];
        final AtomicInteger received = new AtomicInteger();
        void onEvent(String e) { received.incrementAndGet(); }
    }

    sealed interface Shape permits S0, S1, S2, S3, S4, S5, S6, S7 { int id(); }
    record S0() implements Shape { public int id() { return 0; } }
    record S1() implements Shape { public int id() { return 1; } }
    record S2() implements Shape { public int id() { return 2; } }
    record S3() implements Shape { public int id() { return 3; } }
    record S4() implements Shape { public int id() { return 4; } }
    record S5() implements Shape { public int id() { return 5; } }
    record S6() implements Shape { public int id() { return 6; } }
    record S7() implements Shape { public int id() { return 7; } }

    static int bySwitch(Shape s) {
        return switch (s) {
            case S0 x -> 0; case S1 x -> 1; case S2 x -> 2; case S3 x -> 3;
            case S4 x -> 4; case S5 x -> 5; case S6 x -> 6; case S7 x -> 7;
        };
    }

    static double nsPerOp(Shape[] data, boolean useSwitch) {
        long sum = 0, t0 = 0;
        for (int round = 0; round < 6; round++) {          // first rounds warm up the JIT; the last one is timed
            if (round == 5) t0 = System.nanoTime();
            for (int r = 0; r < 20; r++) for (Shape s : data) sum += useSwitch ? bySwitch(s) : s.id();
        }
        double ns = (System.nanoTime() - t0) / (20.0 * data.length);
        if (sum == 42) System.out.print("");
        return ns;
    }

    static int alive(List<WeakReference<Screen>> refs) {
        for (int i = 0; i < 3; i++) System.gc();
        int n = 0;
        for (WeakReference<Screen> r : refs) if (r.get() != null) n++;
        return n;
    }

    public static void main(String[] args) {
        // 1. Strong listeners: screens that subscribed are kept alive by the bus after the app drops them.
        Bus bus = new Bus();
        List<WeakReference<Screen>> refs = new ArrayList<>();
        List<Runnable> unsubscribe = new ArrayList<>();
        for (int i = 0; i < 50; i++) { Screen s = new Screen(); refs.add(new WeakReference<>(s)); unsubscribe.add(bus.subscribe(s::onEvent)); }
        int leaked = alive(refs);
        unsubscribe.forEach(Runnable::run);
        int stillHeld = alive(refs);      // the unsubscribe handles themselves still capture each listener
        unsubscribe.clear();
        System.out.println("observer_leak screens=50 alive_after_dropping_refs=" + leaked + " alive_after_unsubscribe_handles_kept=" + stillHeld
                + " alive_after_handles_dropped=" + alive(refs));

        // 2. Weak listeners: the method reference itself is only weakly reachable, so it disappears while the screen lives.
        WeakBus weak = new WeakBus();
        List<Screen> kept = new ArrayList<>();
        for (int i = 0; i < 50; i++) { Screen s = new Screen(); kept.add(s); weak.subscribe(s::onEvent); }
        int before = weak.publish("e1");
        for (int i = 0; i < 3; i++) System.gc();
        int after = weak.publish("e2");
        System.out.println("weak_listeners screens_still_referenced=" + kept.size() + " delivered_before_gc=" + before + " delivered_after_gc=" + after);

        // 3. One throwing listener in a plain loop stops the ones after it, and the publisher gets the exception.
        Bus plain = new Bus();
        List<String> ran = new ArrayList<>();
        plain.subscribe(e -> ran.add("A"));
        plain.subscribe(e -> { ran.add("B"); throw new IllegalStateException("listener B failed"); });
        plain.subscribe(e -> ran.add("C"));
        String publisherSaw;
        try { plain.publish("order-1"); publisherSaw = "nothing"; } catch (RuntimeException e) { publisherSaw = e.getClass().getSimpleName(); }
        System.out.println("listener_failure ran=" + String.join(",", ran) + " publisher_saw=" + publisherSaw);

        // 4. Pattern switch over 8 sealed records vs a virtual call.
        int n = 200_000;
        Shape[] first = new Shape[n], last = new Shape[n], mixed = new Shape[n];
        Shape[] all = {new S0(), new S1(), new S2(), new S3(), new S4(), new S5(), new S6(), new S7()};
        java.util.Random rnd = new java.util.Random(1);
        for (int i = 0; i < n; i++) { first[i] = all[0]; last[i] = all[7]; mixed[i] = all[rnd.nextInt(8)]; }
        System.out.printf("dispatch switch_first_ns=%.2f switch_last_ns=%.2f switch_mixed_ns=%.2f virtual_first_ns=%.2f virtual_last_ns=%.2f virtual_mixed_ns=%.2f%n",
                nsPerOp(first, true), nsPerOp(last, true), nsPerOp(mixed, true), nsPerOp(first, false), nsPerOp(last, false), nsPerOp(mixed, false));
    }
}
