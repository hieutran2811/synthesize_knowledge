// J38: uses the Greeter service; knows nothing about lab.impl at compile time
module lab.app {
    requires lab.api;
    uses lab.api.Greeter;
}
