// J32: compiled against Status v1, then run with Status v2 on the class path.
public class App {
    static String statement(Status s) {
        switch (s) {
            case NEW: return "new";
            case PAID: return "paid";
            case SHIPPED: return "shipped";
            default: return "default";
        }
    }

    static String expression(Status s) {
        return switch (s) {          // exhaustive for v1, so javac needs no default (it adds a hidden one that throws)
            case NEW -> "new";
            case PAID -> "paid";
            case SHIPPED -> "shipped";
        };
    }

    public static void main(String[] args) {
        int storedOrdinalOfPaid = 1;     // what an @Enumerated(ORDINAL) column holds for PAID under v1
        System.out.println("evolve|paid_via_switch=" + statement(Status.PAID) + "|ordinal_PAID_now=" + Status.PAID.ordinal()
                + "|stored_ordinal_1_now_means=" + Status.values()[storedOrdinalOfPaid]);
        Status last = Status.values()[Status.values().length - 1];
        String e;
        try { e = expression(last); } catch (Throwable t) { e = t.getClass().getSimpleName(); }
        System.out.println("evolve_last|constant=" + last + "|statement_switch=" + statement(last) + "|expression_switch=" + e);
    }
}
