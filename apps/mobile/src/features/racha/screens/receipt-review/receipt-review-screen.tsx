import { Image } from "expo-image";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import {
  Button,
  EmptyState,
  Icon,
  NoticeBanner,
  Screen,
  ScreenFooter,
  Text,
} from "@/ui/components";
import { theme } from "@/ui/theme";
import {
  RECEIPT_IMAGE_A11Y,
  RECEIPT_IMAGE_DELETED_TEXT,
  RECEIPT_IMAGE_DELETED_TITLE,
  RECEIPT_LOAD_FAILED_TEXT,
  RECEIPT_LOADING_A11Y,
  RECEIPT_LOAD_FAILED_TITLE,
  RECEIPT_MARK_PAID,
  RECEIPT_NOT_RECEIVED,
  RECEIPT_PAYER_BY,
  RECEIPT_RETRY,
  RECEIPT_REVIEW_TITLE,
  RECEIPT_UNDO,
  RECEIPT_ZOOM,
  RECEIPT_ZOOM_A11Y,
} from "../../utils/racha-messages";
import { ReceiptFieldList } from "./receipt-field-list";
import { ReceiptImageViewer } from "./receipt-image-viewer";
import { useReceiptReviewScreen } from "./use-receipt-review-screen";

/** CPC1 a CPC5: a conferência do Dono, em tela cheia. */
export const ReceiptReviewScreen = () => {
  const {
    view,
    isLoading,
    isError,
    isRetrying,
    retry,
    isImageError,
    isImageRetrying,
    retryImage,
    deciding,
    markPaid,
    markNotReceived,
    openUndo,
    isZoomOpen,
    openZoom,
    closeZoom,
  } = useReceiptReviewScreen();

  return (
    <Screen title={RECEIPT_REVIEW_TITLE} canGoBack isScrollable>
      {isLoading ? (
        <ActivityIndicator
          color={theme.colors.foreground}
          accessibilityLabel={RECEIPT_LOADING_A11Y}
        />
      ) : isError || !view ? (
        <EmptyState
          title={RECEIPT_LOAD_FAILED_TITLE}
          text={RECEIPT_LOAD_FAILED_TEXT}
          actionLabel={RECEIPT_RETRY}
          onAction={retry}
          isLoading={isRetrying}
        />
      ) : (
        <>
          <View style={styles.content}>
            <Text preset="small" color="muted" style={styles.subtitle}>
              {view.subtitle}
            </Text>

            {view.isImageDeleted ? (
              <View style={styles.deleted}>
                <Text style={styles.bold}>{RECEIPT_IMAGE_DELETED_TITLE}</Text>
                <Text preset="small" color="muted" style={styles.center}>
                  {RECEIPT_IMAGE_DELETED_TEXT}
                </Text>
              </View>
            ) : isImageError ? (
              <View style={styles.deleted}>
                <Text style={styles.bold}>{RECEIPT_LOAD_FAILED_TITLE}</Text>
                <Button
                  title={RECEIPT_RETRY}
                  preset="outline"
                  onPress={retryImage}
                  isLoading={isImageRetrying}
                />
              </View>
            ) : (
              <Pressable
                onPress={openZoom}
                disabled={!view.imageUrl}
                accessibilityRole="button"
                accessibilityLabel={RECEIPT_ZOOM_A11Y}
                style={styles.thumb}
              >
                {view.imageUrl ? (
                  <Image
                    source={{ uri: view.imageUrl }}
                    contentFit="contain"
                    // dado pessoal: nada do print no disco do aparelho
                    cachePolicy="memory"
                    style={styles.thumbImage}
                    accessibilityLabel={RECEIPT_IMAGE_A11Y}
                  />
                ) : (
                  <ActivityIndicator color={theme.colors.muted} />
                )}
                <View style={styles.zoomPill}>
                  <Icon name="expand" size={16} />
                  <Text preset="small" style={styles.bold}>
                    {RECEIPT_ZOOM}
                  </Text>
                </View>
              </Pressable>
            )}

            {view.reasonText ? (
              <NoticeBanner tone="warning" text={view.reasonText} />
            ) : null}
            {view.allMatchedText ? (
              <View style={styles.matched}>
                <Icon name="success" color="success" size={22} />
                <Text preset="small" style={[styles.bold, styles.flex]}>
                  {view.allMatchedText}
                </Text>
              </View>
            ) : null}

            {view.payerName ? (
              <View style={styles.payer}>
                <Icon name="user" color="muted" />
                <Text style={styles.flex}>
                  {RECEIPT_PAYER_BY}{" "}
                  <Text style={styles.bold}>{view.payerName}</Text>
                </Text>
              </View>
            ) : null}

            {view.rows.length > 0 ? (
              <ReceiptFieldList rows={view.rows} />
            ) : null}
          </View>

          {view.canDecide || view.canUndo ? (
            <ScreenFooter>
              {view.canDecide ? (
                <>
                  <Button
                    title={RECEIPT_MARK_PAID}
                    onPress={markPaid}
                    isLoading={deciding === "paid"}
                    isDisabled={deciding !== null}
                    style={styles.primary}
                  />
                  <Button
                    title={RECEIPT_NOT_RECEIVED}
                    preset="outline"
                    onPress={markNotReceived}
                    isLoading={deciding === "not_received"}
                    isDisabled={deciding !== null}
                  />
                </>
              ) : (
                <Button
                  title={RECEIPT_UNDO}
                  preset="destructiveOutline"
                  onPress={openUndo}
                />
              )}
            </ScreenFooter>
          ) : null}
        </>
      )}

      {isZoomOpen && view?.imageUrl ? (
        <ReceiptImageViewer uri={view.imageUrl} onClose={closeZoom} />
      ) : null}
    </Screen>
  );
};

const styles = StyleSheet.create({
  content: {
    flexGrow: 1,
    gap: theme.space[16],
    paddingBottom: theme.space[16],
  },
  subtitle: { fontFamily: "Manrope-Bold", textAlign: "center" },
  bold: { fontFamily: "Manrope-Bold" },
  center: { textAlign: "center" },
  flex: { flex: 1 },
  thumb: {
    height: 236,
    alignItems: "center",
    justifyContent: "center",
    padding: 12,
    borderRadius: theme.radius.card,
    backgroundColor: theme.colors.surface,
  },
  thumbImage: { width: 118, height: 212, borderRadius: 8 },
  zoomPill: {
    position: "absolute",
    right: 10,
    bottom: 10,
    height: 32,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: theme.colors.surfaceRaised,
  },
  deleted: {
    minHeight: 120,
    alignItems: "center",
    justifyContent: "center",
    gap: theme.space[4],
    padding: theme.space[16],
    borderRadius: theme.radius.card,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: theme.colors.muted,
  },
  matched: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: theme.radius.control,
    backgroundColor: theme.colors.surface,
  },
  payer: { flexDirection: "row", alignItems: "center", gap: theme.space[8] },
  primary: { minHeight: 56 },
});
