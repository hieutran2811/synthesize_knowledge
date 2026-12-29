package app;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;

import org.junit.jupiter.api.MethodOrderer;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestMethodOrder;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.transaction.annotation.Transactional;

/** @Transactional test + a real HTTP call: the server handles it on its own thread and transaction, which commits. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Transactional
@TestMethodOrder(MethodOrderer.MethodName.class)
class B2TxRandomPortTest {
    @LocalServerPort
    int port;
    @Autowired
    CustomerRepo repo;

    @Test
    void a_post() throws Exception {
        HttpResponse<String> r = HttpClient.newHttpClient().send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/customers"))
                .header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString("{\"name\":\"via-http\"}")).build(),
                HttpResponse.BodyHandlers.ofString());
        System.out.println("B17TX mode=random_port status=" + r.statusCode() + " rows_inside_test=" + repo.countByName("via-http"));
    }

    @Test
    void b_count() {
        System.out.println("B17TX mode=random_port rows_in_next_test=" + repo.countByName("via-http"));
    }
}
