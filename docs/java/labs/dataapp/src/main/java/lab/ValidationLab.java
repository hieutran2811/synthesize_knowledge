package lab;

import jakarta.validation.Constraint;
import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;
import jakarta.validation.ConstraintViolation;
import jakarta.validation.Payload;
import jakarta.validation.Valid;
import jakarta.validation.Validation;
import jakarta.validation.Validator;
import jakarta.validation.ValidatorFactory;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Null;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;
import java.lang.reflect.Method;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.TreeSet;

// J37: Bean Validation 3.1 with Hibernate Validator 9.1.6: what is checked, what silently is not, and what it costs.
public class ValidationLab {

    public static class Text {
        @NotNull public String notNull;
        @NotEmpty public String notEmpty;
        @NotBlank public String notBlank;
        Text(String v) { notNull = v; notEmpty = v; notBlank = v; }
    }

    public static class OptionalFields {
        @Size(min = 3) public String code;
        @Email public String email;
    }

    public static class Customer { @NotBlank public String name; Customer(String n) { name = n; } }
    public static class Line { @Positive public int qty; Line(int q) { qty = q; } }

    public interface OnCreate { }

    public static class Order {
        @Null(groups = OnCreate.class) public Long id = 5L;
        public Customer plainCustomer = new Customer("");              // no @Valid: not cascaded
        @Valid public Customer validCustomer = new Customer("");
        public List<@Valid Line> lines = List.of(new Line(1), new Line(-2));
        public List<@NotNull String> tags = java.util.Arrays.asList("a", null);
    }

    @Target(ElementType.TYPE) @Retention(RetentionPolicy.RUNTIME) @Constraint(validatedBy = RangeValidator.class)
    public @interface ValidRange { String message() default "from must not be after to"; Class<?>[] groups() default {}; Class<? extends Payload>[] payload() default {}; }

    public static class RangeValidator implements ConstraintValidator<ValidRange, Period> {
        public boolean isValid(Period p, ConstraintValidatorContext c) { return p.from <= p.to; }
    }

    @ValidRange public static class Period { public int from, to; Period(int f, int t) { from = f; to = t; } }

    @Target(ElementType.FIELD) @Retention(RetentionPolicy.RUNTIME) @Constraint(validatedBy = EchoValidator.class)
    public @interface Echo { String message() default "bad"; Class<?>[] groups() default {}; Class<? extends Payload>[] payload() default {}; }

    /** Puts the rejected user input into the message template, a pattern that can turn into expression injection. */
    public static class EchoValidator implements ConstraintValidator<Echo, String> {
        public boolean isValid(String v, ConstraintValidatorContext c) {
            c.disableDefaultConstraintViolation();
            c.buildConstraintViolationWithTemplate("rejected: " + v).addConstraintViolation();
            return false;
        }
    }

    public static class Input { @Echo public String value; Input(String v) { value = v; } }

    public static class Service { public void transfer(@Positive long amount) { } }

    static <T> String props(Set<ConstraintViolation<T>> vs) {
        Set<String> s = new TreeSet<>();
        for (ConstraintViolation<T> v : vs) s.add(v.getPropertyPath().toString());
        return String.join(",", s).replace('|', '/');
    }

    public static void main(String[] args) throws Exception {
        long t0 = System.nanoTime();
        ValidatorFactory factory = Validation.buildDefaultValidatorFactory();
        Validator v = factory.getValidator();
        long t1 = System.nanoTime();
        v.validate(new Order());
        long t2 = System.nanoTime();
        int n = 20_000;
        for (int i = 0; i < n; i++) v.validate(new Order());
        long t3 = System.nanoTime();
        System.out.println("cost|factory_ms=" + (t1 - t0) / 1_000_000 + "|first_validate_ms=" + (t2 - t1) / 1_000_000
                + "|later_validate_us=" + (t3 - t2) / n / 1_000);

        for (String in : new String[]{null, "", "  ", "a"}) {
            String label = in == null ? "null" : in.isEmpty() ? "empty" : in.isBlank() ? "spaces" : "text";
            System.out.println("text|input=" + label + "|violations=" + props(v.validate(new Text(in))));
        }
        System.out.println("optional|null_size_and_email_violations=" + v.validate(new OptionalFields()).size());

        System.out.println("cascade|default_group=" + props(v.validate(new Order())));
        System.out.println("groups|on_create=" + props(v.validate(new Order(), OnCreate.class)));
        System.out.println("class_level|violations=" + props(v.validate(new Period(5, 1))) + "|count=" + v.validate(new Period(5, 1)).size());

        Method m = Service.class.getMethod("transfer", long.class);
        System.out.println("method|violations=" + v.forExecutables().validateParameters(new Service(), m, new Object[]{-5L}).size());

        System.out.println("echo|plain=" + v.validate(new Input("abc")).iterator().next().getMessage().replace('|', '/')
                + "|expression=" + v.validate(new Input("${1+1}")).iterator().next().getMessage().replace('|', '/'));

        for (Locale loc : new Locale[]{Locale.ENGLISH, Locale.FRENCH, Locale.forLanguageTag("vi")}) {
            Locale.setDefault(loc);
            Validator lv = Validation.buildDefaultValidatorFactory().getValidator();
            System.out.println("locale|tag=" + loc.toLanguageTag() + "|message=" + lv.validate(new Customer("")).iterator().next().getMessage());
        }
        factory.close();
    }
}
