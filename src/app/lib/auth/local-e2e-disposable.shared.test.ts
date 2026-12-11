import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { assessReceptionProofs } from "@/app/lib/livraisons/reception-proofs.shared";
import {
  LOCAL_E2E_OTHER_CHAUFFEUR_ID,
  localE2eAddProof,
  localE2eBookGrant,
  localE2eCalculations,
  localE2eDayRows,
  localE2eOperationalObjective,
  localE2eProofsFor,
  localE2eVisibleCalculations,
  resetLocalE2eStore,
} from "@/app/lib/auth/local-e2e-disposable.shared";
import {
  LOCAL_E2E_CHAUFFEUR_ID,
  LOCAL_E2E_COMPANY_NORD,
  LOCAL_E2E_COMPANY_SUD,
  LOCAL_E2E_DAY,
  resolveLocalE2eIdentity,
} from "@/app/lib/auth/horora-local-e2e-persona.shared";

const TODAY = "2026-11-29";

describe("isolated disposable exercise", () => {
  it("keeps a persona closed unless the local fixture gate is open", () => {
    expect(resolveLocalE2eIdentity({ fixtureEnabled: false, cookie: "admin" })).toBeNull();
    expect(resolveLocalE2eIdentity({ fixtureEnabled: true, cookie: null })).toBeNull();
    expect(resolveLocalE2eIdentity({ fixtureEnabled: true, cookie: "direction" })?.permissions).toEqual([
      "terrain",
      "livraisons",
      "commissions",
    ]);
    expect(
      resolveLocalE2eIdentity({ fixtureEnabled: true, cookie: "sans_livraison" })?.permissions
    ).not.toContain("livraisons");
  });

  it("calculates fixed, percentage and tier amounts with the existing engine", () => {
    const rows = localE2eCalculations(TODAY);
    const byId = new Map(rows.map((row) => [row.objective.id, row]));
    expect(byId.get("e2e-obj-fixe")?.entry.calculated_amount).toBe(150);
    expect(byId.get("e2e-obj-pourcentage")?.entry.calculated_amount).toBe(200);
    expect(byId.get("e2e-obj-unites")?.entry.calculated_amount).toBe(75);
    expect(byId.get("e2e-obj-fixe")?.objective.computed_status).toBe("achieved");
    expect(byId.get("e2e-obj-unites")?.objective.computed_status).toBe("partially_achieved");
    expect(byId.get("e2e-obj-unites")?.objective.achieved_sales_count).toBe(4);
    expect(byId.get("e2e-obj-pourcentage")?.objective.achieved_amount).toBe(2000);
  });

  it("hides the other company and strips money from the operational row", () => {
    const nord = localE2eVisibleCalculations([LOCAL_E2E_COMPANY_NORD], TODAY);
    expect(nord.map((row) => row.objective.id)).not.toContain("e2e-obj-sud");
    const operational = localE2eOperationalObjective(nord[0].objective);
    expect(operational).not.toHaveProperty("target_amount");
    expect(operational).not.toHaveProperty("achieved_amount");
    expect(operational).not.toHaveProperty("total_calculated_amount");
    expect(operational.created_by_name).toBe("Admin Fictif");
  });

  it("keeps the ungeocoded stop and drops the other company from the day", () => {
    resetLocalE2eStore();
    const rows = localE2eDayRows({
      date: LOCAL_E2E_DAY,
      mode: "livraison",
      companies: [LOCAL_E2E_COMPANY_NORD],
    });
    expect(rows.map((row) => row.ordre_arret)).toEqual([1, 2, 3]);
    expect(rows[1]?.latitude).toBeNull();
    expect(rows.map((row) => row.client)).not.toContain("Client Autre Entreprise");
  });

  it("names the commission breadcrumb from the page title", () => {
    const shell = readFileSync("src/app/components/horora/HororaAppShell.tsx", "utf8");
    expect(shell).toContain("const crumb = title ?? PAGE_CRUMB[active] ?? heading;");
  });

  it("keeps an admin inside the companies explicitly assigned to that identity", () => {
    const dual = resolveLocalE2eIdentity({ fixtureEnabled: true, cookie: "admin" });
    const limited = resolveLocalE2eIdentity({ fixtureEnabled: true, cookie: "admin_limite" });
    const direction = resolveLocalE2eIdentity({ fixtureEnabled: true, cookie: "direction" });
    expect(dual?.companies).toEqual([LOCAL_E2E_COMPANY_NORD, LOCAL_E2E_COMPANY_SUD]);
    expect(limited?.companies).toEqual([LOCAL_E2E_COMPANY_NORD]);
    expect(limited && localE2eBookGrant(limited, LOCAL_E2E_CHAUFFEUR_ID)).toBe(true);
    expect(limited && localE2eBookGrant(limited, LOCAL_E2E_OTHER_CHAUFFEUR_ID)).toBe(false);
    expect(dual && localE2eBookGrant(dual, LOCAL_E2E_OTHER_CHAUFFEUR_ID)).toBe(true);
    expect(direction && localE2eBookGrant(direction, LOCAL_E2E_OTHER_CHAUFFEUR_ID)).toBe(false);
    expect(localE2eVisibleCalculations([LOCAL_E2E_COMPANY_NORD], TODAY).map((row) => row.objective.id)).not.toContain(
      "e2e-obj-sud"
    );
  });

  it("stores a fictional voice file and still requires it before completion", () => {
    resetLocalE2eStore();
    const audio = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]);
    const proof = localE2eAddProof({
      sourceId: "9101",
      companies: [LOCAL_E2E_COMPANY_NORD],
      typePreuve: "voice",
      categorie: "preuve_livraison",
      nom: "preuve-vocale-fictive.webm",
      mimeType: "audio/webm",
      commentaire: "Fichier vocal fictif, sans microphone.",
      bytes: audio,
      createdBy: "Livreur Fictif",
    });
    expect(proof?.type_preuve).toBe("voice");
    expect(proof?.mime_type).toBe("audio/webm");
    expect(localE2eProofsFor("9101", [LOCAL_E2E_COMPANY_NORD])?.[0]?.bytes).toEqual(audio);
    expect(
      localE2eAddProof({
        sourceId: "9199",
        companies: [LOCAL_E2E_COMPANY_NORD],
        typePreuve: "voice",
        categorie: "preuve_livraison",
        nom: "interdit.webm",
        mimeType: "audio/webm",
        commentaire: "",
        bytes: audio,
        createdBy: "Livreur Fictif",
      })
    ).toBeNull();
    expect(assessReceptionProofs([{ type_preuve: "signature" }]).isComplete).toBe(false);
    expect(
      assessReceptionProofs([{ type_preuve: "signature" }, { type_preuve: "voice" }]).isComplete
    ).toBe(true);
    const voice = readFileSync(
      "src/app/components/livraisons/day-delivery/StopVoiceQuickCapture.tsx",
      "utf8"
    );
    expect(voice).toContain("Micro bloque");
    expect(voice).toContain('typePreuve: "voice"');
    const rule = readFileSync("src/app/lib/livraisons/reception-proofs.shared.ts", "utf8");
    expect(rule).toContain("isComplete: hasSignature && hasVoiceConfirmation");
  });

  it("names the departure from the configured depot", () => {
    const view = readFileSync("src/app/components/livraisons/DayOperationsView.tsx", "utf8");
    expect(view).not.toContain("#0 DEPOT OLIEM");
    expect(view).toContain("Depot non configure");
    expect(view).toContain("Aucun depot configure pour cette entreprise");
  });
});
