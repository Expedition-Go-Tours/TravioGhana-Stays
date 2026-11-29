import { useId } from "react";
import { Reorder, useDragControls } from "framer-motion";
import {
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Switch,
} from "@/components/ui";
import { ArrowsOutCardinal, Download, Eye, SlidersHorizontal } from "@/features/stays/icons";
import type { DashboardDensity } from "./dashboardModel";

function ColumnRow<K extends string>({
  column,
  checked,
  onToggle,
  onMove,
}: {
  column: { key: K; label: string };
  checked: boolean;
  onToggle: () => void;
  onMove: (direction: -1 | 1) => void;
}) {
  const controls = useDragControls();

  return (
    <Reorder.Item
      value={column.key}
      dragListener={false}
      dragControls={controls}
      className="flex min-h-12 items-center gap-3 rounded-md px-2 py-2 transition-colors hover:bg-surface-soft"
    >
      <Switch
        aria-label={`Show ${column.label}`}
        checked={checked}
        onCheckedChange={onToggle}
      />
      <span className="min-w-0 flex-1 text-sm leading-snug text-ink">{column.label}</span>
      <button
        type="button"
        aria-label={`Reorder ${column.label}`}
        onPointerDown={(event) => controls.start(event)}
        onKeyDown={(event) => {
          if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            event.preventDefault();
            onMove(event.key === "ArrowUp" ? -1 : 1);
          }
        }}
        className="grid h-8 w-8 shrink-0 cursor-grab place-items-center rounded-md text-muted transition-colors hover:bg-surface-strong hover:text-ink active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ArrowsOutCardinal size={18} aria-hidden="true" />
      </button>
    </Reorder.Item>
  );
}

/**
 * Download / Customise data / Customise view, shared by all three dashboard
 * tables. The column list is the table's own config, so a tab can never show
 * a column toggle that does not exist.
 */
export default function DashboardViewControls<K extends string>({
  columns,
  hiddenColumns,
  onToggleColumn,
  columnOrder,
  onColumnOrderChange,
  density,
  onDensityChange,
  showPropertyLocation,
  onShowPropertyLocationChange,
  onDownload,
  canDownload,
}: {
  columns: { key: K; label: string; mandatory?: boolean }[];
  hiddenColumns: K[];
  onToggleColumn: (key: K) => void;
  columnOrder: K[];
  onColumnOrderChange: (order: K[]) => void;
  density: DashboardDensity;
  onDensityChange: (density: DashboardDensity) => void;
  showPropertyLocation: boolean;
  onShowPropertyLocationChange: (value: boolean) => void;
  onDownload: () => void;
  canDownload: boolean;
}) {
  const densityGroup = useId();
  const mandatoryColumns = columns.filter((column) => column.mandatory);
  const mandatoryKeys = mandatoryColumns.map((column) => column.key);
  const mandatorySet = new Set<K>(mandatoryKeys);
  const byKey = new Map(columns.map((column) => [column.key, column]));
  const sourceOrder = columnOrder.length ? columnOrder : columns.map((column) => column.key);
  const orderedOptional = sourceOrder.filter(
    (key) => byKey.has(key) && !mandatorySet.has(key),
  );

  const commit = (nextOptional: K[]) => {
    onColumnOrderChange([...mandatoryKeys, ...nextOptional]);
  };

  const moveColumn = (key: K, direction: -1 | 1) => {
    const from = orderedOptional.indexOf(key);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= orderedOptional.length) return;
    const next = [...orderedOptional];
    [next[from], next[to]] = [next[to], next[from]];
    commit(next);
  };

  return (
    <>
      <Button variant="ghost" size="sm" onClick={onDownload} disabled={!canDownload}>
        <Download size={15} aria-hidden="true" />
        Download
      </Button>

      <Popover>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="sm">
            <SlidersHorizontal size={15} aria-hidden="true" />
            Customise data
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-[22rem] p-2">
          <Reorder.Group
            axis="y"
            values={orderedOptional}
            onReorder={(keys) => commit(keys as K[])}
            className="m-0 list-none p-0"
          >
            {orderedOptional.map((key) => {
              const column = byKey.get(key);
              if (!column) return null;
              return (
                <ColumnRow
                  key={key}
                  column={column}
                  checked={!hiddenColumns.includes(key)}
                  onToggle={() => onToggleColumn(key)}
                  onMove={(direction) => moveColumn(key, direction)}
                />
              );
            })}
          </Reorder.Group>

          <div className="mt-2 border-t border-hairline px-2 pt-2">
            <p className="pb-1 text-overline font-bold uppercase text-muted">Row density</p>
            <div className="grid gap-0.5">
              {(["comfortable", "compact"] as const).map((option) => (
                <label
                  key={option}
                  className="flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md py-1.5 text-sm text-body"
                >
                  <input
                    type="radio"
                    name={densityGroup}
                    value={option}
                    checked={density === option}
                    onChange={() => onDensityChange(option)}
                    className="size-4 shrink-0 accent-brand"
                  />
                  <span className="capitalize">{option}</span>
                </label>
              ))}
            </div>
          </div>
        </PopoverContent>
      </Popover>

      <Popover>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="sm">
            <Eye size={15} aria-hidden="true" />
            Customise view
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-64 p-3">
          <div className="flex items-center gap-3">
            <Switch
              aria-label="Show property location"
              checked={showPropertyLocation}
              onCheckedChange={onShowPropertyLocationChange}
            />
            <span className="text-sm font-medium text-ink">Show property location</span>
          </div>
        </PopoverContent>
      </Popover>
    </>
  );
}
