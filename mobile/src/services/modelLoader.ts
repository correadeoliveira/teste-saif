import { validateModel } from "./inference";
import type { BehaviorModel } from "./types";
import bundled from "../../assets/behavior/model.json";
import bundledMotion from "../../assets/behavior/motion_model.json";
import { validateMotionModel, type MotionModel } from "./motion";

const model: BehaviorModel | null = validateModel(bundled) ? bundled as BehaviorModel : null;
const motion: MotionModel | null = validateMotionModel(bundledMotion) ? bundledMotion : null;

export function loadMotionModel(): MotionModel | null {
    return motion;
}

export function loadBundledModel(): BehaviorModel | null {
    return model;
}

export function modelVersion(): string {
    return model?.version ?? "indisponível";
}
