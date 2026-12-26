package lab.app;

public class App {
    public static void main(String[] args) {
        String r;
        try { r = lab.liba.LibA.hello("an"); } catch (NoSuchMethodError e) { r = "NoSuchMethodError:" + e.getMessage(); }
        System.out.println("mediation|util_on_classpath=" + lab.util.Text.class.getProtectionDomain().getCodeSource().getLocation().getPath().replaceAll(".*/", "")
                + "|result=" + r.replace('|', '/'));
    }
}
