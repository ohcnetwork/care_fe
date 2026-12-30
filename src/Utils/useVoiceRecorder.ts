import { useEffect, useState } from "react";

function stopTracks(stream: MediaStream) {
  stream.getTracks().forEach((track) => {
    if (track.readyState !== "ended") track.stop();
  });
}

function stopRecorder(recorder: MediaRecorder) {
  if (recorder.state !== "inactive") recorder.stop();
  stopTracks(recorder.stream);
}

export default function useVoiceRecorder() {
  const [requested, setRequested] = useState(false);
  const [recorder, setRecorder] = useState<MediaRecorder | null>(null);
  const [recording, setRecording] = useState<Blob | null>(null);
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    if (!requested) return;

    // One effect owns one stream, including a permission grant that arrives
    // after the user has already cancelled or navigated away.
    let disposed = false;
    let active: MediaRecorder | undefined;
    const fail = () => {
      if (disposed) return;
      if (active) active.onstop = null;
      setDenied(true);
      setRequested(false);
      setRecorder(null);
    };

    async function capture() {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          sampleRate: 44100,
          channelCount: 1,
        },
      });
      if (disposed) {
        stopTracks(stream);
        return;
      }

      try {
        const current = new MediaRecorder(stream, {
          mimeType: MediaRecorder.isTypeSupported("audio/webm")
            ? "audio/webm"
            : "audio/mp4",
        });
        active = current;
        const chunks: Blob[] = [];
        current.ondataavailable = ({ data }) => chunks.push(data);
        current.onerror = fail;
        current.onstop = () => {
          setRecording(new Blob(chunks, { type: current.mimeType }));
          setRequested(false);
          setRecorder(null);
        };
        current.start();
        setRecorder(current);
      } catch {
        stopTracks(stream);
        fail();
      }
    }

    capture().catch(fail);
    return () => {
      disposed = true;
      if (!active) return;
      // Only an explicit Stop should produce a preview. Discard queued
      // events on cancel, error or unmount before stopping the stream.
      active.ondataavailable = null;
      active.onstop = null;
      active.onerror = null;
      stopRecorder(active);
    };
  }, [requested]);

  return {
    recording,
    denied,
    requested,
    isRecording: !!recorder,
    startRecording: () => {
      setRecording(null);
      setRequested(true);
    },
    stopRecording: () => {
      if (recorder) stopRecorder(recorder);
    },
  };
}
