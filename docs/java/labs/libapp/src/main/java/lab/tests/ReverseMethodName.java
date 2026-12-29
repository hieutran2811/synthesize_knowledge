package lab.tests;

import java.util.Comparator;
import org.junit.jupiter.api.MethodDescriptor;
import org.junit.jupiter.api.MethodOrderer;
import org.junit.jupiter.api.MethodOrdererContext;

// Runs test methods in reverse alphabetical order (J27 uses it to show an order-dependent test).
public class ReverseMethodName implements MethodOrderer {
    @Override public void orderMethods(MethodOrdererContext context) {
        context.getMethodDescriptors().sort(Comparator.comparing((MethodDescriptor d) -> d.getMethod().getName()).reversed());
    }
}
