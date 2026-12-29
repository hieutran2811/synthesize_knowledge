// Expected to FAIL: generic types are invariant (List<String> is not a List<Object>).
import java.util.ArrayList;
import java.util.List;
public class Invariance {
    List<Object> objects = new ArrayList<String>();
}
