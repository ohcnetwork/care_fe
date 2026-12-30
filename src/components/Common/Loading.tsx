import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import { LoadingAnimationSvg } from "@/components/ui/loading-animation-svg";

function isStartupVisible() {
  return (
    !!window.__holdLoadingScreen && !!document.getElementById("app-loading")
  );
}

function subscribeToStartup(onChange: () => void) {
  const screen = document.getElementById("app-loading");
  if (!screen || !window.__holdLoadingScreen) return () => {};

  // Forced removal starts a fade even when a loader still holds the screen.
  const observer = new MutationObserver(() => {
    if (!isStartupVisible()) {
      observer.disconnect();
      onChange();
    }
  });
  observer.observe(screen, {
    attributes: true,
    attributeFilter: ["style"],
    childList: true,
  });
  return () => observer.disconnect();
}

function StartupLoadingLabel() {
  const { t } = useTranslation();
  return <span className="sr-only">{t("loading_animation_text")}</span>;
}

interface LoadingProps {
  /**
   * Keep the pre-React loading screen up while this loader is mounted. Turn
   * it off where the loader shares the page with controls that must stay
   * reachable: the screen covers the whole page until every hold is released.
   */
  holdLoadingScreen?: boolean;
}

const Loading = ({ holdLoadingScreen = true }: LoadingProps) => {
  const startupVisible = useSyncExternalStore(
    subscribeToStartup,
    isStartupVisible,
    () => false,
  );
  const containerRef = useRef<HTMLDivElement>(null);
  const [offsetTop, setOffsetTop] = useState(0);

  // Keep the pre-React loading screen up while React is only showing this
  // loader, so the user sees one continuous animation.
  useEffect(
    () => (holdLoadingScreen ? window.__holdLoadingScreen?.() : undefined),
    [holdLoadingScreen],
  );

  useEffect(() => {
    const calculateOffset = () => {
      if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        setOffsetTop(rect.top);
      }
    };

    calculateOffset();

    window.addEventListener("resize", calculateOffset);

    return () => {
      window.removeEventListener("resize", calculateOffset);
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className="flex w-full items-center justify-center transition-[height]"
      style={{ height: `calc(100vh - ${offsetTop}px)` }}
    >
      {holdLoadingScreen && startupVisible ? (
        <StartupLoadingLabel />
      ) : (
        <LoadingAnimationSvg />
      )}
    </div>
  );
};

export default Loading;
