import * as CFB from 'cfb';
import { escapeHtml } from './htmlToPdf';

export type LegacyDocDetectedType =
  | { kind: 'docx'; buffer: ArrayBuffer }
  | { kind: 'html'; html: string }
  | { kind: 'rtf'; rtf: string }
  | { kind: 'text'; text: string };

const CP1252_EXTRA: Record<number, number> = {
  0x80: 0x20ac,
  0x82: 0x201a,
  0x83: 0x0192,
  0x84: 0x201e,
  0x85: 0x2026,
  0x86: 0x2020,
  0x87: 0x2021,
  0x88: 0x02c6,
  0x89: 0x2030,
  0x8a: 0x0160,
  0x8b: 0x2039,
  0x8c: 0x0152,
  0x8e: 0x017d,
  0x91: 0x2018,
  0x92: 0x2019,
  0x93: 0x201c,
  0x94: 0x201d,
  0x95: 0x2022,
  0x96: 0x2013,
  0x97: 0x2014,
  0x98: 0x02dc,
  0x99: 0x2122,
  0x9a: 0x0161,
  0x9b: 0x203a,
  0x9c: 0x0153,
  0x9e: 0x017e,
  0x9f: 0x0178,
};

function decodeCp1252Byte(byte: number): string {
  const mapped = CP1252_EXTRA[byte];
  return String.fromCharCode(mapped ?? byte);
}

function decodeCp1252Bytes(bytes: Uint8Array, start: number, length: number): string {
  let out = '';
  const end = Math.min(bytes.length, start + length);
  for (let i = start; i < end; i++) {
    out += decodeCp1252Byte(bytes[i]);
  }
  return out;
}

function decodeUtf16LeBytes(bytes: Uint8Array, start: number, byteLength: number): string {
  let out = '';
  const end = Math.min(bytes.length, start + byteLength);
  for (let i = start; i + 1 < end; i += 2) {
    const code = bytes[i] | (bytes[i + 1] << 8);
    out += String.fromCharCode(code);
  }
  return out;
}

function readU16(view: DataView, offset: number): number {
  if (offset < 0 || offset + 2 > view.byteLength) return 0;
  return view.getUint16(offset, true);
}

function readU32(view: DataView, offset: number): number {
  if (offset < 0 || offset + 4 > view.byteLength) return 0;
  return view.getUint32(offset, true);
}

function readI32(view: DataView, offset: number): number {
  if (offset < 0 || offset + 4 > view.byteLength) return 0;
  return view.getInt32(offset, true);
}

/**
 * Extracts readable text from a genuine MS-DOC (Word 97–2003 OLE2 binary) stream
 * using the Piece Table (Clx -> Pcdt -> PlcfPcd) specified in MS-DOC.
 */
