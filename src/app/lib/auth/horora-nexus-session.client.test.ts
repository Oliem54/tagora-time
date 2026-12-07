import { afterEach, describe, expect, it, vi } from "vitest";
import {
  reconnectHororaNexusLoginOnce,
  resetHororaNexusReconnectForTests,
} from "@/app/lib/auth/horora-nexus-session.client";

describe("HORORA Nexus reconnect", () => {
  afterEach(() => {
    resetHororaNexusReconnectForTests();
    vi.unstubAllGlobals();
  });

  it("starts the login path once when the session is missing", () => {
    const assign = vi.fn();
    vi.stubGlobal("window", {
      location: { hostname: "time.tagora.ca", assign },
    });
    vi.stubGlobal("document", { cookie: "" });

    expect(reconnectHororaNexusLoginOnce()).toBe(true);
    expect(reconnectHororaNexusLoginOnce()).toBe(false);
    expect(assign).toHaveBeenCalledTimes(1);
  });
});
