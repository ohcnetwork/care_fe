import { Button } from "@/components/ui/button";

interface MobileSegmentedButtonsProps<T extends string> {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}

/** A touch-sized single choice between a few short options, as pressed buttons. */
export function MobileSegmentedButtons<T extends string>({
  label,
  options,
  value,
  onChange,
  disabled,
}: MobileSegmentedButtonsProps<T>) {
  return (
    <div
      role="group"
      aria-label={label}
      className="grid auto-cols-fr grid-flow-col gap-2"
    >
      {options.map((option) => {
        const pressed = option.value === value;
        return (
          <Button
            key={option.value}
            type="button"
            size="lg"
            variant={pressed ? "secondary" : "outline"}
            aria-pressed={pressed}
            disabled={disabled}
            className="min-w-0 px-2"
            onClick={() => onChange(option.value)}
          >
            <span className="truncate">{option.label}</span>
          </Button>
        );
      })}
    </div>
  );
}
