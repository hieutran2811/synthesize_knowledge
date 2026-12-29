package app;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

/** One @MockitoBean changes the cache key: a new context. */
@SpringBootTest
class A3CtxMockTest {
    @Autowired
    ApplicationContext ctx;

    @MockitoBean
    CustomerService service;

    @Test
    void run() {
        System.out.println("B17CTX class=A3CtxMockTest context=" + System.identityHashCode(ctx));
    }
}
