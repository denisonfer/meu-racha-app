type TActionLike = { label: string; accessibilityLabel?: string };

// o hook remonta o objeto das ações a cada render; o conteúdo é que decide se a
// linha mudou, senão o memo da linha nunca poupa nada
function sameActions(
  a: readonly TActionLike[] | undefined,
  b: readonly TActionLike[] | undefined
): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every(
    (action, index) =>
      action.label === b[index]?.label &&
      action.accessibilityLabel === b[index]?.accessibilityLabel
  );
}

export function sameRowProps<T extends { actions?: readonly TActionLike[] }>(
  prev: T,
  next: T
): boolean {
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
  for (const key of keys) {
    if (key === "actions") continue;
    if (prev[key as keyof T] !== next[key as keyof T]) return false;
  }
  return sameActions(prev.actions, next.actions);
}
