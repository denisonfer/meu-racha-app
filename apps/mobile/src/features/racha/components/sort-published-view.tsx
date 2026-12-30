import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Bolinha, Button, Icon, Text } from "@/ui/components";
import {
  BOLINHAS,
  BOLINHAS_UNAVAILABLE_A11Y,
  SWAP_PLAYERS,
  type TTerm,
} from "../utils/racha-messages";
import { ChangeNote } from "./change-note";
import { TeamsDefinedTag } from "./teams-defined-tag";
import { SortBalanceCard } from "./sort-balance-card";
import { SortPage } from "./sort-page";
import { SortPersonList, type TSortPersonListRow } from "./sort-person-list";
import { SortTeams, type TSortTeamsProps } from "./sort-teams";

export type TSortPublishedSection = {
  key: string;
  title: string;
  hint?: string;
  helpTerm?: TTerm;
  rows: TSortPersonListRow[];
};

type TSortPublishedViewProps = TSortTeamsProps & {
  // avisos da tela, no início da rolagem
  top: ReactNode;
  when: string;
  place: string;
  scoreText: string;
  scoreLabel: string;
  scoreCaption: string;
  scoreAccessibilityLabel: string;
  // fila do gol, Aguardando inclusão e Saíram
  sections: TSortPublishedSection[];
  // sem conexão, as ações do Condutor ficam bloqueadas
  isOffline: boolean;
  // Bolinhas: só o Condutor recebe o comando
  onOpenBolinhas: (() => void) | null;
  // com o botão desabilitado, o motivo vem escrito embaixo
  bolinhasDisabledReason: string | null;
  // troca manual: só o Condutor, e só sem Partida aberta
  onOpenSwap: (() => void) | null;
  swapDisabledReason: string | null;
  changeNote: TChangeNote | null;
};

export type TChangeNote = {
  kind: "bolinhas" | "swap";
  title: string;
  caption: string;
};

/** S3: os mesmos Times para todos; as ações vêm prontas por papel. */
export const SortPublishedView = ({
  top,
  when,
  place,
  scoreText,
  scoreLabel,
  scoreCaption,
  scoreAccessibilityLabel,
  superWarnings,
  teams,
  sections,
  isOffline,
  onOpenBolinhas,
  bolinhasDisabledReason,
  onOpenSwap,
  swapDisabledReason,
  changeNote,
}: TSortPublishedViewProps) => (
  <SortPage footer={null}>
    {top}
    <View style={styles.titleBlock}>
      <TeamsDefinedTag />
      <Text color="muted">
        {when} · {place}
      </Text>
      {onOpenBolinhas || onOpenSwap ? (
        <View style={styles.buttons}>
          {onOpenBolinhas ? (
            <Button
              title={BOLINHAS}
              icon="bolinhas"
              preset="outline"
              onPress={onOpenBolinhas}
              isDisabled={isOffline || bolinhasDisabledReason !== null}
              accessibilityLabel={
                bolinhasDisabledReason ? BOLINHAS_UNAVAILABLE_A11Y : BOLINHAS
              }
              style={styles.flex}
            />
          ) : null}
          {onOpenSwap ? (
            <Button
              title={SWAP_PLAYERS}
              icon="swap"
              preset="outline"
              onPress={onOpenSwap}
              isDisabled={isOffline || swapDisabledReason !== null}
              accessibilityHint={swapDisabledReason ?? undefined}
              style={styles.flex}
            />
          ) : null}
        </View>
      ) : null}
      {bolinhasDisabledReason ? (
        <Text preset="small" color="muted">
          {bolinhasDisabledReason}
        </Text>
      ) : null}
      {onOpenSwap && swapDisabledReason ? (
        <Text preset="small" color="muted">
          {swapDisabledReason}
        </Text>
      ) : null}
    </View>

    {changeNote ? (
      <ChangeNote
        icon={
          changeNote.kind === "swap" ? (
            <Icon name="swap" size={28} color="action" />
          ) : (
            <Bolinha state="blue" size={28} />
          )
        }
        title={changeNote.title}
        caption={changeNote.caption}
      />
    ) : null}

    <SortBalanceCard
      scoreText={scoreText}
      label={scoreLabel}
      caption={scoreCaption}
      accessibilityLabel={scoreAccessibilityLabel}
    />

    <SortTeams superWarnings={superWarnings} teams={teams} />

    {sections.map((section) => (
      <SortPersonList
        key={section.key}
        title={section.title}
        hint={section.hint}
        helpTerm={section.helpTerm}
        rows={section.rows}
      />
    ))}
  </SortPage>
);

const styles = StyleSheet.create({
  titleBlock: { gap: 6, alignItems: "flex-start" },
  // em tela estreita o que não cabe desce e ocupa a linha inteira
  buttons: {
    alignSelf: "stretch",
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 2,
  },
  flex: { flexGrow: 1, maxWidth: "100%" },
});
