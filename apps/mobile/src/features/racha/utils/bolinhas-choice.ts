export type TBolinhasChosen = { id: string; name: string };

/** Marca ou desmarca; com as vagas completas, só desmarca. */
export function toggleBolinhasChoice(
  chosen: TBolinhasChosen[],
  person: TBolinhasChosen,
  spots: number
): TBolinhasChosen[] {
  if (chosen.some((item) => item.id === person.id)) {
    return chosen.filter((item) => item.id !== person.id);
  }
  return chosen.length < spots ? [...chosen, person] : chosen;
}

/** A escolha diante do Time de agora: quem saiu em outro aparelho derruba todas as marcações. */
export function bolinhasChoice(
  marked: TBolinhasChosen[],
  giver: { id: string }[],
  spots: number
) {
  const missing =
    marked.find((item) => !giver.some((person) => person.id === item.id)) ??
    null;
  const chosen = missing ? [] : marked;
  return {
    chosen,
    missing,
    isComplete: spots > 0 && chosen.length === spots,
    isFull: chosen.length >= spots,
  };
}
