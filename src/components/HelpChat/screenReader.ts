import i18n from "i18next";

export type ControlKind =
  "button" | "link" | "tab" | "menu item" | "option" | "field" | "card";

/** Something on the screen to click or fill in, as the user sees it. */
export interface ScreenControl {
  /** For a field of a form: the part that holds its label and its inputs. */
  element: HTMLElement;
  kind: ControlKind;
  label: string;
  /** The heading it sits under. */
  heading: string;
  /** The part of the page it is in, when that says something. */
  region: string;
  /** What a click on it opens, when the page says so: a menu, a dialog. */
  opens: string;
  /** Set when it is open or showing already. */
  state: string;
  key: string;
  /** For a link found by where it goes: the path it opens. */
  href?: string;
  /** Greyed out: it is on the screen but cannot be used as things are. */
  isDisabled?: boolean;
  /** Not one control: a part of the page with several to choose from. */
  isGroup?: boolean;
  /** Every control of this name under its heading, when a list repeats it. */
  twins?: HTMLElement[];
  /** Its label is a record's name, which the model is not sent. */
  isNamed?: boolean;
  /** For a link with such a label: the page it opens. */
  opensPage?: string;
  /** It sits on a card: it is for that one entry. */
  isOnCard?: boolean;
}

const CLICKABLE =
  "button, a[href], [role='button'], [role='menuitem'], [role='menuitemradio'], [role='menuitemcheckbox'], [role='tab'], [role='link'], [role='option'], summary";
// What the app makes clickable without making it a button: a card, a row.
const CARD = "[class*='cursor-pointer']";
const FIELD =
  "input:not([type='hidden'], [type='checkbox'], [type='radio'], [type='file'], [type='submit'], [type='button']), textarea, select, [role='combobox'], [role='spinbutton'], [role='radiogroup'], [role='checkbox'], [role='switch']";
// What the app's forms put around one question: its label and its inputs.
const FIELD_PART = "[data-slot='form-item'], [data-question-id]";
const CHOICES = "[role='radiogroup']";
const TICK = "[role='checkbox'], [role='switch']";
const OVERLAY =
  "[role='dialog'], [role='menu'], [role='alertdialog'], [data-slot='popover-content']";
const HEADING =
  ":scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > [role='heading'], :scope > [data-slot='card-title'], :scope > * > h1, :scope > * > h2, :scope > * > h3, :scope > * > h4, :scope > * > [data-slot='card-title']";
// A popup that is closing stays in the page until its animation ends. A group
// that is folded shut is marked closed too, with its own button still showing.
const HIDDEN = "[aria-hidden='true'], [inert], [data-ending-style]";
const OWN_UI = "[data-help-chat], [data-sonner-toaster]";

const SIDE_MENU = "side menu";
const DISABLED = ":disabled, [aria-disabled='true']";
const DISABLED_STATE = "greyed out, cannot be used now";
// The button that opens the side menu where it is folded away.
const SIDE_MENU_BUTTON = "[data-sidebar='trigger']";
const SIDE_MENU_LINKS = "[data-sidebar='sidebar']";
// The class that names an icon, in the two sets of icons the app uses.
const ICON_CLASS = /^(?:lucide|care-[a-z])-(.+)$/;

// What the model is shown in place of a name. Its rules use these words.
const YOUR_NAME = "(your name)";
const A_NAME = "(a name)";
const nameOf = (kind: string) => `(the ${kind}'s name)`;

const MIN_VISIBLE_SIZE = 8;
const MAX_LABEL_LENGTH = 70;
const MAX_CONTROLS = 150;
const HEADING_SEARCH_DEPTH = 8;
// The longest run of words looked up as one translation.
const MAX_PHRASE_WORDS = 7;

export function isVisible(element: Element) {
  const { width, height } = element.getBoundingClientRect();
  if (width < MIN_VISIBLE_SIZE || height < MIN_VISIBLE_SIZE) return false;
  const style = getComputedStyle(element);
  return (
    style.visibility !== "hidden" &&
    style.display !== "none" &&
    !element.closest(HIDDEN)
  );
}

export const clean = (text: string) => text.replace(/\s+/g, " ").trim();

