import { initialsOf } from "@meu-racha/domain";
import { StyleSheet, View } from "react-native";
import { Checkbox, PlayerCardMini, Text } from "@/ui/components";
import { theme } from "@/ui/theme";
import {
  bolinhasChooseCount,
  bolinhasChooseTitle,
  sortTeamTitle,
} from "../../utils/racha-messages";

type TBolinhasChoosePerson = {
  key: string;
  name: string;
  // posição; vazia quando não há
  detail: string;
  photoUrl: string | null;
  overall: number;
  isChecked: boolean;
  isDisabled: boolean;
  onChange: () => void;
};

export type TBolinhasChooseProps = {
  giverNumber: number;
  receiverNumber: number;
  chosenCount: number;
  spots: number;
  people: TBolinhasChoosePerson[];
};

/** O Time que cede, para o Condutor marcar quem vai: exatamente as vagas de quem recebe. */
export const BolinhasChoose = ({
  giverNumber,
  receiverNumber,
  chosenCount,
  spots,
  people,
}: TBolinhasChooseProps) => (
  <View style={styles.block}>
    <View style={styles.head}>
      <Text preset="h3" accessibilityRole="header" style={styles.title}>
        {bolinhasChooseTitle(receiverNumber)}
      </Text>
      <Text accessibilityLiveRegion="polite" color="muted">
        {bolinhasChooseCount(chosenCount, spots)}
      </Text>
    </View>
    <View style={styles.card}>
      {people.map((person) => (
        <Checkbox
          key={person.key}
          accessibilityLabel={[
            person.name,
            person.detail,
            sortTeamTitle(giverNumber),
          ]
            .filter(Boolean)
            .join(", ")}
          isChecked={person.isChecked}
          isDisabled={person.isDisabled}
          onChange={person.onChange}
          label={
            <View style={styles.person}>
              <PlayerCardMini
                width={44}
                overall={person.overall}
                initials={initialsOf(person.name)}
                photoUri={person.photoUrl}
              />
              <View style={styles.info}>
                <Text style={styles.name} numberOfLines={1}>
                  {person.name}
                </Text>
                {person.detail ? (
                  <Text preset="caption" color="muted">
                    {person.detail}
                  </Text>
                ) : null}
              </View>
            </View>
          }
        />
      ))}
    </View>
  </View>
);

const styles = StyleSheet.create({
  block: { gap: theme.space[8] },
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.space[8],
  },
  title: { flex: 1 },
  card: {
    gap: 4,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: theme.radius.card,
    backgroundColor: theme.colors.surface,
  },
  person: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minWidth: 0,
  },
  info: { flex: 1, minWidth: 0 },
  name: { fontFamily: "Manrope-Bold" },
});
