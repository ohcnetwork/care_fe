import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  CircleHelp,
  MessagesSquare,
  MousePointerClick,
  Send,
  X,
} from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { AutoExpandingTextarea } from "@/components/ui/auto-expanding-textarea";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

import {
  HelpAnswer,
  HelpOption,
  ModelMessage,
  askHelp,
} from "@/components/HelpChat/helpAi";
import { HelpPointer } from "@/components/HelpChat/HelpPointer";
import {
  ChosenPage,
  HelpPage,
  Turn,
  followedTurn,
  notOpenTurn,
  onTheWayTurn,
  saidTurn,
} from "@/components/HelpChat/helpPrompt";
import {
  currentPath,
  currentTurn,
  homeToward,
  isAt,
  isCurrentPage,
  jumpTo,
  linkToward,
  noteFacility,
  noteUser,
  pathOf,
  placeOf,
  settledScreen,
  userPages,
} from "@/components/HelpChat/helpScreen";
import {
  linksDownTo,
  listsOtherRecords,
  menuLeadsToward,
  waysDownTo,
} from "@/components/HelpChat/helpWays";
import {
  ScreenControl,
  choiceOf,
  findOnScreen,
  hasSideMenu,
  layerOf,
  partHolding,
  readScreen,
  sideMenuOpener,
} from "@/components/HelpChat/screenReader";
import useAuthUser from "@/hooks/useAuthUser";
import { navigate } from "@/lib/router/navigate";
import { getRouter } from "@/lib/router/routerRef";
import { formatName } from "@/Utils/utils";

// Steps shown one after another for one request before the chat stops.
const MAX_STEPS = 12;
// Earlier messages the model is reminded of.
const MAX_REMEMBERED = 6;
// Pages the model is told a record can be opened from.
const MAX_WAYS_IN = 3;
// What an open dialog of the app puts on everything outside it.
const OUTSIDE_MARK = "data-base-ui-inert";
const EDGE_PX = 16;
const PLACE_EVERY_MS = 500;

type Corner = "bottom-right" | "bottom-left" | "top-right";

const CORNER_CLASS: Record<Corner, string> = {
  "bottom-right": "bottom-4 right-4",
  "bottom-left": "bottom-4 left-4",
  "top-right": "top-4 right-4",
};

const CORNERS = Object.keys(CORNER_CLASS) as Corner[];

// Whether a card of this size in a corner would lie over the box.
function covers(corner: Corner, card: DOMRect, box: DOMRect) {
  const left = corner.endsWith("left")
    ? EDGE_PX
    : window.innerWidth - EDGE_PX - card.width;
  const top = corner.startsWith("top")
    ? EDGE_PX
    : window.innerHeight - EDGE_PX - card.height;
  return (
    left < box.right &&
    left + card.width > box.left &&
    top < box.bottom &&
    top + card.height > box.top
  );
}

/** A control on the screen the model offered: the chat points at it. */
interface ControlOption {
  label: string;
  control: ScreenControl;
  /** It only leads on to where the job is done: a search, a menu. */
  leadsOn?: boolean;
  page?: undefined;
}

/** A page the model offered: the chat leads the user to it. */
interface PageOption {
  label: string;
  page: HelpPage;
  /** Its number in the list the model was sent. */
  pageNumber: number;
  /** Set when no way to it was found: its URL, to open at once. */
  jumpTo?: string;
  /** The page this one only leads down to: its record is opened from here. */
  toward?: PageOption;
  control?: undefined;
}

type ShownOption = ControlOption | PageOption;

/** A URL and the route of the page it opens. */
interface Place {
  href: string;
  path: string;
}

/** A page the user is being led to through the app's own links. */
interface Way {
  label: string;
  page: HelpPage;
  pageNumber: number;
  /**
   * Where it is: a view of the page that is not known is left open. Not set
   * while a record it is for is not open.
   */
  href?: string;
  /** The URL that opens it at once, if there is one. */
  jumpTo?: string;
  /** The page its record is opened from, while that is not open. */
  entry?: Place;
}

