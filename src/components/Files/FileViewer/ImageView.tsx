import {
  Contrast,
  RotateCcw,
  RotateCw,
  Scan,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  Ref,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import {
  ReactZoomPanPinchRef,
  TransformComponent,
  TransformWrapper,
} from "react-zoom-pan-pinch";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";

import { ViewHandle } from "@/components/Files/FileViewer/types";
import { useElementSize } from "@/components/Files/FileViewer/useElementSize";
import { ViewerIconButton } from "@/components/Files/FileViewer/ViewerIconButton";
import {
  ViewerToolbar,
  ViewerToolbarSeparator,
} from "@/components/Files/FileViewer/ViewerToolbar";

const ZOOM_STEP = 0.4;
const DEFAULT_ADJUST = { brightness: 100, contrast: 100, invert: false };

interface ImageViewProps {
  url: string;
  alt: string;
  onError: () => void;
  ref?: Ref<ViewHandle>;
}

/**
 * Shows an image fitted to the stage, never upscaled past its own pixels.
 * Zoom, pan, rotation and view adjustments only change how it is drawn here.
 */
export default function ImageView({ url, alt, onError, ref }: ImageViewProps) {
  const { t } = useTranslation();
  const transformRef = useRef<ReactZoomPanPinchRef>(null);
  const [frameRef, frame] = useElementSize<HTMLDivElement>();
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [rotation, setRotation] = useState(0);
  const [scale, setScale] = useState(1);
  const [isPanning, setIsPanning] = useState(false);
  const [adjust, setAdjust] = useState(DEFAULT_ADJUST);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const brightnessId = useId();
  const contrastId = useId();
  const invertId = useId();

  const sideways = Math.abs(rotation / 90) % 2 === 1;
  const boxWidth = natural ? (sideways ? natural.h : natural.w) : 0;
  const boxHeight = natural ? (sideways ? natural.w : natural.h) : 0;
  // The scale at which the image fits the frame; small images keep 100%.
  const fit =
    natural && frame.width && frame.height
      ? Math.min(1, frame.width / boxWidth, frame.height / boxHeight)
      : 1;
  const zoomPercent = Math.round(scale * fit * 100);
  const isFitted = Math.abs(scale - 1) < 0.01;

  // A new rotation or frame size refits the image.
  useEffect(() => {
    transformRef.current?.resetTransform(0);
  }, [rotation, frame.width, frame.height]);

  const fitToScreen = () => transformRef.current?.resetTransform(200);
  const actualSize = () => transformRef.current?.centerView(1 / fit, 200);

  useImperativeHandle(ref, () => ({
    zoomIn: () => transformRef.current?.zoomIn(ZOOM_STEP),
    zoomOut: () => transformRef.current?.zoomOut(ZOOM_STEP),
    fit: fitToScreen,
    rotate: (direction) => setRotation((r) => r + direction * 90),
    toggleAdjust: () => setAdjustOpen((open) => !open),
  }));

  const filter = `brightness(${adjust.brightness}%) contrast(${adjust.contrast}%)${
    adjust.invert ? " invert(1)" : ""
  }`;
  const isAdjusted =
    adjust.brightness !== 100 || adjust.contrast !== 100 || adjust.invert;

  return (
    <div className="absolute inset-0">
      {/* The area the image is fitted to, clear of the toolbar. */}
      <div
        ref={frameRef}
        aria-hidden
        className="pointer-events-none absolute inset-0 md:inset-x-10 md:top-6 md:bottom-24"
      />
      {!natural && (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="h-3/5 w-2/5 max-w-md animate-pulse rounded-md bg-white/10" />
        </div>
      )}
      <TransformWrapper
        ref={transformRef}
        minScale={0.5}
        maxScale={Math.max(4, 8 / fit)}
        centerOnInit
        wheel={{ step: 0.15 }}
        doubleClick={{ mode: "toggle", step: 1 }}
        panning={{ velocityDisabled: true }}
        onTransform={(_, state) => setScale(state.scale)}
        onPanningStart={() => setIsPanning(true)}
        onPanningStop={() => setIsPanning(false)}
      >
        <TransformComponent
          wrapperStyle={{ width: "100%", height: "100%" }}
          contentStyle={{ width: "100%", height: "100%" }}
          wrapperClass={isPanning ? "cursor-grabbing" : "cursor-grab"}
        >
          <div className="flex size-full items-center justify-center">
            <div
              className={cn(
                "relative",
                natural && "shadow-2xl shadow-black/60",
              )}
              style={{ width: boxWidth * fit, height: boxHeight * fit }}
            >
              <img
                src={url}
                alt={alt}
                draggable={false}
                decoding="async"
                onLoad={(event) =>
                  setNatural({
                    w: event.currentTarget.naturalWidth,
                    h: event.currentTarget.naturalHeight,
                  })
                }
                onError={onError}
                className={cn(
                  "absolute top-1/2 left-1/2 max-w-none select-none transition-transform duration-300 ease-out",
                  !natural && "opacity-0",
                )}
                style={
                  natural
                    ? {
                        width: natural.w * fit,
                        height: natural.h * fit,
                        transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
                        filter: isAdjusted ? filter : undefined,
                      }
                    : undefined
                }
              />
            </div>
          </div>
        </TransformComponent>
      </TransformWrapper>

      <ViewerToolbar label={t("image_tools")}>
        <ViewerIconButton
          label={t("zoom_out")}
          shortcut="−"
          side="top"
          onClick={() => transformRef.current?.zoomOut(ZOOM_STEP)}
        >
          <ZoomOut />
        </ViewerIconButton>
        <Button
          variant="ghost"
          size="sm"
          className="w-16 px-0 font-mono text-xs font-medium tabular-nums"
          aria-label={isFitted ? t("show_actual_size") : t("fit_to_screen")}
          onClick={isFitted ? actualSize : fitToScreen}
        >
          {zoomPercent}%
        </Button>
        <ViewerIconButton
          label={t("zoom_in")}
          shortcut="+"
          side="top"
          onClick={() => transformRef.current?.zoomIn(ZOOM_STEP)}
        >
          <ZoomIn />
        </ViewerIconButton>
        <ViewerToolbarSeparator />
        <ViewerIconButton
          label={t("rotate_left")}
          shortcut="⇧R"
          side="top"
          onClick={() => setRotation((r) => r - 90)}
        >
          <RotateCcw />
        </ViewerIconButton>
        <ViewerIconButton
          label={t("rotate_right")}
          shortcut="R"
          side="top"
          onClick={() => setRotation((r) => r + 90)}
        >
          <RotateCw />
        </ViewerIconButton>
        <ViewerToolbarSeparator />
        <Popover open={adjustOpen} onOpenChange={setAdjustOpen}>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              aria-pressed={isAdjusted}
              className={cn(
                "text-muted-foreground hover:text-foreground",
                isAdjusted && "bg-primary-100 text-primary-900",
              )}
            >
              <Contrast />
              {t("adjust")}
            </Button>
          </PopoverTrigger>
          <PopoverContent side="top" sideOffset={12} className="w-76 gap-4">
            <div className="flex items-center justify-between">
              <p className="font-semibold">{t("adjust_view")}</p>
              <Button
                variant="ghost"
                size="xs"
                disabled={!isAdjusted}
                onClick={() => setAdjust(DEFAULT_ADJUST)}
              >
                {t("reset")}
              </Button>
            </div>
            <div className="flex flex-col gap-2">
              <div className="flex justify-between">
                <Label htmlFor={brightnessId}>{t("brightness")}</Label>
                <span className="font-mono text-xs text-muted-foreground tabular-nums">
                  {adjust.brightness}%
                </span>
              </div>
              <input
                id={brightnessId}
                type="range"
                min={40}
                max={200}
                value={adjust.brightness}
                onChange={(e) =>
                  setAdjust((a) => ({
                    ...a,
                    brightness: Number(e.target.value),
                  }))
                }
                className="w-full accent-primary"
              />
            </div>
            <div className="flex flex-col gap-2">
              <div className="flex justify-between">
                <Label htmlFor={contrastId}>{t("contrast")}</Label>
                <span className="font-mono text-xs text-muted-foreground tabular-nums">
                  {adjust.contrast}%
                </span>
              </div>
              <input
                id={contrastId}
                type="range"
                min={40}
                max={250}
                value={adjust.contrast}
                onChange={(e) =>
                  setAdjust((a) => ({ ...a, contrast: Number(e.target.value) }))
                }
                className="w-full accent-primary"
              />
            </div>
            <div className="flex items-center justify-between">
              <Label htmlFor={invertId}>{t("invert_colors")}</Label>
              <Switch
                id={invertId}
                size="sm"
                checked={adjust.invert}
                onCheckedChange={(invert) =>
                  setAdjust((a) => ({ ...a, invert }))
                }
              />
            </div>
            <p className="text-xs text-soft-foreground">
              {t("adjust_view_note")}
            </p>
          </PopoverContent>
        </Popover>
        <ViewerToolbarSeparator />
        <ViewerIconButton
          label={t("fit_to_screen")}
          shortcut="0"
          side="top"
          onClick={fitToScreen}
        >
          <Scan />
        </ViewerIconButton>
      </ViewerToolbar>
    </div>
  );
}
