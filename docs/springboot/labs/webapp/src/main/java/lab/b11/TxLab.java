package lab.b11;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;

import javax.sql.DataSource;

import com.zaxxer.hikari.HikariDataSource;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.Id;

import lab.Lab;
import org.springframework.boot.SpringBootConfiguration;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Import;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;
import org.springframework.stereotype.Component;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * B11: transactions with Spring Data JPA, Hibernate 7.4, HikariCP 7.1 and H2. (1) Rollback rules: unchecked,
 * checked and rollbackFor. (2) An inner REQUIRED method fails and the outer method catches the exception
 * (UnexpectedRollbackException); the same with REQUIRES_NEW. (3) REQUIRES_NEW needs a second connection: two
 * concurrent callers with a pool of 2 and of 3. (4) @TransactionalEventListener: not called after a rollback, and
 * what happens to a write made in an AFTER_COMMIT listener with and without REQUIRES_NEW; a listener annotated
 * @Transactional (REQUIRED). (5) HikariCP's defaults as Boot configures them.
 */
public class TxLab {

    @Entity(name = "item")
    public static class Item {
        @Id @GeneratedValue Long id;
        String name;
        protected Item() {}
        Item(String name) { this.name = name; }
    }

    public interface Items extends JpaRepository<Item, Long> {
        long countByName(String name);
    }

    public record Paid(String order) {}

    static class CheckedEx extends Exception { CheckedEx() { super("checked"); } }

    @Service
    public static class Inner {
        final Items items;
        Inner(Items items) { this.items = items; }

        @Transactional
        public void requiredFail() { items.save(new Item("inner-required")); throw new IllegalStateException("inner"); }

        @Transactional(propagation = Propagation.REQUIRES_NEW)
        public void newFail() { items.save(new Item("inner-new")); throw new IllegalStateException("inner"); }

        @Transactional(propagation = Propagation.REQUIRES_NEW)
        public void newOk() { items.save(new Item("inner-new-ok")); }
    }

    @Service
    public static class Outer {
        final Items items;
        final Inner inner;
        final ApplicationEventPublisher events;
        Outer(Items items, Inner inner, ApplicationEventPublisher events) { this.items = items; this.inner = inner; this.events = events; }

        @Transactional
        public void unchecked() { items.save(new Item("unchecked")); throw new IllegalStateException("x"); }

        @Transactional
        public void checked() throws CheckedEx { items.save(new Item("checked")); throw new CheckedEx(); }

        @Transactional(rollbackFor = Exception.class)
        public void checkedRollbackFor() throws CheckedEx { items.save(new Item("checked-rollbackfor")); throw new CheckedEx(); }

        @Transactional
        public void catchRequired() {
            items.save(new Item("outer-required"));
            try { inner.requiredFail(); } catch (IllegalStateException ignored) { }
        }

        @Transactional
        public void catchNew() {
            items.save(new Item("outer-new"));
            try { inner.newFail(); } catch (IllegalStateException ignored) { }
        }

        @Transactional
        public void holdThenNew(CountDownLatch bothInside) throws InterruptedException {
            items.save(new Item("hold"));
            items.flush();                                  // make sure this transaction holds its connection
            bothInside.countDown();
            bothInside.await();
            inner.newOk();                                  // needs a second connection while the first is held
        }

        @Transactional
        public void pay(String order, boolean fail) {
            items.save(new Item("order-" + order));
            events.publishEvent(new Paid(order));
            if (fail) throw new IllegalStateException("payment failed");
        }
    }

    @Component
    public static class AfterCommit {
        static final AtomicInteger CALLS = new AtomicInteger();
        static volatile String txActive = "?";
        final Items items;
        AfterCommit(Items items) { this.items = items; }

        @TransactionalEventListener
        public void plain(Paid e) {
            CALLS.incrementAndGet();
            txActive = String.valueOf(TransactionSynchronizationManager.isActualTransactionActive());
            items.save(new Item("audit-plain-" + e.order()));
        }
    }

    @Component
    public static class AfterCommitNew {
        final Items items;
        AfterCommitNew(Items items) { this.items = items; }

        @TransactionalEventListener
        @Transactional(propagation = Propagation.REQUIRES_NEW)
        public void audited(Paid e) { items.save(new Item("audit-new-" + e.order())); }
    }

    @Component
    public static class AfterCommitRequired {
        @TransactionalEventListener
        @Transactional
        public void wrong(Paid e) { }
    }

    @SpringBootConfiguration
    @EnableAutoConfiguration
    @EnableJpaRepositories(considerNestedRepositories = true)   // the repositories are nested interfaces of this lab class
    @Import({Inner.class, Outer.class, AfterCommit.class, AfterCommitNew.class})
    static class App {}

    @SpringBootConfiguration
    @EnableAutoConfiguration
    @EnableJpaRepositories(considerNestedRepositories = true)   // the repositories are nested interfaces of this lab class
    @Import({Inner.class, Outer.class, AfterCommitRequired.class})
    static class RequiredListenerApp {}

