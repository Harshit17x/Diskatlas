import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  flexRender,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table';
import { useState } from 'react';
import { useIsNarrow } from '../../utils/useIsNarrow';
import { PathActions } from './PathActions';
import { usePreviewStore } from '../../stores/previewStore';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';

const ROWS_PER_STEP = 100;

interface DataTableProps<TData, TValue> {
  columns: ColumnDef<TData, TValue>[];
  data: TData[];
  emptyMessage?: string;
  onRowClick?: (row: TData) => void;
  /** Adds buttons for the row's file. A click on the row previews it, unless `onRowClick` is given. */
  getPath?: (row: TData) => string;
}

export function DataTable<TData, TValue>({
  columns,
  data,
  emptyMessage = 'No items found',
  onRowClick: onRowClickProp,
  getPath,
}: DataTableProps<TData, TValue>) {
  const openPreview = usePreviewStore((state) => state.open);
  const rowAction = onRowClickProp ?? (getPath && ((row: TData) => openPreview(getPath(row))));
  const onRowClick = rowAction && ((e: React.MouseEvent, row: TData) => {
    // Buttons inside a row do their own thing.
    if (!(e.target as Element).closest('button, a, input, select')) rowAction(row);
  });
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
  const isNarrow = useIsNarrow();
  const headers = table.getFlatHeaders();

  const showMore = rows.length > visibleCount && (
    <button
      onClick={() => setVisibleCount((count) => count + ROWS_PER_STEP)}
      className="w-full px-4 py-2.5 text-xs font-medium text-accent border-t border-border hover:bg-elevated transition-colors"
    >
      Show more ({visibleCount} of {rows.length})
    </button>
  );

  // A phone has no room for columns, so each row becomes a card with the first column as its title.
  if (isNarrow) {
    const sortable = headers.filter((h) => h.column.getCanSort() && typeof h.column.columnDef.header === 'string');
    return (
      <div className="w-full overflow-hidden rounded-xl border border-border bg-panel shadow-card">
        {rows.length > 1 && sortable.length > 0 && (
          <label className="flex items-center justify-between gap-3 border-b border-border px-4 py-2 text-2xs text-muted">
            Sort by
            <select
              value={sorting[0]?.id ?? ''}
              onChange={(e) => {
                const column = table.getColumn(e.target.value);
                setSorting(column ? [{ id: column.id, desc: column.getFirstSortDir() === 'desc' }] : []);
              }}
              className="rounded bg-elevated px-2 py-1.5 text-primary"
            >
              <option value="">Default order</option>
              {sortable.map((h) => (
                <option key={h.id} value={h.column.id}>
                  {h.column.columnDef.header as string}
                </option>
              ))}
            </select>
          </label>
        )}
        {rows.length === 0 && <p className="px-4 py-10 text-center text-xs text-muted">{emptyMessage}</p>}
        <ul className="divide-y divide-border">
          {rows.slice(0, visibleCount).map((row) => {
            const [title, ...rest] = row.getVisibleCells();
            return (
              <li
                key={row.id}
                onClick={(e) => onRowClick?.(e, row.original)}
                className={`px-4 py-3 text-xs ${onRowClick ? 'active:bg-elevated' : ''}`}
              >
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1 [&>*]:max-w-full">
                    {flexRender(title.column.columnDef.cell, title.getContext())}
                  </div>
                  {getPath && <PathActions path={getPath(row.original)} className="-my-1.5 -mr-2" />}
                </div>
                <dl className="mt-1.5 space-y-1">
                  {rest.map((cell) => {
                    const { header } = cell.column.columnDef;
                    return (
                      <div key={cell.id} className="flex items-center justify-between gap-4 tabular-nums">
                        {typeof header === 'string' && header && (
                          <dt className="flex-shrink-0 text-3xs text-muted">{header}</dt>
                        )}
                        <dd className="ml-auto min-w-0 max-w-[70%] [&>*]:max-w-full">
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              </li>
            );
          })}
        </ul>
        {showMore}
      </div>
    );
  }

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
                      aria-sort={sorted ? (sorted === 'asc' ? 'ascending' : 'descending') : undefined}
                      className="whitespace-nowrap px-4 py-3 text-2xs font-medium text-muted"
                    >
                      <button
                        type="button"
                        disabled={!canSort}
                        onClick={header.column.getToggleSortingHandler()}
                        className="flex items-center gap-1.5 enabled:hover:text-primary"
                      >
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
                      </button>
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
                  onClick={(e) => onRowClick?.(e, row.original)}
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
      {showMore}
    </div>
  );
}

