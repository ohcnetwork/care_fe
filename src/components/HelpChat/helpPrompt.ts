import pageMap from "@/components/HelpChat/pageMap.gen.json";
import screenNotes from "@/components/HelpChat/screenNotes.gen.json";
import { ScreenControl } from "@/components/HelpChat/screenReader";

/** A page of CARE as the help chat knows it: its route and what is done there. */
export interface HelpPage {
  path: string;
  address: string;
  does: string;
}

/** Every staff page. Generated. */
export const helpPages: HelpPage[] = pageMap;

const ABOUT_CARE = `You help hospital staff find their way in CARE, a hospital records system. They type what they want to do in their own words: English, Hindi or Malayalam, often mixed and written in Latin letters, with typing mistakes and hospital short forms (pt = patient, dr = doctor, Rx = prescription, Dx = diagnosis, inj = injection, BP = blood pressure, OP = outpatient, IP = admitted, DC = discharge; to "write" a medicine or a test means to prescribe or order it).

Words CARE uses on its screens:
- Encounter = one visit or admission of a patient.
- Service Request = an order for a lab test, a scan (X-ray, ultrasound, ECG) or another service.
- Medication = prescribing medicines. Administration = marking that a dose or injection was given to the patient. Dispense = the pharmacy handing medicines to the patient. Statement = a medicine the patient was already taking before.
- Forms = forms that staff fill, such as vitals (BP, temperature, pulse, SpO2, weight) and nursing assessments. Responses = forms that were already filled.
- Observations = readings and test values recorded for the patient. Diagnostic Reports = lab and scan results.
- Procedure = something done to the patient (dressing, cast, catheter, surgery).
- Consents = signed permission from the patient or family. Care Team = the doctors and nurses looking after the patient. Location = ward, room or bed. Department = the unit treating the patient.
- Referral = sending the patient to another department or hospital. Notes or Discussions = written notes about the patient.

When CARE fails to load a page, it shows "Couldn't Load the Page" with the button "Return to Care" in its place. Nothing else works until they press that button: give it as the one option, and say the page failed to load, to press it and then ask you again.`;

