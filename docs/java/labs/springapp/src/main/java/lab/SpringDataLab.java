package lab;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import jakarta.persistence.EntityManagerFactory;

// J28: Spring Data JPA (Spring Boot 4.2.1, Hibernate 7.4) on SQL Server 2022. Statement counts come from Hibernate
// statistics; SQL text from SqlRecorder. The SA password arrives on stdin and is never printed.
@SpringBootApplication
public class SpringDataLab {
    static String url(String db) { return "jdbc:sqlserver://localhost:1433;databaseName=" + db + ";encrypt=true;trustServerCertificate=true"; }
    static void out(String line) { System.out.println(line); System.out.flush(); }

    public static void main(String[] args) throws Exception {
        String pw = new BufferedReader(new InputStreamReader(System.in)).readLine().trim();
        try (Connection c = DriverManager.getConnection(url("master"), "sa", pw); Statement s = c.createStatement()) {
            s.execute("IF DB_ID('springlab') IS NULL CREATE DATABASE springlab");
        }
        SpringApplication app = new SpringApplication(SpringDataLab.class);
        app.setDefaultProperties(Map.of(
                "spring.datasource.url", url("springlab"),
                "spring.datasource.username", "sa",
                "spring.datasource.password", pw,
                "spring.jpa.hibernate.ddl-auto", "create",
                "spring.jpa.properties.hibernate.generate_statistics", "true",
                "spring.jpa.properties.hibernate.session_factory.statement_inspector", "lab.SqlRecorder",
                "spring.main.banner-mode", "off",
                "logging.level.root", "WARN"));
        try (ConfigurableApplicationContext ctx = app.run()) {
            new SpringDataLab().run(ctx);
        }
    }

    Statistics stats;
    TransactionTemplate tx, readOnlyTx;

    long[] measure(Runnable r) {
        stats.clear();
        SqlRecorder.SQL.clear();
        long t0 = System.nanoTime();
        r.run();
        return new long[]{stats.getPrepareStatementCount(), (System.nanoTime() - t0) / 1_000_000};
    }

    static String flat(String sql) { return sql.replaceAll("\\s+", " ").replace("|", "/").replace("=", " eq "); }

