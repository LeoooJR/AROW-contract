import { test } from "node:test";
import { format } from "node:util";

/** Register a named Node test for each row in a fixture table. */
export function each<Row>(
  rows: readonly Row[],
): (
  title: string,
  run: (
    ...values: Row extends readonly unknown[] ? Row : [Row]
  ) => void | Promise<void>,
) => void {
  return /** Set up or exercise this case for the surrounding assertion. */ (
    title: string,
    run: (
      ...values: Row extends readonly unknown[] ? Row : [Row]
    ) => void | Promise<void>,
  ): void => {
    for (const row of rows) {
      const args = (Array.isArray(row) ? row : [row]) as Parameters<typeof run>;
      test(
        format(title.replaceAll("%p", "%o"), ...args),
        /** Run the fixture with the values from this row. */ (): void | Promise<void> =>
          run(...args),
      );
    }
  };
}
