import { describe, expect, it } from "vitest";
import { hororaNavForWorkspace } from "@/app/components/horora/horora-nav";

function contiguousGroups(workspace: "employe" | "direction" | "admin") {
  const labels: string[] = [];
  for (const item of hororaNavForWorkspace(workspace)) {
    if (labels[labels.length - 1] !== item.group) labels.push(item.group);
  }
  return labels;
}

describe("HORORA navigation groups", () => {
  it("keeps each group label together so the sidebar key is unique", () => {
    for (const workspace of ["employe", "direction", "admin"] as const) {
      const labels = contiguousGroups(workspace);
      expect(new Set(labels).size).toBe(labels.length);
    }
  });
});
