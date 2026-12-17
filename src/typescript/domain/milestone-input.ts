import { parseMilestoneInputLabel } from "./kilometric-position.ts";
import type { RailwayMilestoneRange } from "./railway-milestone-range.ts";

export interface MilestoneInput {
  readonly kilometer: string;
  readonly metric: string;
}

export type MilestoneInputResolution =
  | { readonly status: "incomplete" }
  | { readonly status: "out-of-range"; readonly range: RailwayMilestoneRange }
  | { readonly status: "ready"; readonly positionMeters: number };

export function sanitizeMilestonePart(
  value: string,
  maximumLength?: number,
): string {
  const digits = value.replace(/\D/g, "");
  return digits.slice(0, maximumLength);
}

export function parsePastedMilestone(
  value: string,
): MilestoneInput | undefined {
  const parsed = parseMilestoneInputLabel(value.trim().replace(/^PK\s*/i, ""));
  if (parsed === undefined) return undefined;
  return { kilometer: parsed.kilometer, metric: parsed.metric };
}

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
      ? Math.floor(range.minimumPositionMeters / 1000)
      : current + direction,
  );
  const metric =
    startsAtMinimum && input.metric === ""
      ? String(range.minimumPositionMeters % 1000).padStart(3, "0")
      : input.metric;
  return validateMilestoneInput(range, kilometer, metric).status === "ready"
    ? { kilometer, metric }
    : undefined;
}
