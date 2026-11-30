const chipCls = (selected: boolean) =>
  [
    "px-3 py-1.5 text-xs rounded-full border transition-colors",
    selected
      ? "bg-emerald-900 border-emerald-900 text-white"
      : "bg-white border-stone-200 text-stone-600 hover:border-emerald-400 hover:text-emerald-800",
  ].join(" ");

export function ChipGroup({
  label,
  options,
  value,
  onSelect,
  labels,
  hideLabel,
  multi,
  exclusiveTag,
}: {
  label: string;
  options: string[];
  value: string;
  onSelect: (option: string) => void;
  /** Optional answer text per option value (the value itself stays the wire value). */
  labels?: Record<string, string>;
  /** Skips the visible caption; the group keeps `aria-label={label}` (S4). */
  hideLabel?: boolean;
  /** Multi-select: `value` is a comma-joined list (", ") that toggles per chip. */
  multi?: boolean;
  /**
   * intake-health-data S3 — a multi-select option that excludes every other
   * selection both ways: choosing it clears the rest, choosing any other
   * clears it. ("Ninguna" vs the health conditions.)
   */
  exclusiveTag?: string;
}) {
  const selected = multi ? new Set(value.split(", ").filter(Boolean)) : null;
  const isSelected = (option: string) => (multi ? selected!.has(option) : value === option);
  const handleSelect = (option: string) => {
    if (!multi) {
      onSelect(option);
      return;
    }
    const next = new Set(selected!);
    if (next.has(option)) {
      next.delete(option);
    } else {
      next.add(option);
      if (exclusiveTag && option === exclusiveTag) {
        // "Ninguna" wipes every other selection.
        for (const other of options) {
          if (other !== exclusiveTag) next.delete(other);
        }
      } else if (exclusiveTag) {
        // Any real condition wipes "Ninguna".
        next.delete(exclusiveTag);
      }
    }
    // Options order, not click order: the stored list stays stable.
    const joined = options.filter((o) => next.has(o)).join(", ");
    onSelect(joined);
  };
  return (
    <div className="mb-3">
      {!hideLabel && <p className="text-xs text-stone-600 mb-1.5">{label}</p>}
      <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
        {options.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={isSelected(option)}
            onClick={() => handleSelect(option)}
            className={chipCls(isSelected(option))}
          >
            {labels?.[option] ?? option}
          </button>
        ))}
      </div>
    </div>
  );
}
