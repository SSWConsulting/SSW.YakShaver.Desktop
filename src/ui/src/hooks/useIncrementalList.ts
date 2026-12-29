import { type RefObject, useEffect, useRef, useState } from "react";

const PAGE_SIZE = 30;

interface IncrementalList<T> {
  visibleItems: readonly T[];
  hasMore: boolean;
  /** Attach to a `ListSentinel` rendered only while `hasMore` is true. */
  sentinelRef: RefObject<HTMLDivElement | null>;
}

/** Renders a long list a page at a time, adding the next page when the sentinel becomes visible. */
export function useIncrementalList<T>(items: readonly T[]): IncrementalList<T> {
  const [limit, setLimit] = useState(PAGE_SIZE);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const hasMore = items.length > limit;

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!hasMore || !sentinel) {
      return;
    }

    // Observers report changes only, so a new one per page is what notices a sentinel that is still
    // visible after the last page was added (tall windows, fast scrolling).
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setLimit(limit + PAGE_SIZE);
      }
    });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, limit]);

  return { visibleItems: hasMore ? items.slice(0, limit) : items, hasMore, sentinelRef };
}
