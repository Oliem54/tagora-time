export type ReadPhase = "loading" | "denied" | "error" | "empty" | "ready";

export function classifyRead(input: {
  loading: boolean;
  denied: boolean;
  error: string | null;
  count: number;
}): ReadPhase {
  if (input.loading) return "loading";
  if (input.denied) return "denied";
  if (input.error?.trim()) return "error";
  if (input.count <= 0) return "empty";
  return "ready";
}