function extractTextFromPieceTable(
  wordDoc: Uint8Array,
  tableStream: Uint8Array | null
): string | null {
  if (wordDoc.length < 0x1a0 || !tableStream) return null;

  const wdView = new DataView(wordDoc.buffer, wordDoc.byteOffset, wordDoc.byteLength);
  const wIdent = readU16(wdView, 0x00);
  if (wIdent !== 0xa5ec && wIdent !== 0xa5dc) {
    return null;
  }

  // FibBase ccpText is at offset 0x004C in Word 97-2003 (FibRgLw97)
  const ccpText = readI32(wdView, 0x004c);
  // fcClx and lcbClx are at 0x01A2 and 0x01A6 in FibRgFcLcb97
  const fcClx = readU32(wdView, 0x01a2);
  const lcbClx = readU32(wdView, 0x01a6);

  if (lcbClx <= 0 || fcClx + lcbClx > tableStream.length) {
    return null;
  }

  const tblView = new DataView(
    tableStream.buffer,
    tableStream.byteOffset,
    tableStream.byteLength
  );

  let pos = fcClx;
  const clxEnd = fcClx + lcbClx;

  // Skip optional Prc (clxt = 0x01) property modifier blocks
  while (pos < clxEnd && tableStream[pos] === 0x01) {
    const cbGrpprl = readU16(tblView, pos + 1);
    pos += 3 + cbGrpprl;
  }

  // Expect Pcdt (clxt = 0x02)
  if (pos >= clxEnd || tableStream[pos] !== 0x02) {
    return null;
  }
  const lcb = readU32(tblView, pos + 1);
  const plcfStart = pos + 5;
  if (lcb < 12 || plcfStart + lcb > tableStream.length) {
    return null;
  }

  // PlcfPcd has (n + 1) 4-byte CPs followed by n 8-byte PCD structs
  // Total size = 4*(n + 1) + 8*n = 12*n + 4 => n = (lcb - 4) / 12
  const pieceCount = Math.floor((lcb - 4) / 12);
  if (pieceCount <= 0) return null;

  const pcdBase = plcfStart + (pieceCount + 1) * 4;
  let fullText = '';

  for (let i = 0; i < pieceCount; i++) {
    const cpStart = readU32(tblView, plcfStart + i * 4);
    const cpEnd = readU32(tblView, plcfStart + (i + 1) * 4);
    const charCount = cpEnd - cpStart;
    if (charCount <= 0 || charCount > 5_000_000) continue;

    // Pcd struct (8 bytes): 2-byte bitfield + 4-byte fc (at offset +2) + 2-byte prm
    const fcCompressed = readU32(tblView, pcdBase + i * 8 + 2);
    const isCompressed = (fcCompressed & 0x40000000) !== 0;
    const rawFc = fcCompressed & 0x3fffffff;

    if (isCompressed) {
      const byteOffset = rawFc >>> 1;
      fullText += decodeCp1252Bytes(wordDoc, byteOffset, charCount);
    } else {
      fullText += decodeUtf16LeBytes(wordDoc, rawFc, charCount * 2);
    }
  }

  // Trim trailing headers/footers/footnotes outside main document body when ccpText is valid
  if (ccpText > 0 && ccpText <= fullText.length) {
    fullText = fullText.slice(0, ccpText);
  }

  return fullText.length > 0 ? fullText : null;
}

/**
 * Fallback scanner for very old Word 2/6/95 .doc files that use simpler byte layouts.
 */
function extractFallbackBinaryText(wordDoc: Uint8Array): string {
  const chunks: string[] = [];
  let current = '';

  // Skip the first 512-byte FIB header
  const start = Math.min(512, wordDoc.length);
  for (let i = start; i < wordDoc.length; i++) {
    const b = wordDoc[i];
    if (b === 0x0d || b === 0x0a) {
      current += '\r';
    } else if (b === 0x09) {
      current += '\t';
    } else if (b === 0x07) {
      current += '\x07';
    } else if (b >= 0x20 && b <= 0x7e) {
      current += String.fromCharCode(b);
    } else {
      if (current.replace(/[\r\t\x07 ]/g, '').length >= 12) {
        chunks.push(current.trim());
      }
      current = '';
    }
  }
  if (current.replace(/[\r\t\x07 ]/g, '').length >= 12) {
    chunks.push(current.trim());
  }

  return chunks.join('\r\r');
}

/**
 * Strips Word field instruction codes (\x13 ... \x14 visible result \x15)
 * and inline object placeholders while preserving real text and table markers.
 */
