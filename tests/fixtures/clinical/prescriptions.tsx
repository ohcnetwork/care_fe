import { PrintPrescriptions } from "@/components/Prescription/PrintPrescriptions";

import { ShortcutProvider } from "@/context/ShortcutContext";

export default function Prescriptions() {
  return (
    <ShortcutProvider>
      <PrintPrescriptions
        facilityId="test"
        patientId="patient"
        prescriptionIds={["first", "second"]}
      />
    </ShortcutProvider>
  );
}
