import { useWindowDimensions } from "react-native";

// a partir de 130% o que divide a linha com outra coisa deixa de caber.
// Pouco abaixo de 1.3: o Android entrega esse passo em float (1,29999995)
const LARGE_TEXT_SCALE = 1.29;

export const useIsLargeText = () =>
  useWindowDimensions().fontScale >= LARGE_TEXT_SCALE;
