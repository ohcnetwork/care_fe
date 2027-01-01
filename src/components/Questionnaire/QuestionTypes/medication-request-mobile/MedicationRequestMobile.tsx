import { cn } from "@/lib/utils";
import { Plus } from "lucide-react";
import { ReactNode, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent } from "@/components/ui/drawer";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { drawerList } from "@/components/ui/popover-list-styles";
import { Separator } from "@/components/ui/separator";

import UserSelector from "@/components/Common/UserSelector";

import { StickyAddBar } from "@/components/Questionnaire/QuestionTypes/StickyAddBar";
import { isDurationDisabled } from "@/components/Questionnaire/QuestionTypes/medicationRequestUtils";

import { Code } from "@/types/base/code/code";
import {
  displayMedicationName,
  type DurationView,
  getTimingBounds,
  INACTIVE_MEDICATION_STATUSES,
  initialDurationView,
  MEDICATION_REQUEST_INTENT,
  MedicationRequestCreate,
  MedicationRequestDosageInstruction,
  MedicationRequestIntent,
} from "@/types/emr/medicationRequest/medicationRequest";
import { ProductKnowledgeBase } from "@/types/inventory/productKnowledge/productKnowledge";
import { QuestionValidationError } from "@/types/questionnaire/batch";
import { useFieldError } from "@/types/questionnaire/validation";
import { UserReadMinimal } from "@/types/user/user";

import {
  durationToDosageUpdates,
  getCopiedPeriodIssue,
  isNewMedicationRow,
  nextDosageStep,
  numberDosageSteps,
  sharedNewRowRequester,
  unconfirmedAfterDurationPick,
} from "@/components/Questionnaire/QuestionTypes/medicationRequestUtils";
import { MobileAddBar } from "./MobileAddBar";
import { MobileAuthoredOnPanel } from "./MobileAuthoredOnPanel";
import { MobileDosePanel } from "./MobileDosePanel";
import { MobileDrawerHeader } from "./MobileDrawerHeader";
import { MobileDurationPanel } from "./MobileDurationPanel";
import { MobileFrequencyPanel } from "./MobileFrequencyPanel";
import { MobileField, MobileMedicationCard } from "./MobileMedicationCard";
import { MobileMedicationRow } from "./MobileMedicationRow";
import { MobileMedicationSearch } from "./MobileMedicationSearch";
import { MobileOptionList } from "./MobileOptionList";
import { MobilePickFooter } from "./MobilePickFooter";
import { MobileSettingRow } from "./MobileSettingRow";
import { MobileValueSetPicker } from "./MobileValueSetPicker";

type AdministrationView = "menu" | "route" | "site" | "method";

/** The "Already in the list" toast, one at a time. */
const ALREADY_LISTED_TOAST = "medication-already-in-list";

type DrawerState =
  | {
      kind: Exclude<MobileField, "duration" | "administration">;
      step: number;
      /** Part of the chain a new medicine or step walks through. */
      guided?: boolean;
    }
  | { kind: "duration"; step: number; guided?: boolean; view: DurationView }
  | { kind: "administration"; step: number; view: AdministrationView }
  | { kind: "intent" }
  | { kind: "authoredOn" };

const ADMINISTRATION = {
  route: { system: "system-route", label: "route", search: "select_route" },
  site: { system: "system-body-site", label: "site", search: "select_site" },
  method: {
    system: "system-administration-method",
    label: "method",
    search: "select_method",
  },
} as const;

/**
 * The step after this one in the order a prescription is written: dose,
 * frequency, the reason when as needed, then the duration (which as-needed
 * orders without a course don't have).
 */
function nextGuidedStep(
  kind: MobileField,
  instruction: MedicationRequestDosageInstruction,
): MobileField | null {
  if (kind === "dose") return "frequency";
  if (kind === "frequency" && instruction.as_needed_boolean) return "reason";
  if (kind === "frequency" || kind === "reason") {
    return isDurationDisabled(instruction) ? null : "duration";
  }
  return null;
}

