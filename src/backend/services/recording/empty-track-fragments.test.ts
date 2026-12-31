import { describe, expect, it } from "vitest";
import { hideEmptyTrackFragments } from "./empty-track-fragments";

function box(type: string, ...content: Uint8Array[]): Buffer {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(8 + content.reduce((size, part) => size + part.length, 0));
  header.write(type, 4, "latin1");
  return Buffer.concat([header, ...content]);
}

/** A track fragment with one `trun`: 4 bytes of version and flags, then the sample count. */
function trackFragment(sampleCount: number): Buffer {
  const run = Buffer.alloc(8);
  run.writeUInt32BE(sampleCount, 4);
  return box("traf", box("tfhd", Buffer.alloc(8)), box("trun", run));
}

function hide(recording: Buffer): Buffer {
  const copy = Buffer.from(recording);
  hideEmptyTrackFragments(copy);
  return copy;
}

describe("hideEmptyTrackFragments", () => {
  const start = box("ftyp", Buffer.from("isom"));
  const media = box("mdat", Buffer.from("traf data that is not a box"));

  it("marks a track fragment without samples as free space and changes nothing else", () => {
    const video = trackFragment(1);
    const audio = trackFragment(0);
    const hidden = Buffer.from(audio);
    hidden.write("free", 4, "latin1");

    expect(hide(Buffer.concat([start, box("moof", video, audio), media]))).toEqual(
      Buffer.concat([start, box("moof", video, hidden), media]),
    );
  });

  it("leaves a recording without empty fragments as it is", () => {
    const recording = Buffer.concat([start, box("moof", trackFragment(3)), media]);

    expect(hide(recording)).toEqual(recording);
  });

  it.each([
    ["cut off inside a box", box("moof", trackFragment(0)).subarray(0, 30)],
    ["with a box size of zero", Buffer.alloc(32)],
    ["that is not an MP4", Buffer.from("not an mp4 file")],
  ])("leaves data %s as it is", (_case, data) => {
    expect(hide(data)).toEqual(data);
  });

  it("finds fragments after a box with a 64-bit size", () => {
    const large = Buffer.alloc(24);
    large.writeUInt32BE(1);
    large.write("mdat", 4, "latin1");
    large.writeBigUInt64BE(24n, 8);

    const result = hide(Buffer.concat([large, box("moof", trackFragment(0))]));

    expect(result.toString("latin1", 24 + 8 + 4, 24 + 8 + 8)).toBe("free");
  });
});
