package app;

import org.junit.jupiter.api.Test;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;

/** A @WebMvcTest slice does not create @Service beans: without a mock for the controller's dependency the context fails. */
@WebMvcTest(CustomerController.class)
class D1SliceMissingBeanTest {
    @Test
    void contextLoads() {
        System.out.println("B17SLICE class=D1SliceMissingBeanTest loaded=true");
    }
}
