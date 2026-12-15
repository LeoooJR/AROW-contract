import { test } from "node:test";
import { format } from "node:util";

export function each<Row>(rows: readonly Row[]) {
  return (
    title: string,
    run: (
      ...values: Row extends readonly unknown[] ? Row : [Row]
    ) => void | Promise<void>,
  ): void => {
    for (const row of rows) {
      const args = (Array.isArray(row) ? row : [row]) as Parameters<typeof run>;
      test(format(title.replaceAll("%p", "%o"), ...args), () => run(...args));
    }
  };
}