    static String run(ThrowingRunnable r) {
        try {
            r.run();
            return "ok";
        } catch (Throwable e) {
            return e.getClass().getSimpleName();
        }
    }

    interface ThrowingRunnable { void run() throws Exception; }

    static void rollback(ConfigurableApplicationContext ctx) {
        Outer o = ctx.getBean(Outer.class);
        Items items = ctx.getBean(Items.class);
        String[][] cases = {{"unchecked", run(o::unchecked)}, {"checked", run(o::checked)}, {"checked-rollbackfor", run(o::checkedRollbackFor)}};
        for (String[] c : cases)
            System.out.println("B11 rollback case=" + c[0] + " thrown=" + c[1] + " rows_kept=" + items.countByName(c[0]));
        String req = run(o::catchRequired);
        System.out.println("B11 nested case=inner_required_caught thrown=" + req + " outer_rows=" + items.countByName("outer-required")
                + " inner_rows=" + items.countByName("inner-required"));
        String nw = run(o::catchNew);
        System.out.println("B11 nested case=inner_requires_new_caught thrown=" + nw + " outer_rows=" + items.countByName("outer-new")
                + " inner_rows=" + items.countByName("inner-new"));
    }

    static void pool(int size) throws Exception {
        ConfigurableApplicationContext ctx = Lab.start("B11 pool size=" + size, Lab.app(App.class, "spring.main.web-application-type=none",
                "spring.datasource.hikari.maximum-pool-size=" + size, "spring.datasource.hikari.connection-timeout=1000",
                "spring.datasource.url=jdbc:h2:mem:pool" + size));
        if (ctx == null) return;
        try {
            Outer o = ctx.getBean(Outer.class);
            CountDownLatch both = new CountDownLatch(2);
            long t0 = System.nanoTime();
            List<String> results = new ArrayList<>();
            try (var ex = Executors.newFixedThreadPool(2)) {
                List<Future<String>> fs = new ArrayList<>();
                for (int i = 0; i < 2; i++) fs.add(ex.submit(() -> {
                    try {
                        o.holdThenNew(both);
                        return "ok";
                    } catch (Throwable e) {
                        return e.getClass().getSimpleName() + "/" + Lab.root(e).getClass().getSimpleName();
                    }
                }));
                for (Future<String> f : fs) results.add(f.get());
            }
            long ms = (System.nanoTime() - t0) / 1_000_000;
            System.out.println("B11 pool size=" + size + " callers=2 connection_timeout_ms=1000 elapsed_ms=" + ms + " results=" + String.join(",", results));
        } finally {
            ctx.close();
        }
    }

    static void events(ConfigurableApplicationContext ctx) {
        Outer o = ctx.getBean(Outer.class);
        Items items = ctx.getBean(Items.class);
        AfterCommit.CALLS.set(0);
        String failed = run(() -> o.pay("A", true));
        int callsAfterRollback = AfterCommit.CALLS.get();
        String ok = run(() -> o.pay("B", false));
        System.out.println("B11 events rollback_thrown=" + failed + " listener_calls_after_rollback=" + callsAfterRollback
                + " commit=" + ok + " listener_calls_after_commit=" + AfterCommit.CALLS.get()
                + " listener_sees_active_tx=" + AfterCommit.txActive
                + " order_rows=" + items.countByName("order-B") + " audit_plain_rows=" + items.countByName("audit-plain-B")
                + " audit_requires_new_rows=" + items.countByName("audit-new-B"));
    }

    static void hikari(ConfigurableApplicationContext ctx) {
        DataSource ds = ctx.getBean(DataSource.class);
        HikariDataSource h = (HikariDataSource) ds;
        System.out.println("B11 hikari class=" + ds.getClass().getSimpleName() + " maximumPoolSize=" + h.getMaximumPoolSize()
                + " minimumIdle=" + h.getMinimumIdle() + " connectionTimeout=" + h.getConnectionTimeout() + " idleTimeout=" + h.getIdleTimeout()
                + " maxLifetime=" + h.getMaxLifetime() + " keepaliveTime=" + h.getKeepaliveTime() + " leakDetectionThreshold=" + h.getLeakDetectionThreshold()
                + " autoCommit=" + h.isAutoCommit() + " poolName=" + h.getPoolName());
    }

    public static void main(String[] args) throws Exception {
        ConfigurableApplicationContext ctx = Lab.start("B11 app", Lab.app(App.class, "spring.main.web-application-type=none"));
        if (ctx != null) {
            try {
                hikari(ctx);
                rollback(ctx);
                events(ctx);
            } finally {
                ctx.close();
            }
        }
        pool(2);
        pool(3);
        ConfigurableApplicationContext bad = Lab.start("B11 required_listener", Lab.app(RequiredListenerApp.class, "spring.main.web-application-type=none",
                "spring.datasource.url=jdbc:h2:mem:reqlistener"));
        if (bad != null) {
            System.out.println("B11 required_listener started=true");
            bad.close();
        }
    }
}
