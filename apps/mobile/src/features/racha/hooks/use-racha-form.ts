import { zodResolver } from "@hookform/resolvers/zod";
import { formatRulesSummary, TRachaRules } from "@meu-racha/domain";
import { useEffect, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { TextInput } from "react-native";
import { TCreateRachaFormProps } from "../components/create-racha-form";
import { TRachaFormProps } from "../components/racha-form";
import {
  buildCreateRachaFormSchema,
  buildRachaFormSchema,
  TCreateRachaForm,
  TRachaForm,
} from "../racha-form-schema";
import type { TPositionValues } from "../utils/position-schema";

const POSITION_KEYS = [
  "playsAs",
  "primaryPosition",
  "secondaryPosition",
  "primaryPositionDetail",
  "secondaryPositionDetail",
] as const satisfies readonly (keyof TPositionValues)[];

export function useRachaForm(options: {
  defaultValues: TRachaForm;
  nameRequiredMessage: string;
  isRulesInitiallyExpanded: boolean;
}) {
  const { defaultValues, nameRequiredMessage, isRulesInitiallyExpanded } =
    options;

  const nameRef = useRef<TextInput>(null);
  const [isRulesExpanded, setIsRulesExpanded] = useState(
    isRulesInitiallyExpanded
  );

  const {
    control,
    handleSubmit,
    setValue,
    getValues,
    clearErrors,
    setError,
    formState: { errors, isSubmitting, isSubmitSuccessful },
  } = useForm<TRachaForm>({
    resolver: zodResolver(buildRachaFormSchema(nameRequiredMessage)),
    defaultValues,
    reValidateMode: "onSubmit",
  });

  const name = useWatch({ control, name: "name" });
  useEffect(() => clearErrors("name"), [name, clearErrors]);

  const rules = useWatch({ control, name: "rules" });

  const setRule = <K extends keyof TRachaRules>(
    key: K,
    value: TRachaRules[K]
  ) => {
    setValue("rules", { ...getValues("rules"), [key]: value });
    clearErrors("rules");
  };

  const values: TRachaForm = { name, rules };

  const submit = (onValid: (values: TRachaForm) => Promise<void>) => {
    if (isSubmitting) return;
    handleSubmit(onValid, (invalid) => {
      if (invalid.name) nameRef.current?.focus();
      else if (invalid.rules) setIsRulesExpanded(true);
    })().catch(() => {});
  };

  const form: TRachaFormProps = {
    control,
    nameRef,
    rules,
    summary: formatRulesSummary(rules),
    setRule,
    matchDurationError: errors.rules?.matchDurationMin?.message,
    yellowOutError: errors.rules?.yellowOutMin?.message,
    isRulesExpanded,
    toggleRules: () => setIsRulesExpanded((isOpen) => !isOpen),
  };

  // o filtro de nome é do banco: a recusa chega depois do envio, no campo
  const rejectName = (message: string) => {
    setError("name", { message });
    nameRef.current?.focus();
  };

  return { form, values, isSubmitting, isSubmitSuccessful, submit, rejectName };
}

export function useCreateRachaForm(options: {
  defaultValues: TCreateRachaForm;
  nameRequiredMessage: string;
  isRulesInitiallyExpanded: boolean;
}) {
  const { defaultValues, nameRequiredMessage, isRulesInitiallyExpanded } =
    options;

  const nameRef = useRef<TextInput>(null);
  const placeRef = useRef<TextInput>(null);
  const [isRulesExpanded, setIsRulesExpanded] = useState(
    isRulesInitiallyExpanded
  );

  const {
    control,
    handleSubmit,
    setValue,
    getValues,
    clearErrors,
    setError,
    formState: { errors, isSubmitting, isSubmitSuccessful },
  } = useForm<TCreateRachaForm>({
    resolver: zodResolver(buildCreateRachaFormSchema(nameRequiredMessage)),
    defaultValues,
    reValidateMode: "onSubmit",
  });

  const name = useWatch({ control, name: "name" });
  useEffect(() => clearErrors("name"), [name, clearErrors]);

  const place = useWatch({ control, name: "place" });
  useEffect(() => clearErrors("place"), [place, clearErrors]);

  const minAge = useWatch({ control, name: "minAge" });
  const setMinAge = (value: number | null) => {
    setValue("minAge", value);
    clearErrors("minAge");
  };

  const rules = useWatch({ control, name: "rules" });

  const setRule = <K extends keyof TRachaRules>(
    key: K,
    value: TRachaRules[K]
  ) => {
    setValue("rules", { ...getValues("rules"), [key]: value });
    clearErrors("rules");
  };

  const [
    playsAs,
    primaryPosition,
    secondaryPosition,
    primaryPositionDetail,
    secondaryPositionDetail,
  ] = useWatch({ control, name: POSITION_KEYS });
  const setPosition = (patch: Partial<TPositionValues>) => {
    for (const key of POSITION_KEYS) {
      const value = patch[key];
      if (value !== undefined) setValue(key, value);
    }
    clearErrors(POSITION_KEYS);
  };

  const submit = (onValid: (values: TCreateRachaForm) => Promise<void>) => {
    if (isSubmitting) return;
    handleSubmit(onValid, (invalid) => {
      if (invalid.name) nameRef.current?.focus();
      else if (invalid.place) placeRef.current?.focus();
      else if (invalid.rules) setIsRulesExpanded(true);
    })().catch(() => {});
  };

  const form: TCreateRachaFormProps = {
    control,
    nameRef,
    placeRef,
    minAge,
    setMinAge,
    minAgeError: errors.minAge?.message,
    position: {
      playsAs,
      primaryPosition,
      secondaryPosition,
      primaryPositionDetail,
      secondaryPositionDetail,
    },
    setPosition,
    positionErrors: Object.fromEntries(
      POSITION_KEYS.map((key) => [key, errors[key]?.message])
    ),
    rules,
    summary: formatRulesSummary(rules),
    setRule,
    matchDurationError: errors.rules?.matchDurationMin?.message,
    yellowOutError: errors.rules?.yellowOutMin?.message,
    isRulesExpanded,
    toggleRules: () => setIsRulesExpanded((isOpen) => !isOpen),
  };

  // o filtro de nome é do banco: a recusa chega depois do envio, no campo
  const rejectName = (message: string) => {
    setError("name", { message });
    nameRef.current?.focus();
  };

  return { form, isSubmitting, isSubmitSuccessful, submit, rejectName };
}
