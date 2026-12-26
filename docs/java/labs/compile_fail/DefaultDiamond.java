// J30: two interfaces give unrelated defaults for the same method; the class must choose (javac rejects otherwise)
interface A { default String hi() { return "A"; } }
interface B { default String hi() { return "B"; } }
class DefaultDiamond implements A, B { }
