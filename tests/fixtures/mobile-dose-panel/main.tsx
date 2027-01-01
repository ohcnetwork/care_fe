import i18next from "i18next";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";

import { Drawer, DrawerContent } from "@/components/ui/drawer";

import { MobileDosePanel } from "@/components/Questionnaire/QuestionTypes/medication-request-mobile/MobileDosePanel";

import {
  DOSAGE_UNITS_CODES,
  MedicationRequestDosageInstruction,
} from "@/types/emr/medicationRequest/medicationRequest";

import "@/style/index.css";
import en from "../../../public/locale/en.json";

await i18next.init({
  lng: "en-IN",
  fallbackLng: "en",
  resources: { en: { translation: en } },
});

const tablets = (value: string) => ({ value, unit: DOSAGE_UNITS_CODES[0] });

/** The dose drawer as the mobile medicine form opens it: a 1 tablet dose,
 *  or, with `range`, a 1–2 tablet range. */
function Fixture() {
  const params = new URLSearchParams(location.search);
  const [instruction, setInstruction] =
    useState<MedicationRequestDosageInstruction>({
      as_needed_boolean: false,
      dose_and_rate: params.has("range")
        ? {
            type: "ordered",
            dose_range: { low: tablets("1"), high: tablets("2") },
          }
        : { type: "ordered", dose_quantity: tablets("1") },
    });
  const [done, setDone] = useState(0);
  return (
    <>
      <output aria-label="Saved dose">
        {JSON.stringify({ dose: instruction.dose_and_rate, done })}
      </output>
      <Drawer open>
        <DrawerContent>
          <MobileDosePanel
            dosageInstruction={instruction}
            description="Paracetamol 500 mg tablet"
            onChange={(updates) =>
              setInstruction((previous) => ({ ...previous, ...updates }))
            }
            onDone={() => setDone((previous) => previous + 1)}
            doneLabel="Next"
          />
        </DrawerContent>
      </Drawer>
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <I18nextProvider i18n={i18next}>
    <Fixture />
  </I18nextProvider>,
);
