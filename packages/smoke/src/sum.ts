export function sum(a: number, b: number): number {
  return a + b;
}

// With noUncheckedIndexedAccess, indexing an array yields `number | undefined`.
export function first(xs: number[]): number | undefined {
  return xs[0];
}
