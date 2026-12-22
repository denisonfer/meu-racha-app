import { dateMaskToISO, isRealDate } from "@meu-racha/domain";
import { DateTimePicker } from "@expo/ui/community/datetime-picker";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { FieldWrapper, Icon, Text } from "@/ui/components";
import { theme } from "@/ui/theme";
import { localPickerDate, pickerDateToMask } from "./event-date";

type TEventDateFieldProps = {
  value: string;
  minimum: string;
  error?: string;
  isDisabled: boolean;
  isOpen: boolean;
  onOpen: () => void;
  onClose: () => void;
  onChange: (value: string) => void;
};

export const EventDateField = ({
  value,
  minimum,
  error,
  isDisabled,
  isOpen,
  onOpen,
  onClose,
  onChange,
}: TEventDateFieldProps) => {
  const iso = dateMaskToISO(value);
  const pickerDate = localPickerDate(iso && isRealDate(iso) ? iso : minimum);

  return (
    <FieldWrapper label="Data" error={error}>
      <Pressable
        onPress={isOpen ? onClose : onOpen}
        disabled={isDisabled}
        accessibilityRole="button"
        accessibilityLabel={
          value ? `Data: ${value}` : "Escolher data do evento"
        }
        accessibilityHint="Abre o calendário"
        style={[
          styles.field,
          { borderColor: error ? theme.colors.danger : theme.colors.border },
          isDisabled && styles.disabled,
        ]}
      >
        <Text color={value ? "foreground" : "muted"} style={styles.value}>
          {value || "Selecione uma data"}
        </Text>
        <Icon name="calendar" color="muted" />
      </Pressable>

      {isOpen ? (
        <View style={Platform.OS === "ios" ? styles.inlinePicker : undefined}>
          <DateTimePicker
            mode="date"
            style={Platform.OS === "ios" ? styles.picker : undefined}
            presentation={Platform.OS === "android" ? "dialog" : "inline"}
            display={Platform.OS === "ios" ? "inline" : "default"}
            value={pickerDate}
            minimumDate={localPickerDate(minimum)}
            accentColor={
              Platform.OS === "ios" ? theme.colors.action : undefined
            }
            locale="pt_BR"
            themeVariant="dark"
            positiveButton={{ label: "Confirmar" }}
            negativeButton={{ label: "Cancelar" }}
            onValueChange={(_event, date) => {
              onChange(pickerDateToMask(date));
              onClose();
            }}
            onDismiss={onClose}
          />
        </View>
      ) : null}
    </FieldWrapper>
  );
};

const styles = StyleSheet.create({
  field: {
    minHeight: theme.minTouch,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.space[8],
    paddingHorizontal: theme.space[16],
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.control,
    borderWidth: 1,
  },
  value: { flex: 1 },
  disabled: { opacity: 0.5 },
  inlinePicker: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.control,
    overflow: "hidden",
  },
  picker: { width: "100%" },
});
