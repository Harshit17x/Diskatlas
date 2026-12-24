import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  flexRender,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table';
import { useState } from 'react';
import { PathActions } from './PathActions';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';

const ROWS_PER_STEP = 100;

interface DataTableProps<TData, TValue> {
  columns: ColumnDef<TData, TValue>[];
  data: TData[];
  emptyMessage?: string;
  onRowClick?: (row: TData) => void;
  /** Adds buttons to show the row's file in Finder and copy its path. */
  getPath?: (row: TData) => string;
}

export function DataTable<TData, TValue>({
  columns,
  data,
  emptyMessage = 'No items found',
  onRowClick,
  getPath,
}: DataTableProps<TData, TValue>) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [visibleCount, setVisibleCount] = useState(ROWS_PER_STEP);

  const table = useReactTable({
    data,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  const rows = table.getRowModel().rows;

  return (
    <div className="w-full overflow-hidden rounded-xl border border-border bg-panel shadow-card">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id} className="border-b border-border">
                {headerGroup.headers.map((header) => {
                  const canSort = header.column.getCanSort();
                  const sorted = header.column.getIsSorted();

                  return (
                    <th
                      key={header.id}
                      className={`whitespace-nowrap px-4 py-3 text-2xs font-medium text-muted ${
                        canSort ? 'cursor-pointer select-none hover:text-primary' : ''
                      }`}
                      onClick={header.column.getToggleSortingHandler()}
                    >
                      <div className="flex items-center gap-1.5">
                        {header.isPlaceholder
                          ? null
                          : flexRender(header.column.columnDef.header, header.getContext())}
                        {canSort && (
                          <span className="text-muted">
                            {sorted === 'asc' ? (
                              <ArrowUp className="w-3 h-3 text-accent" />
                            ) : sorted === 'desc' ? (
                              <ArrowDown className="w-3 h-3 text-accent" />
                            ) : (
                              <ArrowUpDown className="w-3 h-3 opacity-40 hover:opacity-100" />
                            )}
                          </span>
                        )}
                      </div>
                    </th>
                  );
                })}
                {getPath && <th className="w-px" aria-label="File actions" />}
              </tr>
            ))}
          </thead>
          <tbody>
            {rows.length > 0 ? (
              rows.slice(0, visibleCount).map((row) => (
                <tr
                  key={row.id}
                  onClick={() => onRowClick && onRowClick(row.original)}
                  className={`border-b border-border last:border-0 transition-colors ${
                    onRowClick ? 'cursor-pointer hover:bg-elevated' : 'hover:bg-elevated/60'
                  }`}
                >
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id} className="px-4 py-2.5 text-xs tabular-nums text-primary first:max-w-[260px]">
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                  {getPath && (
                    <td className="w-px whitespace-nowrap pr-3">
                      <PathActions path={getPath(row.original)} />
                    </td>
                  )}
                </tr>
              ))
            ) : (
              <tr>
                <td
                  colSpan={columns.length + (getPath ? 1 : 0)}
                  className="px-4 py-10 text-center text-muted font-sans text-xs"
                >
                  {emptyMessage}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {rows.length > visibleCount && (
        <button
          onClick={() => setVisibleCount((count) => count + ROWS_PER_STEP)}
          className="w-full px-4 py-2.5 text-xs font-medium text-accent border-t border-border hover:bg-elevated transition-colors"
        >
          Show more ({visibleCount} of {rows.length})
        </button>
      )}
    </div>
  );
}

