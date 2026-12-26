// J30: compiled against Plugin v2, run with OldPlugin compiled against v1
public class App {
    public static void main(String[] args) {
        Plugin p = new OldPlugin();
        System.out.println("evolve|name=" + p.name() + "|describe=" + p.describe());
        String v;
        try { v = p.version(); } catch (AbstractMethodError e) { v = "AbstractMethodError"; }
        System.out.println("evolve|version=" + v);
    }
}
