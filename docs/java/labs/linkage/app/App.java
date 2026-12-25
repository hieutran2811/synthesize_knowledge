// J25 linkage: compiled against Greeter v2, then run with v2, with v1, and with no Greeter at all.
public class App {
    public static void main(String[] args) {
        System.out.println("linkage|step=started");
        String step = "hello";
        try {
            System.out.println("linkage|step=hello|value=" + Greeter.hello().replace(" ", "_"));
            step = "hi";
            System.out.println("linkage|step=hi|value=" + Greeter.hi().replace(" ", "_"));
        } catch (LinkageError e) {
            System.out.println("linkage|step=" + step + "|error=" + e.getClass().getSimpleName() + ":" + String.valueOf(e.getMessage()).replace("|", "/").replace("=", ":").replace(" ", "_"));
        }
        try {
            Class.forName("NotOnTheClasspath");
        } catch (ClassNotFoundException e) {
            System.out.println("linkage|step=forName|error=" + e.getClass().getSimpleName());
        }
    }
}
