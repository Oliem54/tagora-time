import { describe, expect, it } from "vitest";
import {
  permisPhotoDeletionAllowed,
  permisPhotoPathFromReference,
} from "@/app/lib/documents/permis-photo-path.shared";

describe("permis photo storage path", () => {
  it("allows only this employee's fictional license image", () => {
    expect(permisPhotoDeletionAllowed(42, "permis/42/recto-1710000000000.png")).toBe(true);
    expect(permisPhotoDeletionAllowed(42, "permis/42/verso-1710000000000.webp")).toBe(true);
  });

  it("refuses another employee, another folder, and a traversal path", () => {
    expect(permisPhotoDeletionAllowed(42, "permis/43/recto-1710000000000.png")).toBe(false);
    expect(permisPhotoDeletionAllowed(42, "contrats/42/recto-1710000000000.png")).toBe(false);
    expect(permisPhotoDeletionAllowed(42, "permis/42/../43/recto-1.png")).toBe(false);
    expect(permisPhotoDeletionAllowed(42, "permis/42/notes.pdf")).toBe(false);
  });

  it("reads a public license URL and refuses a document outside the license folder", () => {
    expect(
      permisPhotoPathFromReference(
        42,
        "/api/direction/ressources/employes/42/permis-photo?path=permis%2F42%2Frecto-1710000000000.png"
      )
    ).toBe("permis/42/recto-1710000000000.png");
    expect(
      permisPhotoPathFromReference(
        42,
        "storage://photos-dossiers/operation-proofs/dossier/9/document-1.png"
      )
    ).toBeNull();
  });
});
