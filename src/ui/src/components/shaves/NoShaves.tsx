import { useTranslation } from "react-i18next";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";

const NO_SHAVES_STEPS = ["record", "analyze", "open"] as const;

export function NoShaves() {
  const { t } = useTranslation("home");
  return (
    <Empty>
      <EmptyHeader className="gap-6 items-start!">
        <EmptyTitle>{t("empty.title")}</EmptyTitle>
        <EmptyDescription>{t("empty.intro")}</EmptyDescription>
      </EmptyHeader>
      <div className="flex flex-col gap-6">
        {NO_SHAVES_STEPS.map((step, index) => (
          <div key={step} className="flex items-center gap-3">
            <span className="rounded-full border border-white/25 h-8 w-8 flex items-center justify-center text-lg font-medium">
              {index + 1}
            </span>
            <span className="font-light text-muted-foreground">{t(`empty.steps.${step}`)}</span>
          </div>
        ))}
      </div>
    </Empty>
  );
}
