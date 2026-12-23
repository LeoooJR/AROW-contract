import {
  parseMilestoneInputLabel,
  METRES_PER_KILOMETRE,
} from "./kilometric-position.ts";
import type { RailwayMilestoneRange } from "./railway-milestone-range.ts";

export interface MilestoneInput {
  readonly kilometer: string;
  readonly metric: string;
}

export type MilestoneInputResolution =
  | { readonly status: "incomplete" }
  | { readonly status: "out-of-range"; readonly range: RailwayMilestoneRange }
  | { readonly status: "ready"; readonly positionMeters: number };

/** Keep only ASCII digits in a PK field and enforce its optional display length. */
export function sanitizeMilestonePart(
  value: string,
  maximumLength?: number,
): string {
  const digits = value.replace(/\D/g, "");
  return digits.slice(0, maximumLength);
}

/** Read a pasted PK with the prefix and whitespace users commonly copy. */
export function parsePastedMilestone(
  value: string,
): MilestoneInput | undefined {
  const parsed = parseMilestoneInputLabel(value.trim().replace(/^PK\s*/i, ""));
  if (parsed === undefined) return undefined;
  return { kilometer: parsed.kilometer, metric: parsed.metric };
}

/** Distinguish incomplete fields from a known position outside the selected section. */
export function validateMilestoneInput(
  range: RailwayMilestoneRange | undefined,
  kilometer: string,
  metric: string,
): MilestoneInputResolution {
  if (
    range === undefined ||
    !/^\d+$/.test(kilometer) ||
    !/^\d{3}$/.test(metric)
  ) {
    return { status: "incomplete" };
  }
  const parsed = parseMilestoneInputLabel(`${kilometer}+${metric}`);
  if (parsed === undefined) return { status: "incomplete" };
  const { positionMeters } = parsed;
  if (
    positionMeters < range.minimumPositionMeters ||
    positionMeters > range.maximumPositionMeters
  ) {
    return { status: "out-of-range", range };
  }
  return { status: "ready", positionMeters };
}

/** Advance the kilometre field while keeping the result within recorded bounds. */
export function stepMilestoneKilometer(
  range: RailwayMilestoneRange | undefined,
  input: MilestoneInput,
  direction: -1 | 1,
): MilestoneInput | undefined {
  if (range === undefined) return undefined;
  const startsAtMinimum = direction === 1 && input.kilometer === "";
  const current = /^\d+$/.test(input.kilometer) ? Number(input.kilometer) : NaN;
  const kilometer = String(
    startsAtMinimum
      ? Math.floor(range.minimumPositionMeters / METRES_PER_KILOMETRE)
      : current + direction,
  );
  const metric =
    startsAtMinimum && input.metric === ""
      ? String(range.minimumPositionMeters % METRES_PER_KILOMETRE).padStart(
          3,
          "0",
        )
      : input.metric;
  return validateMilestoneInput(range, kilometer, metric).status === "ready"
    ? { kilometer, metric }
    : undefined;
}
