type AssertAssignable<Target, Source extends Target> = Source;

// overall test
import type * as webComponents from "../../web/components/_index-test-only";
import type * as nativeComponents from "./_index-tests";
export type Test = AssertAssignable<
  typeof webComponents,
  typeof nativeComponents
>;

// icons
import type * as webIcons from "../../web/components/icons";
import type * as Icons from "./icons";
export type TestIcons = AssertAssignable<typeof webIcons, typeof Icons>;