function previousGuidedStep(
  kind: MobileField,
  instruction: MedicationRequestDosageInstruction,
): MobileField | null {
  if (kind === "frequency") return "dose";
  if (kind === "reason") return "frequency";
  if (kind === "duration") {
    return instruction.as_needed_boolean ? "reason" : "frequency";
  }
  return null;
}

interface MedicationRequestMobileProps {
  medications: MedicationRequestCreate[];
  questionId: string;
  errors?: QuestionValidationError[];
  disabled?: boolean;
  facilityId?: string;
  /** False while editing an existing prescription: nothing can be added. */
  canAdd: boolean;
  addPlaceholder: string;
  /** History and templates: equal buttons under the add field. */
  startActions?: ReactNode;
  /** The note for the whole request, under the list. */
  note?: ReactNode;
  /** The medicine whose card is open. */
  openIndex: number | null;
  onOpenIndexChange: (index: number | null) => void;
  /** Adds a medicine and returns its index. */
  onAddProduct: (product: ProductKnowledgeBase) => number;
  onAddCode: (code: Code) => number;
  onUpdate: (index: number, updates: Partial<MedicationRequestCreate>) => void;
  /** Asks to remove (the form confirms first). */
  onRemove: (index: number) => void;
  onAddToTemplate?: (medication: MedicationRequestCreate) => void;
  onCopyRequesterToAll: (user: UserReadMinimal) => void;
}

/**
 * The medication request form on a phone: a list of medicines, a card per
 * medicine in a drawer, and a drawer per field. A new medicine walks through
 * dose, frequency (reason) and duration.
 */
