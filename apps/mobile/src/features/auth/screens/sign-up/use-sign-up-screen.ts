import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { BackHandler } from "react-native";
import type { TPickedImage } from "@/lib/image-picker";
import { isSignedIn } from "../../hooks/use-session";
import { useSignUp } from "../../hooks/use-sign-up";
import {
  signUpSchema,
  stepFields,
  TSignUpForm,
  TSignUpFormInput,
} from "./sign-up-schema";
import { findTakenFields } from "../../utils/availability";

const TOTAL_STEPS = stepFields.length;

export function useSignUpScreen() {
  const [step, setStep] = useState(0);
  const [isAdvancing, setIsAdvancing] = useState(false);
  // o estado só vale no próximo render: dois toques seguidos passariam os dois
  const isAdvancingRef = useRef(false);
  const { signUp, isPending, isPhotoFailed, retryPhoto, isRetryingPhoto } =
    useSignUp();
  const queryClient = useQueryClient();

  const { control, handleSubmit, trigger, getValues, setError } = useForm<
    TSignUpFormInput,
    unknown,
    TSignUpForm
  >({
    resolver: zodResolver(signUpSchema),
    defaultValues: {
      displayName: "",
      email: "",
      password: "",
      photo: null,
      birthDate: "",
      acceptedTerms: false,
    },
    mode: "onBlur",
  });

  // a conta já existe: voltar desfaria só a tela, não o Cadastro
  useEffect(() => {
    if (!isPhotoFailed) return;
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => true
    );
    return () => subscription.remove();
  }, [isPhotoFailed]);

  const isFirstStep = step === 0;
  const isLastStep = step === TOTAL_STEPS - 1;

  async function advance() {
    const fields = stepFields[step];
    if (!fields) return;

    const isStepValid = await trigger([...fields]);
    if (!isStepValid) return;

    // A mensagem de e-mail já usado aparece ao vivo, no passo da conta; a de
    // nome recusado vai para o campo.
    const taken = await findTakenFields(queryClient, fields, (field) =>
      getValues(field)
    );
    for (const { field, message } of taken) {
      if (field === "displayName") {
        setError(field, { message }, { shouldFocus: true });
      }
    }
    if (taken.length > 0) return;

    if (isLastStep) {
      await handleSubmit(
        (values) =>
          signUp(values, {
            // com sessão, quem leva ao app é o guard do (auth)
            onSuccess: () => {
              if (!isSignedIn()) router.replace("/sign-in");
            },
          }),
        // o zod valida o formulário todo: o erro pode ser de outra etapa
        (errors) => {
          const target = stepFields.findIndex((group) =>
            group.some((field) => field in errors)
          );
          if (target >= 0) setStep(target);
        }
      )();
      return;
    }

    setStep((current) => current + 1);
  }

  async function goForward() {
    if (isAdvancingRef.current) return;
    isAdvancingRef.current = true;
    setIsAdvancing(true);
    try {
      await advance();
    } finally {
      isAdvancingRef.current = false;
      setIsAdvancing(false);
    }
  }

  const recoverPassword = (email: string) =>
    router.push({ pathname: "/forgot-password", params: { email } });

  function goBack() {
    if (isFirstStep) {
      if (router.canGoBack()) router.back();
      else router.replace("/sign-in");
      return;
    }

    setStep((current) => current - 1);
  }

  function retrySamePhoto(photo?: TPickedImage) {
    const current = photo ?? getValues("photo");
    if (current) retryPhoto(current);
  }

  return {
    control,
    step,
    totalSteps: TOTAL_STEPS,
    isFirstStep,
    isLastStep,
    isPending,
    isAdvancing,
    isPhotoFailed,
    retryPhoto: retrySamePhoto,
    isRetryingPhoto,
    goForward,
    recoverPassword,
    goBack,
  };
}
