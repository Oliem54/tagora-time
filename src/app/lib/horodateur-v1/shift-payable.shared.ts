import { isAutoMissingExpectedPunchException } from "@/app/lib/horodateur-expected-punch-missing.shared";

/**
 * Canonical payable minutes for a recomputed shift.
 *
 * `workedMinutes` is the sum of active work segments only: unpaid pause and
 * unpaid lunch intervals are already excluded from that total. Do not subtract
 * unpaid buckets again (that would double-count deductions).
 *
 * Unpaid break/lunch minutes remain stored for audit/display.
 *
 * An automatic missing-punch exception stores `impact_minutes` as the delay
 * between the scheduled time and the moment the placeholder was created.
 * Approving it confirms the event already used in the worked segments. That
 * detection delay is not payable. A reviewer can still grant payable minutes
 * by setting `approved_minutes` explicitly.
 */
export function resolveApprovedExceptionPayableMinutes(exception: {
  status: string;
  impact_minutes?: number | null;
  approved_minutes?: number | null;
  reason_label?: string | null;
  details?: string | null;
}): number {
  if (exception.status !== "approuve" && exception.status !== "modifie") {
    return 0;
  }

  if (typeof exception.approved_minutes === "number") {
    return Math.max(0, Math.floor(exception.approved_minutes));
  }

  if (
    isAutoMissingExpectedPunchException({
      reasonLabel: exception.reason_label,
      details: exception.details,
    })
  ) {
    return 0;
  }

  return Math.max(0, Math.floor(exception.impact_minutes ?? 0));
}

/**
 * Official payroll minutes truncate a partial minute.
 * This is the same rule as SQL `floor(extract(epoch from (end - start)) / 60)`.
 * Provisional display keeps the rounded `diffMinutes` helper.
 */
export function officialElapsedMinutes(startIso: string, endIso: string): number {
  const start = new Date(startIso).getTime();
  const end = new Date(endIso).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return 0;
  }
  return Math.floor((end - start) / 60000);
}

export function computeShiftPayableMinutes(options: {
  workedMinutes: number;
  unpaidBreakMinutes: number;
  unpaidLunchMinutes: number;
  approvedExceptionMinutes: number;
}): number {
  void options.unpaidBreakMinutes;
  void options.unpaidLunchMinutes;
  return Math.max(
    0,
    Math.floor(options.workedMinutes) + Math.floor(options.approvedExceptionMinutes)
  );
}
