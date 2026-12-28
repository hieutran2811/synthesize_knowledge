package lab.b2;

import java.util.ArrayList;
import java.util.List;

import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.stereotype.Component;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import lab.Lab;

/** B2: which proxy Spring Boot creates, and which methods of a proxied bean are really intercepted by @Transactional. */
@SpringBootApplication
public class ProxyLab {

    public static void main(String[] args) {
        run("default");
        run("proxy_target_class_false", "spring.aop.proxy-target-class=false");
        Lab.start("B2 case=final_class", Lab.app(lab.b2fin.FinalApp.class, "spring.main.web-application-type=none",
                "spring.datasource.url=jdbc:h2:mem:b2fin"));
    }

    static void run(String label, String... extra) {
        List<String> props = new ArrayList<>(List.of("spring.main.web-application-type=none", "spring.datasource.url=jdbc:h2:mem:b2" + label));
        props.addAll(List.of(extra));
        ConfigurableApplicationContext ctx = Lab.start("B2 case=" + label, Lab.app(ProxyLab.class, props.toArray(String[]::new)));
        if (ctx == null) return;
        Object pay = ctx.getBean(PaymentPort.class);
        Object rep = ctx.getBean(ReportService.class);
        String byClass;
        try {
            ctx.getBean(PaymentService.class);
            byClass = "ok";
        } catch (Exception e) {
            byClass = e.getClass().getSimpleName();
        }
        PaymentPort port = ctx.getBean(PaymentPort.class);
        ReportService report = ctx.getBean(ReportService.class);
        Caller caller = ctx.getBean(Caller.class);
        System.out.println("B2 case=" + label + " payment_kind=" + Lab.kind(pay) + " report_kind=" + Lab.kind(rep)
                + " payment_class=" + pay.getClass().getName() + " get_payment_by_class=" + byClass
                + " interface_call_tx=" + port.pay()
                + " public_tx=" + report.publicTx() + " final_method=" + report.finalTx()
                + " protected_from_other_bean=" + caller.callProtected() + " package_private_from_other_bean=" + caller.callPackage()
                + " self_call_this=" + report.outerCallsThis());
        ctx.close();
    }

    static boolean active() {
        return TransactionSynchronizationManager.isActualTransactionActive();
    }

    public interface PaymentPort {
        String pay();
    }

    @Service
    public static class PaymentService implements PaymentPort {
        @Transactional
        public String pay() {
            return "active:" + active();
        }
    }

    @Component
    public static class Helper {
    }

    @Service
    public static class ReportService {
        private final Helper helper;

        public ReportService(Helper helper) {
            this.helper = helper;
        }

        @Transactional
        public String publicTx() {
            return "active:" + active();
        }

        /** CGLIB cannot override a final method: it runs on the proxy object itself, whose fields were never set. */
        @Transactional
        public final String finalTx() {
            return "active:" + active() + ",helper_null:" + (helper == null);
        }

        @Transactional
        protected String protectedTx() {
            return "active:" + active();
        }

        @Transactional
        String packageTx() {
            return "active:" + active();
        }

        public String outerCallsThis() {
            return this.publicTx();
        }
    }

    @Component
    public static class Caller {
        private final ReportService report;

        public Caller(ReportService report) {
            this.report = report;
        }

        String callProtected() {
            return report.protectedTx();
        }

        String callPackage() {
            return report.packageTx();
        }
    }
}
