// J24: I/O costs and traps: unbuffered single-byte reads and writes, data still in a buffer, leaked file handles,
// direct buffer limit, deserialization filter. "direct" runs only the direct-memory part (run with a small -Xmx);
// "fdlimit" / "fdlimit-close" run only the open-file-limit part.
import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.BufferedWriter;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.ObjectInputFilter;
import java.io.ObjectInputStream;
import java.io.ObjectOutputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;

public class IoLab {
    static long openFds() throws Exception {
        try (Stream<Path> s = Files.list(Path.of("/proc/self/fd"))) { return s.count(); }
    }

    public static void main(String[] args) throws Exception {
        if (args.length > 0 && args[0].equals("direct")) {
            System.out.println("direct|max_heap_mb=" + Runtime.getRuntime().maxMemory() / (1024 * 1024));
            List<ByteBuffer> keep = new ArrayList<>();
            try {
                for (int i = 0; i < 64; i++) keep.add(ByteBuffer.allocateDirect(16 * 1024 * 1024));
                System.out.println("direct|allocated_mb=" + keep.size() * 16 + "|error=none");
            } catch (OutOfMemoryError e) {
                System.out.println("direct|allocated_mb=" + keep.size() * 16 + "|error=" + e.getMessage());
            }
            return;
        }

        if (args.length > 0 && args[0].startsWith("fdlimit")) {      // run with a low open-file limit (docker --ulimit nofile=128:128)
            Path p = Files.createTempFile("fd", ".txt");
            Files.writeString(p, "a\nb\n");
            boolean close = args[0].equals("fdlimit-close");
            int ok = 0;
            String error = "none";
            try {
                for (int i = 0; i < 2000; i++) {
                    if (close) { try (Stream<String> s = Files.lines(p)) { s.count(); } } else { Files.lines(p).count(); }
                    ok++;
                }
            } catch (Exception e) {
                error = e.getClass().getSimpleName() + ":" + String.valueOf(e.getMessage()).replace(p.toString(), "<file>").replace("|", "/").replace("=", ":");
            }
            System.out.println("fd_limit|close=" + close + "|completed_calls=" + ok + "|error=" + error);
            return;
        }

        Path f = Files.createTempFile("io", ".bin");
        int size = 4 * 1024 * 1024;
        byte[] data = new byte[size];
        for (int i = 0; i < size; i++) data[i] = (byte) i;
        Files.write(f, data);

        for (int round = 0; round < 3; round++) {
            long t0 = System.nanoTime(), sum1 = 0;
            try (InputStream in = new FileInputStream(f.toFile())) { int b; while ((b = in.read()) != -1) sum1 += b; }
            long tRaw = System.nanoTime() - t0;
            t0 = System.nanoTime(); long sum2 = 0;
            try (InputStream in = new BufferedInputStream(new FileInputStream(f.toFile()))) { int b; while ((b = in.read()) != -1) sum2 += b; }
            long tBuf = System.nanoTime() - t0;
            t0 = System.nanoTime(); long sum3 = 0;
            try (InputStream in = new FileInputStream(f.toFile())) {
                byte[] buf = new byte[8192]; int n;
                while ((n = in.read(buf)) != -1) for (int i = 0; i < n; i++) sum3 += buf[i] & 0xff;
            }
            long tArr = System.nanoTime() - t0;
            t0 = System.nanoTime(); long sum4 = 0;
            for (byte b : Files.readAllBytes(f)) sum4 += b & 0xff;
            long tAll = System.nanoTime() - t0;
            System.out.println("read|round=" + round + "|bytes=" + size + "|unbuffered_read_byte_ms=" + tRaw / 1_000_000
                    + "|buffered_read_byte_ms=" + tBuf / 1_000_000 + "|read_8k_array_ms=" + tArr / 1_000_000
                    + "|readAllBytes_ms=" + tAll / 1_000_000 + "|same=" + (sum1 == sum2 && sum2 == sum3 && sum3 == sum4));
        }

        Path w = Files.createTempFile("io", ".out");
        for (int round = 0; round < 2; round++) {
            long t0 = System.nanoTime();
            try (OutputStream out = new FileOutputStream(w.toFile())) { for (int i = 0; i < 1_000_000; i++) out.write(i); }
            long tRaw = System.nanoTime() - t0;
            t0 = System.nanoTime();
            try (OutputStream out = new BufferedOutputStream(new FileOutputStream(w.toFile()))) { for (int i = 0; i < 1_000_000; i++) out.write(i); }
            long tBuf = System.nanoTime() - t0;
            System.out.println("write|round=" + round + "|bytes=1000000|unbuffered_write_byte_ms=" + tRaw / 1_000_000 + "|buffered_write_byte_ms=" + tBuf / 1_000_000);
        }

        Path u = Files.createTempFile("io", ".txt");
        BufferedWriter bw = Files.newBufferedWriter(u, StandardCharsets.UTF_8);
        bw.write("x".repeat(100));
        long beforeClose = Files.size(u);
        bw.close();
        System.out.println("unflushed|written_chars=100|file_size_before_close=" + beforeClose + "|file_size_after_close=" + Files.size(u));

        Path lines = Files.createTempFile("io", ".csv");
        Files.writeString(lines, "a\nb\nc\n");
        System.gc(); Thread.sleep(300);
        long fd0 = openFds();
        for (int i = 0; i < 500; i++) { long c = Files.lines(lines).count(); }          // stream never closed
        long fd1 = openFds();
        System.gc(); Thread.sleep(500);                                                 // the Cleaner closes unreachable channels
        long fd2 = openFds();
        for (int i = 0; i < 500; i++) { try (Stream<String> s = Files.lines(lines)) { s.count(); } }
        long fd3 = openFds();
        System.out.println("fd_leak|calls=500|open_right_after_loop_without_close=" + (fd1 - fd0) + "|open_after_gc=" + (fd2 - fd0)
                + "|added_with_try_with_resources=" + (fd3 - fd2));

        // Deserialization filter: allow only java.lang and java.util, so a payload of another class is rejected.
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        try (ObjectOutputStream oos = new ObjectOutputStream(bos)) { oos.writeObject(new java.util.Date(0)); oos.writeObject(new StringBuilder("x")); }
        String withFilter;
        try (ObjectInputStream ois = new ObjectInputStream(new ByteArrayInputStream(bos.toByteArray()))) {
            ois.setObjectInputFilter(ObjectInputFilter.Config.createFilter("java.util.Date;!*"));
            Object first = ois.readObject();
            try { ois.readObject(); withFilter = "second=accepted"; }
            catch (java.io.InvalidClassException e) { withFilter = "second=rejected|message=" + e.getMessage().replace("|", "/").replace("=", ":"); }
            System.out.println("serial_filter|first=" + first.getClass().getSimpleName() + "|" + withFilter);
        }
    }
}