// What the control says, without the shortcut key shown inside it.
function labelOf(element: Element) {
  const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let label = "";
  while (texts.nextNode()) {
    if (!texts.currentNode.parentElement?.closest("kbd")) {
      label += `${texts.currentNode.textContent} `;
    }
  }
  return clean(
    clean(label) ||
      element.getAttribute("aria-label") ||
      element.getAttribute("title") ||
      "",
  );
}

// The label the page ties to an input: never what is typed in it.
function ownLabelOf(element: HTMLElement) {
  const labelled = element
    .getAttribute("aria-labelledby")
    ?.split(" ")
    .map((id) => document.getElementById(id))
    .find((label) => label && label !== element);
  return clean(
    (element as HTMLInputElement).labels?.[0]?.textContent ||
      labelled?.textContent ||
      element.getAttribute("aria-label") ||
      "",
  );
}

// The label of one part of a form: the first one shown that is not a choice's.
function partLabelOf(part: Element) {
  const label = [...part.querySelectorAll("label")].find(
    (candidate) => isVisible(candidate) && !candidate.closest(CHOICES),
  );
  return clean(label?.textContent ?? "");
}

/**
 * A field as the user sees it: the smallest piece of its part of the form
 * that holds a label with the input (a date typed in three boxes is one
 * field, a question with three labelled inputs is three), or the input alone.
 */
function fieldOf(element: HTMLElement) {
  const near = element.closest<HTMLElement>(FIELD_PART);
  // A box to tick is one choice of its part: the label beside it is not the
  // question.
  for (
    let piece = element.matches(TICK) ? near : element.parentElement;
    piece && near?.contains(piece);
    piece = piece.parentElement
  ) {
    const label = partLabelOf(piece);
    if (label) return { element: piece, label };
  }
  const own = ownLabelOf(element);
  if (own) return { element, label: own };
  for (
    let part = near?.parentElement?.closest<HTMLElement>(FIELD_PART);
    part;
    part = part.parentElement?.closest<HTMLElement>(FIELD_PART)
  ) {
    const label = partLabelOf(part);
    if (label) return { element: part, label };
  }
  return { element, label: clean(element.getAttribute("placeholder") ?? "") };
}

function kindOf(element: Element): ControlKind {
  if (element.matches(FIELD)) return "field";
  const role = element.getAttribute("role") ?? "";
  if (role === "tab") return "tab";
  if (role.startsWith("menuitem")) return "menu item";
  if (role === "option") return "option";
  if (element.tagName === "A" || role === "link") return "link";
  return element.matches(CLICKABLE) ? "button" : "card";
}

// The nearest heading above the control in the page.
function headingOf(element: Element) {
  let node: Element = element;
  for (let depth = 0; depth < HEADING_SEARCH_DEPTH; depth++) {
    const parent = node.parentElement;
    if (!parent || node === document.body) break;
    const heading = [...parent.querySelectorAll(HEADING)]
      .filter(
        (candidate) =>
          !candidate.contains(element) &&
          isVisible(candidate) &&
          candidate.compareDocumentPosition(element) &
            Node.DOCUMENT_POSITION_FOLLOWING,
      )
      .at(-1);
    if (heading) return clean(heading.textContent ?? "").slice(0, 50);
    node = parent;
  }
  return "";
}

function opensOf(element: Element) {
  const popup = element.getAttribute("aria-haspopup");
  if (popup === "menu" || popup === "dialog") return popup;
  if (popup && popup !== "false") return "list";
  // A group folded shut: its button shows what is under it.
  return element.matches("button") &&
    element.getAttribute("aria-expanded") === "false"
    ? "group"
    : "";
}

// A button that is only a picture has no words: the name of its icon stands in.
function iconOf(element: Element) {
  for (const name of element.querySelector("svg")?.classList ?? []) {
    const icon = name.match(ICON_CLASS)?.[1];
    if (icon) return icon.replace(/-/g, " ");
  }
  return "";
}

// A section that is open closes on a click; a tab that is showing does nothing.
function stateOf(element: Element, kind: ControlKind) {
  if (kind === "tab") {
    return element.getAttribute("aria-selected") === "true"
      ? "showing now"
      : "";
  }
  return kind === "button" && element.getAttribute("aria-expanded") === "true"
    ? "open now"
    : "";
}

