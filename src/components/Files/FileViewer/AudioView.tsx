import { Pause, Play, RotateCcw, RotateCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";

import { FileTypeIcon } from "@/components/Files/FileViewer/FileTypeIcon";

const BAR_COUNT = 96;
const SPEEDS = [1, 1.25, 1.5, 2];
// Larger or longer recordings skip the waveform rather than decode it all.
const MAX_WAVEFORM_BYTES = 30 * 1024 * 1024;
const MAX_WAVEFORM_SECONDS = 15 * 60;
// Peaks need no fidelity: decoding at a low rate keeps the decoded audio
// small (15 minutes of stereo is under 60 MB).
const WAVEFORM_SAMPLE_RATE = 8000;

const formatTime = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
};

/**
 * Loudness peaks of the recording, 0 to 1, or null when it can't be read.
 * Waits for the duration, so a long recording is never decoded.
 */
function useWaveform(url: string, duration: number) {
  const [peaks, setPeaks] = useState<number[] | null>(null);
  const decodable = duration > 0 && duration <= MAX_WAVEFORM_SECONDS;
  useEffect(() => {
    if (!decodable) return;
    const controller = new AbortController();
    (async () => {
      try {
        const response = await fetch(url, { signal: controller.signal });
        const length = response.headers.get("content-length");
        if (!response.ok || !length || Number(length) > MAX_WAVEFORM_BYTES) {
          return;
        }
        const context = new OfflineAudioContext(1, 1, WAVEFORM_SAMPLE_RATE);
        const buffer = await context.decodeAudioData(
          await response.arrayBuffer(),
        );
        const samples = buffer.getChannelData(0);
        const block = Math.max(1, Math.floor(samples.length / BAR_COUNT));
        const values = Array.from({ length: BAR_COUNT }, (_, bar) => {
          let sum = 0;
          for (let i = bar * block; i < (bar + 1) * block; i += 16) {
            sum += samples[i] * samples[i];
          }
          return Math.sqrt(sum / (block / 16));
        });
        const loudest = Math.max(...values) || 1;
        if (!controller.signal.aborted) {
          setPeaks(values.map((value) => value / loudest));
        }
      } catch {
        // No waveform: the player shows a plain track instead.
      }
    })();
    return () => controller.abort();
  }, [url, decodable]);
  return peaks;
}

/** A player for audio notes: waveform, seeking, skipping and speed. */
export default function AudioView({
  url,
  title,
  subtitle,
  onError,
}: {
  url: string;
  title: string;
  subtitle?: string;
  onError: () => void;
}) {
  const { t } = useTranslation();
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState(1);
  const peaks = useWaveform(url, duration);
  const progress = duration ? currentTime / duration : 0;

  const seekTo = (seconds: number) => {
    const audio = audioRef.current;
    if (!audio || !duration) return;
    audio.currentTime = Math.min(duration, Math.max(0, seconds));
    setCurrentTime(audio.currentTime);
  };

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!audio.paused) return audio.pause();
    // Pausing or leaving before playback starts rejects play(); only a
    // format the browser can't play is an error. Load errors reach onError.
    audio.play().catch((error: DOMException) => {
      if (error.name === "NotSupportedError" && audioRef.current) onError();
    });
  };

  const bars = peaks ?? Array.from({ length: BAR_COUNT }, () => 0.18);

  return (
    <div className="absolute inset-0 flex items-center justify-center p-4">
      <audio
        ref={audioRef}
        src={url}
        preload="metadata"
        onLoadedMetadata={(event) => {
          // Recorded WebM files report no duration until read to the end.
          if (!Number.isFinite(event.currentTarget.duration)) {
            event.currentTarget.currentTime = 24 * 60 * 60;
          } else {
            setDuration(event.currentTarget.duration);
          }
        }}
        onDurationChange={(event) => {
          const audio = event.currentTarget;
          if (Number.isFinite(audio.duration) && !duration) {
            setDuration(audio.duration);
            audio.currentTime = 0;
          }
        }}
        onTimeUpdate={(event) =>
          setCurrentTime(event.currentTarget.currentTime)
        }
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onError={onError}
      />
      <div className="flex w-full max-w-xl flex-col gap-5 rounded-2xl border bg-background p-5 shadow-[0_1px_2px_rgba(0,0,0,0.05),0_18px_40px_-18px_rgba(0,0,0,0.25)] sm:p-6">
        <div className="flex min-w-0 items-center gap-3">
          <FileTypeIcon kind="audio" size="lg" />
          <div className="min-w-0">
            <p className="truncate text-base font-semibold">{title}</p>
            {subtitle && (
              <p className="truncate text-sm text-soft-foreground">
                {subtitle}
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <div className="relative flex h-18 items-center gap-0.5 rounded-md outline-offset-4 has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-ring">
            {bars.map((peak, index) => (
              <span
                key={index}
                aria-hidden
                className={cn(
                  "flex-1 rounded-full transition-colors",
                  index / BAR_COUNT < progress
                    ? "bg-primary-700 dark:bg-primary-400"
                    : "bg-neutral-300 dark:bg-neutral-700",
                )}
                style={{ height: `${Math.max(6, peak * 100)}%` }}
              />
            ))}
            <input
              type="range"
              min={0}
              max={duration || 0}
              step={0.1}
              value={currentTime}
              onChange={(event) => seekTo(Number(event.target.value))}
              aria-label={t("seek")}
              aria-valuetext={`${formatTime(currentTime)} / ${formatTime(duration)}`}
              className="absolute inset-0 size-full cursor-pointer opacity-0"
            />
          </div>
          <div className="flex justify-between font-mono text-xs text-muted-foreground tabular-nums">
            <span>{formatTime(currentTime)}</span>
            <span>{formatTime(duration)}</span>
          </div>
        </div>
        <div className="relative flex items-center justify-center gap-4">
          <Button
            variant="ghost"
            size="icon-lg"
            aria-label={t("back_10_seconds")}
            onClick={() => seekTo(currentTime - 10)}
          >
            <RotateCcw />
          </Button>
          <Button
            size="icon-xl"
            className="size-14 rounded-full!"
            aria-label={playing ? t("pause") : t("play")}
            onClick={togglePlay}
          >
            {playing ? (
              <Pause className="fill-current" />
            ) : (
              <Play className="ml-0.5 fill-current" />
            )}
          </Button>
          <Button
            variant="ghost"
            size="icon-lg"
            aria-label={t("forward_10_seconds")}
            onClick={() => seekTo(currentTime + 10)}
          >
            <RotateCw />
          </Button>
          <Button
            variant="outline"
            size="xs"
            className="absolute right-0 font-mono tabular-nums"
            aria-label={t("playback_speed", { speed })}
            onClick={() => {
              const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
              setSpeed(next);
              if (audioRef.current) audioRef.current.playbackRate = next;
            }}
          >
            {speed}×
          </Button>
        </div>
      </div>
    </div>
  );
}
