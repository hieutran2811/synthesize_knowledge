package lab.b13;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import javax.sql.DataSource;

import com.zaxxer.hikari.HikariDataSource;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.Id;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.OneToMany;

import lab.Lab;
import org.springframework.boot.SpringBootConfiguration;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/**
 * B13: open-in-view (spring.jpa.open-in-view, true by default). A controller without @Transactional reads a lazy
 * collection; a slow request after one repository call; how many connections the pool lends while 8 such requests
 * run, with the default and with open-in-view=false; and whether Boot warns about the default at startup.
 */
public class OsivLab {

    @Entity(name = "author")
    public static class Author {
        @Id @GeneratedValue Long id;
        String name;
        @OneToMany(mappedBy = "author") List<Book> books = new ArrayList<>();
        protected Author() {}
        Author(String name) { this.name = name; }
    }

    @Entity(name = "book")
    public static class Book {
        @Id @GeneratedValue Long id;
        @ManyToOne Author author;
        protected Book() {}
        Book(Author a) { this.author = a; }
    }

    public interface Authors extends JpaRepository<Author, Long> {}
    public interface Books extends JpaRepository<Book, Long> {}

    @RestController
    static class Api {
        final Authors authors;
        Api(Authors authors) { this.authors = authors; }

        /** no @Transactional: the repository call's transaction is over when books is touched */
        @GetMapping("/authors/{id}/books")
        String books(@PathVariable long id) { return "books=" + authors.findById(id).orElseThrow().books.size(); }

        /** one quick query, then 400 ms of other work (a remote call, rendering) */
        @GetMapping("/slow")
        String slow() throws InterruptedException {
            authors.count();
            Thread.sleep(400);
            return "done";
        }
    }

    @SpringBootConfiguration
    @EnableAutoConfiguration
    @EnableJpaRepositories(considerNestedRepositories = true)   // the repositories are nested interfaces of this lab class
    @Import(Api.class)
    static class App {
        @Bean
        SecurityFilterChain open(HttpSecurity http) throws Exception {
            return http.authorizeHttpRequests(a -> a.anyRequest().permitAll()).build();
        }
    }

    static void run(String label, String... props) throws Exception {
        ConfigurableApplicationContext ctx = Lab.start("B13 osiv case=" + label, Lab.app(App.class, props));
        if (ctx == null) return;
        try {
            Authors authors = ctx.getBean(Authors.class);
            Books books = ctx.getBean(Books.class);
            Author a = authors.save(new Author("a"));
            books.save(new Book(a));
            books.save(new Book(a));
            String base = "http://localhost:" + Lab.port(ctx);
            Lab.Resp lazy = Lab.http("GET", base + "/authors/" + a.id + "/books", null);
            HikariDataSource ds = (HikariDataSource) ctx.getBean(DataSource.class);
            int peak = 0;
            long t0 = System.nanoTime();
            try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
                List<Future<Lab.Resp>> fs = new ArrayList<>();
                for (int i = 0; i < 8; i++) fs.add(pool.submit(() -> Lab.http("GET", base + "/slow", null)));
                for (int i = 0; i < 30; i++) {
                    Thread.sleep(10);
                    peak = Math.max(peak, ds.getHikariPoolMXBean().getActiveConnections());
                }
                for (Future<Lab.Resp> f : fs) f.get();
            }
            long ms = (System.nanoTime() - t0) / 1_000_000;
            System.out.println("B13 osiv case=" + label + " lazy_status=" + lazy.status() + " lazy_body=" + lazy.body().replace(' ', '_').substring(0, Math.min(40, lazy.body().length()))
                    + " lazy_mentions_lazyinit=" + lazy.body().contains("LazyInitialization")
                    + " slow_requests=8 pool_max=" + ds.getMaximumPoolSize() + " peak_active_connections=" + peak + " elapsed_ms=" + ms);
        } finally {
            ctx.close();
        }
    }

    public static void main(String[] args) throws Exception {
        if (args.length > 0 && args[0].equals("warn")) {
            // Boot's own WARN lines at startup (logging on for org.springframework.boot only); the runner greps them
            ConfigurableApplicationContext ctx = Lab.app(App.class, "logging.level.org.springframework.boot=warn").run();
            ctx.close();
            return;
        }
        run("default");
        run("open_in_view_false", "spring.jpa.open-in-view=false");
    }
}