// Only the app's own side menu: any other side panel can name a patient.
function regionOf(element: Element) {
  if (element.closest(SIDE_MENU_LINKS)) return SIDE_MENU;
  if (element.closest("header")) return "top bar";
  return "";
}

const normalize = (text: string) =>
  clean(text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " "));

// The names of the signed-in user, as the app shows them.
let ownNames: string[] = [];

/** Call with the signed-in user's names: the model is never sent them. */
export function noteOwnNames(names: string[]) {
  ownNames = names.map(normalize).filter(Boolean);
}

function showsOwnName(label: string) {
  const words = ` ${normalize(label)} `;
  return ownNames.some((name) => words.includes(` ${name} `));
}

interface OpenName {
  name: string;
  /** What the record is: patient, facility, location. */
  kind: string;
}

let openNames: () => OpenName[] = () => [];

/** Call with what tells the names of the records open on the page. */
export function noteOpenNames(find: () => OpenName[]) {
  openNames = find;
}

let pageOfLink: (href: string) => string = () => "";

/** Call with what tells the page of the user's list that a link opens. */
export function noteLinkPages(find: (href: string) => string) {
  pageOfLink = find;
}

const phrasesByLanguage = new Map<string, Set<string>>();

// Every text the app itself can show, in the language it is in.
function appPhrases() {
  const language = i18n.language;
  let phrases = phrasesByLanguage.get(language);
  if (!phrases) {
    phrases = new Set<string>();
    for (const bundle of Object.values(
      i18n.getDataByLanguage(language) ?? {},
    )) {
      for (const value of Object.values(bundle)) {
        if (typeof value === "string" && !value.includes("{{")) {
          phrases.add(normalize(value));
        }
      }
    }
    if (phrases.size) phrasesByLanguage.set(language, phrases);
  }
  return phrases;
}

/**
 * Whether a label is made of the app's own words. A label that is not (a
 * patient's name, a record's title) is left out of what the model is shown.
 */
function isAppText(label: string, phrases: Set<string>) {
  const words = normalize(label)
    .split(" ")
    .filter((word) => word && !/^\d+$/.test(word));
  if (!words.length) return false;
  const reachable = [true];
  for (let end = 1; end <= words.length; end++) {
    reachable[end] = false;
    for (
      let start = Math.max(0, end - MAX_PHRASE_WORDS);
      start < end && !reachable[end];
      start++
    ) {
      reachable[end] =
        reachable[start] && phrases.has(words.slice(start, end).join(" "));
    }
  }
  return reachable[words.length];
}

/**
 * The page's own name: its title in the tab, without the app's after it, if
 * it is in the app's own words. A title can name a patient or a user.
 */
export function pageName() {
  const name = document.title.split("|")[0].trim();
  return isAppText(name, appPhrases()) ? name : "";
}

/** The dialog or menu a control is in, or the page. */
export const layerOf = (element: Element) =>
  element.closest(OVERLAY) ?? document.body;

function topOverlay() {
  const open = [...document.querySelectorAll(OVERLAY)].filter(
    (overlay) => isVisible(overlay) && !overlay.closest(OWN_UI),
  );
  return open
    .filter(
      (overlay) =>
        !open.some((other) => other !== overlay && other.contains(overlay)),
    )
    .at(-1);
}

interface ReadOptions {
  /** The root is an open dialog or menu. */
  isOverlay: boolean;
  /** Leave out labels that are a record's and not the app's. */
  appTextOnly: boolean;
  limit: number;
}