interface Pointed {
  control: ScreenControl;
  /** A step on the way to a page, not the place itself. */
  isOnTheWay: boolean;
  /** It only leads on to where the job is done: a search, a menu. */
  leadsOn: boolean;
}

interface ChatMessage {
  id: number;
  from: "user" | "help";
  text: string;
  options: ShownOption[];
  isSure: boolean;
}

interface Ask {
  /** What the user typed. */
  said?: string;
  /** The step of the chat the user has just done. */
  did?: string;
  clicked?: ScreenControl;
  /** The screen was read after the step already. */
  isSettled?: boolean;
}

interface Question {
  /** The screen is changing: wait for it before reading it. */
  hasMoved: boolean;
  write: (turn: Turn) => string;
  /** What later questions are told of this one. */
  told: string;
  /** A control known to be no way on, left out of what the model sees. */
  without?: HTMLElement;
}

interface Consulted {
  answer: HelpAnswer;
  options: ShownOption[];
}

function shownOptions(
  options: HelpOption[],
  controls: ScreenControl[],
  pages: HelpPage[],
) {
  const shown: ShownOption[] = [];
  for (const { label, click, page: pageNumber } of options) {
    const control = controls[click - 1];
    if (control) {
      // A greyed-out control is told about, never shown as a step.
      if (
        !control.isDisabled &&
        !shown.some((other) => other.control === control)
      ) {
        shown.push({ label: label || control.label, control });
      }
      continue;
    }
    const page = pages[pageNumber - 1];
    if (
      !page ||
      isCurrentPage(page) ||
      shown.some((other) => other.page === page)
    ) {
      continue;
    }
    shown.push({ label: label || page.address, page, pageNumber });
  }
  return shown;
}

const chosenOf = ({ label, page, pageNumber }: Way): ChosenPage => ({
  number: pageNumber,
  address: page.address,
  label,
});

// What the model is told of an earlier answer: the numbers in it were for a
// screen that has changed.
const recapOf = (answer: HelpAnswer, options: ShownOption[]) =>
  [
    `I understood: ${answer.intent}`,
    options.length &&
      `I offered: ${options
        .map(({ control, page }) =>
          control
            ? `${control.kind} "${control.label}"`
            : `page ${page.address}`,
        )
        .join("; ")}`,
    `I said: ${answer.reply}`,
  ]
    .filter(Boolean)
    .join("\n");

/**
 * The help chat: the user types what they want to do, the model answers from
 * the app's page map and what is on the screen, and the chat shows where. A
 * control on the screen gets a ring. A page elsewhere is reached link by link
 * through the app's own menus, each one ringed, so the user learns the way.
 * After each step the chat reads the new screen and goes on. It never clicks
 * for them.
 */
