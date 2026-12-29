import { type ColumnDef, flexRender, type Table as TanstackTable } from "@tanstack/react-table";
import { useIncrementalList } from "@/hooks/useIncrementalList";
import { ListSentinel } from "./common/ListSentinel";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

interface DataTableProps<TData> {
  table: TanstackTable<TData>;
  columns: ColumnDef<TData, unknown>[];
  emptyMessage?: string;
  className?: string;
}

export function DataTable<TData>({
  table,
  columns,
  emptyMessage = "No results.",
  className,
}: DataTableProps<TData>) {
  const { rows } = table.getRowModel();
  const { visibleItems, hasMore, sentinelRef } = useIncrementalList(rows);

  return (
    <div className="relative">
      <Table className={className}>
        <TableHeader>
          {table.getHeaderGroups().map((headerGroup) => (
            <TableRow key={headerGroup.id} className="hover:bg-transparent">
              {headerGroup.headers.map((header) => (
                <TableHead
                  key={header.id}
                  style={{ width: header.getSize() !== 150 ? header.getSize() : undefined }}
                >
                  {header.isPlaceholder
                    ? null
                    : flexRender(header.column.columnDef.header, header.getContext())}
                </TableHead>
              ))}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow className="hover:bg-transparent">
              <TableCell
                colSpan={columns.length}
                className="text-center text-muted-foreground py-8"
              >
                {emptyMessage}
              </TableCell>
            </TableRow>
          ) : (
            visibleItems.map((row) => (
              <TableRow key={row.id}>
                {row.getVisibleCells().map((cell) => (
                  <TableCell key={cell.id}>
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                ))}
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
      {hasMore && <ListSentinel sentinelRef={sentinelRef} />}
    </div>
  );
}
