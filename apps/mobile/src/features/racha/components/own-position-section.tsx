import { asksPositionDetail } from "@meu-racha/domain";
import { StyleSheet, View } from "react-native";
import { Text } from "@/ui/components";
import { theme } from "@/ui/theme";
import type {
  TPositionErrors,
  TPositionValues,
} from "../utils/position-schema";
import {
  POSITION_DETAIL_SHEET_TITLE,
  POSITION_OWN_HINT,
  positionDetailWhy,
} from "../utils/racha-messages";
import { PositionFields } from "./position-fields";

type TOwnPositionSectionProps = {
  outfieldPerTeam: number;
  values: TPositionValues;
  errors: TPositionErrors;
  isDisabled: boolean;
  onChange: (patch: Partial<TPositionValues>) => void;
};

/** A pessoa diz a própria posição naquele Racha: Criar Racha e Solicitação. */
export const OwnPositionSection = ({
  outfieldPerTeam,
  values,
  errors,
  isDisabled,
  onChange,
}: TOwnPositionSectionProps) => {
  const asksDetail = asksPositionDetail(outfieldPerTeam);

  return (
    <View style={styles.section}>
      <View style={styles.head}>
        <Text preset="h3" accessibilityRole="header">
          {POSITION_DETAIL_SHEET_TITLE}
        </Text>
        <Text preset="small" color="muted">
          {POSITION_OWN_HINT}
        </Text>
        {asksDetail && values.playsAs === "OUTFIELD" ? (
          <Text preset="small" color="muted">
            {positionDetailWhy(outfieldPerTeam)}
          </Text>
        ) : null}
      </View>
      <PositionFields
        values={values}
        errors={errors}
        asksPositionDetail={asksDetail}
        isDisabled={isDisabled}
        onChange={onChange}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  section: { gap: theme.space[16] },
  head: { gap: theme.space[4] },
});
