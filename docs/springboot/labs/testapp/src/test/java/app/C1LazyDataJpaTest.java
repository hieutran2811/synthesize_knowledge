package app;

import jakarta.persistence.EntityManager;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;

/** Inside the transaction @DataJpaTest opens for each test, a lazy collection loads fine. */
@DataJpaTest
class C1LazyDataJpaTest {
    @Autowired
    EntityManager em;
    @Autowired
    AuthorRepo authors;

    @Test
    void lazyInsideTestTransaction() {
        App.Author a = new App.Author("Nam Cao");
        em.persist(a);
        em.persist(new App.Book("Chi Pheo", a));
        em.persist(new App.Book("Lao Hac", a));
        em.flush();
        em.clear();
        int n = authors.findById(a.id).orElseThrow().getBooks().size();
        System.out.println("B17LAZY where=datajpatest books=" + n);
    }
}
