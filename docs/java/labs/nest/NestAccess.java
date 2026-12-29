// J33: an inner class reading a private field of its outer class.
// Compiled with --release 8, javac adds static access$NNN methods; from JDK 11 (JEP 181, nestmates) it does not.
public class NestAccess {
    private int secret = 42;

    class Inner {
        int peek() { return secret; }
    }

    public static void main(String[] args) {
        System.out.println("nest|peek=" + new NestAccess().new Inner().peek());
    }
}
