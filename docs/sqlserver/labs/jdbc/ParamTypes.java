// Lab L17: which SQL type does mssql-jdbc send for a String parameter?
//
// Run by docs/sqlserver/labs/run_lab.py inside an eclipse-temurin container that shares the network
// namespace of the lab SQL Server container (so localhost:1433, no published port). The SA password
// is read from stdin, never from argv or the environment. Usage (single-file source launcher, JDK 11+):
//   java -cp mssql-jdbc.jar ParamTypes.java <database>   < password-on-stdin
//
// For each case the statement text carries a marker comment, so the server-side cached text shows the
// parameter declaration the driver sent, e.g. "(@P0 nvarchar(4000))SELECT ...", and
// sys.dm_exec_query_stats gives the logical reads of that plan.
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Types;

public class ParamTypes {
    static final String CODE = "C0004242";

    public static void main(String[] args) throws Exception {
        String db = args[0];
        String pw = new BufferedReader(new InputStreamReader(System.in)).readLine();
        String base = "jdbc:sqlserver://localhost:1433;databaseName=" + db + ";encrypt=true;trustServerCertificate=true";
        System.out.println("driver=" + com.microsoft.sqlserver.jdbc.SQLServerDriver.class.getPackage().getImplementationVersion());

        run(base, pw, "setString_default", (ps) -> ps.setString(1, CODE));
        run(base, pw, "setNString_default", (ps) -> ps.setNString(1, CODE));
        run(base, pw, "setObject_VARCHAR_default", (ps) -> ps.setObject(1, CODE, Types.VARCHAR));
        run(base + ";sendStringParametersAsUnicode=false", pw, "setString_unicode_false", (ps) -> ps.setString(1, CODE));
        run(base + ";sendStringParametersAsUnicode=false", pw, "setNString_unicode_false", (ps) -> ps.setNString(1, CODE));

        // Round trip of a Vietnamese string into an NVARCHAR column (database collation uses code page 1252).
        String vi = "Nguy\u1ec5n Th\u1ecb H\u1eb1ng";
        roundTrip(base, pw, "setString_default", vi, false);
        roundTrip(base + ";sendStringParametersAsUnicode=false", pw, "setString_unicode_false", vi, false);
        roundTrip(base + ";sendStringParametersAsUnicode=false", pw, "setNString_unicode_false", vi, true);

        try (Connection c = DriverManager.getConnection(base, "sa", pw);
             PreparedStatement ps = c.prepareStatement(
                 "SELECT SUBSTRING(t.text, 1, 200), qs.execution_count, qs.last_logical_reads "
               + "FROM sys.dm_exec_query_stats qs CROSS APPLY sys.dm_exec_sql_text(qs.sql_handle) t "
               + "WHERE t.text LIKE '%/*L17:%' AND t.text NOT LIKE '%dm_exec_query_stats%' ORDER BY t.text");
             ResultSet rs = ps.executeQuery()) {
            while (rs.next()) {
                System.out.println("plan|" + rs.getString(1).replace('\n', ' ') + "|exec=" + rs.getLong(2) + "|reads=" + rs.getLong(3));
            }
        }
    }

    interface Binder { void bind(PreparedStatement ps) throws Exception; }

    static void roundTrip(String url, String pw, String label, String value, boolean nstring) throws Exception {
        try (Connection c = DriverManager.getConnection(url, "sa", pw)) {
            try (PreparedStatement ps = c.prepareStatement("INSERT dbo.Names (Label, Val) VALUES (?, ?)")) {
                ps.setString(1, label);
                if (nstring) ps.setNString(2, value); else ps.setString(2, value);
                ps.executeUpdate();          // no exception means the server accepted the row
            }
            try (PreparedStatement ps = c.prepareStatement("SELECT Val, UNICODE(SUBSTRING(Val, 5, 1)) FROM dbo.Names WHERE Label = ?")) {
                ps.setString(1, label);
                try (ResultSet rs = ps.executeQuery()) {
                    rs.next();
                    String back = rs.getString(1);
                    System.out.println("roundtrip|" + label + "|equal=" + value.equals(back) + "|char5_code=" + rs.getInt(2)
                        + "|question_marks=" + back.chars().filter(ch -> ch == '?').count());
                }
            }
        }
    }

    static void run(String url, String pw, String label, Binder b) throws Exception {
        try (Connection c = DriverManager.getConnection(url, "sa", pw);
             PreparedStatement ps = c.prepareStatement("SELECT CustomerID FROM dbo.Customers WHERE Code = ? /*L17:" + label + "*/")) {
            for (int i = 0; i < 3; i++) {          // several executions so the plan is cached and reused
                b.bind(ps);
                try (ResultSet rs = ps.executeQuery()) {
                    int n = 0;
                    while (rs.next()) n++;
                    if (i == 0) System.out.println("case|" + label + "|rows=" + n);
                }
            }
        }
    }
}
