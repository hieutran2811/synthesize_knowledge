package lab;

import static org.junit.platform.engine.discovery.DiscoverySelectors.selectClass;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import lab.tests.LifecycleTests;
import lab.tests.OrderDependentTests;
import lab.tests.ParameterizedSquareTests;
import lab.tests.StrictStubsTests;
import org.assertj.core.api.Assertions;
import org.assertj.core.api.SoftAssertions;
import org.junit.platform.engine.TestExecutionResult;
import org.junit.platform.launcher.Launcher;
import org.junit.platform.launcher.LauncherDiscoveryRequest;
import org.junit.platform.launcher.TestExecutionListener;
import org.junit.platform.launcher.TestIdentifier;
import org.junit.platform.launcher.core.LauncherDiscoveryRequestBuilder;
import org.junit.platform.launcher.core.LauncherFactory;

// J27: JUnit 6.1.3, Mockito 5.24.0, AssertJ 3.27.7 as they behave, run through the JUnit Platform Launcher.
public class TestLab {
    record Outcome(String name, String status, String error) { }

    static List<Outcome> run(Class<?> testClass, String methodOrderer) {
        LauncherDiscoveryRequestBuilder b = LauncherDiscoveryRequestBuilder.request().selectors(selectClass(testClass));
        if (methodOrderer != null) b.configurationParameter("junit.jupiter.testmethod.order.default", methodOrderer);
        LauncherDiscoveryRequest req = b.build();
        List<Outcome> out = new ArrayList<>();
        Launcher launcher = LauncherFactory.create();
        launcher.execute(req, new TestExecutionListener() {
            @Override public void executionFinished(TestIdentifier id, TestExecutionResult r) {
                if (!id.isTest()) return;
                String err = r.getThrowable().map(t -> t.getClass().getSimpleName()).orElse("none");
                out.add(new Outcome(id.getDisplayName().replace("|", "/").replace("=", ":"), r.getStatus().toString(), err));
            }
        });
        return out;
    }

    static String fmt(List<Outcome> os) {
        StringBuilder sb = new StringBuilder();
        for (Outcome o : os) sb.append("|").append(o.name().replaceAll("[^A-Za-z0-9_]", "")).append("=").append(o.status()).append(":").append(o.error());
        return sb.toString();
    }

    public static final class FinalPriceService {
        public String currency() { return "real"; }
    }

    public interface Repo {
        String name(); int count(); boolean active(); List<String> tags(); Optional<String> find(); Integer boxed();
    }

    public static void main(String[] args) {
        OrderDependentTests.reset();
        List<Outcome> byName = run(OrderDependentTests.class, "org.junit.jupiter.api.MethodOrderer$MethodName");
        String namedOrder = String.join(">", OrderDependentTests.RAN);
        OrderDependentTests.reset();
        List<Outcome> reversed = run(OrderDependentTests.class, "lab.tests.ReverseMethodName");
        String reversedOrder = String.join(">", OrderDependentTests.RAN);
        OrderDependentTests.reset();
        run(OrderDependentTests.class, null);
        String default1 = String.join(">", OrderDependentTests.RAN);
        OrderDependentTests.reset();
        run(OrderDependentTests.class, null);
        String default2 = String.join(">", OrderDependentTests.RAN);
        System.out.println("order|method_name_order=" + namedOrder + fmt(byName));
        System.out.println("order|reverse_order=" + reversedOrder + fmt(reversed));
        System.out.println("order|default_run1=" + default1 + "|default_run2=" + default2 + "|default_repeatable=" + default1.equals(default2));

        List<Outcome> life = run(LifecycleTests.class, null);
        System.out.println("lifecycle|tests=" + life.size() + "|distinct_instances=" + LifecycleTests.INSTANCES.size() + "|max_counter=" + LifecycleTests.maxCounter);

        System.out.println("strict_stubs" + fmt(run(StrictStubsTests.class, null)) + "|same_file_call_returned=" + StrictStubsTests.sameFileReturned);

        List<Outcome> param = run(ParameterizedSquareTests.class, null);
        System.out.println("parameterized|executions=" + param.size() + "|all_successful=" + param.stream().allMatch(o -> o.status().equals("SUCCESSFUL")));

        Repo repo = mock(Repo.class);
        System.out.println("mock_defaults|string=" + repo.name() + "|int=" + repo.count() + "|boolean=" + repo.active()
                + "|list_empty=" + repo.tags().isEmpty() + "|optional_empty=" + repo.find().isEmpty() + "|boxed_integer=" + repo.boxed());

        FinalPriceService fps = mock(FinalPriceService.class);
        when(fps.currency()).thenReturn("mocked");
        System.out.println("mock_final|final_class_stubbed=" + fps.currency());

        String junitMsg, assertjMsg, softMsg;
        try { org.junit.jupiter.api.Assertions.assertEquals(List.of("a", "b", "c"), List.of("a", "c", "d")); junitMsg = "none"; }
        catch (AssertionError e) { junitMsg = e.getMessage(); }
        try { Assertions.assertThat(List.of("a", "c", "d")).containsExactly("a", "b", "c"); assertjMsg = "none"; }
        catch (AssertionError e) { assertjMsg = e.getMessage(); }
        SoftAssertions soft = new SoftAssertions();
        soft.assertThat(1).isEqualTo(2);
        soft.assertThat("abc").startsWith("x");
        soft.assertThat(List.of(1)).isEmpty();
        try { soft.assertAll(); softMsg = "none"; } catch (AssertionError e) { softMsg = e.getMessage(); }
        System.out.println("assert_messages|junit_lines=" + junitMsg.lines().count() + "|assertj_lines=" + assertjMsg.lines().count()
                + "|assertj_mentions_not_found=" + assertjMsg.contains("not found") + "|assertj_mentions_unexpected=" + assertjMsg.contains("not expected")
                + "|soft_reports_all_3=" + softMsg.contains("3 failures"));
        System.out.println("@@junit_message@@" + junitMsg.replace("\n", "\\n"));
        System.out.println("@@assertj_message@@" + assertjMsg.replace("\n", "\\n"));
    }
}
