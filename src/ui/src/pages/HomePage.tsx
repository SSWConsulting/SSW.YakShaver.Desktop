import {
  type ColumnFiltersState,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  type SortingState,
  useReactTable,
} from "@tanstack/react-table";
import { LayoutGrid, List, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Heading } from "@/components/typography/heading-tag";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { i18n } from "@/i18n";
import { getShaveTitle } from "@/lib/shave-utils";
import { describeError, resultError } from "@/utils/backend-message";
import { LoadingState } from "../components/common/LoadingState";
import { DataTable } from "../components/data-table";
import { HomeMcpStatusBanner } from "../components/home/HomeMcpStatusBanner";
import { NoShaves } from "../components/shaves/NoShaves";
import { ShaveCards } from "../components/shaves/ShaveCards";
import { ShaveFilters } from "../components/shaves/ShaveFilters";
import { createShaveColumns } from "../components/shaves/shave-columns";
import { Button } from "../components/ui/button";
import { ScrollArea, ScrollBar } from "../components/ui/scroll-area";
import { pageCache } from "../lib/page-cache";
import { ipcClient } from "../services/ipc-client";
import type { Shave } from "../types";
import { parseWorkflowProgressNeoPayload } from "../utils";

// A run reports progress many times a second; the list doesn't need to re-fetch more often than this.
const PROGRESS_REFRESH_INTERVAL_MS = 250;

interface LoadShavesOptions {
  showLoadingState?: boolean;
  reportErrors?: boolean;
}

