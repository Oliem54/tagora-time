import { describe, expect, it } from "vitest";
import {
  overrideFromApprovedRequest,
  type EffectifsScheduleRequest,
} from "./effectifs-schedule-request.shared";

function approvedPartial(startLocal: string, endLocal: string): EffectifsScheduleRequest {
  return {
    id: "partial-1",
    employeeId: 1,
    employeeNom: null,
    requestType: "partial_absence",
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
  };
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
});
