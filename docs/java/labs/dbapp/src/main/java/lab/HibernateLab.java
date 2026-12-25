package lab;

import jakarta.persistence.*;
import java.sql.*;
import java.util.*;
import org.hibernate.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.annotations.Nationalized;
import org.hibernate.cfg.Configuration;
import org.hibernate.stat.Statistics;
import org.hibernate.type.SqlTypes;

/** J12: N+1 and its fixes, insert batching with IDENTITY vs SEQUENCE, and string parameter types sent by real Hibernate. */
public class HibernateLab {
    @Entity(name = "Customer") @Table(name = "Customer")
    public static class Customer {
        @Id Integer id;
        @Nationalized @Column(length = 50) String name;          // NVARCHAR(50), bound with setNString
        Customer() {} Customer(int id, String name) { this.id = id; this.name = name; }
        public String getName() { return name; }        // proxies intercept methods, not fields
    }
    @Entity(name = "PurchaseOrder") @Table(name = "PurchaseOrder")
    public static class PurchaseOrder {
        @Id Integer id;
        @ManyToOne(fetch = FetchType.LAZY) Customer customer;
        int amount;
        PurchaseOrder() {} PurchaseOrder(int id, Customer c, int amount) { this.id = id; this.customer = c; this.amount = amount; }
        public Customer getCustomer() { return customer; }
    }
    @Entity(name = "EventIdentity") @Table(name = "EventIdentity")
    public static class EventIdentity { @Id @GeneratedValue(strategy = GenerationType.IDENTITY) Long id; String payload; }
    @Entity(name = "EventSequence") @Table(name = "EventSequence")
    public static class EventSequence {
        @Id @GeneratedValue(strategy = GenerationType.SEQUENCE, generator = "ev_seq") @SequenceGenerator(name = "ev_seq", sequenceName = "ev_seq", allocationSize = 50) Long id;
        String payload;
    }
    @Entity(name = "ProductPlain") @Table(name = "ProductPlain")
    public static class ProductPlain { @Id Integer id; @Column(columnDefinition = "VARCHAR(20)") String code; }
    @Entity(name = "ProductTyped") @Table(name = "ProductTyped")
    public static class ProductTyped { @Id Integer id; @JdbcTypeCode(SqlTypes.VARCHAR) @Column(columnDefinition = "VARCHAR(20)") String code; }
    @Entity(name = "Note") @Table(name = "Note")
    public static class Note { @Id Integer id; @Column(columnDefinition = "NVARCHAR(50)") String text; }   // NVARCHAR column, NOT marked @Nationalized

    static SessionFactory factory(boolean create, String jdbcExtra, Map<String, String> props) {
        Configuration cfg = new Configuration();
        for (Class<?> c : List.of(Customer.class, PurchaseOrder.class, EventIdentity.class, EventSequence.class, ProductPlain.class, ProductTyped.class, Note.class))
            cfg.addAnnotatedClass(c);
        cfg.setProperty("hibernate.connection.url", Db.url("LabJava", jdbcExtra));
        cfg.setProperty("hibernate.connection.username", "sa");
        cfg.setProperty("hibernate.connection.password", Db.password);
        cfg.setProperty("hibernate.hbm2ddl.auto", create ? "create" : "none");
        cfg.setProperty("hibernate.generate_statistics", "true");
        props.forEach(cfg::setProperty);
        return cfg.buildSessionFactory();
    }

    static long statements(SessionFactory sf, java.util.function.Consumer<Session> work) {
        Statistics st = sf.getStatistics(); st.clear();
        try (Session s = sf.openSession()) { work.accept(s); }
        return st.getPrepareStatementCount();
    }

    static void nPlusOne(SessionFactory sf, String label) {
        long n = statements(sf, s -> {
            List<PurchaseOrder> os = s.createQuery("from PurchaseOrder o where o.id <= 100 order by o.id", PurchaseOrder.class).list();
            int len = 0; for (PurchaseOrder o : os) len += o.getCustomer().getName().length();
        });
        Db.out("nplus1|variant=" + label + "|orders=100|distinct_customers=100|statements=" + n);
    }

    static String paramDecl(String marker) throws SQLException {
        try (Connection c = Db.open("LabJava", null); Statement s = c.createStatement();
             ResultSet r = s.executeQuery("SELECT TOP 1 SUBSTRING(st.text, 1, 60) FROM sys.dm_exec_query_stats qs CROSS APPLY sys.dm_exec_sql_text(qs.sql_handle) st "
                 + "WHERE st.text LIKE '%" + marker + "%' AND st.text NOT LIKE '%dm_exec%' ORDER BY qs.last_execution_time DESC")) {
            return r.next() ? r.getString(1).replace('|', '/').replaceAll("\\s+", " ") : "not-found";
        }
    }

