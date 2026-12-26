// J30: equals(OverrideTypo) is an overload, not an override of equals(Object); @Override turns the mistake into a compile error
class OverrideTypo {
    final long cents;
    OverrideTypo(long cents) { this.cents = cents; }
    @Override public boolean equals(OverrideTypo other) { return other != null && other.cents == cents; }
}
