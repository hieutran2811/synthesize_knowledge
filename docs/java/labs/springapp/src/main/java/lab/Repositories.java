package lab;

import java.util.List;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Slice;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

interface CustomerRepo extends JpaRepository<Customer, Long> { }

interface ProductRepo extends JpaRepository<Product, String> { }

interface TrackedProductRepo extends JpaRepository<TrackedProduct, String> { }

interface OrderRepo extends JpaRepository<PurchaseOrder, Long> {
    interface TotalOnly { Long getId(); long getTotal(); }

    Page<PurchaseOrder> findByStatus(String status, Pageable page);

    Slice<PurchaseOrder> findSliceByStatus(String status, Pageable page);

    List<PurchaseOrder> findTop20ByStatusAndIdGreaterThanOrderByIdAsc(String status, Long afterId);

    List<PurchaseOrder> findFirst50ByStatusOrderByIdAsc(String status);

    @EntityGraph(attributePaths = "customer")
    @Query("select o from PurchaseOrder o where o.status = :status order by o.id")
    List<PurchaseOrder> withCustomer(@Param("status") String status, Pageable page);

    List<TotalOnly> findTotalsFirst20ByStatusOrderByIdAsc(String status);

    @Modifying
    @Query("update PurchaseOrder o set o.status = :status where o.id = :id")
    int setStatus(@Param("id") Long id, @Param("status") String status);

    @Modifying(clearAutomatically = true)
    @Query("update PurchaseOrder o set o.status = :status where o.id = :id")
    int setStatusAndClear(@Param("id") Long id, @Param("status") String status);
}
