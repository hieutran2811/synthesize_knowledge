// J24 (part 2): default charset and file-name encoding on JDK 11 vs 21, with and without a UTF-8 locale.
// Must compile on JDK 11.
import java.io.FileReader;
import java.io.FileWriter;
import java.io.Writer;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.InvalidPathException;
import java.nio.file.Path;
import java.nio.file.Paths;

public class CharsetLab {
    public static void main(String[] args) throws Exception {
        String text = "Tiếng Việt";
        Path f = Files.createTempFile("cs", ".txt");
        try (Writer w = new FileWriter(f.toFile())) { w.write(text); }           // default charset
        byte[] raw = Files.readAllBytes(f);
        String asUtf8 = new String(raw, StandardCharsets.UTF_8);
        char[] buf = new char[64];
        int n;
        try (FileReader r = new FileReader(f.toFile())) { n = r.read(buf); }    // default charset again
        String roundTrip = new String(buf, 0, Math.max(n, 0));
        String pathResult;
        try {
            Path p = Paths.get("/tmp", "Tiếng.txt");
            Files.writeString(p, "x");
            pathResult = "created";
        } catch (InvalidPathException e) {
            pathResult = "InvalidPathException";
        }
        System.out.println("charset|java=" + System.getProperty("java.specification.version")
                + "|lc_all=" + System.getenv("LC_ALL") + "|lang=" + System.getenv("LANG")
                + "|default_charset=" + Charset.defaultCharset()
                + "|file_encoding=" + System.getProperty("file.encoding")
                + "|sun_jnu_encoding=" + System.getProperty("sun.jnu.encoding")
                + "|bytes_written=" + raw.length
                + "|read_back_as_utf8_equals=" + asUtf8.equals(text)
                + "|default_round_trip_equals=" + roundTrip.equals(text)
                + "|vietnamese_file_name=" + pathResult);
    }
}
