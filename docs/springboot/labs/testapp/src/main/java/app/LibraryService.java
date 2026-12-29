package app;

import org.springframework.stereotype.Service;

/** No @Transactional here, on purpose: this is what production code without a transaction looks like. */
@Service
public class LibraryService {
    private final AuthorRepo authors;

    public LibraryService(AuthorRepo authors) {
        this.authors = authors;
    }

    public int bookCount(long authorId) {
        return authors.findById(authorId).orElseThrow().getBooks().size();
    }
}
