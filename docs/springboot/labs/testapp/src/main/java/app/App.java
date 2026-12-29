package app;

import java.util.ArrayList;
import java.util.List;

import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.Id;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.OneToMany;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

/** A tiny application for lab B17: customers over REST, authors with lazily loaded books. */
@SpringBootApplication
public class App {
    public static void main(String[] args) {
        SpringApplication.run(App.class, args);
    }

    @Entity
    public static class Customer {
        @Id
        @GeneratedValue
        public Long id;
        public String name;

        protected Customer() {}

        public Customer(String name) {
            this.name = name;
        }
    }

    @Entity
    public static class Author {
        @Id
        @GeneratedValue
        public Long id;
        public String name;
        @OneToMany(mappedBy = "author", fetch = FetchType.LAZY)
        public List<Book> books = new ArrayList<>();

        protected Author() {}

        public Author(String name) {
            this.name = name;
        }

        public List<Book> getBooks() {
            return books;
        }
    }

    @Entity
    public static class Book {
        @Id
        @GeneratedValue
        public Long id;
        public String title;
        @ManyToOne(fetch = FetchType.LAZY)
        public Author author;

        protected Book() {}

        public Book(String title, Author author) {
            this.title = title;
            this.author = author;
        }
    }

}
