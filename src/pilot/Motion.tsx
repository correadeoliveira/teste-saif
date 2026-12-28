import React, { useCallback, useLayoutEffect, useRef, useState } from "react";
import {
    MIN_OBSERVATIONS, progress, type MotionProfile,
} from "../../mobile/src/services/motionReference";
import { createMotionReader, type Signal } from "./motion.ts";
import "./motion.css";

type Props = {
    profile: MotionProfile;
    onChange: (profile: MotionProfile) => void;
    disabled: boolean;
};

const messages = {
    idle: "Sensor desligado",
    requesting: "Aguardando permissão…",
    waiting: "Aguardando sinal contínuo…",
    paused: "Leitura interrompida. Inicie de novo para continuar.",
    unsupported: "Abra esta página por HTTPS em um celular com sensor de movimento.",
    denied: "Acesso negado. Confira a permissão de movimento no navegador.",
    insufficient: "Sem sinal suficiente. Leitura encerrada. Confira o sensor e tente de novo.",
};
type State = keyof typeof messages;

function Meter({ label, count }: { label: string; count: number }) {
    return (
        <div className="motion-meter">
            <div>
                <span>{label}</span>
                <strong>{count < MIN_OBSERVATIONS ? `${count} / ${MIN_OBSERVATIONS}` : `${count} trechos`}</strong>
            </div>
            <div aria-hidden="true" className="motion-bars">
                {Array.from({ length: MIN_OBSERVATIONS }, (_, i) => <span key={i} data-lit={i < count} />)}
            </div>
        </div>
    );
}

export default function Motion({ profile, onChange, disabled }: Props) {
    const current = useRef(profile);
    const change = useRef(onChange);
    const session = useRef<AbortController | null>(null);
    const [state, setState] = useState<State>("idle");
    const [signal, setSignal] = useState<Signal | null>(null);
    const active = state === "requesting" || state === "waiting";
    const counts = progress(profile);

    useLayoutEffect(() => { current.current = profile; }, [profile]);
    useLayoutEffect(() => { change.current = onChange; }, [onChange]);

    const stop = useCallback((reason: State) => {
        session.current?.abort();
        session.current = null;
        setSignal(null);
        setState(reason);
    }, []);

    useLayoutEffect(() => {
        if (disabled) stop("idle");
        return () => session.current?.abort();
    }, [disabled, stop]);

    async function start() {
        if (disabled || session.current || document.hidden) return;
        const sensor = window.DeviceMotionEvent as typeof DeviceMotionEvent & {
            requestPermission?: () => Promise<string>;
        };
        if (!window.isSecureContext || !sensor) return stop("unsupported");
        const controller = new AbortController();
        session.current = controller;
        const { signal } = controller;
        const pause = () => stop("paused");
        window.addEventListener("pagehide", pause, { signal });
        document.addEventListener("visibilitychange", () => {
            if (document.hidden) pause();
        }, { signal });

        // iOS requires a user gesture. Never resume automatically, including
        // when the permission dialog resolves after this tab was hidden.
        setState("requesting");
        try {
            const permission = await sensor.requestPermission?.();
            if (signal.aborted) return;
            if (sensor.requestPermission && permission !== "granted") return stop("denied");
        } catch {
            if (!signal.aborted) stop("denied");
            return;
        }
        if (document.hidden) return pause();
        setState("waiting");
        const reader = createMotionReader();
        const timeout = () => window.setTimeout(() => stop("insufficient"), 5_000);
        let watchdog = timeout();
        signal.addEventListener("abort", () => {
            window.clearTimeout(watchdog);
            reader.clear();
        }, { once: true });
        window.addEventListener("devicemotion", event => {
            if (document.hidden) return pause();
            const result = reader.push(event, current.current);
            if (!result) return;
            window.clearTimeout(watchdog);
            watchdog = timeout();
            setSignal(result.signal);
            if (result.profile) {
                current.current = result.profile;
                change.current(result.profile);
            }
        }, { signal });
    }

    return (
        <section className="pilot-motion" aria-labelledby="motion-heading">
            <div className="motion-head">
                <h2 id="motion-heading">Movimento</h2>
                <span role="status" data-signal={!!signal}>
                    {signal ? (signal.activity === "still" ? "Em repouso" : "Em movimento") : messages[state]}
                </span>
            </div>
            <p id="motion-privacy">
                O sensor só funciona com esta tela visível. A conta recebe apenas os histogramas de movimento.
                As leituras brutas ficam na memória e são descartadas ao concluir cada trecho ou parar.
            </p>
            <button type="button" className="motion-action" disabled={disabled}
                aria-describedby="motion-privacy" onClick={active ? () => stop("idle") : start}>
                {active ? "Parar leitura" : "Iniciar leitura"}
            </button>
            {signal && (
                <p className="motion-quality">
                    {signal.count} amostras · {signal.hz} Hz · {signal.accepted ? "Trecho incorporado" : "Fora do padrão, trecho descartado"}
                </p>
            )}
            <div className="motion-progress">
                <Meter label="Repouso" count={counts.still} />
                <Meter label="Movimento" count={counts.moving} />
            </div>
            <p className="motion-hint">
                Cada referência começa com {MIN_OBSERVATIONS} trechos válidos de 2 segundos.
                Use o aparelho normalmente. A leitura não identifica roubos.
            </p>
        </section>
    );
}
