import { Combobox as ComboboxPrimitive } from "@base-ui/react";
import { Select as SelectPrimitive } from "@base-ui/react/select";
import { useQuery } from "@tanstack/react-query";
import { useAtom } from "jotai";
import {
  ArrowLeft,
  ChevronDown,
  QrCode,
  Search,
  User,
  UserPlus,
  X,
} from "lucide-react";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { Trans, useTranslation } from "react-i18next";
import {
  Country,
  getCountries,
  getCountryCallingCode,
  parsePhoneNumber,
} from "react-phone-number-input";
import countryLabels from "react-phone-number-input/locale/en.json";
import { toast } from "sonner";

import { Button, buttonVariants } from "@/components/ui/button";
import {
  Combobox,
  ComboboxCollection,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxItem,
  ComboboxLabel,
  ComboboxList,
} from "@/components/ui/combobox";
import {
  Command,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Drawer,
  DrawerContent,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Kbd } from "@/components/ui/kbd";
import { CountrySelect } from "@/components/ui/phone-input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { useIsMobile } from "@/hooks/use-mobile";
import { useBarcodeScanner } from "@/hooks/useBarcodeScanner";
import { cn } from "@/lib/utils";

import { patientSearchPreferenceAtom } from "@/atoms/patientSearchAtom";
import { AppliedSearchChips } from "@/components/Patient/patient-identifier-filter/AppliedSearchChips";
import {
  checkIdentifier,
  configOfField,
  IdentifierCheck,
  identifierField,
  isNumericText,
  isPartialSearchConfig,
  isPhoneConfig,
  isPhoneTooLong,
  parseFieldPrefix,
  PARTIAL_SEARCH_MIN_LENGTH,
  sanitizePhoneInput,
  scannedPatientId,
  searchesAsYouType,
  SearchField,
} from "@/components/Patient/patient-identifier-filter/identifierFields";
import { PatientBirthYearCheck } from "@/components/Patient/patient-identifier-filter/PatientBirthYearCheck";
import { useScannerBurst } from "@/components/Patient/patient-identifier-filter/useScannerBurst";
import PatientIDScanDialog from "@/components/Scan/PatientIDScanDialog";

import useCurrentFacility from "@/pages/Facility/utils/useCurrentFacility";
import { PartialPatientModel, PatientRead } from "@/types/emr/patient/patient";
import patientApi from "@/types/emr/patient/patientApi";
import { PatientIdentifierConfig } from "@/types/patient/patientIdentifierConfig/patientIdentifierConfig";
import query from "@/Utils/request/query";

const countryOptions = getCountries()
  .map((country) => ({ value: country, label: countryLabels[country] }))
  .sort((a, b) => a.label.localeCompare(b.label));

/** A text filter a page offers beside the patient lookup, such as a visit's name. */
export interface PatientFilterTextField {
  /** Its key in the field selector, and its typed prefix (`name:`). */
  value: string;
  label: string;
  placeholder: string;
  /** The row that applies it, e.g. "Name contains **term**". */
  row: (term: string) => ReactNode;
  /** Shown at the end of its row, e.g. a count of matches. */
  preview?: (term: string) => ReactNode;
  removeLabel: string;
  /** Numbers are more often this field (a visit ID): it leads for them. */
  numeric?: boolean;
}

export interface PatientFilterTextSearch {
  fields: PatientFilterTextField[];
  /** Heads the rows, e.g. "Filter visits". */
  groupLabel: string;
  /** Heads the fields in the selector, e.g. "Filter visits by". */
  selectorLabel: string;
  /** What the URL applies: one text filter at a time. */
  applied?: { field: string; value?: string };
  onApply: (field: string, value: string) => void;
  onRemove: () => void;
  /** Removes the text and the patient in one URL update. */
  onClearAll: () => void;
}

/** A row listed after the patients in an inline search, such as a page action. */
export interface PatientFilterAction {
  key: string;
  label: string;
  shortcut?: string;
  onSelect: () => void;
}

export interface PatientFilterActionGroup {
  key: string;
  label: string;
  items: PatientFilterAction[];
}

type Row =
  | { kind: "text"; key: string; field: PatientFilterTextField; term: string }
  | {
      kind: "identifier";
      key: string;
      config: PatientIdentifierConfig;
      check: IdentifierCheck;
    }
  | {
      kind: "patient";
      key: string;
      patient: PatientRead | PartialPatientModel;
    }
  | { kind: "action"; key: string; action: PatientFilterAction }
  | { kind: "add"; key: string };

interface RowGroup {
  value: string;
  label: string;
  items: Row[];
}

export interface PatientIdentifierLookup {
  config: PatientIdentifierConfig;
  value: string;
  display: string;
  /**
   * Waits for a pause in typing before searching: more was typed into a
   * lookup, or the field searches as you type. A page that owns the lookup
   * (`lookupControl`) debounces its own query regardless.
   */
  debounce?: boolean;
}

interface PatientIdentifierFilterProps {
  /** A page with its own results table owns the active lookup and its request. */
  lookupControl?: {
    value: PatientIdentifierLookup | null;
    onChange: (lookup: PatientIdentifierLookup | null) => void;
    renderRegistrationLink?: (phoneNumber?: string) => ReactNode;
  };
  autoFocus?: boolean;
  /** The applied patient, from the URL: a chip before the input. */
  patientId?: string;
  patientName?: string;
  /**
   * A patient chosen (with their record when looked up), or `undefined` once
   * removed. A scan gives only the id, named "Scanned Patient": a page that
   * loads the record first returns a promise, rejected if the load fails.
   */
  onSelect: (
    patientId: string | undefined,
    patientName?: string,
    patient?: PatientRead,
  ) => void | Promise<void>;
  /** Text filters of the page's own, offered beside the patient lookup. */
  textSearch?: PatientFilterTextSearch;
  /**
   * Lists the results in place, always open, for a search that is the whole
   * of a dialog. Its `actions` follow the patients.
   */
  inline?: boolean;
  actions?: PatientFilterActionGroup[];
  /** Inline, Escape closes the search's dialog: the list itself stays open. */
  onDismiss?: () => void;
  /**
   * Offers "Add new patient" as the last row, after any results. Only where
   * the page asks for it. Gets the complete phone number typed or looked up,
   * in E.164, for the new patient's form to start with.
   */
  onAddPatient?: (phoneNumber?: string) => void;
  /** The input's name; "Search patients" by default. */
  label?: string;
  /** The placeholder in Auto. */
  placeholder?: string;
  /** What Auto searches, for screen readers. */
  description?: string;
  inputRef?: RefObject<HTMLInputElement | null>;
  className?: string;
  /** Classes of the Scan button's label: hidden on narrow screens by default. */
  scanLabelClassName?: string;
}

