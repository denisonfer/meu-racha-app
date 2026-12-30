import { NoticeBanner, Text } from "@/ui/components";

type TEventDayTopProps = {
  offlineText: string | null;
  // as frases do rodapé, que em texto grande não cabem nele
  lines: string[];
};

/** O que vem antes do conteúdo da aba, dentro da rolagem. */
export const EventDayTop = ({ offlineText, lines }: TEventDayTopProps) => (
  <>
    {offlineText ? <NoticeBanner tone="warning" text={offlineText} /> : null}
    {lines.map((line) => (
      <Text key={line} preset="small" color="muted">
        {line}
      </Text>
    ))}
  </>
);
