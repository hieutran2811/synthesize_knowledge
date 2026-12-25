// J20: compact strings, concatenation cost, identity vs equality, UTF-16 length, Unicode normalization,
// locale-sensitive case mapping, split edge cases, regex backtracking and Pattern reuse.
import java.lang.management.ManagementFactory;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

public class StringLab {
    static final com.sun.management.ThreadMXBean MX = (com.sun.management.ThreadMXBean) ManagementFactory.getThreadMXBean();
    static long alloc() { return MX.getThreadAllocatedBytes(Thread.currentThread().threadId()); }
    static volatile Object sink;

    public static void main(String[] args) {
        // 1. Compact strings: a String of 1,000 Latin-1 chars vs the same with one non-Latin-1 char ("ệ").
        char[] latin = new char[1000];
        java.util.Arrays.fill(latin, 'a');
        char[] viet = latin.clone();
        viet[999] = 'ệ';
        for (int round = 0; round < 3; round++) {
            long a0 = alloc(); sink = new String(latin); long al = alloc() - a0;
            a0 = alloc(); sink = new String(viet); long av = alloc() - a0;
            System.out.println("compact|round=" + round + "|latin1_1000_bytes=" + al + "|one_vietnamese_char_1000_bytes=" + av);
        }

        // 2. Concatenation in a loop: s += i copies the whole string each time.
        for (int n : new int[]{10_000, 20_000, 40_000}) {
            long t0 = System.nanoTime(), a0 = alloc();
            String s = "";
            for (int i = 0; i < n; i++) s += (char) ('a' + i % 26);
            long tc = System.nanoTime() - t0, ac = alloc() - a0;
            t0 = System.nanoTime(); a0 = alloc();
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < n; i++) sb.append((char) ('a' + i % 26));
            String b = sb.toString();
            long tb = System.nanoTime() - t0, ab = alloc() - a0;
            System.out.println("concat|n=" + n + "|plus_ms=" + tc / 1_000_000 + "|plus_bytes=" + ac
                    + "|builder_us=" + tb / 1_000 + "|builder_bytes=" + ab + "|same=" + s.equals(b));
        }

        // 3. == compares references. Compile-time constants are folded and interned; runtime concatenation is not.
        String ab = "ab";
        final String fa = "a";
        String va = "a";
        String folded = fa + "b";
        String runtime = va + "b";
        System.out.println("identity|literal_eq_folded_constant=" + (ab == folded) + "|literal_eq_runtime_concat=" + (ab == runtime)
                + "|equals_runtime=" + ab.equals(runtime) + "|literal_eq_intern=" + (ab == runtime.intern()));

        // 4. length() counts UTF-16 code units; the same visible text can have two encodings (NFC vs NFD).
        String emoji = "😀";
        String nfc = Normalizer.normalize("Việt", Normalizer.Form.NFC);
        String nfd = Normalizer.normalize("Việt", Normalizer.Form.NFD);
        System.out.println("unicode|emoji_length=" + emoji.length() + "|emoji_code_points=" + emoji.codePointCount(0, emoji.length())
                + "|nfc_length=" + nfc.length() + "|nfd_length=" + nfd.length() + "|nfc_equals_nfd=" + nfc.equals(nfd)
                + "|equal_after_normalize=" + Normalizer.normalize(nfd, Normalizer.Form.NFC).equals(nfc)
                + "|emoji_substring_0_1_is_lone_surrogate=" + Character.isSurrogate(emoji.substring(0, 1).charAt(0)));

        // 5. Case mapping depends on the locale.
        String tr = "title".toUpperCase(Locale.forLanguageTag("tr"));
        System.out.println("case|turkish_upper=" + tr + "|equals_TITLE=" + tr.equals("TITLE")
                + "|root_upper=" + "title".toUpperCase(Locale.ROOT) + "|default_locale=" + Locale.getDefault().toLanguageTag());

        // 6. split takes a regex and drops trailing empty strings.
        System.out.println("split|dot_regex_parts=" + "a.b.c".split(".").length + "|quoted_dot_parts=" + "a.b.c".split(Pattern.quote(".")).length
                + "|trailing_empties_dropped=" + "a,b,,".split(",").length + "|limit_minus_1_keeps=" + "a,b,,".split(",", -1).length);

        // 7. Catastrophic backtracking. JDK 9+ memoizes unbounded group loops, so the textbook (a+)+b is fast;
        //    a bounded repetition of an ambiguous group still explodes. The possessive \\w++ removes the ambiguity.
        Pattern classic = Pattern.compile("(a+)+b");
        Pattern bad = Pattern.compile("(\\w+,?){1,50}$");
        Pattern fixed = Pattern.compile("(\\w++,?){1,50}$");
        for (int n : new int[]{20, 22, 24, 26}) {
            String in = "a".repeat(n) + "!";
            long t0 = System.nanoTime();
            boolean mc = classic.matcher("a".repeat(n)).matches();
            long tc = System.nanoTime() - t0;
            t0 = System.nanoTime();
            boolean mb = bad.matcher(in).find();
            long tb = System.nanoTime() - t0;
            t0 = System.nanoTime();
            boolean mf = fixed.matcher(in).find();
            long tf = System.nanoTime() - t0;
            System.out.println("backtrack|n=" + n + "|classic_nested_plus_ms=" + tc / 1_000_000 + "|bounded_group_ms=" + tb / 1_000_000
                    + "|possessive_ms=" + tf / 1_000_000 + "|same=" + (mb == mf) + "|matched=" + mb + "|classic_matched=" + mc);
        }

        // 8. String.matches compiles the regex on every call; a precompiled Pattern does not.
        List<String> inputs = new ArrayList<>();
        for (int i = 0; i < 200_000; i++) inputs.add("user" + i + "@example.com");
        Pattern email = Pattern.compile("[\\w.]+@[\\w.]+\\.[a-z]{2,}");
        for (int round = 0; round < 3; round++) {
            long t0 = System.nanoTime(), a0 = alloc();
            int c1 = 0; for (String s : inputs) if (s.matches("[\\w.]+@[\\w.]+\\.[a-z]{2,}")) c1++;
            long tm = System.nanoTime() - t0, am = alloc() - a0;
            t0 = System.nanoTime(); a0 = alloc();
            int c2 = 0; for (String s : inputs) if (email.matcher(s).matches()) c2++;
            long tp = System.nanoTime() - t0, ap = alloc() - a0;
            System.out.println("pattern|round=" + round + "|inputs=" + inputs.size() + "|string_matches_ms=" + tm / 1_000_000 + "|string_matches_bytes=" + am
                    + "|precompiled_ms=" + tp / 1_000_000 + "|precompiled_bytes=" + ap + "|same=" + (c1 == c2 && c1 == inputs.size()));
        }
    }
}
