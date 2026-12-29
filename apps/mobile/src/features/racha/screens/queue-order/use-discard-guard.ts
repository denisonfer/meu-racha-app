import { router, useIsFocused, useNavigation } from "expo-router";
import { usePreventRemove } from "expo-router/react-navigation";
import { useEffect } from "react";
import { Alert } from "react-native";
import { DISCARD_CHANGES_TITLE } from "../../utils/racha-messages";

type TDiscardGuard = {
  isDirty: boolean;
  isSaving: boolean;
  isLeaving: boolean;
};

/** Pergunta antes de perder o que foi mexido; `isLeaving` sai sem perguntar. */
export function useDiscardGuard({
  isDirty,
  isSaving,
  isLeaving,
}: TDiscardGuard) {
  const navigation = useNavigation();
  const isFocused = useIsFocused();

  usePreventRemove(
    isFocused && !isLeaving && (isDirty || isSaving),
    ({ data }) => {
      if (isSaving) return;
      Alert.alert(DISCARD_CHANGES_TITLE, undefined, [
        { text: "Continuar editando", style: "cancel" },
        {
          text: "Descartar",
          style: "destructive",
          onPress: () => navigation.dispatch(data.action),
        },
      ]);
    }
  );

  // o bloqueio só cai no render seguinte; com outra tela por cima, voltar fecharia a errada
  useEffect(() => {
    if (isLeaving && isFocused) router.back();
  }, [isLeaving, isFocused]);
}
