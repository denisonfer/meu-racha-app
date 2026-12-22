import { StyleSheet, View } from "react-native";
import { Button, Screen, ScreenFooter, Text } from "@/ui/components";
import { theme } from "@/ui/theme";
import {
  RECEIPT_BACK,
  RECEIPT_BACK_TO_ATTENDANCE,
  RECEIPT_CHANGE_IMAGE,
  RECEIPT_RETRY,
  RECEIPT_SEND,
  RECEIPT_SEND_CONFIRM,
  RECEIPT_SEND_OTHER,
} from "../../utils/racha-messages";
import { ReceiptPreview } from "./receipt-preview";
import { ReceiptReading } from "./receipt-reading";
import { ReceiptResult } from "./receipt-result";
import { useReceiptSendScreen } from "./use-receipt-send-screen";

export const ReceiptSendScreen = () => {
  const {
    phase,
    imageUri,
    errorText,
    isSending,
    amountText,
    context,
    send,
    isChoosing,
    isPicking,
    pickError,
    choose,
    changeImage,
    cancelChangeImage,
    goBack,
    backToAttendance,
  } = useReceiptSendScreen();

  const isResult =
    phase === "approved" || phase === "queued" || phase === "slow";

  return (
    <Screen title={RECEIPT_SEND} canGoBack isScrollable>
      <View style={styles.content}>
        {imageUri &&
        (phase === "preview" ||
          phase === "failed" ||
          phase === "unreadable") ? (
          <ReceiptPreview
            uri={imageUri}
            variant={phase}
            errorText={errorText}
          />
        ) : null}
        {imageUri && phase === "reading" ? (
          <ReceiptReading uri={imageUri} />
        ) : null}
        {isResult ? (
          <ReceiptResult
            kind={phase}
            amountText={amountText}
            context={context}
          />
        ) : null}
      </View>

      {isChoosing ? (
        <ScreenFooter>
          {pickError ? (
            <Text preset="small" color="errorText" accessibilityRole="alert">
              {pickError}
            </Text>
          ) : null}
          <Button
            title="Escolher da galeria"
            onPress={() => choose("gallery")}
            isDisabled={isPicking}
          />
          <Button
            title="Escolher dos arquivos"
            preset="outline"
            onPress={() => choose("files")}
            isDisabled={isPicking}
          />
          {imageUri ? (
            <Button
              title="Cancelar"
              preset="text"
              onPress={cancelChangeImage}
              isDisabled={isPicking}
            />
          ) : null}
        </ScreenFooter>
      ) : (
        <ScreenFooter>
          {phase === "preview" || phase === "failed" ? (
            <>
              <Button
                title={
                  phase === "failed" ? RECEIPT_RETRY : RECEIPT_SEND_CONFIRM
                }
                onPress={send}
                isLoading={isSending}
              />
              <Button
                title={RECEIPT_CHANGE_IMAGE}
                preset="outline"
                onPress={changeImage}
                isDisabled={isSending}
              />
            </>
          ) : phase === "unreadable" ? (
            <>
              <Button title={RECEIPT_SEND_OTHER} onPress={changeImage} />
              <Button title={RECEIPT_BACK} preset="outline" onPress={goBack} />
            </>
          ) : (
            <Button
              title={RECEIPT_BACK_TO_ATTENDANCE}
              preset={phase === "reading" ? "secondary" : "primary"}
              onPress={backToAttendance}
            />
          )}
        </ScreenFooter>
      )}
    </Screen>
  );
};

const styles = StyleSheet.create({
  content: {
    flexGrow: 1,
    gap: theme.space[16],
    paddingBottom: theme.space[16],
  },
});
