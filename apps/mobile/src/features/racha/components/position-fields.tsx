import {
  positionDetailFits,
  positionDetailOptions,
  type TPosition,
  type TPositionDetail,
} from "@meu-racha/domain";
import { ChipGroup } from "@/ui/components";
import type {
  TPositionErrors,
  TPositionValues,
} from "../utils/position-schema";
import {
  positionDetailFieldA11yLabel,
  positionDetailZoneLabel,
  type TPositionSlot,
} from "../utils/racha-labels";
import { PositionDetailField } from "./position-detail-field";

const PLAYS_AS_OPTIONS = [
  { value: "OUTFIELD" as const, label: "Linha" },
  { value: "GOALKEEPER" as const, label: "Gol" },
];

const POSITION_OPTIONS: { value: TPosition; label: string }[] = [
  { value: "DEFENDER", label: "DEF" },
  { value: "MIDFIELDER", label: "MEI" },
  { value: "FORWARD", label: "ATA" },
  { value: "ANY", label: "TODAS" },
];

// a subdivisão escolhida só sobrevive se ainda couber na zona nova
const keepDetail = (zone: TPosition | null, detail: TPositionDetail | null) =>
  zone !== null && positionDetailFits(zone, detail) ? detail : null;

type TPositionFieldsProps = {
  values: TPositionValues;
  errors: TPositionErrors;
  // 8 a 10 na linha por Time: DEF e MEI pedem a subdivisão logo abaixo da zona
  asksPositionDetail: boolean;
  isDisabled: boolean;
  onChange: (patch: Partial<TPositionValues>) => void;
};

/** Onde joga, Posição e subdivisão: o mesmo bloco em todo formulário que pergunta. */
export const PositionFields = ({
  values,
  errors,
  asksPositionDetail,
  isDisabled,
  onChange,
}: TPositionFieldsProps) => {
  const isOutfield = values.playsAs === "OUTFIELD";
  const needsSecondary =
    isOutfield &&
    values.primaryPosition !== null &&
    values.primaryPosition !== "ANY";

  const detailField = (slot: TPositionSlot, zone: TPosition | null) => {
    const options = positionDetailOptions(zone);
    if (!asksPositionDetail || zone === null || options.length === 0) {
      return null;
    }
    const key =
      slot === "primary" ? "primaryPositionDetail" : "secondaryPositionDetail";
    return (
      <PositionDetailField
        label={positionDetailZoneLabel(zone)}
        accessibilityLabel={positionDetailFieldA11yLabel(zone, slot)}
        options={options}
        value={values[key]}
        onChange={(detail) => onChange({ [key]: detail })}
        error={errors[key]}
        isDisabled={isDisabled}
      />
    );
  };

  return (
    <>
      <ChipGroup
        label="Onde joga"
        isFullWidth
        isDisabled={isDisabled}
        value={values.playsAs}
        onChange={(playsAs) => {
          // tocar no que já está escolhido não pode limpar a posição salva
          if (playsAs === values.playsAs) return;
          onChange({
            playsAs,
            primaryPosition: null,
            secondaryPosition: null,
            primaryPositionDetail: null,
            secondaryPositionDetail: null,
          });
        }}
        options={PLAYS_AS_OPTIONS}
      />

      {isOutfield ? (
        <>
          <ChipGroup
            label="Posição principal"
            isDisabled={isDisabled}
            value={values.primaryPosition}
            onChange={(primaryPosition) => {
              const secondaryPosition =
                primaryPosition === "ANY" ||
                primaryPosition === values.secondaryPosition
                  ? null
                  : values.secondaryPosition;
              onChange({
                primaryPosition,
                secondaryPosition,
                primaryPositionDetail: keepDetail(
                  primaryPosition,
                  values.primaryPositionDetail
                ),
                secondaryPositionDetail: keepDetail(
                  secondaryPosition,
                  values.secondaryPositionDetail
                ),
              });
            }}
            options={POSITION_OPTIONS}
            error={errors.primaryPosition}
          />
          {detailField("primary", values.primaryPosition)}
        </>
      ) : null}

      {needsSecondary ? (
        <>
          <ChipGroup
            label="Posição secundária"
            isDisabled={isDisabled}
            value={values.secondaryPosition}
            onChange={(secondaryPosition) =>
              onChange({
                secondaryPosition,
                secondaryPositionDetail: keepDetail(
                  secondaryPosition,
                  values.secondaryPositionDetail
                ),
              })
            }
            options={POSITION_OPTIONS.filter(
              (option) =>
                option.value !== "ANY" &&
                option.value !== values.primaryPosition
            )}
            error={errors.secondaryPosition}
          />
          {detailField("secondary", values.secondaryPosition)}
        </>
      ) : null}
    </>
  );
};
