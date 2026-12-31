const BOX_HEADER_SIZE = 8;
const LARGE_BOX_HEADER_SIZE = 16;
/** In a `trun` box, the sample count follows the box header and 4 bytes of version and flags. */
const SAMPLE_COUNT_OFFSET = BOX_HEADER_SIZE + 4;

interface Mp4Box {
  type: string;
  start: number;
  contentStart: number;
  end: number;
}

/** Lists the MP4 boxes in a range, up to the first one that is not valid. */
function readBoxes(data: Buffer, start: number, end: number): Mp4Box[] {
  const boxes: Mp4Box[] = [];
  let offset = start;
  while (offset + BOX_HEADER_SIZE <= end) {
    let size = data.readUInt32BE(offset);
    let headerSize = BOX_HEADER_SIZE;
    if (size === 1 && offset + LARGE_BOX_HEADER_SIZE <= end) {
      size = Number(data.readBigUInt64BE(offset + BOX_HEADER_SIZE));
      headerSize = LARGE_BOX_HEADER_SIZE;
    }
    if (size < headerSize || offset + size > end) break;

    boxes.push({
      type: data.toString("latin1", offset + 4, offset + BOX_HEADER_SIZE),
      start: offset,
      contentStart: offset + headerSize,
      end: offset + size,
    });
    offset += size;
  }
  return boxes;
}

function isEmptyTrackFragment(data: Buffer, fragment: Mp4Box): boolean {
  const runs = readBoxes(data, fragment.contentStart, fragment.end).filter(
    (box) => box.type === "trun" && box.start + SAMPLE_COUNT_OFFSET + 4 <= box.end,
  );
  return (
    runs.length > 0 && runs.every((run) => data.readUInt32BE(run.start + SAMPLE_COUNT_OFFSET) === 0)
  );
}

/**
 * Marks the track fragments (`traf`) without samples in a recording as free space, in place.
 *
 * MediaRecorder writes one when a recording stops right after a new video fragment has begun, before
 * there is audio for it. The bundled ffmpeg then refuses to open the whole file. Readers skip free
 * space, and because no box changes its size, all offsets in the file stay valid.
 */
export function hideEmptyTrackFragments(recording: Uint8Array): void {
  const data = Buffer.from(recording.buffer, recording.byteOffset, recording.byteLength);
  for (const box of readBoxes(data, 0, data.length)) {
    if (box.type !== "moof") continue;
    for (const child of readBoxes(data, box.contentStart, box.end)) {
      if (child.type === "traf" && isEmptyTrackFragment(data, child)) {
        data.write("free", child.start + 4, "latin1");
      }
    }
  }
}
