import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { getChauffeurIdForAuthUser } = vi.hoisted(() => ({
  getChauffeurIdForAuthUser: vi.fn(async (): Promise<number | null> => 42),
}));

vi.mock("@/app/lib/app-alerts-dual-write.server", () => ({
  getChauffeurIdForAuthUser,
}));

import { assertCanTriggerEnRoute } from "@/app/lib/livraisons/livraison-access.server";

const supabase = {} as never;

describe("authorized driver completion", () => {
  beforeEach(() => {
    getChauffeurIdForAuthUser.mockResolvedValue(42);
  });

  it("lets the assigned employee complete and refuses another driver", async () => {
    const allowed = await assertCanTriggerEnRoute({
      supabase,
      authUserId: "driver-42",
      role: "employe",
      livraison: { chauffeur_id: 42 },
    });
    expect(allowed).toEqual({ allowed: true });

    const refused = await assertCanTriggerEnRoute({
      supabase,
      authUserId: "driver-42",
      role: "employe",
      livraison: { chauffeur_id: 7 },
    });
    expect(refused).toEqual({
      allowed: false,
      message: "Cette livraison est assignee a un autre livreur.",
      status: 403,
    });
  });

  it("refuses an employee account that is not a driver", async () => {
    getChauffeurIdForAuthUser.mockResolvedValueOnce(null);
    const refused = await assertCanTriggerEnRoute({
      supabase,
      authUserId: "not-a-driver",
      role: "employe",
      livraison: { chauffeur_id: 42 },
    });
    expect(refused.allowed).toBe(false);
    if (!refused.allowed) expect(refused.status).toBe(403);
  });
});
