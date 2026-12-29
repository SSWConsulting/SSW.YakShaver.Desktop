import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";
import { getFormatLocale, i18n } from "@/i18n";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function timeAgo(date: Date): string {
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
  if (seconds < 60) return i18n.t("common:relativeTime.justNow");
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return i18n.t("common:relativeTime.minutes", { value: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return i18n.t("common:relativeTime.hours", { value: hours });
  const days = Math.floor(hours / 24);
  if (days < 30) return i18n.t("common:relativeTime.days", { value: days });
  return date.toLocaleDateString(getFormatLocale());
}

export function getYouTubeThumbnail(url: string): string | null {
  const match = url.match(
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([a-zA-Z0-9_-]{11})/,
  );
  return match ? `https://img.youtube.com/vi/${match[1]}/mqdefault.jpg` : null;
}
