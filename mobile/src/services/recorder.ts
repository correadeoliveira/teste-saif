import type { ImuSample, MotionLabel, SessionLabel, SessionMeta } from "./types";
import { TARGET_HZ } from "./types";
import { persistSession } from "./sessionStore";

export type RecorderState = {
    running: boolean;
    samples: ImuSample[];
    startedAt: Date | null;
};

export function createBuffer(): ImuSample[] {
    return [];
}

export function pushSample(buffer: ImuSample[], sample: ImuSample): number {
    buffer.push(sample);
    return buffer.length;
}

export async function finalizeRecording(opts: {
    samples: ImuSample[];
    startedAt: Date;
    activity: string;
    label: SessionLabel;
    motionLabel?: MotionLabel;
}): Promise<SessionMeta> {
    const endedAt = new Date();
    return persistSession({
        ...opts,
        endedAt,
        targetHz: TARGET_HZ,
    });
}
