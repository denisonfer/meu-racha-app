import { DEFAULT_MIN_AGE } from "@meu-racha/domain";
import { ScrollView, StyleSheet, Switch, View } from "react-native";
import { Button, Chip, Input, ScreenFooter, Text } from "@/ui/components";
import { theme } from "@/ui/theme";
import { OptionalNumberField } from "../../components/optional-number-field";
import { PixKeyField } from "../../components/pix-key-field";
import { PixKeyHolderField } from "../../components/pix-key-holder-field";
import { TRacha } from "../../racha-types";
import { TPixKeyValue } from "../../utils/pix-key-input";
import {
  GOALKEEPER_PAYS_HINT,
  MONTHLY_PRICE_HINT,
  PRICE_HINT,
  SLOT_HINT,
  SPOT_LIMIT_HINT,
} from "../../utils/racha-messages";
import { AmountField } from "./amount-field";
import { ReminderHoursField } from "./reminder-hours-field";
import { useLogisticsForm } from "./use-logistics-screen";

const WEEKDAYS = [
  { value: 1, label: "Seg" },
  { value: 2, label: "Ter" },
  { value: 3, label: "Qua" },
  { value: 4, label: "Qui" },
  { value: 5, label: "Sex" },
  { value: 6, label: "Sáb" },
  { value: 7, label: "Dom" },
] as const;

