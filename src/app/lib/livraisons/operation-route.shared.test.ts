import { describe, expect, it } from "vitest";
import {
  dayOperationModeFromParam,
  employeeOperationsDayHref,
  employeeOperationsListHref,
  employeeOperationViewFromParam,
} from "./operation-route.shared";

describe("employee delivery and pickup routes", () => {
  it("keeps a pickup day on the pickup operation", () => {
    expect(employeeOperationViewFromParam("ramassages")).toBe("ramassages");
    expect(dayOperationModeFromParam("ramassages")).toBe("ramassage");
    expect(employeeOperationsDayHref("2026-12-10", "ramassages")).toBe(
      "/employe/livraisons/jour?date=2026-12-10&view=ramassages"
    );
    expect(employeeOperationsListHref("ramassages")).toBe("/employe/livraisons?view=ramassages");
  });

  it("keeps a delivery day on the delivery operation", () => {
    expect(employeeOperationViewFromParam(null)).toBe("livraisons");
    expect(dayOperationModeFromParam("livraisons")).toBe("livraison");
    expect(employeeOperationsDayHref("2026-12-10", "livraisons")).toBe(
      "/employe/livraisons/jour?date=2026-12-10"
    );
    expect(employeeOperationsListHref("livraisons")).toBe("/employe/livraisons");
  });
});
