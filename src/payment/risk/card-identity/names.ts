function isSubset(left: readonly string[], right: readonly string[]): boolean {
  return left.every((token) => right.includes(token));
}

export function areDifferentCardholderNames(
  left: readonly string[],
  right: readonly string[],
): boolean {
  return (
    left.length > 0 &&
    right.length > 0 &&
    !isSubset(left, right) &&
    !isSubset(right, left)
  );
}

/** Shortened names attach to fuller names and cannot merge two distinct people. */
export function countCardholderNames(
  names: Iterable<readonly string[]>,
): number {
  const unique = [
    ...new Map(
      [...names]
        .filter((name) => name.length > 0)
        .map((name) => [JSON.stringify(name), name]),
    ).values(),
  ];
  return unique.filter(
    (name) =>
      !unique.some(
        (other) => other.length > name.length && isSubset(name, other),
      ),
  ).length;
}
