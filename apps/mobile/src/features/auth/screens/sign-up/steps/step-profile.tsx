import { Control } from "react-hook-form";
import { StyleSheet, View } from "react-native";
import { Button, PlayerCard, Text } from "@/ui/components";
import { theme } from "@/ui/theme";
import { TSignUpFormInput } from "../sign-up-schema";
import { useCardPreview } from "./use-card-preview";
import { usePhotoPicker } from "./use-photo-picker";

export const StepProfile = ({
  control,
}: {
  control: Control<TSignUpFormInput>;
}) => {
  const cardPreview = useCardPreview(control);
  const photo = usePhotoPicker(control);

  return (
    <View style={styles.step}>
      <Text preset="h2" style={styles.title}>
        Sobre você
      </Text>

      <View style={styles.preview}>
        <PlayerCard width={196} {...cardPreview} />
        <Button
          title={photo.hasPhoto ? "Trocar foto" : "Adicionar foto"}
          preset="text"
          isLoading={photo.isPicking}
          onPress={photo.pick}
        />
        {photo.error ? (
          <Text preset="small" color="danger" style={styles.previewNote}>
            {photo.error}
          </Text>
        ) : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  step: { gap: theme.space[16] },
  title: { textAlign: "center" },
  preview: { alignItems: "center", gap: theme.space[8] },
  previewNote: { textAlign: "center" },
});
