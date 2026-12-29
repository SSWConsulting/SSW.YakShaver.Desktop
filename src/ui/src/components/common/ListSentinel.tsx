import type { RefObject } from "react";

interface ListSentinelProps {
  sentinelRef: RefObject<HTMLDivElement | null>;
}

/**
 * Invisible marker over the last 800px of an incremental list (see `useIncrementalList`), so the next
 * page is added before the user reaches the end. Its parent must be `relative`.
 */
export function ListSentinel({ sentinelRef }: ListSentinelProps) {
  return (
    <div
      ref={sentinelRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 bottom-0 h-200"
    />
  );
}
