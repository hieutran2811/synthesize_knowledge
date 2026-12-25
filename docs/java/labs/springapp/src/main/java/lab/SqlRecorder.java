package lab;

import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import org.hibernate.resource.jdbc.spi.StatementInspector;

// Records every SQL statement Hibernate prepares, so the lab can print the exact SQL Spring Data generated.
public class SqlRecorder implements StatementInspector {
    static final List<String> SQL = new CopyOnWriteArrayList<>();

    @Override public String inspect(String sql) { SQL.add(sql); return sql; }
}
