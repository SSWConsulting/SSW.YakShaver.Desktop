import { useTranslation } from "react-i18next";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";

export function NoProjects() {
  const { t } = useTranslation("home");
  return (
    <Empty>
      <EmptyHeader className="gap-4 items-start!">
        <EmptyTitle>{t("projects.emptyTitle")}</EmptyTitle>
        <EmptyDescription>{t("projects.emptyDescription")}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
