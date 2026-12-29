package lab.b1;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;

import org.aspectj.lang.ProceedingJoinPoint;
import org.aspectj.lang.annotation.Around;
import org.aspectj.lang.annotation.Aspect;
import org.springframework.aop.support.AopUtils;
import org.springframework.beans.BeansException;
import org.springframework.beans.factory.BeanFactory;
import org.springframework.beans.factory.BeanFactoryAware;
import org.springframework.beans.factory.BeanNameAware;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.beans.factory.InitializingBean;
import org.springframework.beans.factory.SmartInitializingSingleton;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.CommandLineRunner;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.availability.AvailabilityChangeEvent;
import org.springframework.boot.context.event.SpringApplicationEvent;
import org.springframework.context.ApplicationContext;
import org.springframework.context.ApplicationContextAware;
import org.springframework.context.ApplicationEvent;
import org.springframework.context.ApplicationListener;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.SmartLifecycle;
import org.springframework.context.annotation.Bean;
import org.springframework.context.event.ContextClosedEvent;
import org.springframework.context.event.ContextRefreshedEvent;
import org.springframework.core.Ordered;
import org.springframework.core.PriorityOrdered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

/** B1: the order of container callbacks for one bean, the application events around them, and shutdown order. */
@SpringBootApplication
public class LifecycleLab {
    static final List<String> steps = Collections.synchronizedList(new ArrayList<>());

    static void step(String s) {
        steps.add(s);
    }

    public static void main(String[] args) {
        SpringApplication app = lab.Lab.app(LifecycleLab.class, "spring.main.web-application-type=none");
        app.addListeners((ApplicationListener<ApplicationEvent>) e -> {
            if (e instanceof AvailabilityChangeEvent<?> a) step("event:AvailabilityChange:" + a.getState());
            else if (e instanceof SpringApplicationEvent || e instanceof ContextRefreshedEvent || e instanceof ContextClosedEvent)
                step("event:" + e.getClass().getSimpleName());
        });
        ConfigurableApplicationContext ctx = lab.Lab.start("B1", app);
        step("main:run-returned");
        ctx.getBean(Engine.class).run();
        ctx.close();
        int i = 0;
        for (String s : steps) System.out.println("B1 seq=" + (++i) + " step=" + s);
    }

    @Bean(initMethod = "customInit", destroyMethod = "customDestroy")
    Engine engine(Dep dep) {
        return new Engine(dep);
    }

    @Bean
    Closer closer() {
        return new Closer();
    }

    /** No Ordered interface: registered after the PriorityOrdered and Ordered post-processors. */
    @Bean
    static BeanPostProcessor plainBpp() {
        return new BeanPostProcessor() {
            public Object postProcessBeforeInitialization(Object bean, String name) throws BeansException {
                if (name.equals("engine")) step("plainBpp.before");
                return bean;
            }
            public Object postProcessAfterInitialization(Object bean, String name) throws BeansException {
                if (name.equals("engine")) step("plainBpp.after aopProxy=" + AopUtils.isAopProxy(bean));
                return bean;
            }
        };
    }

    @Bean
    static PriorityBpp priorityBpp() {
        return new PriorityBpp();
    }

    static class PriorityBpp implements BeanPostProcessor, PriorityOrdered {
        public int getOrder() {
            return Ordered.HIGHEST_PRECEDENCE;
        }
        public Object postProcessBeforeInitialization(Object bean, String name) {
            if (name.equals("engine")) step("priorityBpp.before");
            return bean;
        }
        public Object postProcessAfterInitialization(Object bean, String name) {
            if (name.equals("engine")) step("priorityBpp.after aopProxy=" + AopUtils.isAopProxy(bean));
            return bean;
        }
    }

    @Component
    static class Dep {
        @PreDestroy
        void bye() {
            step("dep.@PreDestroy");
        }
    }

    @Component
    static class Other {
    }

    public static class Engine implements BeanNameAware, BeanFactoryAware, ApplicationContextAware, InitializingBean, DisposableBean {
        private final Dep dep;

        Engine(Dep dep) {
            this.dep = dep;
            step("engine.constructor dep=" + (dep != null));
        }

        @Autowired
        public void setOther(Other other) {
            step("engine.@Autowired-setter");
        }

        public void setBeanName(String name) {
            step("engine.setBeanName");
        }

        public void setBeanFactory(BeanFactory bf) {
            step("engine.setBeanFactory");
        }

        public void setApplicationContext(ApplicationContext ctx) {
            step("engine.setApplicationContext");
        }

        @PostConstruct
        void postConstruct() {
            step("engine.@PostConstruct");
        }

        public void afterPropertiesSet() {
            step("engine.afterPropertiesSet");
        }

        void customInit() {
            step("engine.initMethod");
        }

        public void run() {
            step("engine.run");
        }

        @PreDestroy
        void preDestroy() {
            step("engine.@PreDestroy");
        }

        public void destroy() {
            step("engine.DisposableBean.destroy");
        }

        void customDestroy() {
            step("engine.destroyMethod");
        }
    }

    /** A @Bean whose class has a public close(): the destroy method is inferred and close() runs at shutdown. */
    static class Closer {
        public void close() {
            step("closer.close(inferred)");
        }
    }

    @Aspect
    @Component
    static class Timing {
        @Around("execution(* lab.b1.LifecycleLab.Engine.run(..))")
        Object around(ProceedingJoinPoint pjp) throws Throwable {
            step("aspect.around");
            return pjp.proceed();
        }
    }

    @Component
    static class AfterAll implements SmartInitializingSingleton {
        public void afterSingletonsInstantiated() {
            step("smartInitializingSingleton");
        }
    }

    @Component
    static class Phase implements SmartLifecycle {
        private volatile boolean running;
        public void start() {
            running = true;
            step("smartLifecycle.start");
        }
        public void stop() {
            running = false;
            step("smartLifecycle.stop");
        }
        public boolean isRunning() {
            return running;
        }
    }

    @Component
    @Order(2)
    static class Cli implements CommandLineRunner {
        public void run(String... args) {
            step("commandLineRunner(order2)");
        }
    }

    @Component
    @Order(1)
    static class AppRunner implements ApplicationRunner {
        public void run(ApplicationArguments args) {
            step("applicationRunner(order1)");
        }
    }
}