/**
 * Whether `text` fits whole in the input, at the input's font and padding,
 * as the wrapper around it resizes. Measures nothing while `text` is null.
 */
function useTextFits(
  wrapperRef: RefObject<HTMLElement | null>,
  inputRef: RefObject<HTMLInputElement | null>,
  text: string | null,
) {
  const [fits, setFits] = useState(true);
  useEffect(() => {
    const wrapper = wrapperRef.current;
    const input = inputRef.current;
    const context = document.createElement("canvas").getContext("2d");
    if (!text || !wrapper || !input || !context) return;
    // A ResizeObserver calls back once on observe, then on each resize.
    const observer = new ResizeObserver(() => {
      const style = getComputedStyle(input);
      context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      // The input, not its wrapper: the input can be narrower.
      const room =
        input.clientWidth -
        parseFloat(style.paddingLeft) -
        parseFloat(style.paddingRight);
      setFits(context.measureText(text).width <= room);
    });
    observer.observe(wrapper);
    observer.observe(input);
    return () => observer.disconnect();
  }, [wrapperRef, inputRef, text]);
  return fits;
}

/**
 * One input that looks up a patient by any of the facility's identifiers
 * (Auto detects which), by a picked identifier, or by a scan. The input holds
 * only the draft; the page reads what the URL applies, shown as a chip before
 * the input. A page may add text filters of its own (the encounter list's
 * visit name and ID), and a dialog may list it `inline` with other actions.
 */
