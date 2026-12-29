package lab.b3;

import org.springframework.aop.framework.AopContext;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.SpringBootConfiguration;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.EnableAspectJAutoProxy;
import org.springframework.context.annotation.Import;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import lab.Lab;

/** B3: self-invocation with a real transaction manager (H2): which call starts the REQUIRES_NEW transaction. */
public class TxSelfLab {

    public static void main(String[] args) {
        for (Class<?> app : new Class<?>[] {Plain.class, Exposed.class}) {
            String label = app == Plain.class ? "default" : "expose_proxy";
            ConfigurableApplicationContext ctx = Lab.start("B3 case=" + label, Lab.app(app, "spring.main.web-application-type=none",
                    "spring.datasource.url=jdbc:h2:mem:b3" + label));
            if (ctx == null) continue;
            Orders o = ctx.getBean(Orders.class);
            System.out.println("B3 case=" + label + " this_call=" + o.viaThis() + " self_proxy=" + o.viaSelfProxy()
                    + " other_bean=" + o.viaOtherBean() + " aop_context=" + o.viaAopContext()
                    + " outside_tx_this_call_active=" + o.noTxOuterCallsThis());
            ctx.close();
        }
    }

    static String name() {
        String n = TransactionSynchronizationManager.getCurrentTransactionName();
        return n == null ? "none" : n.substring(n.lastIndexOf('.') + 1);
    }

    /** No component scan: each configuration imports the two services, so exposeProxy does not leak into the other run. */
    @SpringBootConfiguration
    @EnableAutoConfiguration
    @Import({Orders.class, Audit.class})
    public static class Plain {
    }

    @SpringBootConfiguration
    @EnableAutoConfiguration
    @Import({Orders.class, Audit.class})
    @EnableAspectJAutoProxy(exposeProxy = true)
    public static class Exposed {
    }

    @Service
    public static class Orders {
        private final ObjectProvider<Orders> self;
        private final Audit audit;

        public Orders(ObjectProvider<Orders> self, Audit audit) {
            this.self = self;
            this.audit = audit;
        }

        /** Each viaX() runs in a transaction "viaX" and reports which transaction the REQUIRES_NEW method saw. */
        @Transactional
        public String viaThis() {
            return name() + "->" + this.inner();
        }

        @Transactional
        public String viaSelfProxy() {
            return name() + "->" + self.getObject().inner();
        }

        @Transactional
        public String viaOtherBean() {
            return name() + "->" + audit.inner();
        }

        @Transactional
        public String viaAopContext() {
            try {
                return name() + "->" + ((Orders) AopContext.currentProxy()).inner();
            } catch (IllegalStateException e) {
                return name() + "->IllegalStateException";
            }
        }

        public boolean noTxOuterCallsThis() {
            return this.txOnly();
        }

        @Transactional
        public boolean txOnly() {
            return TransactionSynchronizationManager.isActualTransactionActive();
        }

        @Transactional(propagation = Propagation.REQUIRES_NEW)
        public String inner() {
            return name();
        }
    }

    @Service
    public static class Audit {
        @Transactional(propagation = Propagation.REQUIRES_NEW)
        public String inner() {
            return name();
        }
    }
}
