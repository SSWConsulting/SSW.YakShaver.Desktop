import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ListSentinel } from "../components/common/ListSentinel";
import { useIncrementalList } from "./useIncrementalList";

let observers: { notify: (isIntersecting: boolean) => void; disconnected: boolean }[] = [];

class FakeIntersectionObserver {
  private readonly entry: (typeof observers)[number];

  constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
    this.entry = {
      notify: (isIntersecting) => callback([{ isIntersecting }]),
      disconnected: false,
    };
    observers.push(this.entry);
  }

  observe() {}

  disconnect() {
    this.entry.disconnected = true;
  }
}

function notifyLatest(isIntersecting: boolean) {
  act(() => observers.at(-1)?.notify(isIntersecting));
}

function List({ count }: { count: number }) {
  const { visibleItems, hasMore, sentinelRef } = useIncrementalList(
    Array.from({ length: count }, (_, index) => index),
  );
  return (
    <ul>
      {visibleItems.map((item) => (
        <li key={item}>{item}</li>
      ))}
      {hasMore && <ListSentinel sentinelRef={sentinelRef} />}
    </ul>
  );
}

const renderedCount = () => screen.queryAllByRole("listitem").length;

describe("useIncrementalList", () => {
  beforeEach(() => {
    observers = [];
    vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders a short list completely without observing anything", () => {
    render(<List count={30} />);
    expect(renderedCount()).toBe(30);
    expect(observers).toHaveLength(0);
  });

  it("adds a page each time the sentinel is visible until everything is shown", () => {
    render(<List count={70} />);
    expect(renderedCount()).toBe(30);

    notifyLatest(false);
    expect(renderedCount()).toBe(30);

    notifyLatest(true);
    expect(renderedCount()).toBe(60);

    // Still visible after growing: the new observer reports it again.
    notifyLatest(true);
    expect(renderedCount()).toBe(70);
    expect(observers).toHaveLength(2);
    expect(observers.every((observer) => observer.disconnected)).toBe(true);
  });

  it("starts adding pages when a short list grows", () => {
    const { rerender } = render(<List count={5} />);
    rerender(<List count={100} />);
    expect(renderedCount()).toBe(30);

    notifyLatest(true);
    expect(renderedCount()).toBe(60);
  });
});
