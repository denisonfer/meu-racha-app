import { ReactNode } from "react";
import { ScrollView, StyleSheet } from "react-native";
import {
  Button,
  Input,
  NoticeBanner,
  ScreenFooter,
  Text,
} from "@/ui/components";
import { theme } from "@/ui/theme";
import { PositionFields } from "../../components/position-fields";
import { StarsAndSuperStarField } from "../../components/stars-and-super-star-field";
import {
  ATTENDANCE_GUEST_AGE_NOTICE,
  POSITION_DETAIL_GUEST_HINT,
} from "../../utils/racha-messages";
import { TGuestFormValues } from "./guest-schema";

type TGuestFormProps = {
  values: TGuestFormValues;
  errors: Partial<Record<keyof TGuestFormValues, string>>;
  // Evento 8+: DEF e MEI pedem a subdivisão logo abaixo da zona
  asksPositionDetail: boolean;
  failureMessage: string | null;
  isSaving: boolean;
  canSubmit: boolean;
  hint?: string;
  onChange: (patch: Partial<TGuestFormValues>) => void;
  onSubmit: () => void;
  /** Abaixo do botão principal, no rodapé. */
  secondaryAction?: ReactNode;
};

export const GuestForm = ({
  secondaryAction,
  values,
  errors,
  asksPositionDetail,
  failureMessage,
  isSaving,
  canSubmit,
  hint,
  onChange,
  onSubmit,
}: TGuestFormProps) => {
  const isOutfield = values.playsAs === "OUTFIELD";

  const actions = (
    <>
      {hint ? (
        <Text preset="small" color="muted">
          {hint}
        </Text>
      ) : null}
      {failureMessage ? (
        <Text preset="small" color="errorText" accessibilityRole="alert">
          {failureMessage}
        </Text>
      ) : null}
      <Button
        title="Adicionar avulso"
        onPress={onSubmit}
        isDisabled={!canSubmit}
        isLoading={isSaving}
        accessibilityLabel={isSaving ? "Adicionando" : "Adicionar avulso"}
      />
      {secondaryAction}
    </>
  );

  return (
    <>
      <ScrollView
        style={styles.fill}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
      >
        <Input
          label="Nome"
          value={values.displayName}
          onChangeText={(displayName) => onChange({ displayName })}
          error={errors.displayName}
          isDisabled={isSaving}
          autoCapitalize="words"
        />

        <PositionFields
          values={values}
          errors={errors}
          asksPositionDetail={asksPositionDetail}
          isDisabled={isSaving}
          onChange={(patch) =>
            onChange(
              patch.playsAs === "GOALKEEPER"
                ? { ...patch, stars: null, isSuperStar: false }
                : patch
            )
          }
        />

        {isOutfield ? (
          <>
            <StarsAndSuperStarField
              isGoalkeeper={false}
              stars={values.stars}
              onStarsChange={(stars) => onChange({ stars })}
              isSuperStar={values.isSuperStar}
              onSuperStarChange={(isSuperStar) => onChange({ isSuperStar })}
              isDisabled={isSaving}
            />
            {errors.stars ? (
              <Text preset="small" color="errorText" accessibilityRole="alert">
                {errors.stars}
              </Text>
            ) : null}
            {asksPositionDetail ? (
              <Text preset="small" color="muted">
                {POSITION_DETAIL_GUEST_HINT}
              </Text>
            ) : null}
          </>
        ) : (
          <StarsAndSuperStarField
            isGoalkeeper
            stars={null}
            onStarsChange={() => undefined}
            isSuperStar={false}
            onSuperStarChange={() => undefined}
            isDisabled={isSaving}
          />
        )}

        <NoticeBanner tone="warning" text={ATTENDANCE_GUEST_AGE_NOTICE} />
      </ScrollView>
      <ScreenFooter>{actions}</ScreenFooter>
    </>
  );
};

const styles = StyleSheet.create({
  content: { gap: theme.space[16], paddingBottom: theme.space[8] },
  fill: { flex: 1 },
});
