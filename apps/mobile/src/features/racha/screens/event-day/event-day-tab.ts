export type TEventDayTab = "lista" | "times";

/** Os Times para esta pessoa: `none` quando não há, ou quando ela não pode ver. */
export type TTeamsStatus = "loading" | "error" | "none" | "shown";

/** A aba sai do parâmetro `tab` da rota; Times só vale com Times para mostrar. */
export function eventDayTab(
  param: string | undefined,
  teams: TTeamsStatus
): { tab: TEventDayTab; hasTabs: boolean; rewritesToList: boolean } {
  const asksTimes = param === "times";
  const tab = asksTimes && teams !== "none" ? "times" : "lista";
  return {
    tab,
    hasTabs: teams === "shown" || (teams === "error" && tab === "times"),
    // sem regravar, a aba mudaria sozinha quando os Times saíssem
    rewritesToList: asksTimes && teams === "none",
  };
}
