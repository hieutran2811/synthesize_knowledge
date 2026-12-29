package app;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

/** The same lazy access through a service with no transaction, from a test with no transaction. */
@SpringBootTest
class C2LazyServiceTest {
    @Autowired
    AuthorRepo authors;
    @Autowired
    BookRepo books;
    @Autowired
    LibraryService library;

    @Test
    void lazyOutsideTransaction() {
        App.Author a = authors.save(new App.Author("To Hoai"));
        books.save(new App.Book("De Men", a));
        String outcome;
        try {
            outcome = "books_" + library.bookCount(a.id);
        } catch (Exception e) {
            outcome = e.getClass().getSimpleName();
        }
        System.out.println("B17LAZY where=service_without_transaction outcome=" + outcome);
    }
}
