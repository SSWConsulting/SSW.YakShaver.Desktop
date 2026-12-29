import { Video } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { useIncrementalList } from "@/hooks/useIncrementalList";
import { getShaveLinkTitle, getShaveTitle, getStatusVariant } from "@/lib/shave-utils";
import { getYouTubeThumbnail, timeAgo } from "@/lib/utils";
import type { Shave } from "../../types";
import { ListSentinel } from "../common/ListSentinel";
import { Badge } from "../ui/badge";
import { ShaveAction } from "./ShaveAction";

function ShaveCardFooter({ shave }: { shave: Shave }) {
  const { t } = useTranslation("workflow");
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        {shave.projectName ? <Badge variant="outline">{shave.projectName}</Badge> : <span />}
        <span className="text-sm text-muted-foreground">
          {timeAgo(new Date(shave.updatedAt || shave.createdAt))}
        </span>
      </div>
      <div className="flex items-center justify-between">
        <Badge variant={getStatusVariant(shave.shaveStatus)}>
          {t(`shaveStatus.${shave.shaveStatus}`)}
        </Badge>
        <ShaveAction shave={shave} />
      </div>
    </div>
  );
}

function ShaveCard({ shave }: { shave: Shave }) {
  const thumbnail = shave.videoEmbedUrl ? getYouTubeThumbnail(shave.videoEmbedUrl) : null;
  const videoUrl = shave.videoEmbedUrl?.replace("embed/", "watch?v=") || null;

  return (
    <div className="border border-white/20 rounded-lg overflow-hidden bg-black/30 backdrop-blur-sm flex flex-col h-full">
      {videoUrl ? (
        <a href={videoUrl} target="_blank" rel="noopener noreferrer" className="block">
          <div className="w-full aspect-video bg-black/40 flex items-center justify-center">
            {thumbnail ? (
              <img
                src={thumbnail}
                alt={shave.title}
                loading="lazy"
                decoding="async"
                className="w-full h-full object-cover"
              />
            ) : (
              <Video className="h-8 w-8 text-muted-foreground" />
            )}
          </div>
        </a>
      ) : (
        <div className="w-full aspect-video bg-black/40 flex items-center justify-center">
          <Video className="h-8 w-8 text-muted-foreground" />
        </div>
      )}

      <div className="flex flex-col gap-2 px-4 pt-4 pb-3">
        {/* #821: open this shave's Workflow Progress page by id. */}
        <Link
          to={`/workflow/${shave.id}`}
          className={`font-medium text-sm line-clamp-2 hover:underline ${!shave.title ? "text-muted-foreground italic" : ""}`}
          title={getShaveLinkTitle(shave)}
        >
          {getShaveTitle(shave)}
        </Link>
      </div>
      <div className="px-4 pb-3 mt-auto">
        <ShaveCardFooter shave={shave} />
      </div>
    </div>
  );
}

export function ShaveCards({ shaves }: { shaves: Shave[] }) {
  const { visibleItems, hasMore, sentinelRef } = useIncrementalList(shaves);

  return (
    <div className="relative grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
      {visibleItems.map((shave) => (
        <ShaveCard key={shave.id} shave={shave} />
      ))}
      {hasMore && <ListSentinel sentinelRef={sentinelRef} />}
    </div>
  );
}
