"use client";

import { useEffect, useRef, useState } from "react";

/**
 * عدّاد تنازلي لمرحلة لعب أوفلاين.
 * يعتمد على طابع زمني فعلي حتى لا يتأثر ببطء التبويب، ويستدعي onExpire مرة واحدة.
 */
export function usePhaseTimer(
  durationMs: number,
  active: boolean,
  onExpire: () => void,
  resetKey: string | number
): number {
  const [remainingMs, setRemainingMs] = useState(durationMs);
  const expireRef = useRef(onExpire);
  expireRef.current = onExpire;

  useEffect(() => {
    if (!active) return;
    const startedAt = Date.now();
    setRemainingMs(durationMs);
    let fired = false;

    const tick = () => {
      const left = durationMs - (Date.now() - startedAt);
      if (left <= 0) {
        setRemainingMs(0);
        if (!fired) {
          fired = true;
          expireRef.current();
        }
        return;
      }
      setRemainingMs(left);
    };

    tick();
    const id = window.setInterval(tick, 50);
    return () => window.clearInterval(id);
    // resetKey يعيد تشغيل العدّاد عند تغيّر الجولة/المرحلة
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, durationMs, resetKey]);

  return active ? remainingMs : durationMs;
}
