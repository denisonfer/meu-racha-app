import { Button, OptionList } from "@/ui/components";
import {
  SORT_BACK,
  TODAY_APPLY,
  TODAY_POSITION_TEXT,
} from "../../utils/racha-messages";
import { TodaySheet } from "./today-sheet";
import { useTodayChooseSheet } from "./use-today-choose-sheet";

export const TodayChooseSheet = () => {
  const {
    title,
    options,
    value,
    onChange,
    isApplyDisabled,
    isApplying,
    apply,
    close,
  } = useTodayChooseSheet();

  if (title === null) return null;

  return (
    <TodaySheet
      title={title}
      supporting={TODAY_POSITION_TEXT}
      isBusy={isApplying}
      actions={
        <>
          <Button
            title={TODAY_APPLY}
            accessibilityLabel={TODAY_APPLY}
            onPress={apply}
            isLoading={isApplying}
            isDisabled={isApplyDisabled}
          />
          <Button
            title={SORT_BACK}
            preset="outline"
            onPress={close}
            isDisabled={isApplying}
          />
        </>
      }
    >
      <OptionList
        options={options}
        value={value}
        onChange={onChange}
        isDisabled={isApplying}
        isOnSheet
      />
    </TodaySheet>
  );
};
