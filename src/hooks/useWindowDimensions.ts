import { useEffect, useState } from "react";

const getWindowDimensions = () => {
  return {
    width: window.innerWidth,
    height: window.innerHeight,
  };
};

/**
 * A hook that returns the current window dimensions.
 * @example
 * const { height, width } = useWindowDimensions();
 * @returns The current window dimensions.
 */
export default function useWindowDimensions() {
  const [windowDimensions, setWindowDimensions] = useState(getWindowDimensions);

  useEffect(() => {
    let frame = 0;
    // At most one update per frame, and none when the size did not change.
    function handleResize() {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const next = getWindowDimensions();
        setWindowDimensions((previous) =>
          previous.width === next.width && previous.height === next.height
            ? previous
            : next,
        );
      });
    }

    window.addEventListener("resize", handleResize);
    return () => {
      window.removeEventListener("resize", handleResize);
      cancelAnimationFrame(frame);
    };
  }, []);

  return windowDimensions;
}
