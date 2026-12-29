package app;

import static org.mockito.BDDMockito.given;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.ApplicationContext;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/** The slice with the dependency mocked: only MVC beans, no JPA, no DataSource. */
@WebMvcTest(CustomerController.class)
class D2SliceMockTest {
    @Autowired
    MockMvc mvc;
    @Autowired
    ApplicationContext ctx;
    @MockitoBean
    CustomerService service;

    @Test
    void countFromMock() throws Exception {
        given(service.count()).willReturn(42L);
        String body = mvc.perform(get("/customers/count")).andReturn().getResponse().getContentAsString();
        System.out.println("B17SLICE class=D2SliceMockTest body=" + body + " beans=" + ctx.getBeanDefinitionCount()
                + " has_repository=" + ctx.containsBean("customerRepo") + " has_datasource=" + (ctx.getBeanNamesForType(javax.sql.DataSource.class).length > 0));
    }
}
