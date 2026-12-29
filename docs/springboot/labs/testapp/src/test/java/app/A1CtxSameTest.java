package app;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;

/** Context cache: the first full @SpringBootTest builds a context. */
@SpringBootTest
class A1CtxSameTest {
    @Autowired
    ApplicationContext ctx;

    @Test
    void run() {
        System.out.println("B17CTX class=A1CtxSameTest context=" + System.identityHashCode(ctx) + " beans=" + ctx.getBeanDefinitionCount());
    }
}
