import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

import {
  ScreenControl,
  findOnScreen,
  isTick,
  isVisible,
} from "@/components/HelpChat/screenReader";

const LOOK_EVERY_MS = 300;
// A control that is gone for this many looks is not coming back.
const LOOKS_BEFORE_LOST = 10;
// A menu that is still sliding in takes more than one try to scroll.
const MAX_SCROLLS = 8;
// Room the label needs under the ring, and beside its start.
const LABEL_HEIGHT_PX = 48;
const LABEL_WIDTH_PX = 160;

// Whether the middle of a control is on the screen and inside every box
// around it that scrolls or cuts off what does not fit.
function isInSight(element: HTMLElement) {
  const { left, top, width, height } = element.getBoundingClientRect();
  const x = left + width / 2;
  const y = top + height / 2;
  if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) {
    return false;
  }
  for (let box = element.parentElement; box; box = box.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(box);
    if (overflowX === "visible" && overflowY === "visible") continue;
    const shown = box.getBoundingClientRect();
    if (
      x < shown.left ||
      x > shown.right ||
      y < shown.top ||
      y > shown.bottom
    ) {
      return false;
    }
  }
  return true;
}

interface HelpPointerProps {
  target: ScreenControl;
  /** The user clicked the control, or went into the field. */
  onFollowed: () => void;
  /** The control is no longer on the screen. */
  onLost: () => void;
}

/**
 * A ring around the control the help chat is showing. The user does the
 * clicking: the pointer only says when they have.
 */
export function HelpPointer({ target, onFollowed, onLost }: HelpPointerProps) {
  const { t } = useTranslation();
  const ringRef = useRef<HTMLDivElement>(null);
  const handlers = useRef({ onFollowed, onLost });
  useEffect(() => {
    handlers.current = { onFollowed, onLost };
  });

  useEffect(() => {
    let shown: HTMLElement | undefined;
    let misses = 0;
    let scrolls = 0;
    let wasInSight = false;
    let isOver = false;

    const look = () => {
      if (isOver) return;
      // A page can draw the same control again as a new element.
      shown = target.element.isConnected
        ? target.element
        : findOnScreen(target)?.element;
      const isInView = !!shown && isVisible(shown);
      misses = isInView ? 0 : misses + 1;
      if (misses > LOOKS_BEFORE_LOST) {
        isOver = true;
        return handlers.current.onLost();
      }
      // Brought into sight once; after that the user scrolls as they like.
      if (shown && isInView && !wasInSight) {
        if (isInSight(shown)) wasInSight = true;
        else if (scrolls++ < MAX_SCROLLS) {
          shown.scrollIntoView({ block: "center", behavior: "smooth" });
        }
      }
    };
    look();
    const looking = setInterval(look, LOOK_EVERY_MS);

    let frame = 0;
    const follow = () => {
      const ring = ringRef.current;
      const rect =
        !isOver && shown?.isConnected && isVisible(shown)
          ? shown.getBoundingClientRect()
          : undefined;
      if (ring) {
        ring.hidden = !rect?.width;
        if (rect) {
          const off =
            rect.bottom < 0
              ? "up"
              : rect.top > window.innerHeight
                ? "down"
                : undefined;
          ring.dataset.say = off ?? "here";
          if (off) {
            // Scrolled out of view: a hint at the edge it went past.
            const y = off === "up" ? 0 : window.innerHeight;
            ring.style.transform = `translate(${window.innerWidth / 2}px, ${y}px)`;
            ring.style.width = "0";
            ring.style.height = "0";
            ring.dataset.side = off === "up" ? "bottom" : "top";
            ring.dataset.align = "center";
          } else {
            ring.style.transform = `translate(${rect.left}px, ${rect.top}px)`;
            ring.style.width = `${rect.width}px`;
            ring.style.height = `${rect.height}px`;
            ring.dataset.side =
              rect.bottom + LABEL_HEIGHT_PX > window.innerHeight
                ? "top"
                : "bottom";
            ring.dataset.align =
              rect.left + LABEL_WIDTH_PX > window.innerWidth ? "end" : "start";
          }
        }
      }
      frame = requestAnimationFrame(follow);
    };
    frame = requestAnimationFrame(follow);

    const onUse = (event: Event) => {
      if (
        isOver ||
        !shown ||
        !(event.target instanceof Node) ||
        !shown.contains(event.target)
      ) {
        return;
      }
      isOver = true;
      handlers.current.onFollowed();
    };
    // A field is used by going into it or typing in it, if the page put the
    // cursor there already. Anything else is used by a click.
    const useEvents =
      target.kind === "field" ? ["focusin", "pointerdown", "input"] : ["click"];
    for (const useEvent of useEvents) {
      document.addEventListener(useEvent, onUse, true);
    }

    return () => {
      isOver = true;
      clearInterval(looking);
      cancelAnimationFrame(frame);
      for (const useEvent of useEvents) {
        document.removeEventListener(useEvent, onUse, true);
      }
    };
  }, [target]);

  const named = {
    label: target.isGroup ? t("help_chat_the_list") : target.label,
  };
  const say = target.isGroup
    ? "help_chat_choose_here"
    : target.kind === "field" && !isTick(target)
      ? "help_chat_fill_here"
      : "help_chat_click_here";

  return createPortal(
    <div
      ref={ringRef}
      hidden
      aria-hidden="true"
      className="group/help pointer-events-none fixed top-0 left-0 z-60 print:hidden"
    >
      <div className="absolute -inset-1 animate-pulse rounded-lg ring-3 ring-primary group-data-[say=down]/help:hidden group-data-[say=up]/help:hidden" />
      <div className="absolute w-max max-w-64 rounded-md bg-foreground px-3 py-1.5 text-xs font-medium text-background group-data-[align=center]/help:left-0 group-data-[align=center]/help:-translate-x-1/2 group-data-[align=end]/help:right-0 group-data-[align=start]/help:left-0 group-data-[side=bottom]/help:top-full group-data-[side=bottom]/help:mt-3 group-data-[side=top]/help:bottom-full group-data-[side=top]/help:mb-3">
        <span className="hidden group-data-[say=here]/help:inline">
          {t(say)}
        </span>
        <span className="hidden group-data-[say=down]/help:inline">
          {t("help_chat_further_down", named)}
        </span>
        <span className="hidden group-data-[say=up]/help:inline">
          {t("help_chat_further_up", named)}
        </span>
      </div>
    </div>,
    document.body,
  );
}
