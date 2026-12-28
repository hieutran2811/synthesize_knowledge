package lab.b6;

import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

import javax.sql.DataSource;

import org.springframework.beans.factory.support.BeanDefinitionRegistry;
import org.springframework.beans.factory.support.BeanDefinitionRegistryPostProcessor;
import org.springframework.beans.factory.support.RootBeanDefinition;
import org.springframework.boot.SpringBootConfiguration;
import org.springframework.boot.autoconfigure.AutoConfiguration;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.boot.autoconfigure.condition.ConditionEvaluationReport;
import org.springframework.boot.context.annotation.ImportCandidates;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

import lab.Lab;

/** B6: how many auto-configurations are considered and applied, backing off for a user bean, exclusions, lazy initialization. */
public class AutoConfigLab {
    static final AtomicInteger widgets = new AtomicInteger();

    public static void main(String[] args) {
        int candidates = 0;
        for (String c : ImportCandidates.load(AutoConfiguration.class, AutoConfigLab.class.getClassLoader())) candidates++;
        System.out.println("B6 case=classpath auto_configuration_candidates=" + candidates);

        report("boot_datasource", App.class);
        report("user_datasource", UserDsApp.class);
        report("excluded", App.class, "spring.autoconfigure.exclude=org.springframework.boot.jdbc.autoconfigure.DataSourceAutoConfiguration");

        for (boolean lazy : new boolean[] {false, true}) {
            widgets.set(0);
            long t0 = System.nanoTime();
            ConfigurableApplicationContext ctx = Lab.start("B6 case=lazy_" + lazy, Lab.app(WidgetApp.class,
                    "spring.main.web-application-type=none", "spring.main.lazy-initialization=" + lazy, "spring.datasource.url=jdbc:h2:mem:b6w" + lazy));
            long ms = (System.nanoTime() - t0) / 1_000_000;
            int atStart = widgets.get();
            ctx.getBean("widget7");
            System.out.println("B6 case=lazy_" + lazy + " widgets_registered=300 created_at_startup=" + atStart
                    + " created_after_one_getBean=" + widgets.get() + " startup_ms=" + ms);
            ctx.close();
        }
        for (boolean lazy : new boolean[] {false, true}) {
            ConfigurableApplicationContext ctx = Lab.start("B6 case=broken_bean_lazy_" + lazy, Lab.app(BrokenApp.class,
                    "spring.main.web-application-type=none", "spring.main.lazy-initialization=" + lazy, "spring.datasource.url=jdbc:h2:mem:b6b" + lazy));
            if (ctx == null) continue;
            String first;
            try {
                ctx.getBean(Broken.class);
                first = "ok";
            } catch (Exception e) {
                first = e.getClass().getSimpleName();
            }
            System.out.println("B6 case=broken_bean_lazy_" + lazy + " started=true first_use=" + first);
            ctx.close();
        }
    }

    static void report(String label, Class<?> app, String... extra) {
        String[] props = new String[extra.length + 2];
        props[0] = "spring.main.web-application-type=none";
        props[1] = "spring.datasource.url=jdbc:h2:mem:b6" + label;
        System.arraycopy(extra, 0, props, 2, extra.length);
        long t0 = System.nanoTime();
        ConfigurableApplicationContext ctx = Lab.start("B6 case=" + label, Lab.app(app, props));
        long ms = (System.nanoTime() - t0) / 1_000_000;
        if (ctx == null) return;
        ConditionEvaluationReport r = ConditionEvaluationReport.get(ctx.getBeanFactory());
        int matched = 0, unmatched = 0;
        String pooled = "absent";
        for (Map.Entry<String, ConditionEvaluationReport.ConditionAndOutcomes> e : r.getConditionAndOutcomesBySource().entrySet()) {
            if (e.getValue().isFullMatch()) matched++; else unmatched++;
            if (e.getKey().endsWith("PooledDataSourceConfiguration")) {
                String why = "";
                for (ConditionEvaluationReport.ConditionAndOutcome co : e.getValue()) {
                    if (!co.getOutcome().isMatch()) { why = co.getOutcome().getMessage(); break; }    // the condition that failed
                }
                pooled = (e.getValue().isFullMatch() ? "matched" : "not_matched:" + why).replace(' ', '_');
                if (pooled.length() > 140) pooled = pooled.substring(0, 140);
            }
        }
        Map<String, DataSource> ds = ctx.getBeansOfType(DataSource.class);
        System.out.println("B6 case=" + label + " evaluated_sources=" + r.getConditionAndOutcomesBySource().size() + " fully_matched=" + matched
                + " not_matched=" + unmatched + " unconditional=" + r.getUnconditionalClasses().size() + " exclusions=" + r.getExclusions().size()
                + " bean_definitions=" + ctx.getBeanDefinitionCount() + " datasource_beans=" + ds.size()
                + " datasource_class=" + ds.values().stream().map(d -> d.getClass().getSimpleName()).findFirst().orElse("none")
                + " pooled_config=" + pooled + " startup_ms=" + ms);
        ctx.close();
    }

    @SpringBootConfiguration @EnableAutoConfiguration
    public static class App {}

    @SpringBootConfiguration @EnableAutoConfiguration
    public static class UserDsApp {
        @Bean
        DataSource dataSource() {
            return new DriverManagerDataSource("jdbc:h2:mem:b6user");
        }
    }

    public static class Widget {
        public Widget() { widgets.incrementAndGet(); }
    }

    @SpringBootConfiguration @EnableAutoConfiguration @Import(Registrar.class)
    public static class WidgetApp {}

    public static class Registrar implements BeanDefinitionRegistryPostProcessor {
        public void postProcessBeanDefinitionRegistry(BeanDefinitionRegistry registry) {
            for (int i = 0; i < 300; i++) registry.registerBeanDefinition("widget" + i, new RootBeanDefinition(Widget.class));
        }
    }

    public static class Broken {
        public Broken() { throw new IllegalStateException("cannot connect to payment gateway"); }
    }

    @SpringBootConfiguration @EnableAutoConfiguration @Import(Broken.class)
    public static class BrokenApp {}

}
