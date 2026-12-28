package lab.b8;

import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.SpringBootConfiguration;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

import lab.Lab;

/** B8: two beans of one type: by type alone, by parameter name (needs javac -parameters), @Primary, @Qualifier, List and Map. */
public class InjectLab {

    public static void main(String[] args) {
        boolean params;
        try {
            params = ByName.class.getConstructor(Notifier.class).getParameters()[0].isNamePresent();
        } catch (NoSuchMethodException e) {
            throw new IllegalStateException(e);
        }
        System.out.println("B8 case=compiler parameter_names_present=" + params);
        run("by_type_only", ByTypeApp.class);
        run("by_parameter_name", ByNameApp.class);
        run("primary", PrimaryApp.class);
        run("qualifier", QualifierApp.class);
        run("collections", CollectionsApp.class);
    }

    static void run(String label, Class<?> app) {
        ConfigurableApplicationContext ctx = Lab.start("B8 case=" + label, Lab.app(app, "spring.main.web-application-type=none"));
        if (ctx == null) return;
        String got = ctx.getBeansOfType(Consumer.class).values().iterator().next().describe();
        System.out.println("B8 case=" + label + " started=true got=" + got);
        ctx.close();
    }

    public interface Notifier { String name(); }

    public interface Consumer { String describe(); }

    @Component("emailNotifier") @Order(2) public static class EmailNotifier implements Notifier { public String name() { return "email"; } }
    @Component("smsNotifier") @Order(1) public static class SmsNotifier implements Notifier { public String name() { return "sms"; } }
    @Component("primaryEmail") @Primary public static class PrimaryEmail implements Notifier { public String name() { return "primary_email"; } }

    @Component public static class ByType implements Consumer {
        final Notifier n; public ByType(Notifier notifier) { n = notifier; } public String describe() { return n.name(); } }
    @Component public static class ByName implements Consumer {
        final Notifier n; public ByName(Notifier smsNotifier) { n = smsNotifier; } public String describe() { return n.name(); } }
    @Component public static class ByQualifier implements Consumer {
        final Notifier n; public ByQualifier(@Qualifier("smsNotifier") Notifier x) { n = x; } public String describe() { return n.name(); } }
    @Component public static class ByCollections implements Consumer {
        final List<Notifier> list; final Map<String, Notifier> map;
        public ByCollections(List<Notifier> list, Map<String, Notifier> map) { this.list = list; this.map = map; }
        public String describe() {
            return "list:" + String.join(",", list.stream().map(Notifier::name).toList()) + ";map_keys:" + String.join(",", map.keySet());
        }
    }

    @SpringBootConfiguration @EnableAutoConfiguration @Import({EmailNotifier.class, SmsNotifier.class, ByType.class})
    public static class ByTypeApp {}
    @SpringBootConfiguration @EnableAutoConfiguration @Import({EmailNotifier.class, SmsNotifier.class, ByName.class})
    public static class ByNameApp {}
    @SpringBootConfiguration @EnableAutoConfiguration @Import({EmailNotifier.class, SmsNotifier.class, PrimaryEmail.class, ByType.class})
    public static class PrimaryApp {}
    @SpringBootConfiguration @EnableAutoConfiguration @Import({EmailNotifier.class, SmsNotifier.class, PrimaryEmail.class, ByQualifier.class})
    public static class QualifierApp {}
    @SpringBootConfiguration @EnableAutoConfiguration @Import({EmailNotifier.class, SmsNotifier.class, ByCollections.class})
    public static class CollectionsApp {}
}