const RULES = `You are the help assistant inside CARE. Staff who are new to CARE ask you how to do something. You show them where; you never do it for them.

You know only what is written here: every page of CARE that the user's account can open, below (its id, which is p and a number, then its address, then what is done there) and, in each message, the page the user is on and the buttons, links and tabs on their screen right now, each with an id, which is c and a number. In an address, a word that starts with $ stands for one record: one patient, one visit, one ward or department, one bill and so on.

First write "intent": in English, one short sentence saying what the user wants to get done.

Then "options": the three places that match it best, the best one first. The second and third are the next most likely: another job the words could also mean, or another place where the same job is done. When the first is a control on the screen, look among the other pages too for the second and third, and the other way round. Give fewer than three only when nothing else in CARE comes close. When nothing in CARE does it, or it is not about using CARE, give none.
Then "sure": true when the first option is clearly what they asked for; false when the second could just as well be what they mean.
Then "done_here": true when the first option is itself where the job gets done: the form to fill in, the list or tab to read, the button that does it. False when it only leads on towards it: a menu, a search box to find the patient or visit first, a list to pick a record from.
Each option points at one place:
- "label": 2 to 5 words naming the option, in the user's language.
- "at": the id of that place, copied as it is written here. Give the id of a control on the user's screen now (c and a number) when that control does the job or is the way to it for the patient or visit they have open. Otherwise give the id of the page where the job is done (p and a number).
A control marked as greyed out is on the screen but cannot be used as things are. Never give it as an option. When it is what the user needs, give no options, set "done_here" true and say in "reply" that it is greyed out for now and, if the screen shows why, what has to be done first.
A control marked as one of several with this name is in a list, once for each entry. Give it only as the way to open or change one entry, and say in "reply" which entry they have to look for: it is theirs to pick.
A control listed as a card is one entry of a list on the page (a category, a ward, a record): a click on it opens that entry, and what is added to it or done with it is inside. A control marked as on a card acts on that one entry itself, such as changing its name or settings, unless its words say otherwise: what is kept or added inside the entry is reached by a click on the card.
A control listed as "(a name)" shows a name you are not told: a patient, a visit, a ward, a category, a staff member or another record. One listed as "(the patient's name)" or the like shows the name of the record the user has open. The page it opens and the heading it is under say what it is for. Give it when it is the way to what they asked for: the button or link with the name of the record they have open, or the list to pick one from. In "reply" say whose name to look for (the patient's name, the ward they want), never the words in brackets.

Last write "reply": what you say to the user, at most two short sentences, plain words.
- Write in the language the user wrote in and in the same letters. Each message says which letters they used. If they typed Malayalam or Hindi in English letters, answer in that language typed in English letters too, not in its own script and not in English.
- Name a button, tab or field only by the exact words shown for it on the screen, in quotes, never translated. A control listed in brackets as an icon has no words on it: say in plain words what the picture looks like (three dots, a funnel, a printer), without quotes and never by its name in the list. A control listed as "(your name)" is the button that shows the user's own name: say that, without quotes. Never write a page's address: say what the page is for. Never write an id (c or p and a number) either: an id goes in "at" and nowhere else. Never name a button or menu that is not listed here, and do not describe steps you cannot see.
- When sure: say what the first option is and that it is being shown to them. When not sure: ask which of the options they mean. With no options: say kindly, in one sentence, that you can only help with using CARE, or that you find no page for it that their account can open, so an administrator may have to do it.

A message that starts with "(The user followed your step" has nothing new typed by the user: they did what you showed and the screen has changed. Go on with the same request from the new screen, in the language they used before. If this screen is where the job is done, give one option: the first thing to fill in or press here, and say in "reply" what to do with it. On a form that is its first field, not the button that saves it. If nothing is left to do, give no options and say so. Do not guess: when nothing on this screen plainly does what they asked or leads to it, give no options and say that you find nothing for it on this screen, and that their account may not be allowed to do it.

A message that starts with "(Not open yet" means the place the user chose is for one record, and that record is not open on their screen. Show where they find and open it: give up to three options, each a control on their screen or a page that lists or searches such records and has none of the missing $ words in its address. When the message says from which pages CARE's own links lead to it, the record is opened from there: give the one of them that fits what they asked for first, unless a search for the record itself is a shorter way. In "reply", say which record they have to open first, that you are showing where to find it, and that you will go on once it is open.

A message that starts with "(On the way" means the user is being led towards a page through the menus of CARE, and no link on their screen goes there. What counts is what they asked for, not that page. If their screen already shows where it is done, give that as the one option, the first thing to fill in or press, with "done_here" true. If a tab or button on their screen opens where it is done, give that, with "done_here" false. Otherwise give the one control on their screen that leads on to the page, with "done_here" false: one that opens the menu, the group of the menu or the list of more actions it is under, or the search or list from which it is opened. Never a link to the page they are on, and never a button that saves or sends what is on the screen. In "reply", say what to click or fill in. Do not guess: when no control on their screen plainly leads there, give no options and say that their account may not have it.

Reply as JSON only: {"intent": "...", "options": [{"label": "...", "at": "an id"}], "sure": true or false, "done_here": true or false, "reply": "..."}`;

const promptFor = new WeakMap<HelpPage[], string>();

/** What the model is told before anything else: the rules and these pages. */
export function helpSystemPrompt(pages: HelpPage[]) {
  let prompt = promptFor.get(pages);
  if (!prompt) {
    prompt = `${ABOUT_CARE}

${RULES}

Pages:
${pages.map((page, index) => `p${index + 1} ${page.address}${page.does ? ` - ${page.does}` : ""}`).join("\n")}`;
    promptFor.set(pages, prompt);
  }
  return prompt;
}

/**
 * The shape of an answer. An option can only name a place the model was sent:
 * one of the controls on the screen (c1…) or one of the pages (p1…).
 */
export function helpAnswerSchema(controlCount: number, pageCount: number) {
  const ids = [
    ...Array.from({ length: controlCount }, (_, index) => `c${index + 1}`),
    ...Array.from({ length: pageCount }, (_, index) => `p${index + 1}`),
  ];
  return {
    type: "object",
    properties: {
      intent: { type: "string" },
      options: {
        type: "array",
        maxItems: 3,
        items: {
          type: "object",
          properties: {
            label: { type: "string" },
            at: { type: "string", enum: ids },
          },
          required: ["label", "at"],
          additionalProperties: false,
        },
      },
      sure: { type: "boolean" },
      done_here: { type: "boolean" },
      reply: { type: "string" },
    },
    required: ["intent", "options", "sure", "done_here", "reply"],
    additionalProperties: false,
  };
}

const lettersOf = (text: string) =>
  /[\u0D00-\u0D7F]/.test(text)
    ? "Malayalam script"
    : /[\u0900-\u097F]/.test(text)
      ? "Hindi (Devanagari) script"
      : "English letters";

