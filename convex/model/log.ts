/**
 * Structured action logging: one JSON line per event so production issues can
 * be grepped out of the Convex log stream by function and item.
 */

type LogFields = {
  fn: string;
  phase: string;
  itemId?: string;
  spaceId?: string;
  ms?: number;
  attempt?: number;
  [key: string]: string | number | boolean | undefined;
};

export function logEvent(fields: LogFields): void {
  console.log(JSON.stringify(fields));
}

export function logError(fields: LogFields, error: unknown): void {
  console.error(
    JSON.stringify({
      ...fields,
      error: error instanceof Error ? error.message : String(error),
    }),
  );
}
