import { initialsOf } from "@meu-racha/domain";
import { Pressable, StyleSheet, View } from "react-native";
import { Button, PlayerCardMini, Text } from "@/ui/components";
import { theme } from "@/ui/theme";
import { SORT_BACK, TODAY_ONLY_HERE } from "../../utils/racha-messages";
import { TodaySheet } from "./today-sheet";
import { useTodayWhoSheet } from "./use-today-who-sheet";

export const TodayWhoSheet = () => {
  const { title, people, close } = useTodayWhoSheet();

  if (title === null) return null;

  return (
    <TodaySheet
      title={title}
      supporting={TODAY_ONLY_HERE}
      actions={<Button title={SORT_BACK} preset="outline" onPress={close} />}
    >
      <View style={styles.list}>
        {people.map((person, index) => (
          <Pressable
            key={person.key}
            onPress={person.onPress}
            accessibilityRole="button"
            accessibilityLabel={`${person.name}, ${person.detail}`}
            style={({ pressed }) => [
              styles.row,
              index > 0 && styles.divider,
              pressed && styles.pressed,
            ]}
          >
            <PlayerCardMini
              width={44}
              overall={person.overall}
              initials={initialsOf(person.name)}
              photoUri={person.photoUrl}
            />
            <View style={styles.info}>
              <Text style={styles.name}>{person.name}</Text>
              <Text preset="small" color="muted">
                {person.detail}
              </Text>
            </View>
          </Pressable>
        ))}
      </View>
    </TodaySheet>
  );
};

const styles = StyleSheet.create({
  list: {
    borderRadius: theme.radius.card,
    backgroundColor: theme.colors.surface,
    overflow: "hidden",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 56,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  divider: { borderTopWidth: 1, borderTopColor: theme.colors.divider },
  pressed: { opacity: 0.8 },
  info: { flex: 1, minWidth: 0 },
  name: { fontFamily: "Manrope-Bold", fontSize: 15, lineHeight: 20 },
});
