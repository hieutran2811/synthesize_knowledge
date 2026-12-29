package lab;

import java.io.*;
import java.sql.*;

/** Connection settings shared by the labs; the password arrives on stdin, never on the command line. */
final class Db {
    static String password;
    static String url(String db, String extra) {
        return "jdbc:sqlserver://localhost:1433;databaseName=" + db + ";encrypt=true;trustServerCertificate=true" + (extra == null ? "" : ";" + extra);
    }
    static void readPassword() throws IOException { password = new BufferedReader(new InputStreamReader(System.in)).readLine().trim(); }
    static Connection open(String db, String extra) throws SQLException { return DriverManager.getConnection(url(db, extra), "sa", password); }
    static void exec(Connection c, String sql) throws SQLException { try (Statement s = c.createStatement()) { s.execute(sql); } }
    static long scalar(Connection c, String sql) throws SQLException {
        try (Statement s = c.createStatement(); ResultSet r = s.executeQuery(sql)) { r.next(); return r.getLong(1); }
    }
    static void out(String line) { System.out.println(line); System.out.flush(); }
}
