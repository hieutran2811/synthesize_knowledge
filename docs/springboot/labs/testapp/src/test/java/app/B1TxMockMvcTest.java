package app;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.MethodOrderer;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestMethodOrder;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

/** @Transactional test + MockMvc: the request runs on the test thread, inside the test transaction, and is rolled back. */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
@TestMethodOrder(MethodOrderer.MethodName.class)
class B1TxMockMvcTest {
    @Autowired
    MockMvc mvc;
    @Autowired
    CustomerRepo repo;

    @Test
    void a_post() throws Exception {
        mvc.perform(post("/customers").contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"via-mockmvc\"}"))
                .andExpect(status().isOk());
        System.out.println("B17TX mode=mockmvc rows_inside_test=" + repo.countByName("via-mockmvc"));
    }

    @Test
    void b_count() {
        System.out.println("B17TX mode=mockmvc rows_in_next_test=" + repo.countByName("via-mockmvc"));
    }
}
