// J35: writes one Account (whichever version is on the class path) to the file given as argument
public class Write {
    public static void main(String[] args) throws Exception {
        try (var out = new java.io.ObjectOutputStream(new java.io.FileOutputStream(args[0]))) { out.writeObject(new Account()); }
        System.out.println("write|uid=" + java.io.ObjectStreamClass.lookup(Account.class).getSerialVersionUID());
    }
}
