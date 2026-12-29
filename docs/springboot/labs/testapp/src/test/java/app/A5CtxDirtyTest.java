package app;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;
import org.springframework.test.annotation.DirtiesContext;

/** Same configuration as A1, so it reuses A1's context, then @DirtiesContext closes it after the class. */
@SpringBootTest
@DirtiesContext
class A5CtxDirtyTest {
    @Autowired
    ApplicationContext ctx;

    @Test
    void run() {
        System.out.println("B17CTX class=A5CtxDirtyTest context=" + System.identityHashCode(ctx));
    }
}
