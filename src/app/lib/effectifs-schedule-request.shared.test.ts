import { describe, expect, it } from "vitest";
import {
  buildApprovedOverrideMap,
  issuedPayrollBlocksScheduleCancellation,
  overrideFromApprovedRequest,
  type EffectifsScheduleRequest,
  type EffectifsScheduleRequestType,
} from "./effectifs-schedule-request.shared";

function approvedRequest(
  requestType: EffectifsScheduleRequestType,
  startLocal: string,
  endLocal: string,
  extra: Partial<EffectifsScheduleRequest> = {}
): EffectifsScheduleRequest {
  return {
    id: "request-1",
    employeeId: 1,
    employeeNom: null,
    requestType,
    requestedDate: "2026-12-11",
    requestedStartDate: null,
    requestedEndDate: null,
    isFullDay: false,
    startLocal,
    endLocal,
    targetDepartmentKey: null,
    targetLocation: null,
    reason: null,
    status: "approved",
    reviewedBy: null,
    reviewedAt: null,
    reviewNote: null,
    createdAt: "2026-12-11T12:00:00.000Z",
    updatedAt: "2026-12-11T12:00:00.000Z",
    ...extra,
  };
}

function approvedPartial(startLocal: string, endLocal: string) {
  return approvedRequest("partial_absence", startLocal, endLocal);
}

describe("overrideFromApprovedRequest partial absence", () => {
  it("keeps the rest of the shift when the absence is at the start", () => {
    expect(
      overrideFromApprovedRequest("08:00", "16:00", approvedPartial("08:00", "10:00"))
    ).toEqual({ kind: "slice", start: "10:00", end: "16:00" });
  });

  it("keeps the morning when the absence is at the end", () => {
    expect(
      overrideFromApprovedRequest("08:00", "16:00", approvedPartial("14:00", "16:00"))
    ).toEqual({ kind: "slice", start: "08:00", end: "14:00" });
  });

  it("removes the day only when the absence covers the shift", () => {
    expect(
      overrideFromApprovedRequest("08:00", "16:00", approvedPartial("07:00", "17:00"))
    ).toEqual({ kind: "exclude" });
  });

  it("keeps the morning and the afternoon around a middle absence", () => {
    expect(
      overrideFromApprovedRequest("08:00", "16:00", approvedPartial("10:00", "12:00"))
    ).toEqual({
      kind: "segments",
      ranges: [
        { start: "08:00", end: "10:00" },
        { start: "12:00", end: "16:00" },
      ],
    });
  });

  it("adds extra availability on a day without a habitual shift", () => {
    const map = buildApprovedOverrideMap(
      [approvedRequest("available_extra", "18:00", "20:00", { requestedDate: "2026-12-11" })],
      () => ({ active: false, start: null, end: null }),
      () => 4
    );
    expect(map.get("2026-12-11")?.get(1)).toEqual({
      kind: "slice",
      start: "18:00",
      end: "20:00",
    });
  });

  it("exchanges the habitual shifts of the two employees", () => {
    const map = buildApprovedOverrideMap(
      [
        approvedRequest("swap_shift", "13:00", "17:00", {
          requestedDate: "2026-12-11",
          targetLocation: "employe:2",
        }),
      ],
      (employeeId) =>
        employeeId === 1
          ? { active: true, start: "08:00", end: "12:00" }
          : { active: true, start: "13:00", end: "17:00" },
      () => 4
    );
    expect(map.get("2026-12-11")?.get(1)).toEqual({ kind: "slice", start: "13:00", end: "17:00" });
    expect(map.get("2026-12-11")?.get(2)).toEqual({ kind: "slice", start: "08:00", end: "12:00" });
  });

  it("refuses cancellation inside an issued payroll period and keeps a cancelled request off the schedule", () => {
    expect(
      issuedPayrollBlocksScheduleCancellation(
        ["2026-12-11"],
        [{ start: "2026-12-01", end: "2026-12-15" }]
      )
    ).toBe(true);
    expect(
      issuedPayrollBlocksScheduleCancellation(
        ["2026-12-20"],
        [{ start: "2026-12-01", end: "2026-12-15" }]
      )
    ).toBe(false);
    const cancelled = approvedRequest("partial_absence", "08:00", "10:00", {
      status: "cancelled",
      requestedDate: "2026-12-11",
    });
    const map = buildApprovedOverrideMap(
      [cancelled],
      () => ({ active: true, start: "08:00", end: "16:00" }),
      () => 4
    );
    expect(map.get("2026-12-11")).toBeUndefined();
  });
});
