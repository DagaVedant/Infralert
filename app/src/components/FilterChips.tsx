import type { HazardFilters } from '../lib/hazardFilters';

type FilterChipsProps = {
  label: string;
  chips: readonly (readonly [keyof HazardFilters, string, string])[];
  filters: HazardFilters;
  onChange: (filters: HazardFilters) => void;
};

/** One row of toggle chips for the hazard filters on the map and the list. */
export function FilterChips({ label, chips, filters, onChange }: FilterChipsProps) {
  return (
    <div className="chip-row" role="toolbar" aria-label={label}>
      {chips.map(([key, value, text]) => (
        <button
          key={`${key}-${value}`}
          type="button"
          className="chip"
          aria-pressed={filters[key] === value}
          onClick={() => onChange({ ...filters, [key]: value })}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
