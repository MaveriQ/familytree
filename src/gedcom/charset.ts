export class CharsetError extends Error {}

const ANSEL = "This file uses an old character set (ANSEL) that can't be read. Save it again as UTF-8 from the program that made it.";

function declared(bytes: Uint8Array): string | null {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 4096));
  const m = /^\s*1\s+CHAR\s+(\S+)/im.exec(head);
  return m ? m[1].toUpperCase() : null;
}

/** Turns the bytes of a GEDCOM file into text. */
export function decodeGedcom(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  const body = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? bytes.subarray(3) : bytes;
  const char = declared(body);
  if (char === 'ANSEL') throw new CharsetError(ANSEL);
  if (char === 'ANSI') return new TextDecoder('windows-1252').decode(body);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(body);
  } catch {
    const lines = Buffer.from(body).toString('latin1').split('\n');
    for (let i = 0; i < lines.length; i++) {
      try { new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(lines[i], 'latin1')); } catch {
        throw new CharsetError(`Line ${i + 1} has characters that can't be read as UTF-8. Save the file again as UTF-8 from the program that made it.`);
      }
    }
    throw new CharsetError("This file's characters can't be read. Save it again as UTF-8 from the program that made it.");
  }
}
