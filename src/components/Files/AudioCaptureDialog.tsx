import { Button } from "@/components/ui/button";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import CareIcon from "@/CAREUI/icons/CareIcon";

import { useTimer } from "@/hooks/useTimer";

import useVoiceRecorder from "@/Utils/useVoiceRecorder";
import { HrefLink } from "@/lib/router/HrefLink";

export interface AudioCaptureDialogProps {
  onHide: () => void;
  onCapture: (file: File, fileName: string) => void;
}

function RecordingTime() {
  return <span>{useTimer()}</span>;
}

function RecordingPreview({ recording }: { recording: Blob }) {
  const player = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    const url = URL.createObjectURL(recording);
    if (player.current) player.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [recording]);

  return (
    <audio
      ref={player}
      className="m-auto my-4 max-h-full max-w-full object-contain"
      controls
      autoPlay
    />
  );
}

export default function AudioCaptureDialog({
  onCapture,
  onHide,
}: AudioCaptureDialogProps) {
  const { t } = useTranslation();
  const {
    recording,
    requested,
    denied,
    isRecording,
    startRecording,
    stopRecording,
  } = useVoiceRecorder();

  const handleSubmit = () => {
    if (!recording) return;
    const fileName = `recording_${new Date().toISOString().replaceAll(".", "_").replaceAll(":", "_")}.mp3`;
    const file = new File([recording], fileName, { type: "audio/mpeg" });
    onHide();
    onCapture(file, fileName);
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-8 bg-black/70 p-6 text-center backdrop-blur-sm">
      {denied && (
        <div>
          <h2 className="font-bold text-white">
            {t("audio__allow_permission")}
          </h2>
          <div className="text-secondary-200">
            {t("audio__allow_permission_helper")}{" "}
            {/* TODO: find a better link that supports all browsers */}
            <HrefLink
              href="https://support.google.com/chrome/answer/2693767?hl=en&co=GENIE.Platform%3DAndroid"
              target="_blank"
              className="text-blue-400 underline"
            >
              {t("audio__allow_permission_button")}
            </HrefLink>
          </div>
        </div>
      )}
      {!denied && !recording && !isRecording && (
        <div>
          <h2 className="font-bold text-white">{t("audio__record")}</h2>
          <div className="text-secondary-200">{t("audio__record_helper")}</div>
          <div className="mt-4" id="start-recording">
            <Button
              variant="ghost"
              type="button"
              onClick={startRecording}
              disabled={requested}
              className="h-auto p-0 inline-flex aspect-square w-32 items-center justify-center rounded-full bg-white/10 text-6xl text-white hover:bg-white/20"
              aria-label={t("audio__record")}
            >
              <CareIcon icon="l-microphone" />
            </Button>
          </div>
        </div>
      )}
      {isRecording && (
        <div>
          <h2 className="inline-flex animate-pulse items-center gap-2 font-bold text-red-500">
            <div className="aspect-square w-5 rounded-full bg-red-500" />
            {t("audio__recording")}
          </h2>
          <div className="text-secondary-200">
            {t("audio__recording_helper")}
            <br />
            {t("audio__recording_helper_2")}
          </div>
          <div className="mt-4">
            <Button
              variant="ghost"
              type="button"
              onClick={stopRecording}
              id="stop-recording"
              className="h-auto p-0 inline-flex aspect-square w-32 animate-pulse items-center justify-center rounded-full bg-red-500/20 text-2xl text-red-500 hover:bg-red-500/30"
              aria-label={t("stop_recording")}
            >
              <RecordingTime />
            </Button>
          </div>
        </div>
      )}
      {recording && (
        <div>
          <h2 className="font-bold text-white">{t("audio__recorded")}</h2>
          <div className="text-secondary-200">
            <RecordingPreview recording={recording} />
          </div>
          <div className="mt-4 inline-flex items-center gap-2">
            <Button
              variant="default"
              type="button"
              onClick={handleSubmit}
              className="h-auto rounded-md bg-primary-500 px-4 py-2 text-white transition-all hover:bg-primary-600"
              id="save-recording"
            >
              <CareIcon icon="l-check" className="mr-2 text-lg" />
              {t("done")}
            </Button>
            <Button
              variant="ghost"
              type="button"
              onClick={startRecording}
              className="h-auto rounded-md bg-white/10 px-4 py-2 text-white transition-all hover:bg-white/20"
            >
              <CareIcon icon="l-history" className="mr-2 text-lg" />
              {t("audio__start_again")}
            </Button>
          </div>
        </div>
      )}
      <Button
        variant="ghost"
        type="button"
        onClick={onHide}
        className="h-auto rounded-md bg-white/10 px-4 py-2 text-white transition-all hover:bg-white/20"
      >
        <CareIcon icon="l-times" className="mr-2 text-lg" />
        {t("cancel")}
      </Button>
    </div>
  );
}
