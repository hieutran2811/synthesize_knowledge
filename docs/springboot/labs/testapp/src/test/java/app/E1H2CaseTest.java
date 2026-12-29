package app;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;

/** The same repository query on H2 (this test) and on SQL Server (E2). */
@DataJpaTest
class E1H2CaseTest {
    @Autowired
    CustomerRepo repo;

    @Test
    void compare() {
        repo.saveAndFlush(new App.Customer("alice"));
        System.out.println("B17CASE db=h2 upper_ALICE_found=" + repo.findByName("ALICE").size()
                + " trailing_space_found=" + repo.findByName("alice ").size());
    }
}