    public static void main(String[] a) throws Exception {
        Db.readPassword();
        try (Connection c = Db.open("master", null)) { Db.exec(c, "IF DB_ID('LabJava') IS NULL CREATE DATABASE LabJava"); }

        try (SessionFactory sf = factory(true, null, Map.of())) {
            try (Session s = sf.openSession()) {
                Transaction tx = s.beginTransaction();
                for (int i = 1; i <= 100; i++) s.persist(new Customer(i, "Khách " + i));
                for (int i = 1; i <= 1000; i++) s.persist(new PurchaseOrder(i, s.getReference(Customer.class, (i - 1) % 100 + 1), i));
                for (int i = 1; i <= 200; i++) { ProductPlain p = new ProductPlain(); p.id = i; p.code = "C" + i; s.persist(p); ProductTyped q = new ProductTyped(); q.id = i; q.code = "C" + i; s.persist(q); }
                tx.commit();
            }
            try (Session s = sf.openSession()) {
                PurchaseOrder o = s.get(PurchaseOrder.class, 1);
                Db.out("proxy|field_access_name=" + o.customer.name + "|getter_name=" + o.getCustomer().getName().replace('|', '/')
                    + "|proxy_class_is_subclass=" + (o.customer.getClass() != Customer.class));
            }
            nPlusOne(sf, "lazy_default");
            long jf = statements(sf, s -> {
                List<PurchaseOrder> os = s.createQuery("from PurchaseOrder o join fetch o.customer where o.id <= 100 order by o.id", PurchaseOrder.class).list();
                int len = 0; for (PurchaseOrder o : os) len += o.getCustomer().getName().length();
            });
            Db.out("nplus1|variant=join_fetch|orders=100|distinct_customers=100|statements=" + jf);
            // string parameter types, default driver settings
            try (Session s = sf.openSession()) {
                for (int i = 0; i < 3; i++) {
                    s.createQuery("from ProductPlain p where p.code = :c", ProductPlain.class).setParameter("c", "C7").list();
                    s.createQuery("from ProductTyped p where p.code = :c", ProductTyped.class).setParameter("c", "C7").list();
                }
            }
            Db.out("param|unicode=true|mapping=plain_String|declared=" + paramDecl("ProductPlain pp1_0 where"));
            Db.out("param|unicode=true|mapping=JdbcTypeCode_VARCHAR|declared=" + paramDecl("ProductTyped pt1_0 where"));
        }

        try (SessionFactory sf = factory(false, null, Map.of("hibernate.default_batch_fetch_size", "25"))) {
            nPlusOne(sf, "batch_fetch_size_25");
        }

        for (String strategy : List.of("identity", "sequence")) {
            try (SessionFactory sf = factory(false, null, Map.of("hibernate.jdbc.batch_size", "50", "hibernate.order_inserts", "true"))) {
                for (int round = 0; round < 2; round++) {
                    long t0 = System.nanoTime();
                    long n = statements(sf, s -> {
                        Transaction tx = s.beginTransaction();
                        for (int i = 0; i < 2000; i++) {
                            if (strategy.equals("identity")) { EventIdentity e = new EventIdentity(); e.payload = "p" + i; s.persist(e); }
                            else { EventSequence e = new EventSequence(); e.payload = "p" + i; s.persist(e); }
                        }
                        tx.commit();
                    });
                    Db.out("batch|id=" + strategy + "|round=" + round + "|rows=2000|batch_size=50|statements=" + n + "|ms=" + (System.nanoTime() - t0) / 1_000_000);
                }
            }
        }

        // sendStringParametersAsUnicode=false: plain String sends varchar; @Nationalized keeps Vietnamese; an unmarked NVARCHAR column loses it
        try (SessionFactory sf = factory(false, "sendStringParametersAsUnicode=false", Map.of())) {
            try (Session s = sf.openSession()) {
                for (int i = 0; i < 3; i++) s.createQuery("from ProductPlain p where p.code = :c and p.id > 0", ProductPlain.class).setParameter("c", "C8").list();
                Transaction tx = s.beginTransaction();
                s.persist(new Customer(1001, "Nguyễn Thị Hằng"));
                Note n = new Note(); n.id = 1; n.text = "Nguyễn Thị Hằng"; s.persist(n);
                tx.commit();
            }
            Db.out("param|unicode=false|mapping=plain_String|declared=" + paramDecl("and pp1_0.id>0"));
            try (Connection c = Db.open("LabJava", null); Statement st = c.createStatement()) {
                ResultSet r = st.executeQuery("SELECT name FROM Customer WHERE id = 1001"); r.next(); String nat = r.getString(1);
                r = st.executeQuery("SELECT text FROM Note WHERE id = 1"); r.next(); String plain = r.getString(1);
                Db.out("roundtrip|unicode=false|nationalized_equal=" + nat.equals("Nguyễn Thị Hằng") + "|unmarked_nvarchar_equal=" + plain.equals("Nguyễn Thị Hằng")
                    + "|unmarked_question_marks=" + plain.chars().filter(ch -> ch == '?').count());
            }
        }
        Db.out("versions|hibernate=" + org.hibernate.Version.getVersionString() + "|java=" + System.getProperty("java.version"));
    }
}
