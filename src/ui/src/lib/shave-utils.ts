import { i18n } from "@/i18n";
import type { BadgeVariant, Shave } from "../types";
import { ShaveStatus } from "../types";

const STATUS_BADGE_VARIANTS: Record<string, BadgeVariant> = {
  [ShaveStatus.Completed]: "success",
  [ShaveStatus.Cancelled]: "secondary",
  [ShaveStatus.Processing]: "secondary",
  [ShaveStatus.Failed]: "destructive",
};

export function getStatusVariant(status: string): BadgeVariant {
  return STATUS_BADGE_VARIANTS[status] ?? "default";
}

/** Stored as the title of a new shave until its video has one, so it stays English. */
export const UNTITLED_SHAVE_TITLE = "Untitled";

export function getShaveTitle({ title }: Pick<Shave, "title">): string {
  if (!title) return i18n.t("home:shave.unnamed");
  return title === UNTITLED_SHAVE_TITLE ? i18n.t("home:shave.untitled") : title;
}

/** The tooltip of a link to a shave's workflow page. */
export function getShaveLinkTitle(shave: Pick<Shave, "title">): string {
  return shave.title
    ? i18n.t("home:shave.openProgress", { title: getShaveTitle(shave) })
    : i18n.t("home:shave.openProgressUnnamed");
}