function cleanWordControlChars(raw: string): string {
  let out = '';
  let fieldDepth = 0;
  let inFieldResult: boolean[] = [];

  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code === 0x13) {
      // Field begin (instruction part hidden until 0x14)
      fieldDepth += 1;
      inFieldResult.push(false);
    } else if (code === 0x14) {
      if (inFieldResult.length > 0) {
        inFieldResult[inFieldResult.length - 1] = true;
      }
    } else if (code === 0x15) {
      if (fieldDepth > 0) {
        fieldDepth -= 1;
        inFieldResult.pop();
      }
    } else if (fieldDepth === 0 || inFieldResult[inFieldResult.length - 1]) {
      // Keep paragraphs (\r), line breaks (\v), tabs (\t), page breaks (\f), cell markers (\x07)
      if (
        code === 0x0d ||
        code === 0x0a ||
        code === 0x0b ||
        code === 0x0c ||
        code === 0x09 ||
        code === 0x07 ||
        code >= 0x20
      ) {
        // Ignore Word's special inline markers (0x01..0x06, 0x08, 0x0e..0x12)
        if (code !== 0xfffc && code !== 0xfeff) {
          out += raw[i];
        }
      }
    }
  }

  return out;
}

/**
 * Converts cleaned MS-DOC extracted text (including \x07 table cells/rows) into clean HTML.
 */
export function wordRawTextToHtml(rawText: string): string {
  const cleaned = cleanWordControlChars(rawText).replace(/\r\n/g, '\r').replace(/\n/g, '\r');
  const lines = cleaned.split('\r');

  const htmlParts: string[] = [];
  let currentTableRows: string[][] = [];
  let currentRowCells: string[] = [];

  const flushTable = () => {
    if (currentRowCells.length > 0 && currentRowCells.some((c) => c.trim().length > 0)) {
      currentTableRows.push(currentRowCells);
      currentRowCells = [];
    }
    if (currentTableRows.length === 0) return;

    const maxCols = Math.max(...currentTableRows.map((r) => r.length), 1);
    htmlParts.push('<table><tbody>');
    for (let r = 0; r < currentTableRows.length; r++) {
      const row = currentTableRows[r];
      const tag = r === 0 && currentTableRows.length > 1 ? 'th' : 'td';
      htmlParts.push('<tr>');
      for (let c = 0; c < maxCols; c++) {
        const cellText = (row[c] ?? '').replace(/\x0b/g, '\n').trim();
        htmlParts.push(`<${tag}>${escapeHtml(cellText).replace(/\n/g, '<br />')}</${tag}>`);
      }
      htmlParts.push('</tr>');
    }
    htmlParts.push('</tbody></table>');
    currentTableRows = [];
  };

  for (const line of lines) {
    if (line.includes('\x07')) {
      const segments = line.split('\x07');
      for (let s = 0; s < segments.length; s++) {
        const seg = segments[s];
        if (s < segments.length - 1) {
          currentRowCells.push(seg);
          // Consecutive \x07\x07 marks end of table row
          if (seg === '' && currentRowCells.length > 1) {
            currentRowCells.pop();
            currentTableRows.push(currentRowCells);
            currentRowCells = [];
          }
        } else if (seg.trim().length > 0) {
          if (currentRowCells.length === 0) {
            // Trailing text after a row-ending \x07\x07 belongs outside the table
            flushTable();
            const formatted = escapeHtml(seg.replace(/\f/g, '').trim())
              .replace(/\x0b/g, '<br />')
              .replace(/\t/g, '&nbsp;&nbsp;&nbsp;&nbsp;');
            if (formatted) {
              htmlParts.push(`<p>${formatted}</p>`);
            }
          } else {
            currentRowCells.push(seg);
          }
        }
      }
      continue;
    }

    flushTable();

    const trimmed = line.replace(/\f/g, '').trim();
    if (!trimmed) {
      htmlParts.push('<p style="height: 6px; margin: 0;">&nbsp;</p>');
    } else {
      const formatted = escapeHtml(trimmed)
        .replace(/\x0b/g, '<br />')
        .replace(/\t/g, '&nbsp;&nbsp;&nbsp;&nbsp;');
      htmlParts.push(`<p>${formatted}</p>`);
    }
  }

  flushTable();

  return htmlParts.join('\n') || '<p>(Empty document)</p>';
}

