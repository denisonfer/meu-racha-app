import {
  DISPLAY_NAME_MAX,
  DISPLAY_NAME_MIN,
  DISPLAY_NAME_PATTERN,
} from "@meu-racha/domain";
import { z } from "zod";
import {
  emptyPosition,
  positionDetailToSend,
  positionShape,
  refinePosition,
  type TPositionValues,
} from "../../utils/position-schema";
import {
  ATTENDANCE_GUEST_NAME_REQUIRED,
  ATTENDANCE_GUEST_STARS_REQUIRED,
} from "../../utils/racha-messages";

export type TGuestFormValues = TPositionValues & {
  displayName: string;
  stars: number | null;
  isSuperStar: boolean;
};

/** `asksPositionDetail`: Evento 8+, onde DEF e MEI pedem a subdivisão. */
export const buildGuestFormSchema = (asksPositionDetail: boolean) =>
  z
    .object({
      displayName: z
        .string()
        .trim()
        .min(DISPLAY_NAME_MIN, ATTENDANCE_GUEST_NAME_REQUIRED)
        .max(DISPLAY_NAME_MAX, `No máximo ${DISPLAY_NAME_MAX} caracteres`)
        .regex(DISPLAY_NAME_PATTERN, "Use o nome, sem números nem símbolos"),
      ...positionShape,
      stars: z.number().int().min(1).max(5).nullable(),
      isSuperStar: z.boolean(),
    })
    .superRefine((value, ctx) => {
      if (value.playsAs === "OUTFIELD" && value.stars === null) {
        ctx.addIssue({
          code: "custom",
          path: ["stars"],
          message: ATTENDANCE_GUEST_STARS_REQUIRED,
        });
      }
      refinePosition(value, ctx, asksPositionDetail);
    });

export const emptyGuestForm = (): TGuestFormValues => ({
  displayName: "",
  ...emptyPosition(),
  stars: null,
  isSuperStar: false,
});

export { positionDetailToSend as guestPositionDetail };
