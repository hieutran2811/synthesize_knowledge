// J38: provides an implementation without exporting any package
module lab.impl {
    requires lab.api;
    provides lab.api.Greeter with lab.impl.HelloGreeter;
}
