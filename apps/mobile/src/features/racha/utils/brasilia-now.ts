const brasiliaClock = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function brasiliaParts(date: Date) {
  return Object.fromEntries(
    brasiliaClock.formatToParts(date).map(({ type, value }) => [type, value])
  );
}

export function brasiliaTime(date: Date): string {
  const { hour, minute } = brasiliaParts(date);
  return `${hour}:${minute}`;
}

export function brasiliaNow(): string {
  const parts = brasiliaParts(new Date());
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
}
