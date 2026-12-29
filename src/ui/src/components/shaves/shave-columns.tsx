import type { ColumnDef } from "@tanstack/react-table";
import type { TFunction } from "i18next";
import { Link } from "react-router-dom";
import { getShaveTitle, getStatusVariant } from "@/lib/shave-utils";
import { timeAgo } from "@/lib/utils";
import type { Shave } from "../../types";
import { Badge } from "../ui/badge";
import { SortableHeader } from "../ui/sortable-header";
import { ShaveAction } from "./ShaveAction";
import { VideoThumbnail } from "./VideoThumbnail";

export function createShaveColumns(t: TFunction<["home", "workflow"]>): ColumnDef<Shave>[] {
  return [
    {
      id: "video",
      header: t("columns.video"),
      size: 120,
      enableSorting: false,
      enableColumnFilter: false,
      cell: ({ row }) => <VideoThumbnail shave={row.original} />,
    },
    {
      accessorKey: "title",
      size: 400,
      header: ({ column }) => <SortableHeader column={column} label={t("columns.title")} />,
      cell: ({ row }) => (
        // `contain` lets this column shrink, so Status and actions stay in view.
        // #821: open this shave's Workflow Progress page (status / result / error) by id.
        <Link
          to={`/workflow/${row.original.id}`}
          className={`[contain:inline-size] truncate block hover:underline ${row.original.title ? "font-medium" : "font-medium text-muted-foreground italic"}`}
          title={
            row.original.title
              ? t("shave.openProgress", { title: getShaveTitle(row.original) })
              : t("shave.openProgressUnnamed")
          }
        >
          {getShaveTitle(row.original)}
        </Link>
      ),
    },
    {
      id: "updated",
      accessorFn: (row) => new Date(row.updatedAt || row.createdAt).getTime(),
      header: ({ column }) => <SortableHeader column={column} label={t("columns.updated")} />,
      cell: ({ row }) => (
        <span className="text-muted-foreground whitespace-nowrap">
          {timeAgo(new Date(row.original.updatedAt || row.original.createdAt))}
        </span>
      ),
    },
    {
      accessorKey: "projectName",
      header: ({ column }) => <SortableHeader column={column} label={t("columns.location")} />,
      cell: ({ row }) => (
        <span
          className="text-muted-foreground max-w-[150px] truncate block"
          title={row.original.projectName || ""}
        >
          {row.original.projectName || "—"}
        </span>
      ),
    },
    {
      accessorKey: "shaveStatus",
      header: t("columns.status"),
      cell: ({ row }) => (
        <Badge variant={getStatusVariant(row.original.shaveStatus)}>
          {t(`workflow:shaveStatus.${row.original.shaveStatus}`)}
        </Badge>
      ),
      filterFn: (row, _columnId, filterValue) => {
        if (!filterValue || filterValue === "all") return true;
        return row.original.shaveStatus === filterValue;
      },
    },
    {
      id: "actions",
      size: 80,
      enableSorting: false,
      enableColumnFilter: false,
      cell: ({ row }) => <ShaveAction shave={row.original} />,
    },
  ];
}
