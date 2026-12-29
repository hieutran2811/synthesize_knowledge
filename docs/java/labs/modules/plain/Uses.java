// J38: a class-path program that uses java.sql and java.net.http; jdeps lists the modules it needs
public class Uses {
    public static void main(String[] args) {
        System.out.println(java.sql.Timestamp.valueOf("2026-12-26 00:00:00") + " " + java.net.http.HttpClient.Version.HTTP_2);
    }
}
