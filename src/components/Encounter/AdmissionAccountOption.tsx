import { useTranslation } from "react-i18next";

import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field";
import { RadioGroupItem } from "@/components/ui/radio-group";

interface Props {
  value: string;
  title: string;
  /** Shown next to the title, such as the billing status. */
  badge?: React.ReactNode;
  description?: React.ReactNode;
  disabled: boolean;
  /** More about the choice, below the description. */
  children?: React.ReactNode;
}

/** One choice of what the admission does with the patient's account. */
export function AdmissionAccountOption({
  value,
  title,
  badge,
  description,
  disabled,
  children,
}: Props) {
  const { t } = useTranslation();
  const id = `admission-account-${value}`;
  return (
    // A global rule (src/style/index.css) centers radio cards that have no
    // description, as one-line buttons. An account card has its amounts
    // instead, so it keeps the top-aligned card layout.
    <FieldLabel htmlFor={id} className="justify-start!">
      <Field
        orientation="horizontal"
        className="items-start! p-3!"
        data-disabled={disabled || undefined}
      >
        <RadioGroupItem id={id} value={value} disabled={disabled} />
        <FieldContent className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <FieldTitle>{title}</FieldTitle>
            {badge}
          </div>
          {(disabled || description) && (
            <FieldDescription>
              {disabled
                ? t("admission_account_permission_required")
                : description}
            </FieldDescription>
          )}
          {children}
        </FieldContent>
      </Field>
    </FieldLabel>
  );
}
