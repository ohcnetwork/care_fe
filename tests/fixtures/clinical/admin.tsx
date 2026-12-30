import { AdministrationTab } from "@/components/Medicine/MedicationAdministration/AdministrationTab";

export default function MedicationAdministration() {
  return (
    <AdministrationTab
      patientId="patient"
      encounterId="encounter"
      canAccess
      canWrite
    />
  );
}
