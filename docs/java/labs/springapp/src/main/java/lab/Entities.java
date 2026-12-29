package lab;

import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.PostLoad;
import jakarta.persistence.PostPersist;
import jakarta.persistence.Table;
import jakarta.persistence.Transient;
import org.springframework.data.domain.Persistable;

// J28 entities. Fields are package-private on purpose: the lab code reads them through getters only.
final class Entities {
    private Entities() { }
}

@Entity
@Table(name = "customer")
class Customer {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) Long id;
    String name;
    protected Customer() { }
    Customer(String name) { this.name = name; }
    public Long getId() { return id; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
}

@Entity
@Table(name = "purchase_order", indexes = @Index(columnList = "status"))
class PurchaseOrder {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) Long id;
    String status;
    long total;
    @ManyToOne(fetch = FetchType.LAZY) Customer customer;
    protected PurchaseOrder() { }
    public Long getId() { return id; }
    public String getStatus() { return status; }
    public long getTotal() { return total; }
    public Customer getCustomer() { return customer; }
}

// Id assigned by the application (a SKU), no @Version: Spring Data cannot tell new from existing.
@Entity
@Table(name = "product")
class Product {
    @Id String sku;
    String name;
    protected Product() { }
    Product(String sku, String name) { this.sku = sku; this.name = name; }
}

// Same shape, but tells Spring Data whether it is new.
@Entity
@Table(name = "tracked_product")
class TrackedProduct implements Persistable<String> {
    @Id String sku;
    String name;
    @Transient boolean fresh = true;
    protected TrackedProduct() { }
    TrackedProduct(String sku, String name) { this.sku = sku; this.name = name; }
    @Override public String getId() { return sku; }
    @Override public boolean isNew() { return fresh; }
    @PostPersist @PostLoad void markNotNew() { fresh = false; }
}
