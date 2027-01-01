import { useCallback, useEffect, useRef, useState } from "react";

import { useMediaDevicePermission } from "@/Utils/useMediaDevicePermission";

interface useMediaStreamProps {
  constraints: MediaStreamConstraints;
  onError?: () => void;
}

type MediaStreamState = "accepted" | "denied" | "loading";

const getCameraDevices = async () => {
  return await navigator.mediaDevices.enumerateDevices();
};

export const useMediaStream = ({
  constraints,
  onError,
}: useMediaStreamProps) => {
  const requestId = useRef(0);
  const streamRef = useRef<MediaStream | null>(null);
  const { requestPermission } = useMediaDevicePermission();
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [cameraPermission, setcameraPermission] =
    useState<MediaStreamState>("loading");

  const updateDevices = useCallback(async () => {
    try {
      const list = await getCameraDevices();
      setDevices(list);
    } catch (err) {
      console.error("Error enumerating devices:", err);
    }
  }, []);

  useEffect(() => {
    navigator.mediaDevices.addEventListener("devicechange", updateDevices);

    return () => {
      navigator.mediaDevices.removeEventListener("devicechange", updateDevices);
    };
  }, [updateDevices]);

  const stopStream = useCallback(() => {
    // Permission and device discovery can finish after a close or camera switch.
    requestId.current++;
    if (!streamRef.current) return;

    try {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    } catch (err) {
      console.error("Error stopping stream:", err);
    }
  }, []);

  const startStream = useCallback(async () => {
    stopStream();
    const id = requestId.current;
    const isCurrent = () => id === requestId.current;
    try {
      setcameraPermission("loading");
      const { hasPermission, mediaStream } = await requestPermission(
        constraints,
        isCurrent,
      );

      if (!isCurrent()) {
        mediaStream?.getTracks().forEach((track) => track.stop());
        return;
      }

      if (!hasPermission || !mediaStream) {
        setcameraPermission("denied");
        onError?.();
        return;
      }

      streamRef.current = mediaStream;
      const list = await getCameraDevices();
      if (!isCurrent()) return;

      setDevices(list);
      setcameraPermission("accepted");

      return mediaStream;
    } catch (err) {
      if (!isCurrent()) return;
      stopStream();
      console.error("Error starting stream:", err);
    }
  }, [constraints, onError, requestPermission, stopStream]);

  return {
    startStream,
    stopStream,
    stream: streamRef.current,
    devices,
    cameraPermission,
  };
};
