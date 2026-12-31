import { useCallback, useRef, useState } from "react";
import { findMissingRequirements, type ShaveRequirement } from "./shave-requirements";

/** Lets a shave start only when everything it needs is set up, and otherwise says what is missing. */
export function useShaveRequirements(isVideoHostConnected: boolean) {
  const [isChecking, setIsChecking] = useState(false);
  const [missing, setMissing] = useState<ShaveRequirement[]>([]);
  const isCheckingRef = useRef(false);
  const pendingStartRef = useRef<(() => void) | null>(null);

  const startWhenReady = useCallback(
    async (start: () => void) => {
      if (isCheckingRef.current) return;
      isCheckingRef.current = true;
      setIsChecking(true);
      pendingStartRef.current = start;
      try {
        const nowMissing = await findMissingRequirements(isVideoHostConnected);
        if (pendingStartRef.current !== start) return; // Cancelled during the check.
        setMissing(nowMissing);
        if (nowMissing.length === 0) start();
      } finally {
        isCheckingRef.current = false;
        setIsChecking(false);
      }
    },
    [isVideoHostConnected],
  );

  const checkAgain = useCallback(() => {
    if (pendingStartRef.current) void startWhenReady(pendingStartRef.current);
  }, [startWhenReady]);

  const dismiss = useCallback(() => {
    pendingStartRef.current = null;
    setMissing([]);
  }, []);

  return { isChecking, missing, startWhenReady, checkAgain, dismiss };
}
