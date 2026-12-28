package lab.b5;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

import jakarta.annotation.PreDestroy;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.config.ConfigurableBeanFactory;
import org.springframework.boot.SpringBootConfiguration;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Scope;
import org.springframework.context.annotation.ScopedProxyMode;
import org.springframework.stereotype.Component;

import lab.Lab;

/** B5: a prototype inside a singleton, ObjectProvider, a prototype scoped proxy, and destroy callbacks of prototypes. */
public class ScopeLab {
    static final AtomicInteger created = new AtomicInteger();
    static final AtomicInteger destroyed = new AtomicInteger();

    public static void main(String[] args) {
        ConfigurableApplicationContext ctx = Lab.start("B5", Lab.app(App.class, "spring.main.web-application-type=none"));
        Shop shop = ctx.getBean(Shop.class);
        boolean sameInjected = shop.cart == shop.cart;
        Cart viaProviderA = shop.provider.getObject();
        Cart viaProviderB = shop.provider.getObject();
        int before = created.get();
        shop.proxied.add("x");
        int afterAdd = created.get();
        int size = shop.proxied.size();
        int afterSize = created.get();
        ctx.getBean(Cart.class);
        int createdTotal = created.get();
        ctx.close();
        System.out.println("B5 injected_same_each_time=" + sameInjected + " provider_new_each_call=" + (viaProviderA != viaProviderB)
                + " scoped_proxy_kind=" + Lab.kind(shop.proxied) + " scoped_proxy_size_after_add=" + size
                + " scoped_proxy_instances_for_add=" + (afterAdd - before) + " scoped_proxy_instances_for_size=" + (afterSize - afterAdd)
                + " prototypes_created=" + createdTotal + " prototypes_destroyed_at_close=" + destroyed.get());
    }

    @SpringBootConfiguration @EnableAutoConfiguration @Import({Cart.class, ProxiedCart.class, Shop.class})
    public static class App {}

    /** Not a bean: shared code, so Cart and ProxiedCart stay two unrelated bean types. */
    public static class Basket {
        final List<String> items = new ArrayList<>();
        public Basket() { created.incrementAndGet(); }
        public void add(String s) { items.add(s); }
        public int size() { return items.size(); }
        @PreDestroy void bye() { destroyed.incrementAndGet(); }
    }

    @Component
    @Scope(ConfigurableBeanFactory.SCOPE_PROTOTYPE)
    public static class Cart extends Basket {}

    @Component
    @Scope(value = ConfigurableBeanFactory.SCOPE_PROTOTYPE, proxyMode = ScopedProxyMode.TARGET_CLASS)
    public static class ProxiedCart extends Basket {}

    @Component
    public static class Shop {
        final Cart cart;
        final ObjectProvider<Cart> provider;
        final ProxiedCart proxied;
        public Shop(Cart cart, ObjectProvider<Cart> provider, ProxiedCart proxied) {
            this.cart = cart; this.provider = provider; this.proxied = proxied;
        }
    }
}
