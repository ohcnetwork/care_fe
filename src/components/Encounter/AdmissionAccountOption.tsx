import {
  Field,
  FieldContent,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field";
import { RadioGroupItem } from "@/components/ui/radio-group";

interface Props {
  value: string;
  title: string;
  disabled: boolean;
  /** The id of the text that says why a disabled choice is disabled. */
  disabledReasonId?: string;
}

/**
 * One compact choice of what the admission does with the patient's account.
 * Styled like the shared RadioInput, which can't disable a single choice.
 */
export function AdmissionAccountOption({
  value,
  title,
  disabled,
  disabledReasonId,
}: Props) {
  const id = `admission-account-${value}`;
  return (
    <FieldLabel htmlFor={id} className="sm:has-[>[data-slot=field]]:w-auto">
      <Field orientation="horizontal" data-disabled={disabled || undefined}>
        <RadioGroupItem
          id={id}
          value={value}
          disabled={disabled}
          aria-describedby={disabled ? disabledReasonId : undefined}
        />
        <FieldContent>
          <FieldTitle>{title}</FieldTitle>
        </FieldContent>
      </Field>
    </FieldLabel>
  );
}
