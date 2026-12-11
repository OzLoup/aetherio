import { useEffect, useRef, useState } from "react";

/** Nobody touching anything for this long with the video stopped (paused,
 * ended or an error on screen): leave the player. */
export const IDLE_STOPPED_MS = 15 * 60_000;
/** Playing with no touch at all for this long (longer than any movie):
 * ask "¿Sigues viendo?"… */
export const IDLE_PLAYING_MS = 3 * 60 * 60_000;
/** …and leave if nobody answers within this. */
export const IDLE_ASK_MS = 60_000;
const CHECK_MS = 1_000;

const ACTIVITY = ["pointermove", "pointerdown", "keydown", "wheel", "touchstart"] as const;

/** What to do after `idleMs` without input. */
export function idleAction(idleMs: number, stopped: boolean): "none" | "ask" | "exit" {
  if (stopped) return idleMs >= IDLE_STOPPED_MS ? "exit" : "none";
  return idleMs >= IDLE_PLAYING_MS ? "ask" : "none";
}

/**
 * Leaves the player when nobody is there: someone left in a hurry with the
 * movie paused (or playing on and on). `onExit` saves the progress and goes
 * home. While asking, `secondsLeft` counts down; any input cancels it.
 */
export function useIdleExit({ enabled, stopped, onExit }: { enabled: boolean; stopped: boolean; onExit: () => void }) {
  const lastInput = useRef(0);
  const [askingSince, setAskingSince] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const exitRef = useRef(onExit);
  useEffect(() => {
    exitRef.current = onExit;
  });
  const state = useRef({ enabled, stopped, askingSince });
  useEffect(() => {
    state.current = { enabled, stopped, askingSince };
  });

  useEffect(() => {
    lastInput.current = Date.now();
    const onInput = () => {
      lastInput.current = Date.now();
      if (state.current.askingSince !== null) setAskingSince(null);
    };
    for (const e of ACTIVITY) window.addEventListener(e, onInput, { passive: true });
    const timer = window.setInterval(() => {
      const t = Date.now();
      setNow(t);
      const { enabled: on, stopped: st, askingSince: asking } = state.current;
      if (!on) {
        lastInput.current = t;
        return;
      }
      if (asking !== null) {
        if (t - asking >= IDLE_ASK_MS) {
          setAskingSince(null);
          exitRef.current();
        }
        return;
      }
      const action = idleAction(t - lastInput.current, st);
      if (action === "exit") exitRef.current();
      else if (action === "ask") setAskingSince(t);
    }, CHECK_MS);
    return () => {
      for (const e of ACTIVITY) window.removeEventListener(e, onInput);
      window.clearInterval(timer);
    };
  }, []);

  // A stopped video doesn't ask: it just leaves (handled above).
  const secondsLeft = askingSince === null ? null : Math.max(0, Math.ceil((askingSince + IDLE_ASK_MS - now) / 1000));
  return {
    asking: askingSince !== null,
    secondsLeft,
    keepWatching: () => {
      lastInput.current = Date.now();
      setAskingSince(null);
    },
  };
}
