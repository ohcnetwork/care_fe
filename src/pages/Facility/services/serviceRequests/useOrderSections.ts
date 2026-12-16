import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import useBreakpoints from "@/hooks/useBreakpoints";

import { SERVICE_REQUEST_REPORT_SECTION_IDS } from "./components/ServiceRequestReportWorkflow";

export const REQUEST_SECTION_ID = "service-request-section-request";
export const SPECIMEN_SECTION_ID = "service-request-section-specimen";

interface OrderSectionsOptions {
  hasResultsSection: boolean;
  hasSpecimens: boolean;
  hasReview: boolean;
}

/** The order page's mobile section tabs: which show, which is in view, and scrolling to one. */
export function useOrderSections({
  hasResultsSection,
  hasSpecimens,
  hasReview,
}: OrderSectionsOptions) {
  const { t } = useTranslation();
  const isMobile = useBreakpoints({ default: true, sm: false });
  const [focusedSectionId, setFocusedSectionId] = useState<string | null>(null);
  // Set only by a tab click; scrolling never highlights, and it fades after a moment
  const [activeSectionId, setActiveSectionId] = useState<string | null>(null);
  const ignoreScrollUntil = useRef(0);
  const mobileSections = useMemo(
    () =>
      [
        { id: REQUEST_SECTION_ID, label: t("request"), show: true },
        {
          id: SPECIMEN_SECTION_ID,
          label: t("specimen"),
          show: hasSpecimens,
        },
        {
          id: SERVICE_REQUEST_REPORT_SECTION_IDS.results,
          label: t("results"),
          show: hasResultsSection,
        },
        {
          id: SERVICE_REQUEST_REPORT_SECTION_IDS.review,
          label: t("review"),
          show: hasReview,
        },
      ].filter((section) => section.show),
    [hasResultsSection, hasSpecimens, hasReview, t],
  );

  useEffect(() => {
    if (!isMobile || mobileSections.length <= 1) return;

    const onScroll = (event: Event) => {
      // Don't fight the smooth scroll started by a tab click
      if (Date.now() < ignoreScrollUntil.current) return;
      const scroller =
        event.target instanceof Element
          ? event.target
          : document.scrollingElement;
      const firstSection = document.getElementById(mobileSections[0].id);
      // At the end of the page the last sections can't scroll up to the line
      const atEnd =
        !!scroller &&
        !!firstSection &&
        scroller.contains(firstSection) &&
        scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
      const line = window.innerHeight * (atEnd ? 1 : 0.4);
      const focused = mobileSections
        .filter(
          ({ id }) =>
            (document.getElementById(id)?.getBoundingClientRect().top ??
              Infinity) <= line,
        )
        .at(-1);
      setFocusedSectionId(focused?.id ?? mobileSections[0].id);
    };
    // Capture so scrolling inside any layout container is caught
    document.addEventListener("scroll", onScroll, {
      capture: true,
      passive: true,
    });
    return () =>
      document.removeEventListener("scroll", onScroll, { capture: true });
  }, [isMobile, mobileSections]);

  useEffect(() => {
    if (!activeSectionId) return;
    const timeoutId = setTimeout(() => setActiveSectionId(null), 1200);
    return () => clearTimeout(timeoutId);
  }, [activeSectionId]);

  const goToSection = (id: string) => {
    ignoreScrollUntil.current = Date.now() + 800;
    setFocusedSectionId(id);
    setActiveSectionId(id);
    document.getElementById(id)?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  };

  return { mobileSections, focusedSectionId, activeSectionId, goToSection };
}
