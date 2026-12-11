import { cn } from "@/lib/utils";
import { Search } from "lucide-react";
import { ReactNode, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { DrawerBody } from "@/components/ui/drawer";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import { drawerList } from "@/components/ui/popover-list-styles";

import { frequencyValueToUpdates } from "@/components/Medicine/DosageFrequencyInput";
import { getFrequencyOptions } from "@/components/Medicine/frequencyOptions";

import {
  fhirDosageToFrequencyValue,
  MedicationRequestDosageInstruction,
} from "@/types/emr/medicationRequest/medicationRequest";

import { MobileDrawerHeader } from "./MobileDrawerHeader";
import { MobileOptionList } from "./MobileOptionList";

/** "1-0-1 (Twice a day)" → value "1-0-1", meaning "Twice a day". */
function splitLabel(label: string) {
  const match = label.match(/^(.+?)\s*\((.+)\)$/);
  return match ? { title: match[1], meaning: match[2] } : { title: label };
}

/** The picked frequency as its value and meaning, e.g. "1-0-1" and "Twice a day". */
export function describeFrequency(
  dosageInstruction?: MedicationRequestDosageInstruction,
): { title: string; meaning?: string } | undefined {
  if (!dosageInstruction) return undefined;
  const current = fhirDosageToFrequencyValue(dosageInstruction);
  if (!current) return undefined;
  const option = getFrequencyOptions("", current).find(
    (entry) => entry.value === current,
  );
  return splitLabel(option?.label ?? current);
}

interface MobileFrequencyPanelProps {
  dosageInstruction: MedicationRequestDosageInstruction;
  description: string;
  onChange: (updates: Partial<MedicationRequestDosageInstruction>) => void;
  /** Called after a pick, to move on or close. */
  onPicked: (updates: Partial<MedicationRequestDosageInstruction>) => void;
  onBack?: () => void;
  error?: ReactNode;
  /** See DosageFrequencyInput: off for a taper's later doses. */
  defaultDuration?: boolean;
}

/**
 * The frequency suggestions of the desktop field as single-choice rows. Typing
 * filters them and offers custom M-A-N patterns ("1/2-0-1").
 */
export function MobileFrequencyPanel({
  dosageInstruction,
  description,
  onChange,
  onPicked,
  onBack,
  error,
  defaultDuration = true,
}: MobileFrequencyPanelProps) {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");
  const current = fhirDosageToFrequencyValue(dosageInstruction);
  const options = useMemo(
    () => getFrequencyOptions(search, current),
    [search, current],
  );

  return (
    <>
      <MobileDrawerHeader
        title={t("frequency")}
        description={description}
        onBack={onBack}
        backLabel={t("back")}
      />
      <div className="mx-auto w-full max-w-lg px-2 pb-2">
        <InputGroup>
          <InputGroupAddon>
            <Search aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            enterKeyHint="search"
            aria-label={t("frequency_input_placeholder")}
            placeholder={t("frequency_input_placeholder")}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </InputGroup>
      </div>
      <DrawerBody className={cn(drawerList, "flex flex-col gap-2 pt-0")}>
        {error && <div className="px-2">{error}</div>}
        {options.length > 0 ? (
          <MobileOptionList
            label={t("frequency")}
            value={current}
            options={options.map((option) => {
              const { title, meaning } = splitLabel(option.label);
              return {
                value: option.value,
                label: title,
                meaning,
              };
            })}
            onSelect={(value) => {
              const updates = frequencyValueToUpdates(
                value,
                dosageInstruction,
                defaultDuration,
              );
              onChange(updates);
              onPicked(updates);
            }}
          />
        ) : (
          <p
            role="status"
            className="text-muted-foreground py-6 text-center text-sm"
          >
            {t("no_frequency_found")}
          </p>
        )}
      </DrawerBody>
    </>
  );
}
