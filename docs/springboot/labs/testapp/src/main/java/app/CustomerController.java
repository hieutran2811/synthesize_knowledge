package app;

import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class CustomerController {
    private final CustomerService service;

    public CustomerController(CustomerService service) {
        this.service = service;
    }

    @PostMapping("/customers")
    public Map<String, Object> create(@RequestBody Map<String, String> body) {
        return Map.of("id", service.create(body.get("name")).id);
    }

    @GetMapping("/customers/count")
    public Map<String, Object> count() {
        return Map.of("count", service.count());
    }
}