export function MedicationRequestMobile({
  medications,
  questionId,
  errors,
  disabled,
  facilityId,
  canAdd,
  addPlaceholder,
  startActions,
  note,
  openIndex,
  onOpenIndexChange,
  onAddProduct,
  onAddCode,
  onUpdate,
  onRemove,
  onAddToTemplate,
  onCopyRequesterToAll,
}: MedicationRequestMobileProps) {
  const { t } = useTranslation();
  const baseId = useId();
  const titleId = `${baseId}-title`;
  const rowId = (index: number) => `${baseId}-row-${index}`;
  const titleRef = useRef<HTMLHeadingElement>(null);

  // Kept while the card drawer animates out, so it doesn't empty first.
  const [shownIndex, setShownIndex] = useState<number | null>(openIndex);
  if (openIndex !== null && openIndex !== shownIndex) setShownIndex(openIndex);
  const cardOpen = openIndex !== null && !!medications[openIndex];
  const index = openIndex ?? shownIndex;
  const medication = index !== null ? medications[index] : undefined;

  const [drawer, setDrawer] = useState<DrawerState | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerKey, setDrawerKey] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);

  // ─── Which step is open, and swapping medicines in the card ─────────────
  // Tells medicines apart when the list shifts under the same index.
  const medicationKey = (entry?: MedicationRequestCreate) =>
    entry
      ? `${entry.id ?? ""}|${entry.requested_product ?? ""}|${entry.medication?.code ?? ""}`
      : "";
  const firstErrorStep = (target: MedicationRequestCreate, at: number) =>
    target.dosage_instruction.findIndex((_, step) =>
      errors?.some(
        (error) =>
          error.question_id === questionId &&
          error.index === at &&
          error.field_key?.startsWith(`dosage_instruction[${step}]`),
      ),
    );
  /**
   * A single dose opens ready to edit. A taper opens with every step closed,
   * so the whole plan reads at a glance, unless a step has an error to fix.
   */
  const defaultStep = (at: number) => {
    const target = medications[at];
    if (!target) return null;
    const errorStep = firstErrorStep(target, at);
    if (errorStep >= 0) return errorStep;
    return target.dosage_instruction.length > 1 ? null : 0;
  };

  const shownKey =
    openIndex === null
      ? null
      : `${openIndex}:${medicationKey(medications[openIndex])}`;
  const [card, setCard] = useState({
    key: shownKey,
    step: openIndex === null ? null : defaultStep(openIndex),
    swap: 0,
    focusTitle: false,
  });
  if (card.key !== shownKey) {
    // Another medicine in the open card gets its own steps, an entrance,
    // and the focus on its name, so a screen reader says which one it is.
    // A drawer opened with it (a new medicine's dose) keeps the focus.
    const swapped = card.key !== null && shownKey !== null;
    setCard({
      key: shownKey,
      step: openIndex === null ? card.step : defaultStep(openIndex),
      swap: swapped ? card.swap + 1 : card.swap,
      focusTitle: swapped && !drawerOpen,
    });
  }
  const openStep = card.step;
  const setOpenStep = (step: number | null) =>
    setCard((current) => ({ ...current, step }));

  useEffect(() => {
    if (!card.swap || !card.focusTitle) return;
    const frame = requestAnimationFrame(() =>
      document.getElementById(titleId)?.focus({ preventScroll: true }),
    );
    return () => cancelAnimationFrame(frame);
  }, [card.swap, card.focusTitle, titleId]);

  // ─── Highlight and announcements ────────────────────────────────────────
  const [flashIndex, setFlashIndex] = useState<number | null>(null);
  useEffect(() => {
    if (flashIndex === null) return;
    const timer = window.setTimeout(() => setFlashIndex(null), 1300);
    return () => window.clearTimeout(timer);
  }, [flashIndex]);
  const [announcement, setAnnouncement] = useState("");
  const announce = (message: string) => {
    // Cleared first, so the same message twice is still read out.
    setAnnouncement("");
    requestAnimationFrame(() => setAnnouncement(message));
  };

  // The latest list and updater, for an Undo that runs after other edits:
  // an updater from an earlier render would write that render's list back.
  // Null once this layout is gone: it no longer follows the list.
  const latest = useRef(medications);
  const latestUpdate = useRef<typeof onUpdate | null>(onUpdate);
  const latestDisabled = useRef(disabled);
  useEffect(() => {
    latest.current = medications;
    latestUpdate.current = onUpdate;
    latestDisabled.current = disabled;
  });
  // The Undo toasts of removed steps, closed with this layout.
  const stepToasts = useRef(new Set<string>());

  const { getError } = useFieldError(questionId, errors, index ?? undefined);
  const errorFor = (fieldKey: string) => {
    const error = getError(fieldKey);
    return error ? error.error || error.msg || t("field_required") : undefined;
  };

  // What opened the field drawer, for the focus to return to.
  const drawerReturn = useRef<HTMLElement | null>(null);
  const openDrawer = (next: DrawerState) => {
    if (document.activeElement instanceof HTMLElement) {
      drawerReturn.current = document.activeElement;
    }
    setDrawerKey((key) => key + 1);
    setDrawer(next);
    setDrawerOpen(true);
  };
  const closeDrawer = () => setDrawerOpen(false);

  const openCard = (at: number) => onOpenIndexChange(at);

  const closeCard = () => {
    if (index !== null) setFlashIndex(index);
    onOpenIndexChange(null);
  };

  // ─── Adding ─────────────────────────────────────────────────────────────
  const isActive = (entry: MedicationRequestCreate) =>
    entry.status !== "entered_in_error";
  const productIndex = (product: ProductKnowledgeBase) =>
    medications.findIndex(
      (entry) => isActive(entry) && entry.requested_product === product.id,
    );
  const codeIndex = (code: Code) =>
    medications.findIndex(
      (entry) =>
        isActive(entry) &&
        !entry.requested_product &&
        entry.medication?.code === code.code,
    );

  const added = (at: number, name: string) => {
    setSearchOpen(false);
    onOpenIndexChange(at);
    announce(t("medication_added_named", { name }));
    // Straight on to the dose, then the frequency and the duration.
    openDrawer({ kind: "dose", step: 0, guided: true });
  };

  // Checked again on adding: Add again runs from a toast, which can outlast
  // the form being enabled.
  const addProduct = (product: ProductKnowledgeBase) => {
    if (disabled || !canAdd) return;
    added(onAddProduct(product), product.name);
  };
  const addCode = (code: Code) => {
    if (disabled || !canAdd) return;
    added(onAddCode(code), code.display);
  };
  // For an Add again that runs after other edits: an adder from an earlier
  // render would write that render's list back.
  const latestAdd = useRef<{
    addProduct: typeof addProduct;
    addCode: typeof addCode;
  } | null>({ addProduct, addCode });
  useEffect(() => {
    latestAdd.current = { addProduct, addCode };
  });
  // Crossing the md breakpoint swaps this layout for the other, and its adders
  // stop following the list: close the toast and drop its Add again.
  // The same for a removed step's Undo.
  useEffect(() => {
    const undoToasts = stepToasts.current;
    return () => {
      toast.dismiss(ALREADY_LISTED_TOAST);
      latestAdd.current = null;
      undoToasts.forEach((toastId) => toast.dismiss(toastId));
      undoToasts.clear();
      latestUpdate.current = null;
    };
  }, []);

  const openExisting = (at: number, addAgain: () => void) => {
    setSearchOpen(false);
    openCard(at);
    toast.info(t("medication_already_in_list"), {
      id: ALREADY_LISTED_TOAST,
      action: { label: t("add_again"), onClick: addAgain },
    });
  };

  const pickProduct = (product: ProductKnowledgeBase) => {
    const existing = productIndex(product);
    if (existing >= 0) {
      return openExisting(existing, () =>
        latestAdd.current?.addProduct(product),
      );
    }
    addProduct(product);
  };

  const pickCode = (code: Code) => {
    const existing = codeIndex(code);
    if (existing >= 0) {
      return openExisting(existing, () => latestAdd.current?.addCode(code));
    }
    addCode(code);
  };

  // ─── Editing the open medicine ──────────────────────────────────────────
  const update = (updates: Partial<MedicationRequestCreate>) => {
    if (index !== null) onUpdate(index, updates);
  };

  const updateStep = (
    step: number,
    updates: Partial<MedicationRequestDosageInstruction>,
    medicationUpdates?: Partial<MedicationRequestCreate>,
  ) => {
    if (!medication) return;
    update({
      dosage_instruction: medication.dosage_instruction.map((entry, i) =>
        i === step ? { ...entry, ...updates } : entry,
      ),
      ...medicationUpdates,
    });
  };

  const addStep = () => {
    if (!medication) return;
    const step = medication.dosage_instruction.length;
    update({
      dosage_instruction: numberDosageSteps([
        ...medication.dosage_instruction,
        nextDosageStep(medication.dosage_instruction.at(-1)),
      ]),
    });
    setOpenStep(step);
    announce(t("dosage_step_added", { number: step + 1 }));
    openDrawer({ kind: "dose", step, guided: true });
  };

  const removeStep = (step: number) => {
    if (!medication || index === null) return;
    if (medication.dosage_instruction.length <= 1) return;
    // The row key tells this row from another of the same medicine.
    const rowKey = medication.row_key;
    const key = medicationKey(medication);
    const removed = medication.dosage_instruction[step];
    const wasUnconfirmed =
      !!medication.unconfirmed_period_indexes?.includes(step);
    const name = displayMedicationName(medication);
    update({
      dosage_instruction: numberDosageSteps(
        medication.dosage_instruction.filter((_, i) => i !== step),
      ),
      // Keep the copied-dates markers pointing at the same instructions.
      unconfirmed_period_indexes: medication.unconfirmed_period_indexes
        ?.filter((i) => i !== step)
        .map((i) => (i > step ? i - 1 : i)),
    });
    setOpenStep(Math.max(0, step - 1));
    // One toast a medicine: a later removal replaces it, so Undo always puts
    // back the last step removed, where it was.
    const toastId = `medication-step-removed-${rowKey ?? key}`;
    stepToasts.current.add(toastId);
    toast(t("dosage_step_removed", { number: step + 1, name }), {
      id: toastId,
      // Long enough to fix another step first: Undo keeps those edits.
      duration: 10_000,
      action: {
        label: t("undo"),
        onClick: () => {
          // Only into the same medicine, wherever the list has got to, and
          // only while the form can still be edited.
          const write = latestUpdate.current;
          if (!rowKey || !write || latestDisabled.current) return;
          const now = latest.current.findIndex(
            (entry) => entry.row_key === rowKey,
          );
          const current = latest.current[now];
          if (!current || current.id) return;
          const steps = [...current.dosage_instruction];
          steps.splice(step, 0, removed);
          write(now, {
            dosage_instruction: numberDosageSteps(steps),
            unconfirmed_period_indexes: [
              ...(current.unconfirmed_period_indexes ?? []).map((i) =>
                i >= step ? i + 1 : i,
              ),
              ...(wasUnconfirmed ? [step] : []),
            ],
          });
          setCard((card) => ({ ...card, step }));
          announce(t("dosage_step_restored", { number: step + 1 }));
        },
      },
    });
    announce(t("dosage_step_removed", { number: step + 1, name }));
  };

  /** The bound of the dose before `step`, which a day range or dates continue. */
  const previousBounds = (step: number) =>
    getTimingBounds(medication?.dosage_instruction[step - 1]?.timing?.repeat);

  const openField = (field: MobileField, step: number) => {
    const instruction = medication?.dosage_instruction[step];
    if (field === "duration") {
      openDrawer({
        kind: "duration",
        step,
        view: initialDurationView(
          getTimingBounds(instruction?.timing?.repeat),
          previousBounds(step),
        ),
      });
    } else if (field === "administration") {
      openDrawer({ kind: "administration", step, view: "menu" });
    } else {
      openDrawer({ kind: field, step });
    }
  };

  /** Moves a guided step on, or closes the drawer when it was the last. */
  const advance = (
    kind: MobileField,
    step: number,
    instruction: MedicationRequestDosageInstruction,
  ) => {
    const next = nextGuidedStep(kind, instruction);
    if (!next) return closeDrawer();
    if (next === "duration") {
      setDrawer({
        kind: "duration",
        step,
        guided: true,
        view: initialDurationView(
          getTimingBounds(instruction.timing?.repeat),
          previousBounds(step),
        ),
      });
    } else {
      setDrawer({ kind: next, step, guided: true } as DrawerState);
    }
  };

  const back = (
    kind: MobileField,
    step: number,
    instruction: MedicationRequestDosageInstruction,
  ) => {
    const previous = previousGuidedStep(kind, instruction);
    if (previous)
      setDrawer({ kind: previous, step, guided: true } as DrawerState);
  };

  // ─── Drawers ────────────────────────────────────────────────────────────
  const renderDrawer = () => {
    if (!drawer || !medication || index === null) return null;
    const name = displayMedicationName(medication);
    const locked = !!medication.id || !!disabled;

    if (drawer.kind === "intent") {
      return (
        <>
          <MobileDrawerHeader title={t("intent")} description={name} />
          <div
            className={cn(
              drawerList,
              "mx-auto w-full max-w-lg overflow-y-auto pb-4",
            )}
          >
            <MobileOptionList
              label={t("intent")}
              value={medication.intent}
              options={MEDICATION_REQUEST_INTENT.map((intent) => ({
                value: intent,
                label: t(intent),
              }))}
              onSelect={(intent) => {
                if (!locked)
                  update({ intent: intent as MedicationRequestIntent });
                closeDrawer();
              }}
            />
          </div>
        </>
      );
    }

    if (drawer.kind === "authoredOn") {
      return (
        <MobileAuthoredOnPanel
          key={drawerKey}
          description={name}
          value={medication.authored_on}
          onClose={closeDrawer}
          onPick={(authored_on) => {
            if (!locked && authored_on !== medication?.authored_on) {
              update({ authored_on });
            }
            closeDrawer();
          }}
        />
      );
    }

    const { step } = drawer;
    const instruction = medication.dosage_instruction[step];
    if (!instruction) return null;
    const prefix = `dosage_instruction[${step}]`;
    const description =
      medication.dosage_instruction.length > 1
        ? `${name} · ${t("dosage_step_number", { number: step + 1 })}`
        : name;
    const guided = "guided" in drawer && !!drawer.guided;
    const fieldError = (field: string) => {
      const message = errorFor(`${prefix}.${field}`);
      return message ? <FieldError>{message}</FieldError> : undefined;
    };

    switch (drawer.kind) {
      case "dose":
        return (
          <MobileDosePanel
            key={drawerKey}
            dosageInstruction={instruction}
            description={description}
            onChange={(updates) => updateStep(step, updates)}
            doneLabel={guided ? t("next") : t("done")}
            onDone={() =>
              guided ? advance("dose", step, instruction) : closeDrawer()
            }
            error={fieldError("dose")}
          />
        );
      case "frequency":
        return (
          <MobileFrequencyPanel
            key={`${drawerKey}-frequency`}
            dosageInstruction={instruction}
            defaultDuration={step === 0}
            description={description}
            onChange={(updates) => updateStep(step, updates)}
            onPicked={(updates) =>
              guided
                ? advance("frequency", step, { ...instruction, ...updates })
                : closeDrawer()
            }
            onBack={
              guided ? () => back("frequency", step, instruction) : undefined
            }
            error={fieldError("frequency")}
          />
        );
      case "reason": {
        const last = guided && !nextGuidedStep("reason", instruction);
        return (
          <>
            <MobileDrawerHeader
              title={t("reason_for_sos")}
              description={description}
              onBack={
                guided ? () => back("reason", step, instruction) : undefined
              }
              backLabel={t("back")}
            />
            <MobileValueSetPicker
              key={`${drawerKey}-reason`}
              system="system-as-needed-reason"
              mode="single"
              searchLabel={t("select_sos_reason")}
              selected={
                instruction.as_needed_for ? [instruction.as_needed_for] : []
              }
              onPick={(code) => {
                updateStep(step, { as_needed_for: code });
                // One reason: picking it is the answer, as with frequency.
                if (guided) advance("reason", step, instruction);
                else closeDrawer();
              }}
            />
            <MobilePickFooter
              status={instruction.as_needed_for?.display}
              onClear={() => updateStep(step, { as_needed_for: undefined })}
              clearDisabled={!instruction.as_needed_for}
              doneLabel={guided && !last ? t("next") : t("done")}
              onDone={() =>
                guided ? advance("reason", step, instruction) : closeDrawer()
              }
            />
          </>
        );
      }
      case "duration": {
        const issue = getCopiedPeriodIssue(medication, step);
        return (
          <MobileDurationPanel
            key={`${drawerKey}-duration`}
            value={getTimingBounds(instruction.timing?.repeat)}
            previous={previousBounds(step)}
            view={drawer.view}
            onViewChange={(view) => setDrawer({ ...drawer, view })}
            description={description}
            onBack={
              guided ? () => back("duration", step, instruction) : undefined
            }
            onPick={(next) => {
              updateStep(step, durationToDosageUpdates(instruction, next), {
                unconfirmed_period_indexes: unconfirmedAfterDurationPick(
                  medication,
                  step,
                  next,
                ),
              });
              closeDrawer();
            }}
            onClose={closeDrawer}
            error={fieldError("duration")}
            warning={
              issue && !errorFor(`${prefix}.duration`) ? (
                <p className="text-sm text-warning-700 dark:text-warning-400">
                  {t(issue)}
                </p>
              ) : undefined
            }
          />
        );
      }
      case "instructions": {
        const current = instruction.additional_instruction ?? [];
        return (
          <>
            <MobileDrawerHeader
              title={t("instructions")}
              description={description}
            />
            <MobileValueSetPicker
              key={`${drawerKey}-instructions`}
              system="system-additional-instruction"
              mode="multi"
              searchLabel={t("select_additional_instructions")}
              selected={current}
              onPick={(code) =>
                !current.some((entry) => entry.code === code.code) &&
                updateStep(step, { additional_instruction: [...current, code] })
              }
              onUnpick={(code) =>
                updateStep(step, {
                  additional_instruction: current.filter(
                    (entry) => entry.code !== code.code,
                  ),
                })
              }
            />
            <MobilePickFooter
              status={t("selected_count", { count: current.length })}
              onClear={() => updateStep(step, { additional_instruction: [] })}
              clearDisabled={!current.length}
              onDone={closeDrawer}
            />
          </>
        );
      }
      case "administration": {
        if (drawer.view !== "menu") {
          const field = drawer.view;
          const config = ADMINISTRATION[field];
          const value = instruction[field];
          return (
            <>
              <MobileDrawerHeader
                title={t(config.label)}
                description={description}
                onBack={() => setDrawer({ ...drawer, view: "menu" })}
                backLabel={t("back")}
              />
              <MobileValueSetPicker
                key={`${drawerKey}-${field}`}
                system={config.system}
                mode="single"
                count={field === "method" ? 20 : undefined}
                searchLabel={t(config.search)}
                selected={value ? [value] : []}
                onPick={(code) => {
                  updateStep(step, { [field]: code });
                  setDrawer({ ...drawer, view: "menu" });
                }}
              />
            </>
          );
        }
        return (
          <>
            <MobileDrawerHeader
              title={t("route_site_method")}
              description={description}
            />
            <div className="mx-auto flex w-full max-w-lg flex-col overflow-y-auto px-4">
              {(["route", "site", "method"] as const).map((field) => (
                <MobileSettingRow
                  key={field}
                  label={t(ADMINISTRATION[field].label)}
                  value={instruction[field]?.display}
                  placeholder={t("not_specified")}
                  onClick={() => setDrawer({ ...drawer, view: field })}
                />
              ))}
              <Separator />
            </div>
            <MobilePickFooter onDone={closeDrawer} />
          </>
        );
      }
    }
  };

  const tallDrawer = drawer?.kind !== "intent";

  const stepDrawer = (
    <Drawer open={drawerOpen} onOpenChange={(open) => !open && closeDrawer()}>
      <DrawerContent
        height={tallDrawer ? "child" : "auto"}
        // Opened from the search (now closed), it returns to the card's name.
        finalFocus={() => {
          const opener = drawerReturn.current;
          drawerReturn.current = null;
          if (opener?.isConnected) return opener;
          return document.getElementById(titleId) ?? true;
        }}
      >
        {renderDrawer()}
      </DrawerContent>
    </Drawer>
  );

  const search = (
    <MobileMedicationSearch
      open={searchOpen}
      onOpenChange={setSearchOpen}
      hasMedications={medications.length > 0}
      facilityId={facilityId}
      isProductListed={(product) => productIndex(product) >= 0}
      isCodeListed={(code) => codeIndex(code) >= 0}
      onPickProduct={pickProduct}
      onPickCode={pickCode}
    />
  );

  const addBar = canAdd && (
    <MobileAddBar
      placeholder={addPlaceholder}
      disabled={disabled}
      onActivate={() => setSearchOpen(true)}
    />
  );

  const startActionsRow = startActions && (
    <div className="grid auto-cols-fr grid-flow-col gap-2">{startActions}</div>
  );

  // "Requester for all entries" sets the medicines being prescribed now:
  // saved orders keep theirs. Shown while there are two or more to set.
  const newRowCount = medications.filter(isNewMedicationRow).length;
  const sharedRequester = sharedNewRowRequester(medications);

  const inactive = (entry: MedicationRequestCreate) =>
    INACTIVE_MEDICATION_STATUSES.includes(
      entry.status as (typeof INACTIVE_MEDICATION_STATUSES)[number],
    );

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {medications.length > 0 && (
        <div className="flex flex-col gap-2">
          <ul
            aria-label={t("medication")}
            className="bg-card flex flex-col overflow-hidden rounded-lg border"
          >
            {medications.map((entry, at) => (
              <li key={entry.row_key ?? entry.id ?? at}>
                {at > 0 && <Separator />}
                <MobileMedicationRow
                  id={rowId(at)}
                  medication={entry}
                  index={at}
                  flash={flashIndex === at}
                  errorFor={(fieldKey) => {
                    const error = errors?.find(
                      (item) =>
                        item.question_id === questionId &&
                        item.index === at &&
                        item.field_key === fieldKey,
                    );
                    return error
                      ? error.error || error.msg || t("field_required")
                      : undefined;
                  }}
                  onOpen={() => openCard(at)}
                />
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground px-1 text-sm">
            {t("tap_medication_to_edit")}
          </p>
        </div>
      )}
      {medications.length === 0 && addBar}
      {medications.length === 0 && startActionsRow}

      {(note || newRowCount > 1) && (
        <div className="bg-card flex flex-col gap-6 rounded-lg border px-2 py-1.5">
          {newRowCount > 1 && (
            <Field>
              <FieldLabel
                id={`${baseId}-requester-label`}
                htmlFor={`${baseId}-requester`}
              >
                {t("requester_for_all_entries")}
              </FieldLabel>
              <UserSelector
                selected={sharedRequester}
                onChange={onCopyRequesterToAll}
                placeholder={t("select_requester")}
                facilityId={facilityId}
                disabled={disabled}
                id={`${baseId}-requester`}
                aria-labelledby={`${baseId}-requester-label`}
              />
            </Field>
          )}
          {note}
        </div>
      )}

      {/* With medicines listed, the add field stays at the bottom of the
          screen while the list scrolls past, as on desktop. */}
      {medications.length > 0 && startActionsRow}
      {medications.length > 0 && addBar && (
        <StickyAddBar sticky>{addBar}</StickyAddBar>
      )}

      {!cardOpen && search}
      {!cardOpen && stepDrawer}

      <Drawer
        open={cardOpen}
        onOpenChange={(open) => !open && closeCard()}
        onOpenChangeComplete={(open) => {
          if (!open) {
            setShownIndex(null);
            setDrawer(null);
          }
        }}
      >
        <DrawerContent
          height="fixed"
          aria-labelledby={titleId}
          // A new medicine opens straight into its dose step, which takes
          // the focus; otherwise the card's title does.
          initialFocus={drawerOpen ? false : titleRef}
          finalFocus={() =>
            (index !== null && document.getElementById(rowId(index))) || true
          }
        >
          {medication && index !== null && (
            <MobileMedicationCard
              medication={medication}
              titleId={titleId}
              titleRef={titleRef}
              index={index}
              total={medications.length}
              onPrevious={() => openCard(index - 1)}
              onNext={() => openCard(index + 1)}
              swapKey={card.swap}
              readOnly={!!medication.id}
              disabled={disabled}
              inactive={inactive(medication)}
              errorFor={errorFor}
              openStep={openStep}
              onOpenStepChange={setOpenStep}
              onOpenField={openField}
              onOpenIntent={() => openDrawer({ kind: "intent" })}
              onOpenAuthoredOn={() => openDrawer({ kind: "authoredOn" })}
              onAddStep={addStep}
              onRemoveStep={removeStep}
              onUpdate={update}
              onBack={closeCard}
              onRemove={() => onRemove(index)}
              onAddToTemplate={
                onAddToTemplate ? () => onAddToTemplate(medication) : undefined
              }
              facilityId={facilityId}
              showCopyRequester={
                isNewMedicationRow(medication) && newRowCount > 1
              }
              onCopyRequesterToAll={onCopyRequesterToAll}
              footer={
                // Pinned under the card: add the next medicine, or finish.
                // Done closes the card like swiping down or "All medicines";
                // changes are already in the form, so none of them discards.
                <div className="bg-soft-background mx-auto grid w-full max-w-lg grid-cols-2 gap-2 border-t px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
                  {canAdd && (
                    <Button
                      type="button"
                      variant="outline"
                      size="xl"
                      disabled={disabled}
                      aria-haspopup="dialog"
                      aria-label={addPlaceholder}
                      onClick={() => setSearchOpen(true)}
                    >
                      <Plus aria-hidden="true" data-icon="inline-start" />
                      {t("add_another_short")}
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="xl"
                    className={canAdd ? undefined : "col-span-2"}
                    onClick={closeCard}
                  >
                    {t("done")}
                  </Button>
                </div>
              }
            />
          )}
          {cardOpen && search}
          {cardOpen && stepDrawer}
        </DrawerContent>
      </Drawer>

      <div className="sr-only" role="status" aria-live="polite">
        {announcement}
      </div>
    </div>
  );
}
