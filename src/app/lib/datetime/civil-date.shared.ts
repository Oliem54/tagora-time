export const HORORA_COMPANY_TIME_ZONE = "America/Toronto";

export function civilDateIso(
  date: Date = new Date(),
  timeZone: string = HORORA_COMPANY_TIME_ZONE
): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  if (!year || !month || !day) {
    throw new Error("civil_date_unavailable");
  }
  return `${year}-${month}-${day}`;
}

export function firstCivilDayOfMonthIso(
  date: Date = new Date(),
  timeZone: string = HORORA_COMPANY_TIME_ZONE
): string {
  return `${civilDateIso(date, timeZone).slice(0, 7)}-01`;
}
