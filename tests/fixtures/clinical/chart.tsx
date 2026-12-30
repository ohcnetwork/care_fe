import { useState } from "react";

import { PrintMedicationAdministration } from "@/components/Medicine/MedicationAdministration/PrintMedicationAdministration";

import { ShortcutProvider } from "@/context/ShortcutContext";
import { ProductKnowledgeType } from "@/types/inventory/productKnowledge/productKnowledge";

export default function Chart() {
  const [visit, setVisit] = useState(0);
  return (
    <ShortcutProvider>
      <button onClick={() => setVisit((value) => value + 1)}>
        Reopen chart
      </button>
      <PrintMedicationAdministration
        key={visit}
        facilityId="test"
        patientId="patient"
        encounterId="visit"
        productType={ProductKnowledgeType.medication}
      />
    </ShortcutProvider>
  );
}