function read(root: Element, { isOverlay, appTextOnly, limit }: ReadOptions) {
  const phrases = appPhrases();
  const controls = new Map<string, ScreenControl>();
  const cards: Element[] = [];
  const open = appTextOnly
    ? openNames().map(({ name, kind }) => ({ name: normalize(name), kind }))
    : [];

  for (const found of root.querySelectorAll<HTMLElement>(
    `${CLICKABLE}, ${FIELD}, ${CARD}`,
  )) {
    if (controls.size >= limit) break;
    if (
      !isVisible(found) ||
      found.closest(OWN_UI) ||
      // The choices of a field are read with the field.
      found.parentElement?.closest(CHOICES)
    ) {
      continue;
    }
    const isDisabled = found.matches(DISABLED);
    const kind = kindOf(found);
    const field = kind === "field" ? fieldOf(found) : undefined;
    const element = field?.element ?? found;
    const words = (field?.label ?? labelOf(found)).slice(0, MAX_LABEL_LENGTH);
    // A card counts when nothing around it or in it is the control already.
    if (
      !found.matches(`${CLICKABLE}, ${FIELD}`) &&
      (found.matches("label") ||
        found.parentElement?.closest(`${CLICKABLE}, ${CARD}`) ||
        found.querySelector(FIELD) ||
        [...found.querySelectorAll(CLICKABLE)].some(
          (inner) => labelOf(inner).slice(0, MAX_LABEL_LENGTH) === words,
        ))
    ) {
      continue;
    }
    const icon = words ? "" : iconOf(found);
    // The button with the user's own name is called that, not by the name.
    const isOwn = kind !== "field" && showsOwnName(words);
    const label = isOwn ? YOUR_NAME : words || (icon && `(${icon} icon)`);
    if (!label) continue;
    // A row that is one big link around its own button says the same twice.
    const outer = found.parentElement?.closest(CLICKABLE);
    if (
      outer &&
      root.contains(outer) &&
      labelOf(outer).slice(0, MAX_LABEL_LENGTH) === label
    ) {
      continue;
    }

    // Choices in an open list (forms, wards) and the questions of a form are
    // the hospital's own words; any other label that is not the app's is a
    // record's.
    // The side menu names the hospital's wards and units, never a patient.
    const isChoice = isOverlay && (kind === "option" || kind === "menu item");
    const region = regionOf(found);
    const isNamed =
      appTextOnly &&
      kind !== "field" &&
      !icon &&
      !isOwn &&
      !isChoice &&
      region !== SIDE_MENU &&
      phrases.size > 0 &&
      !isAppText(label, phrases);
    // The name is never sent: that it is there is, with the page it opens.
    const opensPage =
      isNamed && kind === "link"
        ? pageOfLink(found.getAttribute("href") ?? "")
        : "";
    // A page number, or a name on something greyed out, says nothing.
    if (
      isNamed &&
      (isDisabled ||
        !/\p{L}/u.test(label) ||
        (!opensPage && kind !== "button" && kind !== "card"))
    ) {
      continue;
    }

    const isOnCard = cards.some((card) => card.contains(found));
    if (kind === "card") cards.push(found);
    const above = headingOf(element);
    // The name of a record open on the page is told as whose it is.
    const said = ` ${normalize(label)} `;
    const owner =
      isNamed && open.find(({ name }) => name && said.includes(` ${name} `));
    const named = owner ? nameOf(owner.kind) : A_NAME;
    const shown = isNamed ? named : label;
    // The entries of one list are made alike, whatever heading is nearest.
    const key = isNamed
      ? `${kind}|${shown}|${opensPage}|${found.tagName}.${found.className}`
      : `${kind}|${label}|${above}`;
    const known = controls.get(key);
    if (known) {
      // The same name again: a list has it once for each entry.
      if (known.element !== element) {
        known.twins = [...(known.twins ?? [known.element]), element];
      }
      continue;
    }
    controls.set(key, {
      element,
      kind,
      label: shown,
      isNamed,
      opensPage,
      // A heading can name a patient as well: the key alone keeps it.
      heading:
        appTextOnly && phrases.size && !isAppText(above, phrases) ? "" : above,
      region,
      opens: opensOf(found),
      state: isDisabled ? DISABLED_STATE : stateOf(found, kind),
      key,
      isDisabled,
      isOnCard,
    });
  }
  return [...controls.values()];
}

/**
 * What the user can click or fill in right now: the open dialog or menu if
 * there is one, otherwise the page. Read from the page as it is shown, so it
 * covers every screen, plugin and form without a list of them.
 */
export function readScreen(): ScreenControl[] {
  const overlay = topOverlay();
  return read(overlay ?? document.body, {
    isOverlay: !!overlay,
    appTextOnly: true,
    limit: MAX_CONTROLS,
  });
}

/**
 * Everything in one form, or on the screen when the page has no form element
 * around its fields. Not for the model: record labels are kept.
 */
