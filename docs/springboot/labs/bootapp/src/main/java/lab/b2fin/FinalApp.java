package lab.b2fin;

import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** B2 final_class: a final class with a @Transactional method cannot be subclassed by CGLIB. */
@SpringBootApplication
public class FinalApp {
    @Service
    public static final class Ledger {
        @Transactional
        public void post() {
        }
    }
}
