// J30 interface evolution, version 2: one abstract method and one default method added
public interface Plugin {
    String name();
    String version();                                   // new abstract method
    default String describe() { return name() + " (default describe)"; }   // new default method
}