export function readForm(form: Element | null | undefined): ScreenControl[] {
  const overlay = topOverlay();
  return read(form ?? overlay ?? document.body, {
    isOverlay: !!overlay,
    appTextOnly: false,
    limit: Infinity,
  }).filter((control) => !control.region);
}

/**
 * Every link on the screen with the path it opens. Not for the model: record
 * labels are kept.
 */
export function readLinks(): ScreenControl[] {
  const root = topOverlay() ?? document.body;
  return [...root.querySelectorAll<HTMLAnchorElement>("a[href]")]
    .filter(
      (link) =>
        isVisible(link) &&
        !link.closest(OWN_UI) &&
        link.origin === window.location.origin &&
        link.target !== "_blank" &&
        link.getAttribute("aria-disabled") !== "true",
    )
    .map((link): ScreenControl => {
      const label = labelOf(link).slice(0, MAX_LABEL_LENGTH);
      const heading = headingOf(link);
      return {
        element: link,
        kind: "link",
        label,
        heading,
        region: regionOf(link),
        opens: "",
        state: "",
        key: `link|${label}|${heading}`,
        href: link.pathname,
      };
    });
}

// The smallest part of the page that holds all of these. Nothing when only
// the whole page holds them.
function partAround(elements: HTMLElement[]) {
  let part = elements[0]?.parentElement;
  while (part && !elements.every((element) => part?.contains(element))) {
    part = part.parentElement;
  }
  return part && !part.querySelector(SIDE_MENU_LINKS) ? part : undefined;
}

/**
 * The part of the page that holds all of these links, as one thing to point
 * at when the user is to choose among them.
 */
export function partHolding(links: ScreenControl[]): ScreenControl | undefined {
  const part = partAround(links.map((link) => link.element));
  if (!part) return undefined;
  const heading = headingOf(part);
  return {
    element: part,
    kind: "link",
    label: "",
    heading,
    region: "",
    opens: "",
    state: "",
    key: `part|${heading}`,
    isGroup: true,
  };
}

/**
 * What to point at for a control: itself, or when a list repeats it for each
 * entry, the part of the page that holds them all. Which entry is the user's
 * to choose.
 */
export function choiceOf(control: ScreenControl): ScreenControl {
  const part = control.twins && partAround(control.twins);
  return part ? { ...control, element: part, isGroup: true } : control;
}

function sideMenuButton() {
  const button = document.querySelector<HTMLElement>(SIDE_MENU_BUTTON);
  return button && isVisible(button) ? button : undefined;
}

const isSideMenuOpen = () =>
  readLinks().some((link) => link.element.closest(SIDE_MENU_LINKS));

/** Whether the app's side menu is on the screen, open or folded away. */
export const hasSideMenu = () => !!sideMenuButton() || isSideMenuOpen();

/**
 * The button that opens the app's side menu, when the menu is folded away: on
 * a phone, or where the user has closed it.
 */
export function sideMenuOpener(): ScreenControl | undefined {
  const button = sideMenuButton();
  // Behind an open dialog the button cannot be clicked.
  if (!button || topOverlay() || isSideMenuOpen()) return undefined;
  const label = labelOf(button);
  const heading = headingOf(button);
  return {
    element: button,
    kind: "button",
    label,
    heading,
    region: regionOf(button),
    opens: "",
    state: "",
    key: `button|${label}|${heading}`,
  };
}

/** Whether a field is a box to tick or a switch: clicked, not filled in. */
export const isTick = (control: ScreenControl) =>
  control.kind === "field" &&
  !control.element.matches(`${FIELD}:not(${TICK})`) &&
  !control.element.querySelector(`${FIELD}:not(${TICK})`) &&
  (control.element.matches(TICK) || !!control.element.querySelector(TICK));

/** The same control on the screen as it is now, if it is still there. */
export function findOnScreen(control: ScreenControl) {
  if (control.href) {
    return readLinks().find((link) => link.href === control.href);
  }
  const form = control.element.closest("form");
  const controls = form?.isConnected ? readForm(form) : readScreen();
  const found = controls.find((candidate) => candidate.key === control.key);
  return found && control.isGroup ? choiceOf(found) : found;
}