export const LogisticsForm = ({
  racha,
  pixKey,
}: {
  racha: TRacha;
  pixKey: TPixKeyValue;
}) => {
  const {
    values,
    errors,
    isSaving,
    isDirty,
    canSave,
    failureMessage,
    pixField,
    holderField,
    reminderField,
    setPlace,
    selectWeekday,
    setHour,
    setMinute,
    setMinAge,
    setIsPaid,
    setPriceText,
    setMonthlyPriceText,
    setSpotLimitText,
    setPayerTargetText,
    setGoalkeeperPays,
    save,
  } = useLogisticsForm(racha, pixKey);

  return (
    <>
      {/* abre no topo: rolar até o Pago esconderia o local */}
      <ScrollView
        style={[styles.scroll, isSaving && styles.dim]}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        pointerEvents={isSaving ? "none" : "auto"}
      >
        <Input
          label="Local"
          value={values.place}
          onChangeText={setPlace}
          error={errors.place}
          isDisabled={isSaving}
        />

        <View style={styles.section}>
          <Text style={styles.bold}>Dia e horário fixos</Text>
          <View style={styles.chips} accessibilityRole="radiogroup">
            {WEEKDAYS.map((day) => (
              <Chip
                key={day.value}
                label={day.label}
                isSelected={values.weekday === day.value}
                isDisabled={isSaving}
                onPress={() => selectWeekday(day.value)}
              />
            ))}
          </View>
          <Text preset="small" color="muted">
            {SLOT_HINT}
          </Text>
          <View style={styles.timeRow}>
            <OptionalNumberField
              value={values.kickoffHour}
              onChange={setHour}
              unit="h"
              hint=""
              error={errors.hour}
              isInvalid={Boolean(errors.slot)}
              isDisabled={isSaving}
              accessibilityLabel="Hora"
            />
            <OptionalNumberField
              value={values.kickoffMinute}
              onChange={setMinute}
              unit="min"
              hint=""
              error={errors.minute}
              isInvalid={Boolean(errors.slot)}
              isDisabled={isSaving}
              accessibilityLabel="Minuto"
            />
          </View>
          {errors.slot ? (
            <Text preset="small" color="errorText" accessibilityRole="alert">
              {errors.slot}
            </Text>
          ) : null}
        </View>

        <ReminderHoursField {...reminderField} isDisabled={isSaving} />

        <OptionalNumberField
          label="Idade mínima"
          value={values.minAge}
          onChange={setMinAge}
          unit="anos"
          noneLabel="Sem idade mínima"
          restoreValue={DEFAULT_MIN_AGE}
          hint="Não barra ninguém: aparece no convite e destaca, no pedido, quem tem menos que isso."
          error={errors.minAge}
          isDisabled={isSaving}
          accessibilityLabel="Idade mínima, em anos"
        />

        <View style={styles.card}>
          <View style={styles.paidHeader}>
            <Text style={[styles.bold, styles.grow]}>Pago</Text>
            <Switch
              value={values.isPaid}
              onValueChange={setIsPaid}
              disabled={isSaving}
              accessibilityLabel="Pago"
              trackColor={{
                false: theme.colors.mutedDisabled,
                true: theme.colors.action,
              }}
              thumbColor={
                values.isPaid ? theme.colors.onAction : theme.colors.muted
              }
              ios_backgroundColor={theme.colors.mutedDisabled}
            />
          </View>
          {values.isPaid ? (
            <View style={styles.paidBody}>
              <AmountField
                label="Valor da diária"
                value={values.price}
                onChangeText={setPriceText}
                error={errors.price}
                hint={PRICE_HINT}
                keepHint
                isDisabled={isSaving}
              />
              <AmountField
                label="Valor mensal"
                value={values.monthlyPrice}
                onChangeText={setMonthlyPriceText}
                placeholder="Opcional"
                error={errors.monthlyPrice}
                hint={MONTHLY_PRICE_HINT}
                isDisabled={isSaving}
              />
              <Input
                label="Meta de pagantes"
                preset="numeric"
                value={
                  values.payerTarget === null ? "" : String(values.payerTarget)
                }
                onChangeText={setPayerTargetText}
                hint="Quantos pagantes que vieram cobrem o custo do dia."
                error={errors.payerTarget}
                maxLength={4}
                isDisabled={isSaving}
              />
              <View style={styles.paidHeader2}>
                <View style={styles.grow}>
                  <Text style={styles.bold}>Goleiro paga</Text>
                  <Text preset="small" color="muted">
                    {GOALKEEPER_PAYS_HINT}
                  </Text>
                </View>
                <Switch
                  value={values.goalkeeperPays}
                  onValueChange={setGoalkeeperPays}
                  disabled={isSaving}
                  accessibilityLabel="Goleiro paga"
                  trackColor={{
                    false: theme.colors.mutedDisabled,
                    true: theme.colors.action,
                  }}
                  thumbColor={
                    values.goalkeeperPays
                      ? theme.colors.onAction
                      : theme.colors.muted
                  }
                  ios_backgroundColor={theme.colors.mutedDisabled}
                />
              </View>
              <PixKeyField {...pixField} isDisabled={isSaving} />
              <PixKeyHolderField {...holderField} isDisabled={isSaving} />
            </View>
          ) : null}
        </View>

        <Input
          label="Limite de vagas"
          preset="numeric"
          value={values.spotLimit === null ? "" : String(values.spotLimit)}
          onChangeText={setSpotLimitText}
          placeholder="Sem limite"
          hint={SPOT_LIMIT_HINT}
          error={errors.spotLimit}
          maxLength={5}
          isDisabled={isSaving}
        />
      </ScrollView>

      <ScreenFooter>
        {failureMessage ? (
          <Text preset="small" color="errorText" accessibilityRole="alert">
            {failureMessage}
          </Text>
        ) : null}
        <Button
          title="Salvar"
          accessibilityLabel={isSaving ? "Salvando" : "Salvar"}
          accessibilityHint={
            isDirty ? undefined : "Altere algum campo para salvar"
          }
          isLoading={isSaving}
          isDisabled={!canSave}
          onPress={save}
        />
      </ScreenFooter>
    </>
  );
};

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  dim: { opacity: 0.45 },
  content: { gap: theme.space[24], paddingBottom: theme.space[24] },
  section: { gap: 12 },
  bold: { fontFamily: "Manrope-Bold" },
  grow: { flex: 1 },
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: theme.space[8],
  },
  timeRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: theme.space[8],
  },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.card,
  },
  paidHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.space[16],
    padding: theme.space[16],
  },
  paidHeader2: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.space[16],
  },
  paidBody: {
    gap: theme.space[16],
    marginHorizontal: theme.space[16],
    paddingTop: theme.space[16],
    paddingBottom: theme.space[16],
    borderTopWidth: 1,
    borderColor: theme.colors.divider,
  },
});