export function HomePage() {
  const {
    t,
    i18n: { language },
  } = useTranslation(["home", "workflow"]);
  const [shaves, setShaves] = useState<Shave[]>(() => pageCache.shaves ?? []);
  const [loading, setLoading] = useState(pageCache.shaves === null);
  const [hasLoadError, setHasLoadError] = useState(false);
  const [shaveDisplayMode, setShaveDisplayMode] = useState<"table" | "card">("table");
  const nextLoadRequestIdRef = useRef(0);
  const latestAppliedLoadRequestIdRef = useRef(0);

  const [sorting, setSorting] = useState<SortingState>([{ id: "updated", desc: true }]);
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [globalFilter, setGlobalFilter] = useState("");

  const loadShaves = useCallback(async (options?: LoadShavesOptions) => {
    const showLoadingState = options?.showLoadingState ?? true;
    const reportErrors = options?.reportErrors ?? showLoadingState;
    const requestId = nextLoadRequestIdRef.current + 1;
    nextLoadRequestIdRef.current = requestId;

    if (showLoadingState) {
      setLoading(true);
      setHasLoadError(false);
    }

    try {
      const result = await ipcClient.shave.getAll();

      if (!result.success) {
        if (reportErrors && requestId >= latestAppliedLoadRequestIdRef.current) {
          setHasLoadError(true);
          toast.error(describeError(resultError(result, i18n.t("home:loadFailed"))));
        }
        return;
      }

      if (requestId < latestAppliedLoadRequestIdRef.current) {
        return;
      }

      latestAppliedLoadRequestIdRef.current = requestId;
      const loadedShaves = result.data ?? [];
      setShaves(loadedShaves);
      pageCache.shaves = loadedShaves;
    } catch (err) {
      if (reportErrors && requestId >= latestAppliedLoadRequestIdRef.current) {
        setHasLoadError(true);
        toast.error(i18n.t("home:loadFailed"));
      }
      console.error(err);
    } finally {
      if (showLoadingState) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadShaves({ showLoadingState: pageCache.shaves === null, reportErrors: true });
  }, [loadShaves]);

  // #591: MyShaves previously only fetched the shave list once on mount, so a shave
  // that finished processing while this page was open (or already loaded) never
  // showed its updated status/results until a manual refresh. useShaveManager
  // (mounted once in App.tsx) persists the processing/completed/failed status to the
  // DB as workflow.onProgressNeo events arrive, but nothing told this page's list to
  // re-fetch. Subscribe here too and silently re-fetch (no loading skeleton) on every
  // progress event so the list picks up the persisted change as soon as it lands.
  // The first event of a burst re-fetches at once. The rest share one follow-up, which waits for both
  // the interval and the running request so that slow responses never pile up.
  useEffect(() => {
    let cancelled = false;
    let refreshing = false;
    let refreshPending = false;

    const refresh = async () => {
      if (refreshing) {
        refreshPending = true;
        return;
      }
      refreshing = true;
      do {
        refreshPending = false;
        await Promise.all([
          loadShaves({ showLoadingState: false }),
          new Promise((resolve) => setTimeout(resolve, PROGRESS_REFRESH_INTERVAL_MS)),
        ]);
      } while (refreshPending && !cancelled);
      refreshing = false;
    };

    const unsubscribe = ipcClient.workflow.onProgressNeo((data: unknown) => {
      const { shaveId } = parseWorkflowProgressNeoPayload(data);
      if (!shaveId) {
        return;
      }
      void refresh();
    });

    return () => {
      unsubscribe();
      cancelled = true;
    };
  }, [loadShaves]);

  const projectNames = useMemo(() => {
    const names = new Set(shaves.map((s) => s.projectName).filter((n): n is string => n !== null));
    return Array.from(names).sort();
  }, [shaves]);

  const statusFilter = columnFilters.find((f) => f.id === "shaveStatus")?.value as
    | string
    | undefined;
  const projectFilter = columnFilters.find((f) => f.id === "projectName")?.value as
    | string
    | undefined;

  const hasActiveFilters = globalFilter || statusFilter || projectFilter;

  const clearFilters = () => {
    setGlobalFilter("");
    setColumnFilters([]);
    setSorting([{ id: "lastUpdated", desc: true }]);
  };

  const shaveColumns = useMemo(() => createShaveColumns(t), [t]);

  // The table filters again only for new data, but the search matches translated titles.
  // biome-ignore lint/correctness/useExhaustiveDependencies: filter again when the language changes
  const tableData = useMemo(() => [...shaves], [shaves, language]);

  const table = useReactTable({
    data: tableData,
    columns: shaveColumns,
    state: { sorting, columnFilters, globalFilter },
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    onGlobalFilterChange: setGlobalFilter,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    globalFilterFn: (row, _columnId, filterValue) => {
      const search = (filterValue as string).toLowerCase();
      return (
        getShaveTitle(row.original).toLowerCase().includes(search) ||
        (row.original.projectName || "").toLowerCase().includes(search)
      );
    },
  });

  if (loading) {
    return (
      <div className="z-10 relative flex flex-col items-center p-8">
        <LoadingState />
      </div>
    );
  }

  const filteredRows = table.getRowModel().rows;

  return (
    <div className="z-10 flex flex-col p-8 h-full gap-6 w-full min-w-0">
      <div className="flex items-start md:items-center flex-col md:flex-row justify-between gap-4">
        <Heading>{t("title")}</Heading>

        {shaves.length > 0 && (
          <ToggleGroup
            className="p-1 border border-white/20 rounded-md"
            type="single"
            value={shaveDisplayMode}
            onValueChange={(v: string) => v && setShaveDisplayMode(v as "table" | "card")}
          >
            <ToggleGroupItem value="table" aria-label={t("tableView")}>
              <List className="h-4 w-4" />
              {shaveDisplayMode === "table" ? t("tableView") : ""}
            </ToggleGroupItem>
            <ToggleGroupItem value="card" aria-label={t("cardView")}>
              <LayoutGrid className="h-4 w-4" />
              {shaveDisplayMode === "card" ? t("cardView") : ""}
            </ToggleGroupItem>
          </ToggleGroup>
        )}
      </div>

      <HomeMcpStatusBanner />

      {shaves.length > 0 && (
        <ShaveFilters
          globalFilter={globalFilter}
          setGlobalFilter={setGlobalFilter}
          statusFilter={statusFilter}
          projectFilter={projectFilter}
          setColumnFilters={setColumnFilters}
          projectNames={projectNames}
          hasActiveFilters={Boolean(hasActiveFilters)}
          clearFilters={clearFilters}
        />
      )}

      <ScrollArea className="flex-1">
        {hasLoadError ? (
          <div className="flex flex-col items-center justify-center gap-4 py-12">
            <p className="text-muted-foreground">{t("loadError")}</p>
            <Button variant="outline" onClick={() => void loadShaves()} className="gap-2">
              <RefreshCw className="h-4 w-4" />
              {t("retry")}
            </Button>
          </div>
        ) : shaves.length === 0 ? (
          <NoShaves />
        ) : shaveDisplayMode === "card" ? (
          filteredRows.length === 0 ? (
            <p className="text-center text-muted-foreground py-8">{t("noMatches")}</p>
          ) : (
            <ShaveCards shaves={filteredRows.map((r) => r.original)} />
          )
        ) : (
          <DataTable
            table={table}
            columns={shaveColumns}
            emptyMessage={t("noMatches")}
            className="min-w-[800px]"
          />
        )}
        <ScrollBar orientation="horizontal" />
      </ScrollArea>
    </div>
  );
}
