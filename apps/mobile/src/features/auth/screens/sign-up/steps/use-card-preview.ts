import { OVERALL_MIN } from "@meu-racha/domain";
import { Control, useWatch } from "react-hook-form";
import { lineStats } from "@/ui/components";
import { TSignUpFormInput } from "../sign-up-schema";

const ZERO_LINE = { wins: 0, goals: 0, assists: 0, games: 0 };

export function useCardPreview(control: Control<TSignUpFormInput>) {
  const [displayName, photo] = useWatch({
    control,
    name: ["displayName", "photo"],
  });

  return {
    overall: OVERALL_MIN,
    name: displayName ?? "",
    // Onde joga é de cada Racha: a prévia sai sem sigla
    badge: null,
    stats: lineStats(ZERO_LINE),
    context: "exemplo · sem Partidas ainda",
    photoUri: photo?.uri ?? null,
  };
}
