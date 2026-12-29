package app;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;

/** Same configuration as A1 again, after A5 dirtied it: the context is built again. */
@SpringBootTest
class A6CtxSameAgainTest {
    @Autowired
    ApplicationContext ctx;

    @Test
    void run() {
        System.out.println("B17CTX class=A6CtxSameAgainTest context=" + System.identityHashCode(ctx));
    }
}
