// Таблица на TanStack Table (колонки, сортировка) + TanStack Virtual (рисуются только
// видимые строки) — остаётся быстрой и на 100k+ операций.
import {
  type ColumnDef,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  type SortingState,
  useReactTable,
} from '@tanstack/react-table'
import { useVirtualizer } from '@tanstack/react-virtual'
import { type ReactNode, useMemo, useRef, useState } from 'react'
import { useNarrow } from './hooks'

declare module '@tanstack/react-table' {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData, TValue> {
    width?: string
    align?: 'right' | 'center'
    hideNarrow?: boolean
  }
}

interface Props<T> {
  data: T[]
  columns: ColumnDef<T, any>[]
  height?: number | string
  rowHeight?: number
  onRowClick?: (row: T) => void
  rowClass?: (row: T) => string
  footer?: ReactNode
  empty?: ReactNode
  initialSort?: SortingState
}

export function VirtualTable<T>({ data, columns, height = 520, rowHeight = 38, onRowClick, rowClass, footer, empty, initialSort = [] }: Props<T>) {
  const [sorting, setSorting] = useState<SortingState>(initialSort)
  const narrow = useNarrow()
  const columnVisibility = useMemo(() => {
    const vis: Record<string, boolean> = {}
    if (narrow) for (const c of columns) if (c.meta?.hideNarrow && c.id) vis[c.id] = false
    return vis
  }, [narrow, columns])
  const table = useReactTable({
    data,
    columns,
    state: { sorting, columnVisibility },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  })
  const rows = table.getRowModel().rows
  const ref = useRef<HTMLDivElement>(null)
  const v = useVirtualizer({ count: rows.length, getScrollElement: () => ref.current, estimateSize: () => rowHeight, overscan: 12 })
  const visibleCols = table.getVisibleLeafColumns()
  const tpl = visibleCols.map((c) => c.columnDef.meta?.width ?? '1fr').join(' ')

  return (
    <div className="vt">
      <div className="vt-scroll" ref={ref} style={{ height }}>
        <div className="vt-inner">
          <div className="vt-head" style={{ gridTemplateColumns: tpl }}>
            {table.getHeaderGroups()[0].headers.map((h) => (
              <div
                key={h.id}
                className={`vt-th${h.column.getCanSort() ? ' sortable' : ''}${h.column.columnDef.meta?.align === 'right' ? ' r' : ''}`}
                onClick={h.column.getToggleSortingHandler()}
                title={h.column.getCanSort() ? 'Сортировать' : undefined}
              >
                {flexRender(h.column.columnDef.header, h.getContext())}
                {{ asc: ' ▲', desc: ' ▼' }[h.column.getIsSorted() as string] ?? ''}
              </div>
            ))}
          </div>
          {rows.length === 0 && <div className="vt-empty">{empty ?? 'Нет записей'}</div>}
          <div style={{ height: v.getTotalSize(), position: 'relative' }}>
            {v.getVirtualItems().map((vi) => {
              const row = rows[vi.index]
              return (
                <div
                  key={row.id}
                  className={`vt-row${onRowClick ? ' clickable' : ''} ${rowClass?.(row.original) ?? ''}`}
                  style={{ gridTemplateColumns: tpl, transform: `translateY(${vi.start}px)`, height: rowHeight }}
                  onClick={() => onRowClick?.(row.original)}
                >
                  {row.getVisibleCells().map((c) => (
                    <div key={c.id} className={`vt-td${c.column.columnDef.meta?.align === 'right' ? ' r' : ''}`}>
                      {flexRender(c.column.columnDef.cell, c.getContext())}
                    </div>
                  ))}
                </div>
              )
            })}
          </div>
        </div>
      </div>
      {footer && <div className="vt-foot">{footer}</div>}
    </div>
  )
}
