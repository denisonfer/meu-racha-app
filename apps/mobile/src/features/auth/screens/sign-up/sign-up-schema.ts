import {
  DISPLAY_NAME_MAX,
  DISPLAY_NAME_MIN,
  DISPLAY_NAME_PATTERN,
  dateMaskToISO,
  isNotTooOld,
  isOldEnough,
  isRealDate,
  MIN_AGE,
  PASSWORD_MIN,
} from "@meu-racha/domain";
import { z } from "zod";
import type { TPickedImage } from "@/lib/image-picker";

export const signUpSchema = z
  .object({
    // etapa 1
    displayName: z
      .string()
      .trim()
      .min(DISPLAY_NAME_MIN, "Como querem te chamar?")
      .max(DISPLAY_NAME_MAX, `No máximo ${DISPLAY_NAME_MAX} caracteres`)
      .regex(DISPLAY_NAME_PATTERN, "Use seu nome, sem números nem símbolos"),
    email: z.email("E-mail inválido"),
    password: z
      .string()
      .min(PASSWORD_MIN, `Mínimo de ${PASSWORD_MIN} caracteres`),

    // etapa 2
    // nullable só pelo valor inicial do formulário: sem foto não avança
    photo: z
      .custom<TPickedImage>()
      .nullable()
      .refine((photo) => photo !== null, {
        message: "Adicione uma foto para o pessoal do racha te reconhecer",
      }),

    // etapa 3 — guardamos o texto mascarado que a pessoa vê
    birthDate: z
      .string()
      .regex(/^\d{2}\/\d{2}\/\d{4}$/, "Use o formato DD/MM/AAAA"),

    acceptedTerms: z.boolean().refine((v) => v === true, {
      message: "É preciso aceitar os Termos",
    }),
  })
  .refine((v) => isRealDate(dateMaskToISO(v.birthDate) ?? ""), {
    path: ["birthDate"],
    message: "Essa data não existe",
  })
  .refine((v) => isOldEnough(dateMaskToISO(v.birthDate) ?? "", new Date()), {
    path: ["birthDate"],
    message: `É preciso ter ${MIN_AGE} anos ou mais`,
  })
  .refine((v) => isNotTooOld(dateMaskToISO(v.birthDate) ?? "", new Date()), {
    path: ["birthDate"],
    message: "Confira o ano de nascimento",
  });

export type TSignUpFormInput = z.input<typeof signUpSchema>;
export type TSignUpForm = z.output<typeof signUpSchema>;

export const stepFields = [
  ["displayName", "email", "password"],
  ["photo"],
  ["birthDate", "acceptedTerms"],
] as const satisfies readonly (readonly (keyof TSignUpForm)[])[];
