import { atomWithStorage } from "jotai/utils";
import { Country } from "react-phone-number-input";

import careConfig from "@careConfig";

import type { SearchField } from "@/components/Patient/patient-identifier-filter/identifierFields";

export interface PatientSearchPreference {
  /** The field the patient search applies its text to. */
  field: SearchField;
  /** The country phone numbers without a `+` code are read in. */
  country: Country;
}

export const PATIENT_SEARCH_PREFERENCE_KEY = "care_patient_search_pref";

/**
 * The last field and phone country picked in a patient search, kept in
 * localStorage so the next search, on any page, starts where the user left
 * off. `getOnInit: true` makes the first render see the stored value.
 */
export const patientSearchPreferenceAtom =
  atomWithStorage<PatientSearchPreference>(
    PATIENT_SEARCH_PREFERENCE_KEY,
    { field: "auto", country: careConfig.defaultCountry.code },
    undefined,
    { getOnInit: true },
  );
