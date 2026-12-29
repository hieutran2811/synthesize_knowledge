package app;

import javax.sql.DataSource;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;

/** application.properties points at jdbc:h2:mem:appdb; which database does @DataJpaTest actually use? */
@DataJpaTest
class D3DataJpaDbTest {
    @Autowired
    DataSource ds;

    @Test
    void url() throws Exception {
        try (var c = ds.getConnection()) {
            String url = c.getMetaData().getURL();
            System.out.println("B17DB class=D3DataJpaDbTest configured=jdbc:h2:mem:appdb actual_is_appdb=" + url.contains("appdb")
                    + " actual_prefix=" + url.replaceAll("(jdbc:h2:mem:).*", "$1") + " datasource=" + ds.getClass().getSimpleName());
        }
    }
}
