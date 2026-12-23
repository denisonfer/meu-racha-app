import {
  isValidPositionSet,
  positionDetailFits,
  positionDetailOptions,
  type TPlaysAs,
  type TPosition,
  type TPositionDetail,
} from "@meu-racha/domain";
import { z } from "zod";
import {
  POSITION_PRIMARY_REQUIRED,
  POSITION_SECONDARY_REQUIRED,
  positionDetailChoose,
} from "./racha-messages";

const POSITIONS = ["ANY", "DEFENDER", "MIDFIELDER", "FORWARD"] as const;
const POSITION_DETAILS = [
  "CENTER_BACK",
  "LEFT_BACK",
  "RIGHT_BACK",
  "DEFENSIVE_MID",
  "ATTACKING_MID",
] as const;

export type TPositionValues = {
  playsAs: TPlaysAs;
  primaryPosition: TPosition | null;
  secondaryPosition: TPosition | null;
  primaryPositionDetail: TPositionDetail | null;
  secondaryPositionDetail: TPositionDetail | null;
};

export type TPositionErrors = Partial<Record<keyof TPositionValues, string>>;

export const positionShape = {
  playsAs: z.enum(["OUTFIELD", "GOALKEEPER"]),
  primaryPosition: z.enum(POSITIONS).nullable(),
  secondaryPosition: z.enum(POSITIONS).nullable(),
  primaryPositionDetail: z.enum(POSITION_DETAILS).nullable(),
  secondaryPositionDetail: z.enum(POSITION_DETAILS).nullable(),
};

export const emptyPosition = (): TPositionValues => ({
  playsAs: "OUTFIELD",
  primaryPosition: null,
  secondaryPosition: null,
  primaryPositionDetail: null,
  secondaryPositionDetail: null,
});

/** `asksPositionDetail`: 8 a 10 na linha por Time, onde DEF e MEI pedem a subdivisão. */
export function refinePosition(
  value: TPositionValues,
  ctx: z.RefinementCtx,
  asksPositionDetail: boolean
) {
  if (value.playsAs === "OUTFIELD" && value.primaryPosition === null) {
    ctx.addIssue({
      code: "custom",
      path: ["primaryPosition"],
      message: POSITION_PRIMARY_REQUIRED,
    });
  }
  if (!isValidPositionSet(value)) {
    ctx.addIssue({
      code: "custom",
      path: ["secondaryPosition"],
      message: POSITION_SECONDARY_REQUIRED,
    });
  }
  if (!asksPositionDetail || value.playsAs !== "OUTFIELD") return;
  const slots = [
    [
      "primaryPositionDetail",
      value.primaryPosition,
      value.primaryPositionDetail,
    ],
    [
      "secondaryPositionDetail",
      value.secondaryPosition,
      value.secondaryPositionDetail,
    ],
  ] as const;
  for (const [path, zone, detail] of slots) {
    const options = zone ? positionDetailOptions(zone) : [];
    if (
      options.length > 0 &&
      (detail === null || !positionDetailFits(zone, detail))
    ) {
      ctx.addIssue({
        code: "custom",
        path: [path],
        message: positionDetailChoose(options.map((o) => o.label)),
      });
    }
  }
}

/** Erro por campo, para as telas que não têm outro formulário em volta. */
export function positionErrors(
  values: TPositionValues,
  asksPositionDetail: boolean
): TPositionErrors {
  const result = z
    .object(positionShape)
    .superRefine((value, ctx) => refinePosition(value, ctx, asksPositionDetail))
    .safeParse(values);
  if (result.success) return {};
  return Object.fromEntries(
    result.error.issues.map((issue) => [issue.path[0], issue.message])
  );
}

/** A subdivisão só vai ao banco em 8 a 10 na linha e quando cabe na zona enviada. */
export const positionDetailToSend = (
  asksPositionDetail: boolean,
  zone: TPosition | null,
  detail: TPositionDetail | null
) =>
  asksPositionDetail && zone !== null && positionDetailFits(zone, detail)
    ? detail
    : null;

/** O grupo como o banco quer: sem subdivisão onde o Racha não pede. */
export const positionToSend = (
  values: TPositionValues,
  asksPositionDetail: boolean
): TPositionValues => ({
  playsAs: values.playsAs,
  primaryPosition: values.primaryPosition,
  secondaryPosition: values.secondaryPosition,
  primaryPositionDetail: positionDetailToSend(
    asksPositionDetail,
    values.primaryPosition,
    values.primaryPositionDetail
  ),
  secondaryPositionDetail: positionDetailToSend(
    asksPositionDetail,
    values.secondaryPosition,
    values.secondaryPositionDetail
  ),
});

type TPositionEdit = {
  /** Onde joga ou Posição mudou: o grupo inteiro vai no `updateMember`. */
  isPositionChanged: boolean;
  /** Só a subdivisão mudou: vai por `setMemberPositionDetails`. */
  isOnlyDetailChanged: boolean;
  errors: TPositionErrors;
};

/**
 * Editar Membro só exige a subdivisão do que mudou: quem está pendente continua
 * podendo ter Cargo e Estrelas editados, e o banco faz o mesmo corte.
 */
export function positionEdit(
  initial: TPositionValues,
  values: TPositionValues,
  asksPositionDetail: boolean
): TPositionEdit {
  const isPositionChanged =
    values.playsAs !== initial.playsAs ||
    values.primaryPosition !== initial.primaryPosition ||
    values.secondaryPosition !== initial.secondaryPosition;
  const isPrimaryDetailChanged =
    values.primaryPositionDetail !== initial.primaryPositionDetail;
  const isSecondaryDetailChanged =
    values.secondaryPositionDetail !== initial.secondaryPositionDetail;

  const errors = positionErrors(values, asksPositionDetail);
  if (
    values.primaryPosition === initial.primaryPosition &&
    !isPrimaryDetailChanged
  )
    delete errors.primaryPositionDetail;
  if (
    values.secondaryPosition === initial.secondaryPosition &&
    !isSecondaryDetailChanged
  )
    delete errors.secondaryPositionDetail;

  return {
    isPositionChanged,
    // em 3 a 7 a subdivisão não aparece: ir e voltar de zona não a apaga
    isOnlyDetailChanged:
      asksPositionDetail &&
      !isPositionChanged &&
      (isPrimaryDetailChanged || isSecondaryDetailChanged),
    errors,
  };
}
