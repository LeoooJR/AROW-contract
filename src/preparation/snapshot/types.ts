export interface GenerationSummary {
  readonly duplicateMilestoneCount: number;
  readonly fallbackSectionCount: number;
  readonly geometryCount: number;
  readonly geometryWithoutMilestoneCount: number;
  readonly milestoneCount: number;
  readonly railwaySectionCount: number;
  readonly skippedMilestoneCount: number;
}
