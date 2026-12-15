import { isUnsignedInteger } from "../value-validation.ts";

const MILESTONE_LABEL = /^(\d+)\+(\d{3})$/;

export interface ParsedMilestoneLabel {
  readonly kilometer: string;
  readonly metric: string;
  readonly positionMeters: number;
}

export function isKilometricPosition(value: unknown): value is number {
  return isUnsignedInteger(value);
}

/** Parse entered PK text before the caller applies its section bounds. */
export function parseMilestoneInputLabel(
  value: string,
): ParsedMilestoneLabel | undefined {
  const match = MILESTONE_LABEL.exec(value);
  if (match === null) {
    return undefined;
  }

  const kilometer = match[1];
  const metric = match[2];
  const positionMeters = Number(kilometer) * 1000 + Number(metric);
  return Object.freeze({
    kilometer,
    metric,
    positionMeters,
  });
}

/** Parse a PK that can be represented exactly in the reference and wire formats. */
export function parseMilestoneLabel(
  value: string,
): ParsedMilestoneLabel | undefined {
  const parsed = parseMilestoneInputLabel(value);
  return parsed !== undefined && isKilometricPosition(parsed.positionMeters)
    ? parsed
    : undefined;
}

export function isMilestoneLabelForPosition(
  label: unknown,
  positionMeters: unknown,
): boolean {
  if (typeof label !== "string" || !isKilometricPosition(positionMeters)) {
    return false;
  }

  return parseMilestoneLabel(label)?.positionMeters === positionMeters;
}
