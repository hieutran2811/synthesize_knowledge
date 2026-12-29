// J30: an override may not narrow access (callers holding a Base reference must still be able to call it)
class Base { public String name() { return "base"; } }
class WeakerAccess extends Base { @Override protected String name() { return "sub"; } }
