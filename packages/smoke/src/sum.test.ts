import { describe, expect, it } from "vitest";
import { first, sum } from "./sum";

describe("sum", () => {
  it("adds two numbers", () => {
    expect(sum(2, 3)).toBe(5);
  });

  it("handles negative numbers", () => {
    expect(sum(-4, 1)).toBe(-3);
  });
});

describe("first", () => {
  it("returns the first element, or undefined for an empty array", () => {
    expect(first([7, 8])).toBe(7);
    expect(first([])).toBeUndefined();
  });
});
