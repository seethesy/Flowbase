// THROWAWAY (FLOW-551/552 verification): reverted before merge.
import { test, expect } from "../auth-fixture";

// AC2: a lint error (unused variable) and a type error in one static run.
const unusedForLint = 1;
const typeError: number = "not a number";

// AC1: six broken tests in one shard, all reported in one run.
for (const n of [1, 2, 3, 4, 5, 6])
  test(`FLOW-551 verification: broken test ${n}`, () => {
    expect(n).toBe(0);
  });

// AC3: fails on the first attempt, passes on the retry.
test("FLOW-551 verification: passes only on retry", ({}, testInfo) => {
  expect(testInfo.retry).toBe(1);
  expect(typeError).toBeDefined();
});
