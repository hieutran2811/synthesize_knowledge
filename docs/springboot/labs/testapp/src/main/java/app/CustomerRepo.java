package app;

import java.util.List;

import org.springframework.data.jpa.repository.JpaRepository;

public interface CustomerRepo extends JpaRepository<App.Customer, Long> {
    List<App.Customer> findByName(String name);

    long countByName(String name);
}
