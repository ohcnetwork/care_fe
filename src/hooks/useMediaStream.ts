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

const stopTracks = (stream: MediaStream | null) =>
  stream?.getTracks().forEach((track) => track.stop());

export const useMediaStream = ({
  constraints,
  onError,
}: useMediaStreamProps) => {
  const streamRef = useRef<MediaStream | null>(null);
  // Bumped by every start/stop so a getUserMedia that resolves late is dropped.
  const generationRef = useRef(0);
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
    const generation = ++generationRef.current;
    try {
      setcameraPermission("loading");
      const { hasPermission, mediaStream } =
        await requestPermission(constraints);

      if (generation !== generationRef.current) {
        // stopStream/startStream/unmount ran while we were waiting.
        stopTracks(mediaStream);
        return;
      }

      if (!hasPermission || !mediaStream) {
        setcameraPermission("denied");
        onError?.();
        return;
      }

      stopTracks(streamRef.current);
      streamRef.current = mediaStream;
      const devices = await getCameraDevices();
      // A newer start or stopStream ran while devices were listed.
      if (generation !== generationRef.current) {
        stopTracks(mediaStream);
        if (streamRef.current === mediaStream) streamRef.current = null;
        return;
      }
      setDevices(devices);
      setcameraPermission("accepted");

      return mediaStream;
    } catch (err) {
      console.error("Error starting stream:", err);
    }
  }, [constraints, onError]);

  const stopStream = useCallback(() => {
    generationRef.current++;
    try {
      stopTracks(streamRef.current);
      streamRef.current = null;
    } catch (err) {
      console.error("Error stopping stream:", err);
    }
  }, []);

  useEffect(() => stopStream, [stopStream]);

  return {
    startStream,
    stopStream,
    stream: streamRef.current,
    devices,
    cameraPermission,
  };
};
