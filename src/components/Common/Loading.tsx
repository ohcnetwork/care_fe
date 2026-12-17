import { useEffect, useRef, useState } from "react";

import { LoadingAnimationSvg } from "@/components/ui/loading-animation-svg";

interface LoadingProps {
  /**
   * Keep the pre-React loading screen up while this loader is mounted. Turn
   * it off where the loader shares the page with controls that must stay
   * reachable: the screen covers the whole page until every hold is released.
   */
  holdLoadingScreen?: boolean;
}

const Loading = ({ holdLoadingScreen = true }: LoadingProps) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [offsetTop, setOffsetTop] = useState(0);

  // Keep the pre-React loading screen up while React is only showing this
  // loader, so the user sees one continuous animation.
  useEffect(
    () => (holdLoadingScreen ? window.__holdLoadingScreen?.() : undefined),
    [holdLoadingScreen],
  );

  useEffect(() => {
    let frame = 0;
    const calculateOffset = () => {
      frame = 0;
      if (containerRef.current) {
        // React skips the re-render when the value is unchanged.
        setOffsetTop(containerRef.current.getBoundingClientRect().top);
      }
    };
    const onResize = () => {
      if (!frame) frame = requestAnimationFrame(calculateOffset);
    };

    calculateOffset();
    window.addEventListener("resize", onResize);

    return () => {
      window.removeEventListener("resize", onResize);
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className="flex w-full items-center justify-center transition-[height]"
      style={{ height: `calc(100vh - ${offsetTop}px)` }}
    >
      <LoadingAnimationSvg />
    </div>
  );
};

export default Loading;
