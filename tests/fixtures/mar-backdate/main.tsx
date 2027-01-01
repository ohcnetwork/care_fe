import i18next from "i18next";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";

import { MedicineAdminForm } from "@/components/Medicine/MedicationAdministration/MedicineAdminForm";
import { createMedicationAdministrationRequest } from "@/components/Medicine/MedicationAdministration/utils";

import { MedicationAdministrationRequest } from "@/types/emr/medicationAdministration/medicationAdministration";
import { MedicationRequestRead } from "@/types/emr/medicationRequest/medicationRequest";
import { ProductKnowledgeType } from "@/types/inventory/productKnowledge/productKnowledge";

import "@/style/index.css";
import en from "../../../public/locale/en.json";

await i18next.init({
  lng: "en-IN",
  fallbackLng: "en",
  resources: { en: { translation: en } },
});

const mg = {
  code: "mg",
  display: "milligram",
  system: "http://unitsofmeasure.org",
};
const oral = {
  code: "26643006",
  display: "Oral",
  system: "http://snomed.info/sct",
};
const iv = {
  code: "47625008",
  display: "Intravenous",
  system: "http://snomed.info/sct",
};

const step = (
  sequence: number,
  dose: string,
  route: typeof oral,
  bounds: { value: string; unit: "h" | "d" },
) => ({
  sequence,
  as_needed_boolean: false,
  route,
  dose_and_rate: {
    type: "ordered" as const,
    dose_quantity: { value: dose, unit: mg },
  },
  timing: {
    repeat: {
      frequency: 1,
      period: "1",
      period_unit: "h" as const,
      bounds_duration: bounds,
    },
  },
});

// Written at 8 am today: 40 mg IV for 6 hours (to 2 pm), then 20 mg by mouth.
const authored = new Date();
authored.setHours(8, 0, 0, 0);

const medication = {
  id: "m1",
  status: "active",
  intent: "order",
  category: "inpatient",
  priority: "routine",
  do_not_perform: false,
  medication: { code: "pred", display: "Prednisolone", system: "s" },
  encounter: "e1",
  authored_on: authored.toISOString(),
  created_date: authored.toISOString(),
  modified_date: authored.toISOString(),
  dosage_instruction: [
    step(1, "40", iv, { value: "6", unit: "h" }),
    step(2, "20", oral, { value: "5", unit: "d" }),
  ],
} as unknown as MedicationRequestRead;

/** A new administration of the taper; the request as it would be sent. */
function Fixture() {
  const [request, setRequest] = useState<MedicationAdministrationRequest>(() =>
    createMedicationAdministrationRequest(medication, "e1"),
  );
  return (
    <main className="w-160 p-4">
      <MedicineAdminForm
        medication={medication}
        administrationRequest={request}
        onChange={setRequest}
        formId="admin"
        productType={ProductKnowledgeType.medication}
      />
      <output aria-label="Request">
        {JSON.stringify({
          dose: request.dosage?.dose?.value,
          route: request.dosage?.route?.display,
        })}
      </output>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <I18nextProvider i18n={i18next}>
    <Fixture />
  </I18nextProvider>,
);
