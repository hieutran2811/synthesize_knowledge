// J35: reads the Account written by Write, with whichever version is now on the class path
public class Read {
    public static void main(String[] args) throws Exception {
        long localUid = java.io.ObjectStreamClass.lookup(Account.class).getSerialVersionUID();
        try (var in = new java.io.ObjectInputStream(new java.io.FileInputStream(args[0]))) {
            Object o = in.readObject();
            java.lang.reflect.Field f = null;
            try { f = Account.class.getDeclaredField("currency"); } catch (NoSuchFieldException e) { }
            System.out.println("read|local_uid=" + localUid + "|result=ok|currency=" + (f == null ? "absent" : f.get(o)));
        } catch (java.io.InvalidClassException e) {
            System.out.println("read|local_uid=" + localUid + "|result=InvalidClassException|message=" + e.getMessage().replace('|', '/').replace("=", ":"));
        }
    }
}
