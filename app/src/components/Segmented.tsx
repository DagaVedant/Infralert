type Option = { value: string; label: string };

type SegmentedProps = {
  options: Option[];
  value: string;
  onChange: (value: string) => void;
  label: string;
};

export function Segmented({ options, value, onChange, label }: SegmentedProps) {
  return (
    <div className="segmented" role="tablist" aria-label={label}>
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          className="segmented__btn"
          role="tab"
          aria-selected={value === opt.value}
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}
