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
  const streamRef = useRef<MediaStream | null>(null);
  // Counts starts and stops, so a start that resolves after a stop (or a
  // newer start) knows it is stale.
  const startIdRef = useRef(0);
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

  const startStream = useCallback(async () => {
    const startId = ++startIdRef.current;
    try {
      setcameraPermission("loading");
      const { hasPermission, mediaStream } =
        await requestPermission(constraints);

      if (startId !== startIdRef.current) {
        mediaStream?.getTracks().forEach((track) => track.stop());
        return;
      }

      if (!hasPermission || !mediaStream) {
        setcameraPermission("denied");
        onError?.();
        return;
      }

      // Store the stream before waiting again, so a stop meanwhile ends it.
      streamRef.current = mediaStream;
      // The device list only feeds the camera picker; the camera works
      // without it.
      const devices = await getCameraDevices().catch((err) => {
        console.error("Error listing devices:", err);
        return null;
      });
      if (startId !== startIdRef.current) return;
      if (devices) setDevices(devices);
      setcameraPermission("accepted");

      return mediaStream;
    } catch (err) {
      console.error("Error starting stream:", err);
    }
  }, [constraints, onError]);

  const stopStream = useCallback(() => {
    startIdRef.current += 1;
    if (!streamRef.current) return;

    try {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    } catch (err) {
      console.error("Error stopping stream:", err);
    }
  }, []);

  return {
    startStream,
    stopStream,
    stream: streamRef.current,
    devices,
    cameraPermission,
  };
};
