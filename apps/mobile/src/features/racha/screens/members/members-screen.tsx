import { useCallback } from "react";
import { ActivityIndicator, SectionList, StyleSheet, View } from "react-native";
import { Button, EmptyState, Screen, Text } from "@/ui/components";
import { theme } from "@/ui/theme";
import { MemberRow } from "../../components/member-row";
import { useMembersScreen } from "./use-members-screen";

type TMembersSection = ReturnType<typeof useMembersScreen>["sections"][number];
type TMemberItem = TMembersSection["data"][number];

const memberKey = (item: TMemberItem) => item.profileId;
const renderSeparator = () => <View style={styles.separator} />;

export const MembersScreen = () => {
  const {
    count,
    memberWord,
    showGroupTitles,
    sections,
    openMember,
    hiddenNote,
    isOnlyOwner,
    isLoading,
    isError,
    retry,
    isRetrying,
    shareInvite,
  } = useMembersScreen();

  const renderItem = useCallback(
    ({ item }: { item: TMemberItem }) => (
      <MemberRow {...item} onPress={openMember} />
    ),
    [openMember]
  );
  const renderSectionHeader = useCallback(
    ({ section }: { section: TMembersSection }) =>
      showGroupTitles ? (
        <Text preset="small" color="muted" style={styles.groupTitle}>
          {section.label} · {section.data.length}
        </Text>
      ) : null,
    [showGroupTitles]
  );

  return (
    <Screen title="Membros" canGoBack>
      {isLoading ? (
        <ActivityIndicator
          color={theme.colors.foreground}
          accessibilityLabel="Carregando membros"
        />
      ) : isError ? (
        <EmptyState
          title="Não deu pra abrir os membros"
          text="Confira a internet e tente de novo."
          actionLabel="Tentar de novo"
          onAction={retry}
          isLoading={isRetrying}
        />
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={memberKey}
          renderItem={renderItem}
          renderSectionHeader={renderSectionHeader}
          ItemSeparatorComponent={renderSeparator}
          stickySectionHeadersEnabled={false}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={
            <View style={styles.countRow}>
              <Text style={styles.count}>{count}</Text>
              <Text preset="body" color="muted" style={styles.countWord}>
                {memberWord}
              </Text>
            </View>
          }
          ListFooterComponent={
            <>
              {hiddenNote ? (
                <Text preset="small" color="muted" style={styles.hiddenNote}>
                  {hiddenNote}
                </Text>
              ) : null}

              {isOnlyOwner ? (
                <View style={styles.aloneCard}>
                  <View style={styles.aloneTexts}>
                    <Text preset="h3">Só você por enquanto</Text>
                    <Text preset="small" color="muted">
                      Mande o convite. Quem pedir para entrar aparece em
                      Pedidos.
                    </Text>
                  </View>
                  <Button title="Compartilhar convite" onPress={shareInvite} />
                </View>
              ) : null}
            </>
          }
        />
      )}
    </Screen>
  );
};

const styles = StyleSheet.create({
  countRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 6,
    paddingBottom: 12,
  },
  count: {
    ...theme.text.stat,
    fontSize: 32,
    lineHeight: 32,
    fontVariant: ["tabular-nums"],
  },
  countWord: { fontFamily: "Manrope-Bold" },
  separator: { height: 2 },
  groupTitle: {
    paddingTop: 16,
    paddingBottom: 6,
    fontFamily: "Manrope-Bold",
  },
  aloneCard: {
    marginTop: 20,
    gap: 12,
    padding: theme.space[16],
    borderRadius: theme.radius.card,
    backgroundColor: theme.colors.surface,
  },
  aloneTexts: { gap: 2 },
  hiddenNote: { paddingTop: 16 },
});
