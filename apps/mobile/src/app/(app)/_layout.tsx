import { Redirect, Stack, usePathname } from "expo-router";
import { savePendingDestination, useSession } from "@/features/auth";
import { usePush } from "@/features/notification";
import { usePurchasesIdentity } from "@/features/plan";
import { BOTTOM_SHEET_SCREEN_OPTIONS } from "@/ui/components";

// sem âncora, a folha (1ª declarada) viraria a raiz da pilha
export const unstable_settings = {
  anchor: "(tabs)",
};

export default function AppLayout() {
  const { session, isLoading } = useSession();
  // só o caminho: nenhuma rota de (app) que abre por link usa parâmetros de busca
  const pathname = usePathname();
  usePush(session?.userId ?? null);
  usePurchasesIdentity(session?.userId ?? null);

  if (isLoading) return null;
  if (!session) {
    void savePendingDestination(pathname);
    return <Redirect href="/sign-in" />;
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(tabs)" options={{ gestureEnabled: false }} />
      <Stack.Screen
        name="settings/delete-account"
        options={BOTTOM_SHEET_SCREEN_OPTIONS}
      />
      <Stack.Screen
        name="racha/[id]/approve/[requestId]"
        options={BOTTOM_SHEET_SCREEN_OPTIONS}
      />
      <Stack.Screen
        name="racha/[id]/delete"
        options={BOTTOM_SHEET_SCREEN_OPTIONS}
      />
      <Stack.Screen
        name="racha/[id]/member/[profileId]/expel"
        options={BOTTOM_SHEET_SCREEN_OPTIONS}
      />
      <Stack.Screen
        name="racha/[id]/member/[profileId]/transfer"
        options={BOTTOM_SHEET_SCREEN_OPTIONS}
      />
      <Stack.Screen
        name="racha/[id]/member/[profileId]/actions"
        options={BOTTOM_SHEET_SCREEN_OPTIONS}
      />
      <Stack.Screen
        name="racha/[id]/member/[profileId]/block"
        options={BOTTOM_SHEET_SCREEN_OPTIONS}
      />
      <Stack.Screen
        name="racha/[id]/leave"
        options={BOTTOM_SHEET_SCREEN_OPTIONS}
      />
      <Stack.Screen
        name="racha/[id]/position-detail"
        options={BOTTOM_SHEET_SCREEN_OPTIONS}
      />
      <Stack.Screen name="term/[term]" options={BOTTOM_SHEET_SCREEN_OPTIONS} />
      <Stack.Screen
        name="racha/[id]/event/[eventId]/assume"
        options={BOTTOM_SHEET_SCREEN_OPTIONS}
      />
      <Stack.Screen
        name="racha/[id]/event/[eventId]/cancel"
        options={BOTTOM_SHEET_SCREEN_OPTIONS}
      />
      <Stack.Screen
        name="racha/[id]/event/[eventId]/finish"
        options={BOTTOM_SHEET_SCREEN_OPTIONS}
      />
      <Stack.Screen
        name="racha/[id]/event/[eventId]/remove-guest"
        options={BOTTOM_SHEET_SCREEN_OPTIONS}
      />
      <Stack.Screen
        name="racha/[id]/event/[eventId]/nudge"
        options={BOTTOM_SHEET_SCREEN_OPTIONS}
      />
      <Stack.Screen
        name="racha/[id]/event/[eventId]/monthly-pass"
        options={BOTTOM_SHEET_SCREEN_OPTIONS}
      />
      <Stack.Screen
        name="racha/[id]/event/[eventId]/sort-confirm"
        options={BOTTOM_SHEET_SCREEN_OPTIONS}
      />
      <Stack.Screen
        name="racha/[id]/event/[eventId]/sort-leave"
        options={BOTTOM_SHEET_SCREEN_OPTIONS}
      />
      <Stack.Screen
        name="racha/[id]/event/[eventId]/sort-rerun"
        options={BOTTOM_SHEET_SCREEN_OPTIONS}
      />
      <Stack.Screen
        name="racha/[id]/event/[eventId]/today-position"
        options={BOTTOM_SHEET_SCREEN_OPTIONS}
      />
      <Stack.Screen name="racha/[id]/event/[eventId]/bolinhas" />
      <Stack.Screen name="racha/[id]/event/[eventId]/swap" />
      <Stack.Screen name="racha/[id]/event/[eventId]/queue-order" />
      <Stack.Screen name="racha/[id]/event/[eventId]/resenha" />
      <Stack.Screen name="racha/[id]/season" />
      {/* sem arrastar para voltar no meio da animação */}
      <Stack.Screen
        name="racha/[id]/event/[eventId]/bolinhas-reveal"
        options={{ gestureEnabled: false }}
      />
      {/* sem arrastar para voltar: o gesto briga com a pinça do zoom */}
      <Stack.Screen
        name="racha/[id]/receipt/[receiptId]"
        options={{ gestureEnabled: false }}
      />
      <Stack.Screen
        name="racha/[id]/receipt/[receiptId]/undo"
        options={BOTTOM_SHEET_SCREEN_OPTIONS}
      />
      <Stack.Screen
        name="racha/[id]/event/[eventId]/match-goal"
        options={BOTTOM_SHEET_SCREEN_OPTIONS}
      />
      <Stack.Screen
        name="racha/[id]/event/[eventId]/match-finish"
        options={BOTTOM_SHEET_SCREEN_OPTIONS}
      />
      <Stack.Screen
        name="racha/[id]/event/[eventId]/match-discard"
        options={BOTTOM_SHEET_SCREEN_OPTIONS}
      />
      <Stack.Screen
        name="racha/[id]/event/[eventId]/match-goalkeeper"
        options={BOTTOM_SHEET_SCREEN_OPTIONS}
      />
      <Stack.Screen
        name="racha/[id]/event/[eventId]/match-roster"
        options={BOTTOM_SHEET_SCREEN_OPTIONS}
      />
      <Stack.Screen
        name="racha/[id]/event/[eventId]/match-queue"
        options={BOTTOM_SHEET_SCREEN_OPTIONS}
      />
      <Stack.Screen
        name="racha/[id]/event/[eventId]/match-leave"
        options={BOTTOM_SHEET_SCREEN_OPTIONS}
      />
      <Stack.Screen
        name="racha/[id]/event/[eventId]/match-card"
        options={BOTTOM_SHEET_SCREEN_OPTIONS}
      />
      <Stack.Screen
        name="racha/[id]/event/[eventId]/match-reinforcement"
        options={BOTTOM_SHEET_SCREEN_OPTIONS}
      />
    </Stack>
  );
}