export function PatientIdentifierFilter({
  lookupControl,
  autoFocus,
  patientId,
  patientName,
  onSelect,
  textSearch,
  inline = false,
  actions,
  onDismiss,
  onAddPatient,
  label,
  placeholder: autoPlaceholder,
  description,
  inputRef: givenInputRef,
  className,
  scanLabelClassName = "hidden md:inline",
}: PatientIdentifierFilterProps) {
  const { t } = useTranslation();
  const { facility } = useCurrentFacility();
  // The field picked (from the selector, or by a typed prefix) and the phone
  // country stay for the next search. One this search moved to on its way,
  // an identifier row chosen from the results, holds only until it ends.
  const [preference, setPreference] = useAtom(patientSearchPreferenceAtom);
  const [searchField, setSearchField] = useState<SearchField | null>(() =>
    lookupControl?.value ? identifierField(lookupControl.value.config) : null,
  );
  const { country } = preference;
  const setField = (next: SearchField) =>
    setPreference((prev) => ({ ...prev, field: next }));
  const setCountry = (next: Country) =>
    setPreference((prev) => ({ ...prev, country: next }));
  const [draft, setDraft] = useState(lookupControl?.value?.value ?? "");
  const [open, setOpen] = useState(false);
  const [ownLookup, setOwnLookup] = useState<PatientIdentifierLookup | null>(
    null,
  );
  const lookup = lookupControl ? lookupControl.value : ownLookup;
  const setLookup = lookupControl?.onChange ?? setOwnLookup;
  const [pending, setPending] = useState<PartialPatientModel | null>(null);
  const [scanOpen, setScanOpen] = useState(false);
  const keepOpen = useRef(false);
  const fieldPicked = useRef(false);
  const anchorRef = useRef<HTMLDivElement>(null);
  const ownInputRef = useRef<HTMLInputElement>(null);
  const inputRef = givenInputRef ?? ownInputRef;
  const inputWrapperRef = useRef<HTMLDivElement>(null);
  const isMobile = useIsMobile();
  const descriptionId = useId();
  const scanner = useScannerBurst();

  const configs = useMemo(
    () => [
      ...(facility?.patient_instance_identifier_configs ?? []),
      ...(facility?.patient_facility_identifier_configs ?? []),
    ],
    [facility],
  );
  const textFields = textSearch?.fields ?? [];
  const textFieldOf = (key: SearchField) =>
    textFields.find((textField) => textField.value === key);
  const appliedText = textSearch?.applied?.value
    ? {
        field: textSearch.applied.field,
        value: textSearch.applied.value,
      }
    : undefined;
  const scanned = patientName === t("scanned_patient");
  // A single text chip says its own field (the URL has, say, `name`), so the
  // selector shows that while it is applied, even from a link. A patient's
  // field isn't in the URL: the selector keeps the one last used.
  const appliedTextField: SearchField | null =
    !patientId && appliedText && textFieldOf(appliedText.field)
      ? appliedText.field
      : null;
  // A stored field this page doesn't offer (an identifier the facility no
  // longer has, or another page's text field) falls back to Auto, without
  // forgetting it while the facility's configs are still loading.
  const storedFieldOffered =
    preference.field === "auto" ||
    !!configOfField(preference.field, configs) ||
    !!textFieldOf(preference.field);
  const field: SearchField =
    appliedTextField ??
    searchField ??
    (storedFieldOffered ? preference.field : "auto");
  const fieldConfig = configOfField(field, configs);
  const fieldText = textFieldOf(field);
  const fieldLabel =
    fieldText?.label ??
    fieldConfig?.config.display ??
    t("patient_search_field_auto");

  const term = draft.trim();
  // The phone field, or Auto with a number typed, shows the country of the
  // number; a number with its own `+` code shows that code's country.
  const showCountry = fieldConfig
    ? isPhoneConfig(fieldConfig)
    : field === "auto" && configs.some(isPhoneConfig) && isNumericText(term);
  const shownCountry =
    (term.startsWith("+") && parsePhoneNumber(term)?.country) || country;
  // One search applies at a time: with any chip applied, the search stays off
  // until the chip is removed.
  const locked = !!(patientId || appliedText);
  // The picked phone field shows the country's calling code before the
  // number, fixed, so only the national number is typed. A number typed with
  // its own `+` code shows none; nor does Auto, where digits may be another
  // identifier.
  const callingCodePrefix =
    !locked &&
    !!fieldConfig &&
    isPhoneConfig(fieldConfig) &&
    !term.startsWith("+")
      ? `+${getCountryCallingCode(country)}`
      : null;
  // A chip applied from outside (the URL) while a draft was typed: the draft
  // and its lookup go, rather than return once the chip is removed.
  const [wasLocked, setWasLocked] = useState(locked);
  if (locked !== wasLocked) {
    setWasLocked(locked);
    if (locked) {
      setDraft("");
      setOpen(false);
      setOwnLookup(null);
      setPending(null);
      setSearchField(null);
    }
  }
  const popupOpen = open && (!!term || !!lookup) && !(lookupControl && lookup);
  // A number too long for its country can't become valid by typing more.
  const phoneTooLong =
    !!fieldConfig &&
    isPhoneConfig(fieldConfig) &&
    isPhoneTooLong(term, shownCountry);

  // The results table runs its own query when it controls the lookup.
  const lookupBody = {
    body: {
      config: ownLookup?.config.id,
      value: ownLookup?.value,
      page_size: 20,
    },
  };
  const patientLookup = useQuery({
    queryKey: ["patient-search-lookup", ownLookup?.config.id, ownLookup?.value],
    queryFn: ownLookup?.debounce
      ? query.debounced(patientApi.search, {
          ...lookupBody,
          debounceInterval: 300,
        })
      : query(patientApi.search, lookupBody),
    enabled: !!ownLookup,
  });

  // A picked field and country are kept: only the draft, and the field it
  // moved to, are cleared.
  const reset = () => {
    setDraft("");
    setOpen(false);
    setLookup(null);
    setPending(null);
    setSearchField(null);
    scanner.reset();
  };

  // A value that is plainly a complete identifier (a valid phone number in the
  // country shown, or a regex match) is looked up at once, with the patients
  // under it listed directly: no row to confirm. A picked field already says
  // what the text is. Auto does the same when exactly one identifier
  // recognises it; if several do, it is ambiguous and the rows stay. Back
  // returns to the rows when the guess was wrong.
  const lookupIfReady = (
    nextField: SearchField,
    text: string,
    nextCountry: Country,
    debounce = false,
  ) => {
    const value = text.trim();
    if (!value) return false;
    const picked = configOfField(nextField, configs);
    const candidates = picked ? [picked] : nextField === "auto" ? configs : [];
    const ready = candidates
      .map((config) => ({
        config,
        check: checkIdentifier(config, value, nextCountry),
      }))
      .filter(({ check }) => check.detected && check.status === "complete");
    // A picked partial-search field (a name) has no format to detect, but a
    // few letters are enough to search, as more typing does in a lookup.
    const asYouType =
      ready.length !== 1 && picked && searchesAsYouType(picked, value)
        ? { config: picked, check: checkIdentifier(picked, value, nextCountry) }
        : null;
    if (ready.length !== 1 && !asYouType) return false;
    const { config, check } = asYouType ?? ready[0];
    setPending(null);
    setLookup({
      config,
      value: check.value,
      display: check.display,
      debounce: debounce || !!asYouType,
    });
    return true;
  };

  const selectLookedUp = (patient: PatientRead) => {
    onSelect(patient.id, patient.name, patient);
  };

  // Said once the page has taken the patient: a form may load their record
  // first, and a failed load shows its error instead.
  const applyScan = (scannedId: string) => {
    Promise.resolve(onSelect(scannedId, t("scanned_patient"))).then(
      () => toast.info(t("patient_details_scanned_successfully")),
      () => undefined,
    );
    reset();
  };

  // A scanner used with nothing focused keeps today's behaviour.
  useBarcodeScanner({
    onScan: (code) => {
      // Only the search on top takes a scan: one under an open dialog or
      // sheet (a form's own patient picker, say) leaves it to that.
      const overlay = [
        ...document.querySelectorAll(
          "[role='dialog'][data-open], [role='dialog'][data-state='open']",
        ),
      ].at(-1);
      if (overlay && !overlay.contains(anchorRef.current)) return;
      applyScan(scannedPatientId(code) ?? code);
    },
    // On with a chip applied too: a scan replaces it. Off while the list
    // shows (always, inline): the input reads the scanner then.
    enabled: !inline && !popupOpen && !scanOpen,
    preventDefault: false,
    maxLength: 500,
    timeout: 500,
  });

  // An inline search lists the actions whose words match what is typed,
  // after the patients.
  const matchingActions = (): RowGroup[] => {
    if (!inline || !actions) return [];
    const words = term.toLowerCase().split(/\s+/).filter(Boolean);
    return actions
      .map((group) => ({
        value: `actions:${group.key}`,
        label: group.label,
        items: group.items
          .filter((action) =>
            words.every((word) => action.label.toLowerCase().includes(word)),
          )
          .map((action): Row => ({
            kind: "action",
            key: `action:${action.key}`,
            action,
          })),
      }))
      .filter((group) => group.items.length > 0);
  };

  // The number a new patient's form starts with: a complete phone number
  // looked up, or typed in Auto or the phone field.
  const typedPhone = (() => {
    if (lookup) return isPhoneConfig(lookup.config) ? lookup.value : undefined;
    const phoneConfig = configs.find(isPhoneConfig);
    if (
      !phoneConfig ||
      !term ||
      (field !== "auto" && fieldConfig !== phoneConfig)
    )
      return undefined;
    const check = checkIdentifier(phoneConfig, term, country);
    return check.status === "complete" ? check.value : undefined;
  })();

  // Where the page asks for it, adding a patient is always the last row:
  // after the patients found, or in their place when there are none.
  const addPatient: RowGroup[] = onAddPatient
    ? [
        {
          value: "add-patient",
          label: "",
          items: [{ kind: "add", key: "add-patient" }],
        },
      ]
    : [];

  const groups = ((): RowGroup[] => {
    if (lookup) {
      return [
        {
          value: "patients",
          label: t("patient_search_patients_found", {
            count: patientLookup.data?.results.length ?? 0,
          }),
          items: (patientLookup.data?.results ?? []).map((patient) => ({
            kind: "patient" as const,
            key: patient.id,
            patient,
          })),
        },
        // Matching actions follow the patients found, as before the lookup.
        ...matchingActions(),
        ...addPatient,
      ].filter((group) => group.items.length > 0);
    }
    if (!term) return [...matchingActions(), ...addPatient];

    // Numbers are more often a numeric field (a visit ID) than a name.
    const textRows: Row[] = textFields
      .filter((textField) => field === "auto" || field === textField.value)
      .sort((a, b) => (isNumericText(term) ? +!!b.numeric - +!!a.numeric : 0))
      .map((textField) => ({
        kind: "text",
        key: `text:${textField.value}`,
        field: textField,
        term,
      }));

    const checked = (
      fieldConfig ? [fieldConfig] : field === "auto" ? configs : []
    ).map((config) => ({
      kind: "identifier" as const,
      key: identifierField(config),
      config,
      check: checkIdentifier(config, term, country),
    }));
    // In Auto, a value whose format matches a config (a valid phone number, a
    // regex) offers only those configs, phone first: the rest are guesses.
    // Without a match, a partly typed phone number leads, as the country
    // picker shows; then usable guesses, then the disabled ones.
    const matched = checked
      .filter((row) => row.check.detected && row.check.status === "complete")
      .sort((a, b) => +isPhoneConfig(b.config) - +isPhoneConfig(a.config));
    const detected = !fieldConfig && matched.length > 0;
    const rank = (row: (typeof checked)[number]) =>
      isPhoneConfig(row.config) ? 0 : row.check.status === "complete" ? 1 : 2;
    const identifierRows: Row[] = fieldConfig
      ? checked
      : detected
        ? matched
        : checked
            .filter((row) => row.check.status !== "unlikely")
            .sort((a, b) => rank(a) - rank(b));

    // Detection only orders and narrows the rows; nothing is searched until
    // chosen.
    const texts = {
      value: "texts",
      label: textSearch?.groupLabel ?? "",
      items: textRows,
    };
    const patients = {
      value: "patients",
      label: t("patient_search_group_patients"),
      items: identifierRows,
    };
    return [
      ...(detected ? [patients, texts] : [texts, patients]),
      ...matchingActions(),
      ...addPatient,
    ].filter((group) => group.items.length > 0);
  })();

  const choose = (row: Row) => {
    if (row.kind === "text") {
      textSearch?.onApply(row.field.value, row.term);
      reset();
    } else if (row.kind === "action") {
      reset();
      row.action.onSelect();
    } else if (row.kind === "add") {
      reset();
      onAddPatient?.(typedPhone);
    } else if (row.kind === "identifier") {
      keepOpen.current = !lookupControl;
      setPending(null);
      // More typing searches the same identifier, not every one again.
      setSearchField(identifierField(row.config));
      setLookup({
        config: row.config,
        value: row.check.value,
        display: row.check.display,
      });
    } else if (patientLookup.data?.partial) {
      // A partial record's id is temporary: confirm the year of birth first.
      keepOpen.current = true;
      setPending(row.patient as PartialPatientModel);
    } else {
      selectLookedUp(row.patient as PatientRead);
      reset();
    }
  };

  // Read out when a phone field refuses more digits, as the shared
  // PhoneInput does.
  const [limitNotice, setLimitNotice] = useState("");
  const limitNoticeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const announceLimit = (max: number) => {
    setLimitNotice(t("phone_number_max_digits_reached", { max }));
    clearTimeout(limitNoticeTimer.current);
    limitNoticeTimer.current = setTimeout(() => setLimitNotice(""), 1500);
  };

  const changeDraft = (value: string) => {
    const prefixed = parseFieldPrefix(
      value,
      configs,
      textFields.map((textField) => textField.value),
    );
    const nextField = prefixed ? prefixed.field : field;
    const nextConfig = configOfField(nextField, configs);
    const typed = prefixed ? prefixed.rest : value;
    const isPhone = !!nextConfig && isPhoneConfig(nextConfig);
    // A phone field takes only what a phone number holds.
    const next = isPhone ? sanitizePhoneInput(typed) : typed;
    // Nor more digits than a number of the country has (a `+` number's own
    // country), counting a national prefix such as a leading 0, as the
    // shared PhoneInput limits it. Typing, pasting or autofill past that is
    // refused; shortening a number already too long (after a country
    // change, say) still works. Auto isn't limited: it may be another
    // identifier.
    const digitCount = (text: string) => text.replace(/\D/g, "").length;
    if (
      isPhone &&
      isPhoneTooLong(next, country) &&
      digitCount(next) > digitCount(draft)
    ) {
      announceLimit(digitCount(draft));
      return;
    }
    // A prefix picks the field, as the selector does. Clearing the text ends
    // the field this search moved to.
    if (prefixed) {
      setField(prefixed.field);
      setSearchField(null);
    } else if (!next.trim()) setSearchField(null);
    setDraft(next);
    setPending(null);
    // In a lookup, more typing searches the same identifier again, while the
    // text still fits it.
    // A partial-search field keeps its floor on the way down too: fewer
    // letters fall through to lookupIfReady, which ends the lookup.
    const again =
      lookup &&
      nextField !== "auto" &&
      !prefixed &&
      next.trim() &&
      (!isPartialSearchConfig(lookup.config) ||
        searchesAsYouType(lookup.config, next))
        ? {
            config: lookup.config,
            check: checkIdentifier(lookup.config, next, country),
          }
        : null;
    if (again?.check.status === "complete") {
      setLookup({
        config: again.config,
        value: again.check.value,
        display: again.check.display,
        debounce: true,
      });
    } else if (!lookupIfReady(nextField, next, country, !!lookup))
      setLookup(null);
    setOpen(next.trim() !== "");
  };

  // The input is read-only while a chip is applied, and the chip's button
  // unmounts when it is removed: the input takes focus once the removal (a
  // URL update) has unlocked it.
  const refocusOnUnlock = useRef(false);
  useEffect(() => {
    if (locked || !refocusOnUnlock.current) return;
    refocusOnUnlock.current = false;
    // The combobox updates its input a render later.
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [locked, inputRef]);
  // Backspace on the read-only input first highlights the last chip, then
  // removes it, as in tag and recipient fields: one stray key can't clear
  // the search, and the highlight shows what the next press removes.
  const lastChip = patientId ? "patient" : appliedText ? "text" : null;
  const [armed, setArmed] = useState<"patient" | "text" | null>(null);
  const armedChip = armed !== null && armed === lastChip ? armed : null;
  // Short prompts at every width: the selector already names the field, so
  // the placeholder only says what to type. With a chip applied, the hint
  // says how to remove it.
  let placeholder: string;
  if (locked) {
    placeholder = armedChip
      ? t("patient_search_remove_again")
      : t("patient_search_remove_hint");
  } else if (field === "auto") {
    placeholder = autoPlaceholder ?? t("patient_search_placeholder_auto");
  } else if (fieldText) {
    placeholder = fieldText.placeholder;
  } else if (fieldConfig && isPhoneConfig(fieldConfig)) {
    placeholder = t("patient_search_placeholder_phone");
  } else if (fieldConfig && isPartialSearchConfig(fieldConfig)) {
    placeholder = t("patient_search_placeholder_partial", {
      count: PARTIAL_SEARCH_MIN_LENGTH,
    });
  } else {
    placeholder = t("patient_search_placeholder_identifier");
  }
  // The locked hint shows only when it fits whole: a cut-off hint
  // reads as broken. Measured, so it holds at any width and in any language.
  const hintFits = useTextFits(
    inputWrapperRef,
    inputRef,
    locked ? placeholder : null,
  );
  const removeText = () => {
    setArmed(null);
    refocusOnUnlock.current = true;
    textSearch?.onRemove();
    // With a patient chip left, the input stays locked but keeps focus.
    inputRef.current?.focus();
  };
  const removePatient = () => {
    setArmed(null);
    refocusOnUnlock.current = true;
    onSelect(undefined);
    inputRef.current?.focus();
  };
  // Picking another search type (field or phone country) with a chip
  // applied clears it: one search applies at a time, by the type shown.
  // Also what the clear button does. One update: two in a row would each
  // merge into the same old URL, and the second would undo the first.
  const clearApplied = () => {
    setArmed(null);
    refocusOnUnlock.current = true;
    if (textSearch) textSearch.onClearAll();
    else onSelect(undefined);
    inputRef.current?.focus();
  };
  // The search types, grouped as the selector lists them (popup or drawer).
  const fieldGroups: {
    key: string;
    label?: string;
    items: { value: SearchField; label: string }[];
  }[] = [
    {
      key: "auto",
      items: [{ value: "auto", label: t("patient_search_field_auto") }],
    },
    ...(textSearch && textFields.length > 0
      ? [
          {
            key: "texts",
            label: textSearch.selectorLabel,
            items: textFields.map((textField) => ({
              value: textField.value,
              label: textField.label,
            })),
          },
        ]
      : []),
    ...(configs.length > 0
      ? [
          {
            key: "patients",
            label: t("patient_search_look_up_patient_by"),
            items: configs.map((config) => ({
              value: identifierField(config),
              label: config.config.display,
            })),
          },
        ]
      : []),
  ];
  const [fieldDrawerOpen, setFieldDrawerOpen] = useState(false);
  const pickField = (next: SearchField) => {
    fieldPicked.current = true;
    if (locked) clearApplied();
    setField(next);
    setSearchField(null);
    setPending(null);
    if (!lookupIfReady(next, term, country)) setLookup(null);
    setOpen(term !== "");
  };

  const describe = (row: Row) => {
    if (row.kind === "patient") return row.patient.name;
    if (row.kind === "identifier") return row.config.config.display;
    if (row.kind === "action") return row.action.label;
    if (row.kind === "add") return t("add_new_patient");
    return row.term;
  };

  const renderRow = (row: Row) => {
    if (row.kind === "text") {
      return (
        <>
          <span className="min-w-0 flex-1 truncate">
            {row.field.row(row.term)}
          </span>
          {row.field.preview && (
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
              {row.field.preview(row.term)}
            </span>
          )}
        </>
      );
    }
    if (row.kind === "add") {
      return (
        <>
          <UserPlus aria-hidden="true" className="text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate">
            {t("add_new_patient")}
          </span>
        </>
      );
    }
    if (row.kind === "action") {
      return (
        <>
          <span className="min-w-0 flex-1 truncate">{row.action.label}</span>
          {row.action.shortcut && (
            <Kbd className="ml-2">{row.action.shortcut}</Kbd>
          )}
        </>
      );
    }
    if (row.kind === "identifier") {
      const display = row.config.config.display;
      return (
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate">
            <Trans
              i18nKey="patient_search_identifier_row"
              values={{ identifier: display, term: row.check.display }}
              components={{ strong: <strong className="font-semibold" /> }}
            />
          </span>
          {row.check.status !== "complete" && (
            <span className="text-xs text-muted-foreground">
              {isPhoneConfig(row.config)
                ? phoneTooLong
                  ? t("patient_search_hint_phone_too_long", {
                      country: countryLabels[shownCountry],
                    })
                  : t("patient_search_hint_phone")
                : t("patient_search_hint_identifier", {
                    identifier: display,
                  })}
            </span>
          )}
        </span>
      );
    }
    return (
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate">{row.patient.name}</span>
        {patientLookup.data?.partial && (
          <span className="text-xs text-muted-foreground">
            {t("patient_search_needs_year_of_birth")}
          </span>
        )}
      </span>
    );
  };

  // The lookup's patients, the rows to pick from, and the year of birth a
  // partial record asks for: in a popup under the input, or in place below
  // it when inline.
  const results = (
    <>
      {lookup && (
        <div className="flex items-center gap-1 border-b p-1">
          <InputGroupButton
            size="icon-sm"
            aria-label={t("back")}
            onClick={() => {
              setLookup(null);
              setPending(null);
              setSearchField(null);
              inputRef.current?.focus();
            }}
          >
            <ArrowLeft />
          </InputGroupButton>
          <span className="truncate text-sm">
            <Trans
              i18nKey="patient_search_identifier_row"
              values={{
                identifier: lookup.config.config.display,
                term: lookup.display,
              }}
              components={{ strong: <strong className="font-semibold" /> }}
            />
          </span>
        </div>
      )}
      {lookup && patientLookup.isFetching ? (
        <div
          role="status"
          className="flex items-center justify-center gap-2 p-4 text-sm text-muted-foreground"
        >
          <Spinner className="size-4" />
          {t("patient_search_searching")}
        </div>
      ) : (
        <>
          {/* Said here, not as the list's empty state: the add row may
              follow. A failed lookup says so, with a retry, instead. */}
          {lookup &&
            patientLookup.isSuccess &&
            !patientLookup.data.results.length && (
              <p
                role="status"
                className="p-4 text-center text-sm text-muted-foreground"
              >
                {t("patient_search_no_patients", {
                  identifier: lookup.config.config.display,
                })}
              </p>
            )}
          {lookup && patientLookup.isError && (
            <div
              role="status"
              className="flex items-center justify-center gap-2 p-4 text-sm text-muted-foreground"
            >
              {t("patient_search_lookup_failed")}
              <Button
                variant="outline"
                onClick={() => {
                  patientLookup.refetch();
                  inputRef.current?.focus();
                }}
              >
                {t("retry")}
              </Button>
            </div>
          )}
          <ComboboxEmpty className="not-empty:p-4">
            {!lookup && term ? t("no_results") : null}
          </ComboboxEmpty>
          <ComboboxList
            className={cn(
              inline &&
                "max-h-none min-h-0 flex-1 md:max-h-[min(24rem,calc(75dvh-8rem))]",
            )}
          >
            {(group: RowGroup) => (
              <ComboboxGroup key={group.value} items={group.items}>
                {group.label && <ComboboxLabel>{group.label}</ComboboxLabel>}
                <ComboboxCollection>
                  {(row: Row) => (
                    <ComboboxItem
                      key={row.key}
                      value={row}
                      disabled={
                        row.kind === "identifier" &&
                        row.check.status !== "complete"
                      }
                      className={buttonVariants({
                        variant: "ghost",
                        size: "default",
                        className:
                          "h-auto min-h-(--button-height) justify-start whitespace-normal px-2 font-normal tracking-normal",
                      })}
                    >
                      {renderRow(row)}
                    </ComboboxItem>
                  )}
                </ComboboxCollection>
              </ComboboxGroup>
            )}
          </ComboboxList>
        </>
      )}
      {pending && (
        <PatientBirthYearCheck
          key={pending.id}
          patient={pending}
          onVerified={(patient) => {
            // Select the full record's id, never the partial one.
            selectLookedUp(patient);
            reset();
          }}
          onCancel={() => {
            setPending(null);
            inputRef.current?.focus();
          }}
        />
      )}
    </>
  );

  return (
    <>
      <Combobox<Row>
        items={groups}
        value={null}
        inputValue={draft}
        inline={inline}
        open={inline || (popupOpen && !locked)}
        // Read-only, not disabled, so the input still takes focus and
        // Backspace can remove the patient chip.
        readOnly={locked}
        filter={null}
        autoHighlight
        itemToStringLabel={describe}
        onInputValueChange={(value, details) => {
          // Only typing edits the draft. On close, Base UI syncs the input
          // to the (empty) selection as an "input-clear": ignore it.
          if (details.reason === "input-change") changeDraft(value);
        }}
        onValueChange={(row) => {
          if (row) choose(row);
        }}
        onOpenChange={(next, details) => {
          // Inline, the list never closes: its dialog does.
          if (inline) {
            if (!next && details.reason === "escape-key") onDismiss?.();
            return;
          }
          if (next) {
            if (term || lookup) setOpen(true);
            return;
          }
          if (details.reason === "item-press" && keepOpen.current) {
            keepOpen.current = false;
            details.cancel();
            return;
          }
          setOpen(false);
          if (!lookupControl) setLookup(null);
          setPending(null);
        }}
      >
        {/* Grows taller when the chips and the input wrap. The addons center
            without padding, and their field-height buttons overlap the border
            as in a fixed-height group, so one line keeps the field's height. */}
        <InputGroup
          ref={anchorRef}
          data-slot="patient-search"
          className={cn(
            "h-auto min-h-(--input-group-height) *:data-[slot=input-group-addon]:-my-px *:data-[slot=input-group-addon]:py-0",
            className,
          )}
        >
          {patientId ? (
            // Every search ends in a patient: with one applied, the
            // selector's place says so. The field that found them returns,
            // as the next search's default, once the patient is removed.
            <>
              <InputGroupAddon
                align="inline-start"
                data-slot="patient-search-patient-label"
                className="min-w-0 shrink-0 gap-1.5 pe-2.5 font-medium text-foreground"
              >
                <User aria-hidden="true" className="text-muted-foreground" />
                {t("patient")}
              </InputGroupAddon>
              <Separator
                orientation="vertical"
                className="order-first bg-input"
              />
            </>
          ) : (
            <>
              {/* The selector shows the type of the applied search too; picking
                another type (or phone country) clears it. */}
              {/* Before the input, so Shift+Tab from the input reaches it. It
                shrinks before the input does. */}
              {/* In a desktop toolbar (from 64rem, where the list leaves the
                search room) it shows in full, up to its trigger's max width.
                Narrower, locked, it gives up its width first, down to a few
                letters, so the applied chip keeps its name. */}
              <InputGroupAddon
                align="inline-start"
                className={cn(
                  "min-w-0 shrink @5xl/toolbar:shrink-0",
                  locked && "min-w-16 shrink-100",
                )}
              >
                {isMobile ? (
                  // On mobile the field list opens as a drawer, as the other pickers do
                  // there.
                  <Drawer
                    open={fieldDrawerOpen}
                    onOpenChange={setFieldDrawerOpen}
                  >
                    <DrawerTrigger asChild>
                      <InputGroupButton
                        aria-label={t("patient_search_field_label")}
                        className="max-w-56 min-w-0 shrink gap-1 font-medium text-foreground"
                      >
                        <span className="block min-w-0 truncate">
                          {fieldLabel}
                        </span>
                        <ChevronDown
                          aria-hidden="true"
                          className="size-3.5 text-muted-foreground"
                        />
                      </InputGroupButton>
                    </DrawerTrigger>
                    <DrawerContent
                      aria-label={t("patient_search_field_label")}
                      // After a pick, typing continues in the input.
                      finalFocus={() => {
                        if (!fieldPicked.current) return true;
                        fieldPicked.current = false;
                        return inputRef.current ?? true;
                      }}
                    >
                      <DrawerTitle className="sr-only">
                        {t("patient_search_field_label")}
                      </DrawerTitle>
                      <Command className="p-2 pb-0" defaultValue={field}>
                        <CommandList className="max-h-none">
                          {fieldGroups.map((group) => (
                            <CommandGroup key={group.key} heading={group.label}>
                              {group.items.map((item) => (
                                <CommandItem
                                  key={item.value}
                                  value={item.value}
                                  data-checked={item.value === field}
                                  onSelect={() => {
                                    pickField(item.value);
                                    setFieldDrawerOpen(false);
                                  }}
                                >
                                  {item.label}
                                </CommandItem>
                              ))}
                            </CommandGroup>
                          ))}
                        </CommandList>
                      </Command>
                    </DrawerContent>
                  </Drawer>
                ) : (
                  <Select<SearchField>
                    value={field}
                    onValueChange={pickField}
                    // Select returns focus to its trigger; after a pick, typing continues
                    // in the input.
                    onOpenChangeComplete={(isOpen: boolean) => {
                      if (isOpen || !fieldPicked.current) return;
                      fieldPicked.current = false;
                      inputRef.current?.focus();
                    }}
                  >
                    {/* A dropdown in an input group is an InputGroupButton. */}
                    <SelectPrimitive.Trigger
                      aria-label={t("patient_search_field_label")}
                      render={
                        <InputGroupButton
                          // Buttons don't shrink by default; this one truncates.
                          className="max-w-56 min-w-0 shrink gap-1 font-medium text-foreground"
                        />
                      }
                    >
                      <SelectValue className="block min-w-0 truncate" />
                      <ChevronDown
                        aria-hidden="true"
                        className="size-3.5 text-muted-foreground"
                      />
                    </SelectPrimitive.Trigger>
                    <SelectContent position="popper" align="start">
                      {/* Groups give the items their inset from the popup's edge. */}
                      {fieldGroups.map((group) => (
                        <SelectGroup key={group.key}>
                          {group.label && (
                            <SelectLabel>{group.label}</SelectLabel>
                          )}
                          {group.items.map((item) => (
                            <SelectItem key={item.value} value={item.value}>
                              {item.label}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </InputGroupAddon>
              {/* Full-height dividers read as part of the field's border. */}
              <Separator
                orientation="vertical"
                className="order-first bg-input"
              />
              {showCountry && (
                // As in the shared PhoneInput: the country, then the number.
                // Sized and focused like the field selector, with a full-height
                // divider after it like the others.
                <>
                  <CountrySelect
                    value={shownCountry}
                    options={countryOptions}
                    aria-label={t("patient_search_phone_country", {
                      country: countryLabels[shownCountry],
                      code: getCountryCallingCode(shownCountry),
                    })}
                    pickedFocus={inputRef}
                    className="border-r-0 not-in-data-[slot=button-group]:rounded-md! rounded-md! focus-visible:bg-transparent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    onChange={(next) => {
                      if (locked) clearApplied();
                      setCountry(next);
                      setPending(null);
                      if (!lookupIfReady(field, term, next)) setLookup(null);
                      setOpen(term !== "");
                    }}
                  />
                  <Separator orientation="vertical" className="bg-input" />
                </>
              )}
            </>
          )}
          {/* The chips, then the input, on one line. */}
          <div
            data-slot="patient-search-entry"
            // One line: a chip only shows while the input is locked, and the
            // locked input needs no room of its own, so nothing wraps. Locked,
            // it takes the chip's own width, so the field selector truncates
            // before the chip does. Two chips (only from a URL) need more room
            // at their narrowest.
            className={cn(
              "flex items-center gap-1 py-0.5",
              locked ? "flex-auto" : "flex-1",
              // Unlocked, room for the short placeholders at a phone's text
              // size; locked, for one chip at its narrowest, or two.
              !locked
                ? "min-w-32"
                : appliedText && patientId
                  ? "min-w-36"
                  : "min-w-28",
            )}
            onClick={(event) => {
              if (event.target === event.currentTarget) {
                inputRef.current?.focus();
              }
            }}
          >
            <AppliedSearchChips
              text={
                appliedText && {
                  field:
                    textFieldOf(appliedText.field)?.label ?? appliedText.field,
                  value: appliedText.value,
                  removeLabel:
                    textFieldOf(appliedText.field)?.removeLabel ?? t("clear"),
                }
              }
              patient={patientId ? { name: patientName, scanned } : undefined}
              hideTextPrefix={!!appliedTextField}
              highlighted={armedChip}
              onRemoveText={removeText}
              onRemovePatient={removePatient}
            />
            {/* The search icon leads the input, after any chips, so it marks
                where the search continues; the two wrap together. With a
                chip applied the input stays focusable but read-only, and
                its hint (shown while focused) says how to remove the chip. */}
            <div
              ref={inputWrapperRef}
              className={cn(
                "flex items-center",
                // Locked, it takes only the room the chip leaves, for its
                // hint, and clips the input's padding when that is none.
                locked
                  ? "min-w-0 flex-1 basis-0 overflow-hidden"
                  : "min-w-28 flex-1",
              )}
              onClick={(event) => {
                if (event.target !== inputRef.current) {
                  inputRef.current?.focus();
                }
              }}
            >
              {!showCountry && !locked && (
                <Search
                  aria-hidden="true"
                  className="ms-2 size-4 shrink-0 text-muted-foreground"
                />
              )}
              {/* Not editable, and skipped by screen readers: the country
                  button's name already gives the code. */}
              {callingCodePrefix && (
                <span
                  aria-hidden="true"
                  data-slot="patient-search-calling-code"
                  className="ms-2.5 shrink-0 text-base text-muted-foreground tabular-nums select-none md:text-sm"
                >
                  {callingCodePrefix}
                </span>
              )}
              <ComboboxPrimitive.Input
                autoFocus={autoFocus}
                render={
                  <InputGroupInput
                    ref={inputRef}
                    className={cn(
                      "h-8 ps-1.5 pe-1.5 text-ellipsis",
                      // w-0: its default width mustn't count toward the
                      // chip's room; it still fills what is left.
                      locked &&
                        "w-0 caret-transparent placeholder:text-transparent focus:placeholder:text-placeholder-foreground",
                    )}
                  />
                }
                aria-label={label ?? t("search_patients")}
                aria-describedby={descriptionId}
                aria-invalid={phoneTooLong || undefined}
                inputMode={
                  fieldConfig && isPhoneConfig(fieldConfig) ? "tel" : undefined
                }
                placeholder={locked && !hintFits ? undefined : placeholder}
                onBlur={() => setArmed(null)}
                onKeyDown={(event) => {
                  // Read the raw burst even when the phone field strips letters
                  // or an applied chip makes the input read-only.
                  const raw = scanner.read(event);
                  const scannedId = raw && scannedPatientId(raw);
                  if (scannedId) {
                    event.preventDefault();
                    event.preventBaseUIHandler();
                    setArmed(null);
                    applyScan(scannedId);
                    return;
                  }
                  if (locked) {
                    // Read-only. Backspace or Delete highlights the last
                    // chip, and again removes it; a held key does neither.
                    // Escape, or any other key, drops the highlight.
                    if (event.key === "Backspace" || event.key === "Delete") {
                      event.preventDefault();
                      if (event.repeat || !lastChip) return;
                      if (!armedChip) setArmed(lastChip);
                      else if (lastChip === "patient") removePatient();
                      else removeText();
                    } else if (event.key === "Escape" && armedChip) {
                      event.preventDefault();
                      setArmed(null);
                    } else if (
                      !["Shift", "Control", "Alt", "Meta"].includes(event.key)
                    ) {
                      setArmed(null);
                    }
                  }
                }}
              />
            </div>
          </div>
          {/* Announces the highlight, which the placeholder shows. */}
          <span aria-live="polite" className="sr-only">
            {armedChip ? t("patient_search_remove_again") : limitNotice}
          </span>
          <span id={descriptionId} className="sr-only">
            {locked
              ? t("patient_search_description_locked")
              : field === "auto"
                ? (description ?? t("patient_search_description_auto"))
                : t("patient_search_description_field", {
                    field: fieldLabel,
                  })}
          </span>
          {/* Clears what was typed, or the applied search. */}
          {(draft || locked) && (
            <InputGroupAddon align="inline-end" className="shrink-0">
              <InputGroupButton
                size="icon-sm"
                aria-label={t("patient_search_clear")}
                onClick={() => {
                  if (locked) {
                    clearApplied();
                    return;
                  }
                  changeDraft("");
                  inputRef.current?.focus();
                }}
              >
                <X />
              </InputGroupButton>
            </InputGroupAddon>
          )}
          {/* Always there, so scanning is one click; with a chip applied, a
              scan replaces it. */}
          <Separator orientation="vertical" className="order-last bg-input" />
          <InputGroupAddon align="inline-end" className="shrink-0">
            {/* The icon sits in a square box, so the button stays square
                wherever the label is hidden, whatever the breakpoint. */}
            <InputGroupButton
              aria-label={t("scan_patient_qr")}
              data-shortcut-id="scan-patient"
              onClick={() => setScanOpen(true)}
              className="gap-0 px-0"
            >
              <span className="flex size-(--input-group-button-size) shrink-0 items-center justify-center">
                <QrCode className="size-4.5" />
              </span>
              <span className={cn("-ms-1 pe-3", scanLabelClassName)}>
                {t("scan")}
              </span>
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
        {inline ? (
          <div
            data-slot="patient-search-results"
            className="flex min-h-0 flex-1 flex-col"
          >
            {results}
          </div>
        ) : (
          <ComboboxContent
            anchor={anchorRef}
            data-chips={false}
            className="flex w-(--anchor-width) min-w-(--anchor-width) flex-col"
          >
            {results}
          </ComboboxContent>
        )}
      </Combobox>
      {lookupControl?.renderRegistrationLink?.(typedPhone)}
      <PatientIDScanDialog
        open={scanOpen}
        onOpenChange={setScanOpen}
        onScanSuccess={applyScan}
      />
    </>
  );
}
