import { useCallback, useEffect, useRef, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import { AppState } from "react-native";

import { startSensorStream, sensorsAvailable } from "../services/sensors";
import type { ImuSample } from "../services/types";
import { DEFAULT_CAPTURE_MS } from "../services/types";
import { logImuDiscard } from "../services/telemetry";

export type StreamStatus = "idle" | "running" | "unavailable";

export function useSensorStream(opts?: {
    durationMs?: number;
    useGyroscope?: boolean;
    onComplete?: (samples: ImuSample[]) => void;
}) {
    const durationMs = opts?.durationMs ?? DEFAULT_CAPTURE_MS;
    const useGyroscope = opts?.useGyroscope ?? true;
    const [status, setStatus] = useState<StreamStatus>("idle");
    const [count, setCount] = useState(0);
    const [live, setLive] = useState<ImuSample | null>(null);
    const [elapsedMs, setElapsedMs] = useState(0);
    const unsub = useRef<null | (() => void)>(null);
    const buffer = useRef<ImuSample[]>([]);
    const startedAt = useRef<number>(0);
    const generation = useRef(0);
    const onCompleteRef = useRef(opts?.onComplete);

    useEffect(() => {
        onCompleteRef.current = opts?.onComplete;
    }, [opts?.onComplete]);

    const stop = useCallback((reason: "cancelled" | "interrupted" | "completed" = "cancelled") => {
        generation.current++;
        if (!unsub.current) return;
        unsub.current();
        unsub.current = null;
        if (reason !== "completed") logImuDiscard(reason, buffer.current.length);
        setCount(buffer.current.length);
        setLive(null);
        buffer.current = [];
        setStatus("idle");
        setElapsedMs(performance.now() - startedAt.current);
    }, []);

    const start = useCallback(async () => {
        const id = ++generation.current;
        const avail = await sensorsAvailable(useGyroscope);
        if (generation.current !== id) return false;
        if (!avail.accel) {
            logImuDiscard("unavailable", 0);
            setStatus("unavailable");
            return false;
        }
        buffer.current = [];
        setCount(0);
        setLive(null);
        startedAt.current = performance.now();
        setElapsedMs(0);
        try {
            const cleanup = await startSensorStream((sample) => {
                if (generation.current === id) buffer.current.push(sample);
            }, avail.gyro);
            if (generation.current !== id) {
                cleanup();
                return false;
            }
            unsub.current?.();
            unsub.current = cleanup;
            setStatus("running");
            return true;
        } catch {
            if (generation.current === id) {
                logImuDiscard("unavailable", 0);
                setStatus("unavailable");
            }
            return false;
        }
    }, [useGyroscope]);

    useEffect(() => {
        if (status !== "running") return;
        const id = setInterval(() => {
            if (!unsub.current) return;
            const elapsed = performance.now() - startedAt.current;
            setElapsedMs(elapsed);
            setCount(buffer.current.length);
            setLive(buffer.current.at(-1) ?? null);
            if (elapsed >= durationMs) {
                const captured = buffer.current;
                stop("completed");
                onCompleteRef.current?.(captured);
            }
        }, 100);
        return () => clearInterval(id);
    }, [status, durationMs, stop]);

    useFocusEffect(useCallback(() => {
        const subscription = AppState.addEventListener("change", (state) => {
            if (state !== "active") stop("interrupted");
        });
        return () => {
            subscription.remove();
            stop("interrupted");
        };
    }, [stop]));

    return {
        status,
        live,
        elapsedMs,
        count,
        start,
        stop,
    };
}