/**
 * Pure-browser RTF to HTML converter supporting groups, formatting (\b, \i, \ul),
 * font sizes (\fs), alignment, Unicode (\uN), CP1252 hex (\'xx), and basic tables.
 */
export function rtfToHtml(rtfInput: string): string {
  interface RtfState {
    bold: boolean;
    italic: boolean;
    underline: boolean;
    fontSizePt: number;
    skip: boolean;
    ucSkip: number;
    align: 'left' | 'center' | 'right' | 'justify';
  }

  const stack: RtfState[] = [];
  let state: RtfState = {
    bold: false,
    italic: false,
    underline: false,
    fontSizePt: 11,
    skip: false,
    ucSkip: 1,
    align: 'left',
  };

  const skipDestinations = new Set([
    'fonttbl',
    'colortbl',
    'stylesheet',
    'info',
    'pict',
    'object',
    'xmlnstbl',
    'rsidtbl',
    'listtable',
    'listoverridetable',
    'revtbl',
    'generator',
    'themedata',
    'colorschememapping',
    'latentstyles',
    'datastore',
    'pgdsctbl',
    'mmathPr',
    'header',
    'footer',
    'headerl',
    'headerr',
    'footerl',
    'footerr',
    'footnote',
    'annotation',
  ]);

  let currentParagraphHtml = '';
  let currentParagraphAlign: RtfState['align'] = 'left';
  let currentCellHtml = '';
  let currentRowCells: string[] = [];
  let inTableRow = false;
  let tableRows: string[][] = [];
  const blocks: string[] = [];

  const flushParagraph = () => {
    const content = currentParagraphHtml;
    currentParagraphHtml = '';
    if (!content.trim() || content === '&nbsp;') {
      blocks.push('<p style="height: 6px; margin: 0;">&nbsp;</p>');
      return;
    }
    const alignCss = currentParagraphAlign !== 'left' ? ` style="text-align:${currentParagraphAlign}"` : '';
    blocks.push(`<p${alignCss}>${content}</p>`);
  };

  const flushTable = () => {
    if (tableRows.length === 0) return;
    const maxCols = Math.max(...tableRows.map((r) => r.length), 1);
    blocks.push('<table><tbody>');
    for (const row of tableRows) {
      blocks.push('<tr>');
      for (let c = 0; c < maxCols; c++) {
        blocks.push(`<td>${row[c] ?? ''}</td>`);
      }
      blocks.push('</tr>');
    }
    blocks.push('</tbody></table>');
    tableRows = [];
  };

  let pendingText = '';
  const flushPendingText = () => {
    if (!pendingText) return;
    const text = pendingText;
    pendingText = '';
    if (state.skip) return;
    let html = escapeHtml(text);
    const styles: string[] = [];
    if (Math.abs(state.fontSizePt - 11) >= 1) {
      styles.push(`font-size:${Math.max(8, Math.min(36, state.fontSizePt))}pt`);
    }
    if (state.bold) html = `<strong>${html}</strong>`;
    if (state.italic) html = `<em>${html}</em>`;
    if (state.underline) html = `<u>${html}</u>`;
    if (styles.length > 0) html = `<span style="${styles.join(';')}">${html}</span>`;

    if (inTableRow) {
      currentCellHtml += html;
    } else {
      currentParagraphHtml += html;
    }
  };

  const appendText = (text: string) => {
    if (state.skip || !text) return;
    pendingText += text;
  };

  let i = 0;
  let skipFallbackChars = 0;
  const len = rtfInput.length;

  while (i < len) {
    const ch = rtfInput[i];

    if (ch === '{') {
      flushPendingText();
      stack.push({ ...state });
      i += 1;
      continue;
    }

    if (ch === '}') {
      flushPendingText();
      state = stack.pop() ?? state;
      i += 1;
      continue;
    }

    if (ch === '\r' || ch === '\n') {
      i += 1;
      continue;
    }

    if (ch === '\\') {
      flushPendingText();
      i += 1;
      if (i >= len) break;
      const next = rtfInput[i];

      // Ignorable destination marker \*
      if (next === '*') {
        state.skip = true;
        i += 1;
        continue;
      }

      // Escaped literal characters
      if (next === '\\' || next === '{' || next === '}') {
        if (skipFallbackChars > 0) {
          skipFallbackChars -= 1;
        } else {
          appendText(next);
        }
        i += 1;
        continue;
      }

      // Non-breaking space / hyphen
      if (next === '~') {
        if (!state.skip) {
          if (inTableRow) currentCellHtml += '&nbsp;';
          else currentParagraphHtml += '&nbsp;';
        }
        i += 1;
        continue;
      }
      if (next === '-' || next === '_') {
        appendText('-');
        i += 1;
        continue;
      }

      // Hex-encoded CP1252 byte \'xx
      if (next === "'") {
        const hex = rtfInput.slice(i + 1, i + 3);
        i += 3;
        if (skipFallbackChars > 0) {
          skipFallbackChars -= 1;
          continue;
        }
        const byte = parseInt(hex, 16);
        if (!Number.isNaN(byte)) {
          appendText(decodeCp1252Byte(byte));
        }
        continue;
      }

      // Read control word + optional signed numeric parameter
      let word = '';
      while (i < len && /[a-zA-Z]/.test(rtfInput[i])) {
        word += rtfInput[i];
        i += 1;
      }

      let numStr = '';
      if (i < len && (rtfInput[i] === '-' || /[0-9]/.test(rtfInput[i]))) {
        numStr += rtfInput[i];
        i += 1;
        while (i < len && /[0-9]/.test(rtfInput[i])) {
          numStr += rtfInput[i];
          i += 1;
        }
      }
      // Consume optional single trailing delimiter space
      if (i < len && rtfInput[i] === ' ') {
        i += 1;
      }

      const param = numStr.length > 0 ? parseInt(numStr, 10) : null;

      if (skipDestinations.has(word)) {
        state.skip = true;
        continue;
      }

      if (state.skip) continue;

      switch (word) {
        case 'b':
          state.bold = param !== 0;
          break;
        case 'i':
          state.italic = param !== 0;
          break;
        case 'ul':
          state.underline = param !== 0;
          break;
        case 'ulnone':
          state.underline = false;
          break;
        case 'plain':
          state.bold = false;
          state.italic = false;
          state.underline = false;
          state.fontSizePt = 11;
          break;
        case 'fs':
          if (param !== null && param > 0) {
            state.fontSizePt = param / 2;
          }
          break;
        case 'ql':
          state.align = 'left';
          currentParagraphAlign = 'left';
          break;
        case 'qc':
          state.align = 'center';
          currentParagraphAlign = 'center';
          break;
        case 'qr':
          state.align = 'right';
          currentParagraphAlign = 'right';
          break;
        case 'qj':
          state.align = 'justify';
          currentParagraphAlign = 'justify';
          break;
        case 'uc':
          if (param !== null && param >= 0) {
            state.ucSkip = param;
          }
          break;
        case 'u':
          if (param !== null) {
            const code = param < 0 ? param + 65536 : param;
            appendText(String.fromCharCode(code));
            skipFallbackChars = state.ucSkip;
          }
          break;
        case 'tab':
          if (inTableRow) currentCellHtml += '&nbsp;&nbsp;&nbsp;&nbsp;';
          else currentParagraphHtml += '&nbsp;&nbsp;&nbsp;&nbsp;';
          break;
        case 'line':
          if (inTableRow) currentCellHtml += '<br />';
          else currentParagraphHtml += '<br />';
          break;
        case 'trowd':
          inTableRow = true;
          break;
        case 'intbl':
          inTableRow = true;
          break;
        case 'cell':
          currentRowCells.push(currentCellHtml.trim());
          currentCellHtml = '';
          break;
        case 'row':
          if (currentRowCells.length > 0) {
            tableRows.push(currentRowCells);
          }
          currentRowCells = [];
          currentCellHtml = '';
          inTableRow = false;
          break;
        case 'par':
        case 'page':
          if (inTableRow) {
            currentCellHtml += '<br />';
          } else {
            flushTable();
            flushParagraph();
            currentParagraphAlign = state.align;
          }
          break;
        default:
          break;
      }
      continue;
    }

    if (skipFallbackChars > 0) {
      skipFallbackChars -= 1;
      i += 1;
      continue;
    }

    appendText(ch);
    i += 1;
  }

  flushPendingText();
  flushTable();
  if (currentParagraphHtml.trim()) {
    flushParagraph();
  }

  return blocks.join('\n') || '<p>(Empty RTF document)</p>';
}

