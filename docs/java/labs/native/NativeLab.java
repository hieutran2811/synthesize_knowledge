import java.nio.file.Files;
import java.nio.file.Path;

// J39: the same program on the JVM and as a GraalVM native image.
//   NativeLab hello              -> prints the VM name and the peak resident memory (VmHWM)
//   NativeLab reflect <class>    -> loads a class whose name arrives at run time
public class NativeLab {
    public static class Target { public Target() { } }

    static long peakRssKb() {
        try {
            for (String line : Files.readAllLines(Path.of("/proc/self/status")))
                if (line.startsWith("VmHWM:")) return Long.parseLong(line.replaceAll("\\D+", ""));
        } catch (Exception e) { }
        return -1;
    }

    public static void main(String[] args) {
        String mode = args.length > 0 ? args[0] : "hello";
        String reflect = "-";
        if (mode.equals("reflect")) {
            try { reflect = "created_" + Class.forName(args[1]).getDeclaredConstructor().newInstance().getClass().getSimpleName(); }
            catch (Exception e) { reflect = e.getClass().getSimpleName(); }
        }
        System.out.println("native|mode=" + mode + "|reflect=" + reflect + "|vm=" + System.getProperty("java.vm.name") + "|peak_rss_kb=" + peakRssKb());
    }
}
