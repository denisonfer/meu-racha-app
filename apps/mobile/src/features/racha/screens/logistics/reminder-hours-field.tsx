import { StyleSheet, View } from "react-native";
import { ChipGroup, NoticeBanner, Text, TextLink } from "@/ui/components";
import { TReminderHours } from "../../racha-types";
import {
  REMINDER_HOURS_HELP,
  REMINDER_HOURS_LABEL,
  REMINDER_HOURS_LOCKED_ADMIN,
  REMINDER_HOURS_LOCKED_OWNER,
} from "../../utils/racha-messages";

const OPTIONS: { value: TReminderHours; label: string }[] = [
  { value: "48", label: "48h" },
  { value: "24", label: "24h" },
  { value: "12", label: "12h" },
  { value: "all", label: "Os três" },
];

export const ReminderHoursField = ({
  value,
  onChange,
  lock,
  canLearnPro,
  proUnavailableText,
  onOpenPro,
  error,
  isDisabled = false,
}: {
  value: TReminderHours;
  onChange: (value: TReminderHours) => void;
  // null: o Dono é Pro; "owner": o Dono Free; "admin": Admin de Racha de Dono Free
  lock: null | "owner" | "admin";
  canLearnPro: boolean;
  proUnavailableText: string;
  onOpenPro: () => void;
  error?: string;
  isDisabled?: boolean;
}) => (
  <View style={styles.field}>
    <ChipGroup
      label={REMINDER_HOURS_LABEL}
      options={OPTIONS}
      value={value}
      onChange={onChange}
      hint={REMINDER_HOURS_HELP}
      error={error}
      isDisabled={isDisabled || lock !== null}
    />
    {lock ? (
      <NoticeBanner
        tone="warning"
        text={
          lock === "owner"
            ? REMINDER_HOURS_LOCKED_OWNER
            : REMINDER_HOURS_LOCKED_ADMIN
        }
      />
    ) : null}
    {lock === "owner" ? (
      canLearnPro ? (
        <Text preset="small">
          <TextLink preset="small" onPress={onOpenPro}>
            Conhecer o Pro
          </TextLink>
        </Text>
      ) : (
        <Text preset="small" color="muted">
          {proUnavailableText}
        </Text>
      )
    ) : null}
  </View>
);

const styles = StyleSheet.create({
  field: { gap: 12 },
});
