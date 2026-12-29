package app;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;

/** Same configuration as A1: the cached context is reused. */
@SpringBootTest
class A2CtxSameTest {
    @Autowired
    ApplicationContext ctx;

    @Test
    void run() {
        System.out.println("B17CTX class=A2CtxSameTest context=" + System.identityHashCode(ctx));
    }
}