    void run(ConfigurableApplicationContext ctx) {
        stats = ctx.getBean(EntityManagerFactory.class).unwrap(SessionFactory.class).getStatistics();
        PlatformTransactionManager tm = ctx.getBean(PlatformTransactionManager.class);
        tx = new TransactionTemplate(tm);
        readOnlyTx = new TransactionTemplate(tm);
        readOnlyTx.setReadOnly(true);
        JdbcTemplate jdbc = ctx.getBean(JdbcTemplate.class);
        CustomerRepo customers = ctx.getBean(CustomerRepo.class);
        ProductRepo products = ctx.getBean(ProductRepo.class);
        TrackedProductRepo tracked = ctx.getBean(TrackedProductRepo.class);
        OrderRepo orders = ctx.getBean(OrderRepo.class);
        out("versions|spring_boot=" + org.springframework.boot.SpringBootVersion.getVersion() + "|hibernate=" + org.hibernate.Version.getVersionString()
                + "|spring_data_jpa=" + JpaPackage.version());

        // 1. save() with an id the application assigns vs Persistable vs a database-generated id.
        List<Product> ps = new ArrayList<>();
        List<TrackedProduct> tps = new ArrayList<>();
        List<Customer> cs = new ArrayList<>();
        for (int i = 0; i < 100; i++) { ps.add(new Product("SKU-" + i, "p" + i)); tps.add(new TrackedProduct("SKU-" + i, "p" + i)); cs.add(new Customer("c" + i)); }
        long[] a = measure(() -> products.saveAll(ps));
        String firstSql = SqlRecorder.SQL.isEmpty() ? "" : flat(SqlRecorder.SQL.get(0));
        long loadsAssigned = stats.getEntityLoadCount();
        long[] b = measure(() -> tracked.saveAll(tps));
        long[] c = measure(() -> customers.saveAll(cs));
        out("save|entities=100|assigned_id_statements=" + a[0] + "|assigned_id_entity_loads=" + loadsAssigned + "|persistable_statements=" + b[0]
                + "|identity_statements=" + c[0] + "|assigned_id_first_sql=" + firstSql.substring(0, Math.min(90, firstSql.length())));

        // Seed: 1,000 customers already partly there; 100,000 orders, 25% per status.
        jdbc.execute("INSERT INTO customer(name) SELECT TOP 900 CONCAT('c', n) FROM (SELECT ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) n FROM sys.all_objects) t");
        jdbc.execute("INSERT INTO purchase_order(status, total, customer_id) SELECT CHOOSE(n % 4 + 1, 'NEW', 'PAID', 'SHIPPED', 'CANCELLED'), n % 997 * 1000, n % 1000 + 1 "
                + "FROM (SELECT TOP 100000 ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) n FROM sys.all_objects a CROSS JOIN sys.all_objects b) t");
        out("seed|orders=" + jdbc.queryForObject("SELECT COUNT(*) FROM purchase_order", Long.class) + "|customers=" + jdbc.queryForObject("SELECT COUNT(*) FROM customer", Long.class));

        // 2. Page runs a count query, Slice fetches one extra row instead.
        PageRequest first = PageRequest.of(0, 20, Sort.by("id"));
        long[] p = measure(() -> orders.findByStatus("PAID", first));
        List<String> pageSql = new ArrayList<>(SqlRecorder.SQL);
        long[] s = measure(() -> orders.findSliceByStatus("PAID", first));
        List<String> sliceSql = new ArrayList<>(SqlRecorder.SQL);
        out("page_vs_slice|page_statements=" + p[0] + "|slice_statements=" + s[0]
                + "|page_has_count_query=" + pageSql.stream().anyMatch(q -> q.toLowerCase().matches(".*\\bcount(_big)?\\(.*")));
        for (String q : pageSql) out("@@sql_page@@" + flat(q));
        for (String q : sliceSql) out("@@sql_slice@@" + flat(q));

        // 3. Deep offset vs keyset, median of 5 runs each (25,000 PAID orders, last page).
        int lastPage = 1249;
        long offsetPage = median(() -> orders.findByStatus("PAID", PageRequest.of(lastPage, 20, Sort.by("id"))));
        long offsetSlice = median(() -> orders.findSliceByStatus("PAID", PageRequest.of(lastPage, 20, Sort.by("id"))));
        long firstPage = median(() -> orders.findSliceByStatus("PAID", first));
        Long boundary = orders.findSliceByStatus("PAID", PageRequest.of(lastPage - 1, 20, Sort.by("id"))).getContent().get(19).getId();
        long keyset = median(() -> orders.findTop20ByStatusAndIdGreaterThanOrderByIdAsc("PAID", boundary));
        List<Long> viaOffset = orders.findSliceByStatus("PAID", PageRequest.of(lastPage, 20, Sort.by("id"))).getContent().stream().map(PurchaseOrder::getId).toList();
        List<Long> viaKeyset = orders.findTop20ByStatusAndIdGreaterThanOrderByIdAsc("PAID", boundary).stream().map(PurchaseOrder::getId).toList();
        out("paging_depth|first_page_slice_us=" + firstPage + "|last_page_slice_us=" + offsetSlice + "|last_page_page_us=" + offsetPage
                + "|keyset_us=" + keyset + "|same_rows=" + viaOffset.equals(viaKeyset));

        // 4. N+1 on a derived query, fixed with @EntityGraph.
        long[] n1 = measure(() -> tx.executeWithoutResult(st -> orders.findFirst50ByStatusOrderByIdAsc("NEW").forEach(o -> o.getCustomer().getName())));
        long[] eg = measure(() -> tx.executeWithoutResult(st -> orders.withCustomer("NEW", PageRequest.of(0, 50)).forEach(o -> o.getCustomer().getName())));
        out("n_plus_1|orders=50|lazy_statements=" + n1[0] + "|entity_graph_statements=" + eg[0]);

        // 5. Interface projection selects only the projected columns.
        measure(() -> orders.findTotalsFirst20ByStatusOrderByIdAsc("NEW"));
        String projSql = SqlRecorder.SQL.isEmpty() ? "" : flat(SqlRecorder.SQL.get(0));
        out("projection|selects_status_column=" + projSql.contains("status,") + "|selects_customer_id=" + projSql.contains("customer_id"));
        out("@@sql_projection@@" + projSql);

        // 6. deleteAll loads then deletes one by one; deleteAllInBatch is one statement.
        long[] da = measure(() -> tracked.deleteAll());
        tracked.saveAll(tps.stream().map(t -> new TrackedProduct(t.sku, t.name)).toList());
        long[] db = measure(() -> tracked.deleteAllInBatch());
        out("delete_all|rows=100|deleteAll_statements=" + da[0] + "|deleteAllInBatch_statements=" + db[0]);

        // 7. A bulk @Modifying update bypasses the persistence context.
        Long id = orders.findFirst50ByStatusOrderByIdAsc("NEW").get(0).getId();
        String[] stale = new String[2];
        tx.executeWithoutResult(st -> {
            PurchaseOrder o = orders.findById(id).orElseThrow();
            orders.setStatus(id, "PAID");
            stale[0] = orders.findById(id).orElseThrow().getStatus();
        });
        tx.executeWithoutResult(st -> {
            orders.findById(id).orElseThrow();
            orders.setStatusAndClear(id, "SHIPPED");
            stale[1] = orders.findById(id).orElseThrow().getStatus();
        });
        out("modifying|seen_after_update_same_tx=" + stale[0] + "|seen_after_update_clear_automatically=" + stale[1]
                + "|in_database=" + jdbc.queryForObject("SELECT status FROM purchase_order WHERE id = ?", String.class, id));

        // 8. Dirty checking: a change to a managed entity is written at commit without save(); not in a read-only transaction.
        Long cid = customers.findAll(PageRequest.of(0, 1, Sort.by("id"))).getContent().get(0).getId();
        tx.executeWithoutResult(st -> customers.findById(cid).orElseThrow().setName("changed-in-rw"));
        String afterRw = jdbc.queryForObject("SELECT name FROM customer WHERE id = ?", String.class, cid);
        readOnlyTx.executeWithoutResult(st -> customers.findById(cid).orElseThrow().setName("changed-in-ro"));
        String afterRo = jdbc.queryForObject("SELECT name FROM customer WHERE id = ?", String.class, cid);
        out("dirty_checking|after_rw_tx_without_save=" + afterRw + "|after_readonly_tx=" + afterRo);
    }

    long median(Runnable r) {
        long[] t = new long[5];
        r.run();                                   // warm-up
        for (int i = 0; i < 5; i++) { long t0 = System.nanoTime(); r.run(); t[i] = (System.nanoTime() - t0) / 1_000; }
        java.util.Arrays.sort(t);
        return t[2];                               // microseconds
    }
}

final class JpaPackage {
    static String version() {
        Package p = org.springframework.data.jpa.repository.JpaRepository.class.getPackage();
        return String.valueOf(p.getImplementationVersion());
    }
}
