package lab.util;

public class Text {
    public static String upper(String s) { return s.toUpperCase(); }
    public static String title(String s) { return Character.toUpperCase(s.charAt(0)) + s.substring(1); }   // new in 2.0
}