export function HelpChat() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const user = useAuthUser();
  const { facilities, username } = user;
  const ownName = formatName(user, true);
  const [isOpen, setIsOpen] = useState(false);
  // Small while the user is following a step, so the page stays in view.
  const [isCompact, setIsCompact] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [isThinking, setIsThinking] = useState(false);
  const [pointed, setPointed] = useState<Pointed | null>(null);
  const [way, setWay] = useState<Way | null>(null);
  const [corner, setCorner] = useState<Corner>("bottom-right");
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const work = useRef<AbortController | null>(null);
  const request = useRef({ asked: "", steps: 0 });
  const remembered = useRef<ModelMessage[]>([]);
  const wentHome = useRef(false);
  // The page on which the chat last showed how to open the side menu.
  const menuOpenedAt = useRef("");
  // The steps the model has shown on this way, each with the page it was on.
  const triedSteps = useRef(new Set<string>());
  // The pages the user came through on this way.
  const beenAt = useRef(new Set<string>());
  // They have been at the page the record is opened from, and gone on.
  const wasAtEntry = useRef(false);
  // The steps the model has shown for this request, each with its page.
  const shownSteps = useRef(new Set<string>());
  // What the user did at a step that only leads on, such as a search: the
  // chat goes on from the page they open next.
  const following = useRef<string | null>(null);
  const lastPath = useRef(window.location.pathname);
  const nextId = useRef(1);

  useEffect(() => () => work.current?.abort(), []);

  const onlyFacilityId = facilities?.length === 1 ? facilities[0].id : "";
  useEffect(() => noteFacility(onlyFacilityId), [onlyFacilityId]);
  useEffect(() => noteUser(username, ownName), [username, ownName]);

  // An open dialog of the app closes on a click outside it. The chat is part
  // of what the user is doing there, not outside it.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const unmark = () => root.removeAttribute(OUTSIDE_MARK);
    unmark();
    const watching = new MutationObserver(unmark);
    watching.observe(root, {
      attributes: true,
      attributeFilter: [OUTSIDE_MARK],
    });
    return () => watching.disconnect();
  }, [isOpen]);

  // The card keeps off the control it is showing.
  useEffect(() => {
    const target = pointed?.control;
    if (!target) return;
    const place = () => {
      const root = rootRef.current;
      const element = target.element.isConnected
        ? target.element
        : findOnScreen(target)?.element;
      if (!root || !element) return;
      const card = root.getBoundingClientRect();
      const box = element.getBoundingClientRect();
      setCorner((current) =>
        covers(current, card, box)
          ? (CORNERS.find((other) => !covers(other, card, box)) ?? current)
          : current,
      );
    };
    place();
    const placing = setInterval(place, PLACE_EVERY_MS);
    return () => clearInterval(placing);
  }, [pointed]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages, isThinking, isCompact]);

  const addMessage = (message: Omit<ChatMessage, "id">) =>
    setMessages((all) => [...all, { ...message, id: nextId.current++ }]);

  const sayPlain = (text: string) =>
    addMessage({ from: "help", text, options: [], isSure: false });

  const point = (
    control: ScreenControl,
    isOnTheWay: boolean,
    leadsOn = false,
  ) => {
    following.current = null;
    setPointed({ control: choiceOf(control), isOnTheWay, leadsOn });
    setIsCompact(true);
  };

  // Whether the chat may show one more step of this request.
  const takeStep = () => {
    request.current.steps += 1;
    if (request.current.steps < MAX_STEPS) return true;
    setPointed(null);
    setWay(null);
    sayPlain(t("help_chat_step_limit"));
    return false;
  };

  // One piece of work at a time: a new one ends the one before it.
  const run = async (job: (signal: AbortSignal) => Promise<void>) => {
    work.current?.abort();
    const controller = new AbortController();
    work.current = controller;
    setPointed(null);
    setIsThinking(true);
    try {
      await job(controller.signal);
    } catch {
      if (!controller.signal.aborted) sayPlain(t("help_chat_error"));
    } finally {
      if (work.current === controller) {
        work.current = null;
        setIsThinking(false);
      }
    }
  };

  const settled = (signal: AbortSignal) =>
    settledScreen(signal, () => queryClient.isFetching() > 0);

  // One question to the model about the screen as it is.
  const consult = async (
    signal: AbortSignal,
    { hasMoved, write, told, without }: Question,
  ): Promise<Consulted | undefined> => {
    const onScreen = hasMoved ? await settled(signal) : readScreen();
    if (signal.aborted) return undefined;
    const controls = onScreen.filter(({ element }) => element !== without);
    const pages = userPages();
    const content = write(currentTurn(controls));
    const answer = await askHelp(
      [...remembered.current, { role: "user", content }],
      pages,
      controls.length,
      signal,
    );
    if (signal.aborted) return undefined;
    const options = shownOptions(answer.options, controls, pages);
    const first = options[0];
    if (first?.control) first.leadsOn = !answer.isDoneHere;
    remembered.current = [
      ...remembered.current,
      { role: "user" as const, content: told },
      { role: "assistant" as const, content: recapOf(answer, options) },
    ].slice(-MAX_REMEMBERED);
    return { answer, options };
  };

  // What the chat remembers of the steps of one way.
  const forgetWay = () => {
    wentHome.current = false;
    menuOpenedAt.current = "";
    triedSteps.current = new Set();
    beenAt.current = new Set();
    wasAtEntry.current = false;
  };

  // Starts on the way to a page: through the page its record is opened from,
  // when that is what the option is.
  const beginWay = (option: PageOption) => {
    const { label, page, pageNumber } = option.toward ?? option;
    const { href } = placeOf(page.path);
    const entryHref = option.toward && placeOf(option.page.path).href;
    const next: Way = {
      label,
      page,
      pageNumber,
      href,
      jumpTo: href && jumpTo(href, page.path),
      entry: entryHref
        ? { href: entryHref, path: option.page.path }
        : undefined,
    };
    forgetWay();
    setWay(next);
    setIsCompact(true);
    return next;
  };

  // Puts an answer in the chat and, when the model is sure, starts on its
  // first option.
  const show = ({ answer, options }: Consulted, isSame = false) => {
    const first = options[0];
    const step =
      answer.sure && first?.control && !isSame
        ? `${currentPath()}|${first.control.key}`
        : "";
    // A step shown before for this request leads round in a ring. A list to
    // pick from can come up again: the entry they picked was not the one.
    if (step && !first?.control?.twins && shownSteps.current.has(step)) {
      setPointed(null);
      return sayPlain(t("help_chat_going_round"));
    }
    addMessage({
      from: "help",
      text: answer.reply,
      options,
      isSure: answer.sure,
    });
    if (!answer.sure || !first) return;
    if (first.control) {
      if (step) {
        shownSteps.current.add(step);
        point(first.control, false, first.leadsOn);
      }
      return;
    }
    // Only when its first link is on the screen: no page opens unasked.
    const { href } = placeOf(first.page.path);
    const link = href && linkToward(href, first.page.path);
    if (link && takeStep()) {
      beginWay(first);
      point(link, true);
    }
  };

  // Where the record a page is for is found and opened, when it is not open.
  const findRecord = async (option: PageOption, signal: AbortSignal) => {
    const { page, pageNumber, label } = option;
    // Links on the screen go down to it already: nothing to ask.
    if (linksDownTo(page.path).length) {
      return lead(beginWay(option), signal, false);
    }
    const { missing } = placeOf(page.path);
    const waysIn = waysDownTo(page.path, MAX_WAYS_IN);
    const consulted = await consult(signal, {
      hasMoved: false,
      write: (turn) =>
        notOpenTurn(
          turn,
          { number: pageNumber, address: page.address, label },
          missing,
          request.current.asked,
          waysIn.map(({ page: from, pageNumber: number, through }) => ({
            number,
            address: from.address,
            through,
          })),
        ),
      told: `(The page ${page.address} that the user chose needs ${missing.join(" and ")}, not open yet.)`,
    });
    if (!consulted) return;
    // Only what can be used as things are, and no list of other records.
    const options = consulted.options
      .filter(
        (found) =>
          found.control ||
          (placeOf(found.page.path).href &&
            !listsOtherRecords(found.page.path, page.path)),
      )
      .map((found): ShownOption =>
        found.page ? { ...found, toward: option } : found,
      );
    // None of them is where it is opened from, and the app's links say where.
    if (!options.length && waysIn.length) {
      const [{ page: from, pageNumber: number }] = waysIn;
      options.push({ label, page: from, pageNumber: number, toward: option });
    }
    if (!options.length) return sayPlain(t("help_chat_open_record_first"));
    if (options[0].control) options[0].leadsOn = true;
    show({ answer: consulted.answer, options });
  };

  const answerTo = async (
    signal: AbortSignal,
    { said, did, clicked, isSettled }: Ask,
  ) => {
    // Read now: the control may be gone once the screen has settled.
    const clickedLayer = clicked && layerOf(clicked.element);
    const { asked } = request.current;
    const consulted = await consult(signal, {
      hasMoved: !!did && !isSettled,
      write: (turn) =>
        did ? followedTurn(turn, did, asked) : saidTurn(turn, said ?? asked),
      told: did
        ? `(The user followed your step: ${did}.)`
        : `The user said: ${said}`,
    });
    if (!consulted) return;
    const first = consulted.options[0];
    // Sure of a page for a record that is not open: its reply would promise
    // what cannot be shown.
    if (
      consulted.answer.sure &&
      first?.page &&
      !placeOf(first.page.path).href
    ) {
      return findRecord(first, signal);
    }
    // The same control in the same place again: nothing further to show.
    const isSame =
      !!first?.control &&
      first.control.key === clicked?.key &&
      layerOf(first.control.element) === clickedLayer;
    show(consulted, isSame);
  };

  // The next step on the way to a page: the link towards it, the home page
  // where the menu is, or what the model sees on the screen that opens the
  // way.
  const lead = async (
    from: Way,
    signal: AbortSignal,
    hasMoved: boolean,
    hasComeHome = false,
  ): Promise<void> => {
    // The user sees the page change: the next step says why.
    const sayStep = (step: string) =>
      sayPlain(hasComeHome ? `${t("help_chat_gone_home")} ${step}` : step);
    const showLink = (link: ScreenControl) => {
      sayStep(
        link.label
          ? t("help_chat_click_next", { label: link.label })
          : t("help_chat_follow_ring"),
      );
      point(link, true);
    };
    if (hasMoved) {
      await settled(signal);
      if (signal.aborted) return;
    }
    let next = from;
    if (!next.href) {
      // The record it is for may be open by now.
      const { href } = placeOf(next.page.path);
      if (href) {
        next = { ...next, href, jumpTo: jumpTo(href, next.page.path) };
        setWay(next);
      }
    }
    if (next.href && isAt(next.href, next.page.path)) {
      setWay(null);
      return answerTo(signal, {
        did: `opened the page ${next.page.address}`,
        isSettled: true,
      });
    }
    if (!takeStep()) return;
    beenAt.current.add(currentPath());
    // Where the links on the screen should lead: the page, or while its
    // record is not open, the page that is opened from.
    let goal: Place | undefined = next.href
      ? { href: next.href, path: next.page.path }
      : undefined;
    if (!goal) {
      const down = linksDownTo(next.page.path);
      if (down.length === 1) return showLink(down[0]);
      if (down.length) {
        // Which record is theirs to say. Without one part of the page to
        // ring, the chat goes on when they have opened one.
        sayStep(t("help_chat_pick_one"));
        const part = partHolding(down);
        return part ? point(part, true) : setPointed(null);
      }
      if (next.entry && !wasAtEntry.current) {
        if (isAt(next.entry.href, next.entry.path)) wasAtEntry.current = true;
        else goal = next.entry;
      }
    }
    const link = goal && linkToward(goal.href, goal.path, beenAt.current);
    if (link) return showLink(link);
    const home = goal && !wentHome.current ? homeToward(goal.href) : undefined;
    const goHome = (href: string) => {
      wentHome.current = true;
      navigate({ href });
      return lead(next, signal, true, true);
    };
    // Another part of the app, or a screen without the menu that is no nearer
    // to the page: the way starts where the menu is.
    if (home && (home.isCloser || (!home.isFurther && !hasSideMenu()))) {
      return goHome(home.href);
    }
    // Folded away, the side menu is opened first when it has the way on:
    // once on each page.
    const path = window.location.pathname;
    const opener =
      !goal || menuOpenedAt.current === path ? undefined : sideMenuOpener();
    const menuLeads =
      opener && goal ? menuLeadsToward(goal.path, beenAt.current) : undefined;
    if (opener && menuLeads) {
      menuOpenedAt.current = path;
      sayStep(t("help_chat_open_menu"));
      return point(opener, true);
    }
    const consulted = await consult(signal, {
      hasMoved: false,
      write: (turn) =>
        onTheWayTurn(
          turn,
          chosenOf(next),
          request.current.asked,
          menuLeads === false,
        ),
      told: `(On the way to the page ${next.page.address}: no link on the screen went there.)`,
      without: menuLeads === false ? opener?.element : undefined,
    });
    if (!consulted) return;
    const control = consulted.options[0]?.control;
    // The job can be done from here: the page was only the way to it.
    if (control && consulted.answer.isDoneHere) {
      setWay(null);
      sayStep(consulted.answer.reply);
      return point(control, false);
    }
    // A step shown before, or a link to a page they came through on this
    // way, leads nowhere new.
    const step = control && `${path}|${control.key}`;
    const opens = control?.element.closest<HTMLAnchorElement>("a[href]");
    if (
      control &&
      step &&
      !triedSteps.current.has(step) &&
      !(opens && beenAt.current.has(pathOf(opens.pathname)))
    ) {
      triedSteps.current.add(step);
      sayStep(consulted.answer.reply);
      return point(control, true);
    }
    // This is the place, and what they need there cannot be used for now.
    const isHeldUp = !control && consulted.answer.isDoneHere;
    // From the home page the way to a page of the record they have open only
    // starts with finding that record again.
    if (home && !home.isFurther && !isHeldUp) return goHome(home.href);
    setWay(null);
    if (isHeldUp) return sayPlain(consulted.answer.reply);
    addMessage({
      from: "help",
      text: consulted.answer.reply || t("help_chat_no_way"),
      options: next.jumpTo
        ? [
            {
              label: t("help_chat_try_open"),
              page: next.page,
              pageNumber: next.pageNumber,
              jumpTo: next.jumpTo,
            },
          ]
        : [],
      isSure: false,
    });
  };

  const send = () => {
    const said = draft.trim();
    if (!said) return;
    const last = messages.at(-1);
    // An answer to "which one do you mean?" is part of the request before it.
    const isAnswer =
      last?.from === "help" && !last.isSure && last.options.length > 1;
    request.current = {
      asked: isAnswer ? `${request.current.asked}\n${said}` : said,
      steps: 0,
    };
    following.current = null;
    shownSteps.current = new Set();
    setWay(null);
    setDraft("");
    addMessage({ from: "user", text: said, options: [], isSure: false });
    void run((signal) => answerTo(signal, { said }));
  };

  const followed = () => {
    if (!pointed) return;
    const { control, isOnTheWay, leadsOn } = pointed;
    // In a field the user knows where they are: nothing more to show. If it
    // only leads on, the chat goes on when the page changes.
    if (control.kind === "field") {
      following.current =
        leadsOn && !way ? `used the field "${control.label}"` : null;
      // The step is taken: its other choices are not offered again.
      setMessages((all) =>
        all.map((message, index) =>
          index === all.length - 1 ? { ...message, options: [] } : message,
        ),
      );
      return setPointed(null);
    }
    if (isOnTheWay && way) {
      return void run((signal) => lead(way, signal, true));
    }
    if (!takeStep()) return;
    void run((signal) =>
      answerTo(signal, {
        did: `clicked the ${control.kind} "${control.label}"`,
        clicked: control,
      }),
    );
  };

  const lost = () => {
    if (!pointed) return;
    const { control, isOnTheWay, leadsOn } = pointed;
    // The user went another way: start again from where they are.
    if (isOnTheWay && way) {
      forgetWay();
      return void run((signal) => lead(way, signal, true));
    }
    if (leadsOn) {
      if (!takeStep()) return;
      shownSteps.current = new Set();
      return void run((signal) =>
        answerTo(signal, {
          did: `went another way than the ${control.kind} "${control.label}"`,
        }),
      );
    }
    setPointed(null);
    sayPlain(t("help_chat_gone"));
  };

  // Opens a page at once: the short cut, for a user who knows the way.
  const jump = (page: HelpPage, href: string) => {
    if (!takeStep()) return;
    setWay(null);
    setIsCompact(true);
    navigate({ href });
    void run((signal) =>
      answerTo(signal, { did: `opened the page ${page.address}` }),
    );
  };

  const choose = (option: ShownOption) => {
    if (option.control) {
      const control = option.control.element.isConnected
        ? option.control
        : findOnScreen(option.control);
      setWay(null);
      if (control) return point(control, false, option.leadsOn);
      setPointed(null);
      return sayPlain(t("help_chat_gone"));
    }
    if (option.jumpTo) return jump(option.page, option.jumpTo);
    // Its record is not open: first where that is opened from.
    if (!option.toward && !placeOf(option.page.path).href) {
      setWay(null);
      return void run((signal) => findRecord(option, signal));
    }
    const next = beginWay(option);
    void run((signal) => lead(next, signal, false));
  };

  const stop = () => {
    work.current?.abort();
    work.current = null;
    following.current = null;
    setWay(null);
    setPointed(null);
    setIsThinking(false);
  };

  const close = () => {
    stop();
    setIsOpen(false);
    setIsCompact(false);
  };

  // The user moved on by themselves: go on from the page they opened.
  const onPageChange = useEffectEvent(() => {
    noteFacility();
    const path = window.location.pathname;
    const hasMoved = path !== lastPath.current;
    lastPath.current = path;
    // With a ring up, or an answer for the new screen on its way already,
    // there is nothing to add.
    if (!hasMoved || work.current || pointed) return;
    if (way) return void run((signal) => lead(way, signal, true));
    const did = following.current;
    if (!did || !takeStep()) return;
    following.current = null;
    void run((signal) =>
      answerTo(signal, { did: `${did}, then opened another page` }),
    );
  });

  useEffect(
    () => getRouter().subscribe("onResolved", () => onPageChange()),
    [],
  );

  if (!isOpen) {
    return createPortal(
      <Button
        variant="primary"
        size="lg"
        data-help-chat=""
        // Under the app's dialogs: their own buttons sit in this corner.
        className="fixed right-4 bottom-4 z-40 shadow-lg print:hidden"
        onClick={() => setIsOpen(true)}
      >
        <CircleHelp aria-hidden="true" />
        {t("help_chat_open")}
      </Button>,
      document.body,
    );
  }

  const last = messages.at(-1);
  const answer = !isThinking && last?.from === "help" ? last : undefined;
  const isBusy = isThinking || !!pointed || !!way;

  // The option the chat is showing now is not offered again beside it.
  const isShowing = (option: ShownOption) =>
    option.control
      ? !!pointed &&
        !pointed.isOnTheWay &&
        pointed.control.key === option.control.key
      : (option.toward ?? option).page === way?.page;
  const offered = answer?.options.filter((option) => !isShowing(option)) ?? [];
  const isOneShowing = offered.length < (answer?.options.length ?? 0);

  const optionButtons = offered.map((option, index) => {
    const isFirst = index === 0 && !!answer?.isSure && !isOneShowing;
    const isFirstOther = isOneShowing ? index === 0 : index === 1;
    return (
      <div key={`${option.label}-${index}`} className="space-y-2">
        {isFirstOther && answer?.isSure && (
          <p className="text-xs text-gray-600">{t("help_chat_not_this")}</p>
        )}
        <Button
          variant={isFirst ? "primary" : "outline"}
          size="sm"
          className="h-auto min-h-9 w-full justify-start py-1.5 text-left whitespace-normal"
          onClick={() => choose(option)}
        >
          {option.control ? (
            <MousePointerClick aria-hidden="true" />
          ) : (
            <ArrowRight aria-hidden="true" />
          )}
          {option.label}
        </Button>
      </div>
    );
  });

  return (
    <>
      {createPortal(
        <div
          ref={rootRef}
          data-help-chat=""
          role="region"
          aria-label={t("help_chat_title")}
          aria-live="polite"
          className={cn(
            "fixed z-60 flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] flex-col rounded-lg border border-gray-200 bg-background shadow-lg sm:w-96 print:hidden",
            CORNER_CLASS[isCompact ? corner : "bottom-right"],
          )}
        >
          {isCompact ? (
            <div className="space-y-3 overflow-y-auto p-3">
              <div className="flex items-start gap-2">
                {isThinking ? (
                  <Spinner className="mt-0.5 size-4 shrink-0" />
                ) : (
                  <CircleHelp
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0 text-primary"
                  />
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-sm break-words">
                    {isThinking ? t("help_chat_thinking") : last?.text}
                  </p>
                  {way && !isThinking && (
                    <p className="text-xs break-words text-gray-600">
                      {t("help_chat_way_to", { label: way.label })}
                    </p>
                  )}
                </div>
              </div>
              {!!optionButtons.length && (
                <div className="space-y-2">{optionButtons}</div>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                {way?.jumpTo && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => way.jumpTo && jump(way.page, way.jumpTo)}
                  >
                    <ArrowRight aria-hidden="true" />
                    {t("help_chat_take_me_there")}
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    stop();
                    setIsCompact(false);
                  }}
                >
                  <MessagesSquare aria-hidden="true" />
                  {t("help_chat_ask_else")}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={isBusy ? stop : close}
                >
                  {t(isBusy ? "stop" : "close")}
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 border-b border-gray-200 py-2 pr-2 pl-3">
                <h2 className="flex items-center gap-2 text-sm font-semibold">
                  <CircleHelp
                    aria-hidden="true"
                    className="size-4 text-primary"
                  />
                  {t("help_chat_title")}
                </h2>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("close")}
                  onClick={close}
                >
                  <X aria-hidden="true" />
                </Button>
              </div>
              <div
                ref={listRef}
                className="min-h-24 flex-1 space-y-3 overflow-y-auto p-3"
              >
                <p className="text-sm text-gray-600">{t("help_chat_intro")}</p>
                {messages.map((message) => (
                  <div
                    key={message.id}
                    className={cn(
                      "flex",
                      message.from === "user" ? "justify-end" : "justify-start",
                    )}
                  >
                    <p
                      className={cn(
                        "max-w-[85%] rounded-lg border border-gray-200 p-3 text-sm break-words whitespace-pre-wrap",
                        message.from === "user"
                          ? "rounded-tr-none bg-white text-black"
                          : "rounded-tl-none bg-gray-100",
                      )}
                    >
                      {message.text}
                    </p>
                  </div>
                ))}
                {isThinking && (
                  <p className="flex items-center gap-2 text-sm text-gray-600">
                    <Spinner className="size-4" />
                    {t("help_chat_thinking")}
                  </p>
                )}
                {optionButtons}
              </div>
              <form
                className="flex items-end gap-2 border-t border-gray-200 p-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  send();
                }}
              >
                <AutoExpandingTextarea
                  autoFocus
                  aria-label={t("help_chat_placeholder")}
                  placeholder={t("help_chat_placeholder")}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (
                      event.key === "Enter" &&
                      !event.shiftKey &&
                      !event.nativeEvent.isComposing
                    ) {
                      event.preventDefault();
                      send();
                    }
                  }}
                  className="max-h-[30vh] min-h-10"
                />
                <Button
                  type="submit"
                  size="icon"
                  aria-label={t("send")}
                  className="size-10 shrink-0"
                  disabled={!draft.trim()}
                >
                  <Send className="size-5" />
                </Button>
              </form>
            </>
          )}
        </div>,
        document.body,
      )}
      {pointed && (
        <HelpPointer
          target={pointed.control}
          onFollowed={followed}
          onLost={lost}
        />
      )}
    </>
  );
}