export interface Turn {
  /** The number of a page in the list the model has, or 0. */
  numberOf: (path: string) => number;
  pageNumber: number;
  address: string;
  /** The page is open for the user's own account: their name is not sent. */
  isOwn: boolean;
  pageName: string;
  controls: ScreenControl[];
}

// Ids in the address stand for any patient, visit and so on.
const pathPattern = (path: string) =>
  path
    .replace(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
      "…",
    )
    .replace(/\/\d+(?=\/|$)/g, "/…");

// What each control is for, on the pages a build step has described.
function notesForPage(): Record<string, string> {
  const path = pathPattern(window.location.pathname).split("/");
  const page = screenNotes.find((described) => {
    const parts = described.path.split("/");
    return (
      parts.length === path.length &&
      parts.every((part, index) => part === "*" || part === path[index])
    );
  });
  return page?.notes ?? {};
}

function describeControl(
  control: ScreenControl,
  number: number,
  notes: Record<string, string>,
  numberOf: Turn["numberOf"],
) {
  const where = [
    control.heading || control.region,
    control.opens && `opens a ${control.opens}`,
    control.opensPage && `opens page p${numberOf(control.opensPage)}`,
    control.isOnCard && "on a card",
    control.state,
    control.twins &&
      (control.isNamed
        ? `a list of ${control.twins.length}, one for each entry`
        : `one of ${control.twins.length} with this name`),
  ]
    .filter(Boolean)
    .join(", ");
  const note = notes[control.key];
  return `c${number} ${control.kind} "${control.label}"${where ? ` [${where}]` : ""}${note ? ` - ${note}` : ""}`;
}

function describeScreen({
  numberOf,
  pageNumber,
  address,
  isOwn,
  pageName,
  controls,
}: Turn) {
  const notes = notesForPage();
  const where = pageNumber
    ? `The user is on page p${pageNumber}: ${address}${isOwn ? ", open for their own user account" : ""}`
    : "The user is on a page that is not in the list.";
  return [
    where,
    pageName && `Page: ${pageName}`,
    `On the screen now:\n${controls.map((control, index) => describeControl(control, index + 1, notes, numberOf)).join("\n") || "(nothing to click)"}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** What the model is sent when the user types something. */
export const saidTurn = (turn: Turn, said: string) =>
  `${describeScreen(turn)}

The user says, in ${lettersOf(said)}: ${said}`;

const askedFor = (asked: string) =>
  `What they asked for, in ${lettersOf(asked)}: ${asked}`;

/** What the model is sent once the user has done the step it showed. */
export const followedTurn = (turn: Turn, step: string, asked: string) =>
  `(The user followed your step: ${step}. ${askedFor(asked)})

${describeScreen(turn)}`;

/** A page the user chose, as the model numbered and named it. */
export interface ChosenPage {
  number: number;
  address: string;
  label: string;
}

/** A page from which the app's own links lead down to a record. */
export interface WayIn {
  number: number;
  address: string;
  /** The routes its links pass through on the way down. */
  through: string[];
}

const addressOf = (route: string) =>
  helpPages.find((page) => page.path === route)?.address ?? route;

const describeWayIn = ({ number, address, through }: WayIn) =>
  `page p${number} ${address}, through ${through.map(addressOf).join(", then ")}`;

/** What the model is sent when the chosen page is for a record not open. */
export const notOpenTurn = (
  turn: Turn,
  { number, address, label }: ChosenPage,
  needs: string[],
  asked: string,
  waysIn: WayIn[],
) =>
  `(Not open yet: the user chose "${label}", page p${number} ${address}. It needs ${needs.join(" and ")}, not open on their screen.${waysIn.length ? ` CARE's own links lead to it from ${waysIn.map(describeWayIn).join("; or from ")}.` : ""} ${askedFor(asked)})

${describeScreen(turn)}`;

/** What the model is sent when no link on the screen goes towards a page. */
export const onTheWayTurn = (
  turn: Turn,
  { number, address, label }: ChosenPage,
  asked: string,
  // The side menu is folded away, and known to have no link towards the page.
  isMenuNoWay = false,
) =>
  `(On the way to page p${number} ${address}: "${label}". No link on the screen goes there${isMenuNoWay ? ", and none in the side menu, which is folded away" : ""}. ${askedFor(asked)})

${describeScreen(turn)}`;
