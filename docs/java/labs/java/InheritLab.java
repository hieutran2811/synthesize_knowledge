import java.util.AbstractSet;
import java.util.Collection;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Properties;
import java.util.Set;
import java.util.Stack;

// J30: inheritance couples a subclass to how its superclass is implemented, not only to what it promises.
//   - a counting HashSet subclass double-counts addAll (HashSet.addAll calls add)
//   - the same counter written by composition counts correctly
//   - JDK classes that inherit too much: Stack (a Vector) and Properties (a Hashtable)
//   - Rectangle/Square: a subclass that breaks a caller's expectation (Liskov)
//   - default methods: a class method wins over an interface default
public class InheritLab {

    static class CountingSet<E> extends HashSet<E> {
        int added;
        @Override public boolean add(E e) { added++; return super.add(e); }
        @Override public boolean addAll(Collection<? extends E> c) { added += c.size(); return super.addAll(c); }
    }

    static class ForwardingCountingSet<E> extends AbstractSet<E> {
        private final Set<E> inner = new HashSet<>();
        int added;
        @Override public boolean add(E e) { added++; return inner.add(e); }
        @Override public boolean addAll(Collection<? extends E> c) { added += c.size(); return inner.addAll(c); }
        @Override public Iterator<E> iterator() { return inner.iterator(); }
        @Override public int size() { return inner.size(); }
    }

    static class Rectangle {
        int w, h;
        void setWidth(int w) { this.w = w; }
        void setHeight(int h) { this.h = h; }
        int area() { return w * h; }
    }

    static class Square extends Rectangle {
        @Override void setWidth(int w) { this.w = w; this.h = w; }
        @Override void setHeight(int h) { this.w = h; this.h = h; }
    }

    static int resize(Rectangle r) { r.setWidth(5); r.setHeight(4); return r.area(); }   // caller expects 20

    interface Greeter { default String hi() { return "Greeter.default"; } }
    static class Base { public String hi() { return "Base.method"; } }
    static class Mixed extends Base implements Greeter { }

    public static void main(String[] args) {
        CountingSet<String> s = new CountingSet<>();
        s.addAll(List.of("a", "b", "c"));
        ForwardingCountingSet<String> f = new ForwardingCountingSet<>();
        f.addAll(List.of("a", "b", "c"));
        System.out.println("counting|subclass_added=" + s.added + "|subclass_size=" + s.size() + "|composition_added=" + f.added + "|composition_size=" + f.size());

        Stack<Integer> st = new Stack<>();
        st.push(1); st.push(2);
        st.add(0, 99);                     // inherited from Vector: inserts at the bottom of the "stack"
        String order = st.pop() + "," + st.pop() + "," + st.pop();
        System.out.println("stack|pop_order_after_add_at_0=" + order);

        Properties props = new Properties();
        props.put("timeout", 30);          // inherited Hashtable.put accepts any Object
        System.out.println("properties|get=" + props.get("timeout") + "|getProperty=" + props.getProperty("timeout"));

        System.out.println("liskov|rectangle_area=" + resize(new Rectangle()) + "|square_area=" + resize(new Square()));
        System.out.println("defaults|class_method_wins=" + new Mixed().hi());
    }
}
