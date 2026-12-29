import { Copy, ExternalLink } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { i18n } from "@/i18n";
import { translateError } from "@/utils/backend-message";
import { useClipboard } from "../../hooks/useClipboard";
import { UploadStatus, type VideoUploadResult } from "../../types";
import { LoadingState } from "../common/LoadingState";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";

const openUrl = (url: string | null) => {
  if (url) {
    window.open(url, "_blank");
  } else {
    toast.error(i18n.t("home:upload.invalidUrl"));
  }
};

const UploadingBadge = () => {
  const { t } = useTranslation("home");
  return (
    <span className="text-sm font-medium px-3 py-1.5 rounded-full bg-white/10 text-white/80 border border-white/20 flex items-center gap-2">
      <LoadingState inline className="w-3 h-3" />
      {t("upload.uploading")}
    </span>
  );
};

type StatusVariant = "success" | "failed" | "external";

const STATUS_CONFIG = {
  success: { variant: "success" },
  failed: { variant: "destructive" },
  external: { variant: "outline" },
} as const;
type StatusType = keyof typeof STATUS_CONFIG;

const StatusBadge = ({ status }: { status: StatusType }) => {
  const { t } = useTranslation("home");
  return <Badge variant={STATUS_CONFIG[status].variant}>{t(`upload.${status}`)}</Badge>;
};

const VideoCard = ({
  title,
  subtitle,
  url,
  uploading = false,
  error,
  status = "success",
}: {
  title?: string;
  subtitle?: string;
  url: string | null;
  uploading?: boolean;
  error?: string;
  status?: StatusVariant;
}) => {
  const { t } = useTranslation("home");
  const { copyToClipboard } = useClipboard();

  return (
    <Card className="w-full bg-black/20 backdrop-blur-sm border-white/10">
      <CardHeader>
        <div className="flex items-start justify-between gap-4">
          <div className="flex-1 min-w-0">
            <CardTitle className="text-base">{title ?? t("upload.youtubeUpload")}</CardTitle>
            {subtitle && <CardDescription className="text-sm">{subtitle}</CardDescription>}
          </div>
          <div className="flex-shrink-0">
            {uploading ? <UploadingBadge /> : <StatusBadge status={status} />}
          </div>
        </div>
        {error && (
          <p className="text-red-400 text-xs mt-2 border-l-2 border-red-500/50 pl-2">{error}</p>
        )}
      </CardHeader>
      {!uploading && (
        <CardContent>
          <div className="p-3 bg-white/5 rounded-md flex items-center justify-between border border-white/10">
            {url ? (
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                title={t("upload.openInBrowser")}
                className="text-sm truncate flex-1 min-w-0 text-blue-300 hover:text-blue-200 hover:underline"
              >
                {url}
              </a>
            ) : (
              <p className="text-sm truncate flex-1 min-w-0">{url}</p>
            )}
            <div className="flex items-center gap-1 ml-2">
              <Button
                type="button"
                variant="ghost"
                className="cursor-pointer"
                onClick={() => copyToClipboard(url)}
                title={t("upload.copyUrl")}
              >
                <Copy className="w-4 h-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="cursor-pointer"
                onClick={() => openUrl(url)}
                title={t("upload.openInYouTube")}
              >
                <ExternalLink className="w-4 h-4" />
              </Button>
            </div>
          </div>
        </CardContent>
      )}
    </Card>
  );
};

const summarizeDescription = (description: string) => {
  if (!description) return "";
  const firstLine = description.split("\n").find((line) => line.trim().length > 0) ?? "";
  return firstLine.length > 140 ? `${firstLine.slice(0, 137)}...` : firstLine;
};

export const UploadResult = ({
  result,
  status,
}: {
  result: VideoUploadResult | null;
  status: UploadStatus;
}) => {
  const { t } = useTranslation("home");
  if (!result) return null;

  // Show error state
  if (!result.success) {
    return (
      <VideoCard
        title={t("upload.uploadFailed")}
        url={null}
        status="failed"
        error={translateError(result)}
      />
    );
  }

  if (!result.data) return null;

  // Show state immediately if the video is from an external source
  const isExternal = result.origin === "external";
  if (isExternal) {
    return (
      <VideoCard
        title={t("upload.watchVideo")}
        subtitle={result.data.title}
        url={result.data.url}
        status="external"
      />
    );
  }

  // Show uploading state
  if (status === UploadStatus.UPLOADING) {
    return (
      <VideoCard
        title={t("upload.uploadingToYouTube")}
        subtitle={t("upload.preparing")}
        url={null}
        uploading={true}
      />
    );
  }

  const descriptionSummary = summarizeDescription(result.data.description);

  return (
    <VideoCard
      title={result.data.title || t("upload.youtubeUpload")}
      subtitle={descriptionSummary}
      url={result.data.url}
      status="success"
    />
  );
};

export { VideoCard as VideoInfo };
