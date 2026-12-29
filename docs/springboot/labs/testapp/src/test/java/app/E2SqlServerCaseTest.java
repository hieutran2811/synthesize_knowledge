package app;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.mssqlserver.MSSQLServerContainer;

/** SQL Server 2022 in a container (Testcontainers), wired by @ServiceConnection; default server collation. */
@DataJpaTest(properties = "spring.jpa.hibernate.ddl-auto=create-drop")
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@Testcontainers
class E2SqlServerCaseTest {
    @Container
    @ServiceConnection
    static MSSQLServerContainer sql = new MSSQLServerContainer("mcr.microsoft.com/mssql/server:2022-CU28-GDR1-ubuntu-22.04").acceptLicense();

    @Autowired
    CustomerRepo repo;

    @Test
    void compare() {
        repo.saveAndFlush(new App.Customer("alice"));
        System.out.println("B17CASE db=sqlserver upper_ALICE_found=" + repo.findByName("ALICE").size()
                + " trailing_space_found=" + repo.findByName("alice ").size());
    }
}