/**
 * Inspects a `.doc` file's magic bytes and parses OLE2 binary Word,
 * or transparently handles misnamed DOCX, RTF, HTML, or plain text `.doc` files.
 */
export function inspectAndParseDocFile(buffer: ArrayBuffer): LegacyDocDetectedType {
  const bytes = new Uint8Array(buffer);

  // 1. Check ZIP / DOCX magic header: PK\x03\x04
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    return { kind: 'docx', buffer };
  }

  // 2. Check genuine OLE2 Compound File Binary magic: D0 CF 11 E0 A1 B1 1A E1
  const isOle2 =
    bytes.length >= 8 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0 &&
    bytes[4] === 0xa1 &&
    bytes[5] === 0xb1 &&
    bytes[6] === 0x1a &&
    bytes[7] === 0xe1;

  if (isOle2) {
    const cfb = CFB.read(bytes, { type: 'array' });
    const wordEntry = CFB.find(cfb, 'WordDocument');
    if (!wordEntry || !wordEntry.content) {
      throw new Error('Could not locate WordDocument stream in this .doc file.');
    }

    const wordDoc =
      wordEntry.content instanceof Uint8Array
        ? wordEntry.content
        : new Uint8Array(wordEntry.content);

    // Check FibBase.flags bit 9 (offset 0x000A, mask 0x0200) -> 1Table vs 0Table
    const wdView = new DataView(wordDoc.buffer, wordDoc.byteOffset, wordDoc.byteLength);
    const flags = readU16(wdView, 0x000a);
    const useTable1 = (flags & 0x0200) !== 0;

    const primaryTable = CFB.find(cfb, useTable1 ? '1Table' : '0Table');
    const secondaryTable = CFB.find(cfb, useTable1 ? '0Table' : '1Table');
    const tableEntry = primaryTable ?? secondaryTable;

    const tableStream =
      tableEntry && tableEntry.content
        ? tableEntry.content instanceof Uint8Array
          ? tableEntry.content
          : new Uint8Array(tableEntry.content)
        : null;

    const extracted =
      extractTextFromPieceTable(wordDoc, tableStream) ?? extractFallbackBinaryText(wordDoc);

    if (!extracted || extracted.trim().length === 0) {
      throw new Error('No readable text could be extracted from this .doc file.');
    }

    return { kind: 'text', text: extracted };
  }

  // 3. Otherwise inspect text preamble (RTF, HTML, or plain text renamed as .doc)
  const headText = new TextDecoder('utf-8', { fatal: false }).decode(
    bytes.subarray(0, Math.min(256, bytes.length))
  );
  const fullText = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  const trimmedHead = headText.trimStart();

  if (trimmedHead.startsWith('{\\rtf')) {
    return { kind: 'rtf', rtf: fullText };
  }

  if (/^<!doctype\s+html|^<html\b|^<head\b|^<body\b|^<table\b|^<meta\b/i.test(trimmedHead)) {
    return { kind: 'html', html: fullText };
  }

  return { kind: 'text', text: fullText };
}
