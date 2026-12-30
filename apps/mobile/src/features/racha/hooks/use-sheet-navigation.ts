import { router, useNavigation } from "expo-router";
import { useEffect } from "react";
import { useBottomSheetClose } from "@/ui/components";

/** Fechar a folha, inclusive sozinha quando o que ela mostrava deixou de valer. */
export function useSheetNavigation(isMissing: boolean) {
  const navigation = useNavigation();
  const close = useBottomSheetClose();
  useEffect(() => {
    if (isMissing && navigation.isFocused()) router.back();
  }, [isMissing, navigation]);
  return { close, isFocused: () => navigation.isFocused() };
}
