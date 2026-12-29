package app;

import org.springframework.stereotype.Service;

@Service
public class CustomerService {
    private final CustomerRepo repo;

    public CustomerService(CustomerRepo repo) {
        this.repo = repo;
    }

    public App.Customer create(String name) {
        return repo.save(new App.Customer(name));
    }

    public long count() {
        return repo.count();
    }
}
