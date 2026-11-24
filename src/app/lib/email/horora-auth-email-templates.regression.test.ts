import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  HORORA_ACCESSIBLE_PRODUCT_NAME,
  HORORA_CANONICAL_PRODUCT_NAME,
  HORORA_COLOR,
  HORORA_LEGACY_UI,
  HORORA_LIGHT_ASSET_PATH,
  HORORA_RADIUS,
  meetsWcagAaContrast,
} from "@/app/lib/brand/horora-premium-2027";

const root = process.cwd();
const templateDir = join(root, "supabase", "email-templates");

type TemplateSpec = {
  slug: string;
  htmlFile: string;
  textFile: string;
  subject: string;
};

const tokensBySlug: Record<string, string[]> = {
  invite: ["{{ .ConfirmationURL }}"],
  recovery: ["{{ .ConfirmationURL }}"],
  confirmation: ["{{ .ConfirmationURL }}", "{{ .Data.full_name }}"],
  "password-changed-notification": ["{{ .Email }}"],
  "email-changed-notification": [],
};

const manifest = JSON.parse(
  readFileSync(join(templateDir, "manifest.json"), "utf8")
) as TemplateSpec[];

const officialHex = new Set(
  Object.values(HORORA_COLOR).map((value) => value.toUpperCase())
);

function readTemplate(name: string): string {
  return readFileSync(join(templateDir, name), "utf8");
}

describe("HORORA auth email templates", () => {
  it("covers the five local auth messages", () => {
    expect(manifest.map((item) => item.slug)).toEqual([
      "invite",
      "recovery",
      "confirmation",
      "password-changed-notification",
      "email-changed-notification",
    ]);
  });

  it("keeps subjects, logo, official colors and security placeholders", () => {
    for (const item of manifest) {
      const html = readTemplate(item.htmlFile);
      const text = readTemplate(item.textFile);
      expect(item.subject.startsWith(`${HORORA_CANONICAL_PRODUCT_NAME} —`)).toBe(
        true
      );
      expect(html).toContain(HORORA_CANONICAL_PRODUCT_NAME);
      expect(text).toContain(HORORA_CANONICAL_PRODUCT_NAME);
      expect(html).not.toContain("TAGORA Time");
      expect(text).not.toContain("TAGORA Time");
      expect(html).toContain(`src="{{ .SiteURL }}${HORORA_LIGHT_ASSET_PATH}"`);
      expect(html).toContain(`alt="${HORORA_ACCESSIBLE_PRODUCT_NAME}"`);
      expect(html).toContain('width="112" height="112"');
      expect(html).toContain(`bgcolor="${HORORA_COLOR.tagoraBase}"`);
      expect(html).toContain(`bgcolor="${HORORA_COLOR.lemon}"`);
      expect(html).toContain(`background-color:${HORORA_COLOR.surfaceSoft}`);
      expect(html).toContain(`color:${HORORA_COLOR.text}`);
      expect(html).toContain("{{ .SiteURL }}");
      for (const token of tokensBySlug[item.slug] ?? []) {
        expect(html).toContain(token);
        expect(text).toContain(token);
      }
    }
  });

  it("uses only official brand colors and an email-safe font stack", () => {
    const retired = [
      ...Object.values(HORORA_LEGACY_UI),
      "#1e3a5f",
      "#1d4ed8",
      "#334155",
      "#475569",
      "#64748b",
      "#e2e8f0",
      "#cbd5e1",
      "#f1f5f9",
      "#0f172a",
    ];
    for (const item of manifest) {
      const html = readTemplate(item.htmlFile);
      for (const color of retired) {
        expect(html.toLowerCase()).not.toContain(color.toLowerCase());
      }
      const used = html.match(/#[0-9A-Fa-f]{6}/g) ?? [];
      expect(used.length).toBeGreaterThan(0);
      for (const color of used) {
        expect(officialHex.has(color.toUpperCase())).toBe(true);
      }
      expect(html).toContain("font-family:Arial,Helvetica,sans-serif");
      expect(html).not.toMatch(/@font-face\s*\{/);
      expect(html).not.toMatch(/Avenir|JHC Notion|Geist/);
    }
  });

  it("stays readable and Outlook-safe on a narrow screen", () => {
    expect(
      meetsWcagAaContrast(HORORA_COLOR.actionOn, HORORA_COLOR.action)
    ).toBe(true);
    expect(
      meetsWcagAaContrast(HORORA_COLOR.textInverse, HORORA_COLOR.tagoraBase)
    ).toBe(true);
    expect(
      meetsWcagAaContrast(HORORA_COLOR.lemon, HORORA_COLOR.tagoraBase)
    ).toBe(true);
    expect(
      meetsWcagAaContrast(HORORA_COLOR.accentSoft, HORORA_COLOR.tagoraBase)
    ).toBe(true);
    expect(
      meetsWcagAaContrast(HORORA_COLOR.text, HORORA_COLOR.surface)
    ).toBe(true);
    expect(
      meetsWcagAaContrast(HORORA_COLOR.text, HORORA_COLOR.surfaceSoft)
    ).toBe(true);

    for (const item of manifest) {
      const html = readTemplate(item.htmlFile);
      expect(html).toContain('meta name="viewport" content="width=device-width, initial-scale=1.0"');
      expect(html).toContain("@media only screen and (max-width: 620px)");
      expect(html).toContain(".horora-card { width: 100% !important; }");
      expect(html).toContain(".horora-logo { width: 72px !important; height: 72px !important; }");
      expect(html).toContain('class="horora-logo"');
      expect(html).toContain('class="horora-card" width="600"');
      expect(html).toContain("<!--[if mso]>");
      expect(html).toContain('role="presentation"');
      expect(html).not.toMatch(/display\s*:\s*(?:flex|grid)/);
      expect(html).not.toMatch(/position\s*:\s*absolute/);
      expect(html).toContain(`border-radius:${HORORA_RADIUS.controlPx}px`);
      if (html.includes("{{ .ConfirmationURL }}")) {
        expect(html).toContain("padding:16px 28px");
        expect(html).toContain(`bgcolor="${HORORA_COLOR.action}"`);
      }
    }
  });
});
