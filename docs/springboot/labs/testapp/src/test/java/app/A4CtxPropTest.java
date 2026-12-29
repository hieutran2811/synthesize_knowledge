package app;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;

/** One extra property changes the cache key: a new context. */
@SpringBootTest(properties = "lab.flag=on")
class A4CtxPropTest {
    @Autowired
    ApplicationContext ctx;

    @Test
    void run() {
        System.out.println("B17CTX class=A4CtxPropTest context=" + System.identityHashCode(ctx));
    }
}
