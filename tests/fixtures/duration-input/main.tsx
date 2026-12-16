import i18next from "i18next";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";

import { DosageFrequencyInput } from "@/components/Medicine/DosageFrequencyInput";
import { DurationInput } from "@/components/Medicine/DurationInput";

import {
  MedicationRequestDosageInstruction,
  orderRange,
  TimingBounds,
} from "@/types/emr/medicationRequest/medicationRequest";

import "@/style/index.css";
import en from "../../../public/locale/en.json";

await i18next.init({
  lng: "en-IN",
  fallbackLng: "en",
  resources: { en: { translation: en } },
});

/** Two doses of a taper in a new order. Dose 1 runs Day 1–3, or with
 *  `period` on fixed dates (12–16 Dec), or with `duration` for 5 days. With
 *  `saved`, the field is left to its default, as the pharmacy's sheet does:
 *  a range is how long the dose lasts. */
function Fixture() {
  const params = new URLSearchParams(location.search);
  const ranges = params.has("saved") ? undefined : "order";
  const first: TimingBounds = params.has("period")
    ? {
        type: "period",
        value: {
          start: "2026-12-12T00:00:00.000Z",
          end: "2026-12-16T23:59:59.999Z",
        },
      }
    : params.has("duration")
      ? { type: "duration", value: { value: "5", unit: "d" } }
      : orderRange(1, 3);
  const [frequency, setFrequency] =
    useState<MedicationRequestDosageInstruction>({ as_needed_boolean: false });
  const [doses, setDoses] = useState<(TimingBounds | undefined)[]>([
    first,
    undefined,
  ]);
  return (
    <main className="flex w-80 flex-col gap-4 p-2">
      <section aria-label="Frequency">
        <DosageFrequencyInput
          dosageInstruction={frequency}
          onDosageInstructionChange={(updates) =>
            setFrequency((current) => ({ ...current, ...updates }))
          }
        />
      </section>
      {doses.map((bounds, index) => (
        <section key={index} aria-label={`Dose ${index + 1}`}>
          <DurationInput
            value={bounds}
            previous={doses[index - 1]}
            ranges={ranges}
            onChange={(next) =>
              setDoses((current) =>
                current.map((entry, i) => (i === index ? next : entry)),
              )
            }
          />
        </section>
      ))}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <I18nextProvider i18n={i18next}>
    <Fixture />
  </I18nextProvider>,
);
