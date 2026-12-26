import JSZip from 'jszip';
import { marked } from 'marked';
import { PDFDocument } from 'pdf-lib';
import * as XLSX from 'xlsx';
import { escapeHtml, renderDocxBufferToPdfBytes, renderHtmlToPdfBytes } from './htmlToPdf';
import { inspectAndParseDocFile, rtfToHtml, wordRawTextToHtml } from './legacyDocParser';

export type SourceFormat =
  | 'pdf'
  | 'docx'
  | 'doc'
  | 'rtf'
  | 'odt'
  | 'pptx'
  | 'spreadsheet'
  | 'image'
  | 'html'
  | 'markdown'
  | 'text';

export interface ConvertedToPdfResult {
  pdfBytes: Uint8Array;
  sourceFormat: SourceFormat;
  originalBytes: number;
  baseName: string;
}

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg', 'avif']);
const SPREADSHEET_EXTENSIONS = new Set(['xlsx', 'xls', 'ods', 'csv', 'tsv']);
const HTML_EXTENSIONS = new Set(['html', 'htm']);
const MARKDOWN_EXTENSIONS = new Set(['md', 'markdown']);
const TEXT_EXTENSIONS = new Set(['txt', 'log', 'json', 'xml', 'ini', 'cfg']);

export const SUPPORTED_FILE_ACCEPT = [
  '.pdf',
  'application/pdf',
  '.doc',
  'application/msword',
  '.docx',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.docm',
  '.rtf',
  'application/rtf',
  'text/rtf',
  '.odt',
  'application/vnd.oasis.opendocument.text',
  '.pptx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.xlsx',
  '.xls',
  '.ods',
  '.csv',
  '.tsv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'application/vnd.oasis.opendocument.spreadsheet',
  'text/csv',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.bmp',
  '.svg',
  '.avif',
  'image/*',
  '.html',
  '.htm',
  'text/html',
  '.md',
  '.markdown',
  '.txt',
  '.log',
  '.json',
  '.xml',
  'text/plain',
].join(',');

export function getFileExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  if (idx <= 0) return '';
  return fileName.slice(idx + 1).toLowerCase();
}

export function stripFileExtension(fileName: string): string {
  const trimmed = fileName.trim();
  const idx = trimmed.lastIndexOf('.');
  if (idx <= 0) return trimmed || 'document';
  return trimmed.slice(0, idx).trim() || 'document';
}

export function detectSourceFormat(file: File): SourceFormat | null {
  const ext = getFileExtension(file.name);
  const type = (file.type || '').toLowerCase();

  if (ext === 'pdf' || type === 'application/pdf') return 'pdf';
  if (
    ext === 'docx' ||
    ext === 'docm' ||
    type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'docx';
  }
  if (ext === 'doc' || type === 'application/msword') return 'doc';
  if (ext === 'rtf' || type === 'application/rtf' || type === 'text/rtf') return 'rtf';
  if (ext === 'odt' || type === 'application/vnd.oasis.opendocument.text') return 'odt';
  if (
    ext === 'pptx' ||
    type === 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ) {
    return 'pptx';
  }
  if (
    SPREADSHEET_EXTENSIONS.has(ext) ||
    type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    type === 'application/vnd.ms-excel' ||
    type === 'application/vnd.oasis.opendocument.spreadsheet' ||
    type === 'text/csv'
  ) {
    return 'spreadsheet';
  }
  if (IMAGE_EXTENSIONS.has(ext) || type.startsWith('image/')) return 'image';
  if (HTML_EXTENSIONS.has(ext) || type === 'text/html') return 'html';
  if (MARKDOWN_EXTENSIONS.has(ext)) return 'markdown';
  if (TEXT_EXTENSIONS.has(ext) || type === 'text/plain') return 'text';

  return null;
}

export function getFormatLabel(format: SourceFormat): string {
  switch (format) {
    case 'pdf':
      return 'PDF';
    case 'docx':
      return 'Word (.docx)';
    case 'doc':
      return 'Word (.doc)';
    case 'rtf':
      return 'RTF';
    case 'odt':
      return 'ODT';
    case 'pptx':
      return 'PowerPoint';
    case 'spreadsheet':
      return 'Spreadsheet';
    case 'image':
      return 'Image';
    case 'html':
      return 'HTML';
    case 'markdown':
      return 'Markdown';
    case 'text':
      return 'Text';
  }
}

/**
 * Converts any browser-supported image file into a crisp white-backed PDF page
 * matching portrait/landscape orientation and preserving exact aspect ratio.
 */
async function convertImageFileToPdfBytes(file: File): Promise<Uint8Array> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image file.'));
      el.src = objectUrl;
    });

    const naturalW = Math.max(1, img.naturalWidth || img.width || 1200);
    const naturalH = Math.max(1, img.naturalHeight || img.height || 1600);

    // Normalize SVG / huge images cleanly so canvas stays crisp & fast
    const maxDim = 2600;
    const scale = naturalW > maxDim || naturalH > maxDim ? maxDim / Math.max(naturalW, naturalH) : 1;
    const drawW = Math.max(1, Math.round(naturalW * scale));
    const drawH = Math.max(1, Math.round(naturalH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = drawW;
    canvas.height = drawH;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Could not initialize image canvas.');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, drawW, drawH);
    ctx.drawImage(img, 0, 0, drawW, drawH);

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to encode image page.'))),
        'image/png'
      );
    });
    const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
    canvas.width = 0;
    canvas.height = 0;

    const pdfDoc = await PDFDocument.create();
    pdfDoc.setCreator('ScanPress');
    pdfDoc.setProducer('ScanPress Image-to-PDF Engine');
    pdfDoc.setCreationDate(new Date());

    const embedded = await pdfDoc.embedPng(pngBytes);

    // Place on US Letter (portrait or landscape) with a modest margin unless aspect is very extreme
    const isLandscape = naturalW > naturalH * 1.05;
    const pageW = isLandscape ? 792 : 612;
    const pageH = isLandscape ? 612 : 792;
    const margin = 24;
    const maxBoxW = pageW - margin * 2;
    const maxBoxH = pageH - margin * 2;
    const fitScale = Math.min(maxBoxW / naturalW, maxBoxH / naturalH);
    const outW = naturalW * fitScale;
    const outH = naturalH * fitScale;

    const page = pdfDoc.addPage([pageW, pageH]);
    page.drawImage(embedded, {
      x: (pageW - outW) / 2,
      y: (pageH - outH) / 2,
      width: outW,
      height: outH,
    });

    return await pdfDoc.save({ useObjectStreams: true });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Converts spreadsheets (.xlsx, .xls, .ods, .csv, .tsv) into clean printable HTML tables -> PDF.
 * Automatically switches to landscape layout when a sheet has more than 6 columns.
 */
async function convertSpreadsheetToPdfBytes(file: File): Promise<Uint8Array> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });

  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    throw new Error('The spreadsheet contains no sheets.');
  }

  let maxCols = 0;
  const sheetHtmlParts: string[] = [];

  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name];
    if (!sheet) continue;

    const ref = sheet['!ref'];
    if (ref) {
      const range = XLSX.utils.decode_range(ref);
      const colCount = range.e.c - range.s.c + 1;
      maxCols = Math.max(maxCols, colCount);
    }

    const tableHtml = XLSX.utils.sheet_to_html(sheet, { editable: false });
    const titleHtml =
      workbook.SheetNames.length > 1
        ? `<h2 style="font-size:15px;margin:16px 0 6px;color:#0f172a;">${escapeHtml(name)}</h2>`
        : `<h2 style="font-size:15px;margin:0 0 8px;color:#0f172a;">${escapeHtml(name)}</h2>`;

    // Extract inner table element from SheetJS full HTML output
    const match = tableHtml.match(/<table[\s\S]*<\/table>/i);
    if (match) {
      sheetHtmlParts.push(`${titleHtml}${match[0]}`);
    }
  }

  if (sheetHtmlParts.length === 0) {
    throw new Error('The spreadsheet appears to be empty.');
  }

  const isLandscape = maxCols > 6;
  return renderHtmlToPdfBytes(sheetHtmlParts.join('\n'), {
    pageWidthPx: isLandscape ? 1056 : 816,
    pageHeightPx: isLandscape ? 816 : 1056,
    paddingPx: 40,
    extraCss: `
      #sp-root table { font-size: ${maxCols > 10 ? 9 : maxCols > 6 ? 10 : 11}px; table-layout: auto; }
      #sp-root td, #sp-root th { padding: 4px 6px; border: 1px solid #cbd5e1; white-space: pre-wrap; }
      #sp-root tr:first-child td { background: #f1f5f9; font-weight: 600; }
    `,
  });
}

/**
 * Converts OpenDocument Text (.odt) ZIP archives into clean styled HTML -> PDF.
 */
async function convertOdtToPdfBytes(file: File): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const contentFile = zip.file('content.xml');
  if (!contentFile) {
    throw new Error('Invalid .odt file: missing content.xml.');
  }

  const xmlText = await contentFile.async('text');
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlText, 'application/xml');

  // Preload embedded images as data URLs
  const imageMap = new Map<string, string>();
  const zipEntries = Object.keys(zip.files);
  for (const path of zipEntries) {
    if (path.startsWith('Pictures/') && !zip.files[path].dir) {
      const ext = getFileExtension(path);
      const mime =
        ext === 'png'
          ? 'image/png'
          : ext === 'jpg' || ext === 'jpeg'
            ? 'image/jpeg'
            : ext === 'webp'
              ? 'image/webp'
              : ext === 'gif'
                ? 'image/gif'
                : 'image/png';
      const b64 = await zip.files[path].async('base64');
      imageMap.set(path, `data:${mime};base64,${b64}`);
    }
  }

  const renderNode = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) {
      return escapeHtml(node.nodeValue ?? '');
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return '';

    const el = node as Element;
    const local = el.localName;
    const inner = () => Array.from(el.childNodes).map(renderNode).join('');

    switch (local) {
      case 'h': {
        const level = Math.min(6, Math.max(1, parseInt(el.getAttribute('text:outline-level') || '1', 10)));
        return `<h${level}>${inner()}</h${level}>`;
      }
      case 'p': {
        const c = inner();
        return c.trim() ? `<p>${c}</p>` : '<p style="height:6px;margin:0">&nbsp;</p>';
      }
      case 'line-break':
        return '<br />';
      case 'tab':
        return '&nbsp;&nbsp;&nbsp;&nbsp;';
      case 's': {
        const count = parseInt(el.getAttribute('text:c') || '1', 10);
        return '&nbsp;'.repeat(Math.min(20, Math.max(1, count)));
      }
      case 'list':
        return `<ul>${inner()}</ul>`;
      case 'list-item':
        return `<li>${inner()}</li>`;
      case 'table':
        return `<table><tbody>${inner()}</tbody></table>`;
      case 'table-row':
        return `<tr>${inner()}</tr>`;
      case 'table-cell': {
        const colspan = el.getAttribute('table:number-columns-spanned');
        const rowspan = el.getAttribute('table:number-rows-spanned');
        const attrs = `${colspan ? ` colspan="${escapeHtml(colspan)}"` : ''}${rowspan ? ` rowspan="${escapeHtml(rowspan)}"` : ''}`;
        return `<td${attrs}>${inner()}</td>`;
      }
      case 'image': {
        const href = el.getAttribute('xlink:href') || '';
        const src = imageMap.get(href);
        return src ? `<img src="${src}" alt="" />` : '';
      }
      case 'a':
        return inner();
      default:
        return inner();
    }
  };

  const bodyText =
    xmlDoc.getElementsByTagNameNS('*', 'text')[0] ??
    xmlDoc.getElementsByTagName('office:text')[0];

  const html = bodyText ? renderNode(bodyText) : '<p>(Empty document)</p>';
  return renderHtmlToPdfBytes(html, { pageWidthPx: 816, pageHeightPx: 1056, paddingPx: 56 });
}

/**
 * Converts PowerPoint (.pptx) presentations into exact slide-ratio PDF pages.
 */
async function convertPptxToPdfBytes(file: File): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const parser = new DOMParser();

  // Read slide size in EMUs (914400 EMU = 1 inch = 96 CSS px)
  let presCx = 9144000;
  let presCy = 5143500;
  let slideWidthPx = 960;
  let slideHeightPx = 540;
  const presFile = zip.file('ppt/presentation.xml');
  if (presFile) {
    const presXml = parser.parseFromString(await presFile.async('text'), 'application/xml');
    const sldSz = presXml.getElementsByTagNameNS('*', 'sldSz')[0];
    if (sldSz) {
      const cx = parseInt(sldSz.getAttribute('cx') || '0', 10);
      const cy = parseInt(sldSz.getAttribute('cy') || '0', 10);
      if (cx > 0 && cy > 0) {
        presCx = cx;
        presCy = cy;
        slideWidthPx = 960;
        slideHeightPx = Math.round(960 * (cy / cx));
      }
    }
  }

  const slideNames = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const na = parseInt(a.match(/\d+/)?.[0] || '0', 10);
      const nb = parseInt(b.match(/\d+/)?.[0] || '0', 10);
      return na - nb;
    });

  if (slideNames.length === 0) {
    throw new Error('No slides found in this PowerPoint (.pptx) file.');
  }

  const slideHtmlBlocks: string[] = [];

  for (let s = 0; s < slideNames.length; s++) {
    const slidePath = slideNames[s];
    const slideXml = parser.parseFromString(
      await zip.file(slidePath)!.async('text'),
      'application/xml'
    );

    // Load relationship map for embedded images
    const relsPath = slidePath.replace('ppt/slides/', 'ppt/slides/_rels/') + '.rels';
    const relMap = new Map<string, string>();
    const relsFile = zip.file(relsPath);
    if (relsFile) {
      const relsXml = parser.parseFromString(await relsFile.async('text'), 'application/xml');
      for (const rel of Array.from(relsXml.getElementsByTagName('Relationship'))) {
        const id = rel.getAttribute('Id') || '';
        const target = rel.getAttribute('Target') || '';
        if (id && target) {
          const normalized = target.replace(/^\.\.\//, 'ppt/').replace(/^\//, '');
          relMap.set(id, normalized);
        }
      }
    }

    const layers: string[] = [];

    // Embedded images (<p:pic>)
    const pics = Array.from(slideXml.getElementsByTagNameNS('*', 'pic'));
    for (const pic of pics) {
      const blip = pic.getElementsByTagNameNS('*', 'blip')[0];
      const rId =
        blip?.getAttribute('r:embed') ||
        blip?.getAttributeNS(
          'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
          'embed'
        ) ||
        '';
      const mediaPath = relMap.get(rId);
      const mediaFile = mediaPath ? zip.file(mediaPath) : null;
      if (!mediaFile) continue;

      const xfrm = pic.getElementsByTagNameNS('*', 'xfrm')[0];
      const off = xfrm?.getElementsByTagNameNS('*', 'off')[0];
      const ext = xfrm?.getElementsByTagNameNS('*', 'ext')[0];
      const x = ((parseInt(off?.getAttribute('x') || '0', 10) / presCx) * 100).toFixed(3);
      const y = ((parseInt(off?.getAttribute('y') || '0', 10) / presCy) * 100).toFixed(3);
      const w = ((parseInt(ext?.getAttribute('cx') || '0', 10) / presCx) * 100).toFixed(3);
      const h = ((parseInt(ext?.getAttribute('cy') || '0', 10) / presCy) * 100).toFixed(3);

      const fileExt = getFileExtension(mediaPath!);
      const mime =
        fileExt === 'png'
          ? 'image/png'
          : fileExt === 'jpg' || fileExt === 'jpeg'
            ? 'image/jpeg'
            : fileExt === 'webp'
              ? 'image/webp'
              : 'image/png';
      const b64 = await mediaFile.async('base64');
      layers.push(
        `<img src="data:${mime};base64,${b64}" alt="" style="position:absolute;left:${x}%;top:${y}%;width:${w}%;height:${h}%;object-fit:contain;" />`
      );
    }

    // Text shapes (<p:sp>)
    const shapes = Array.from(slideXml.getElementsByTagNameNS('*', 'sp'));
    for (const sp of shapes) {
      const txBody = sp.getElementsByTagNameNS('*', 'txBody')[0];
      if (!txBody) continue;

      const paragraphs = Array.from(txBody.getElementsByTagNameNS('*', 'p'));
      const pHtmls: string[] = [];

      for (const p of paragraphs) {
        const pPr = p.getElementsByTagNameNS('*', 'pPr')[0];
        const algn = pPr?.getAttribute('algn') || 'l';
        const alignCss =
          algn === 'ctr' ? 'center' : algn === 'r' ? 'right' : algn === 'just' ? 'justify' : 'left';
        const runs = Array.from(p.getElementsByTagNameNS('*', 'r'));
        let rHtml = '';
        for (const r of runs) {
          const tNode = r.getElementsByTagNameNS('*', 't')[0];
          const text = tNode?.textContent ?? '';
          if (!text) continue;
          const rPr = r.getElementsByTagNameNS('*', 'rPr')[0];
          const sz = parseInt(rPr?.getAttribute('sz') || '0', 10);
          const fontSizePx = sz > 0 ? Math.max(9, Math.min(54, Math.round((sz / 100) * 1.05))) : 16;
          const bold = rPr?.getAttribute('b') === '1';
          const italic = rPr?.getAttribute('i') === '1';
          const srgbClr = rPr?.getElementsByTagNameNS('*', 'srgbClr')[0];
          const color = srgbClr?.getAttribute('val') ? `#${srgbClr.getAttribute('val')}` : '#111827';
          rHtml += `<span style="font-size:${fontSizePx}px;color:${color};font-weight:${bold ? 700 : 400};font-style:${italic ? 'italic' : 'normal'}">${escapeHtml(text)}</span>`;
        }
        if (rHtml) {
          pHtmls.push(`<div style="text-align:${alignCss};margin-bottom:4px;line-height:1.3;">${rHtml}</div>`);
        }
      }

      if (pHtmls.length === 0) continue;

      const xfrm = sp.getElementsByTagNameNS('*', 'xfrm')[0];
      const off = xfrm?.getElementsByTagNameNS('*', 'off')[0];
      const ext = xfrm?.getElementsByTagNameNS('*', 'ext')[0];
      if (off && ext) {
        const x = ((parseInt(off.getAttribute('x') || '0', 10) / presCx) * 100).toFixed(3);
        const y = ((parseInt(off.getAttribute('y') || '0', 10) / presCy) * 100).toFixed(3);
        const w = ((parseInt(ext.getAttribute('cx') || '0', 10) / presCx) * 100).toFixed(3);
        const h = ((parseInt(ext.getAttribute('cy') || '0', 10) / presCy) * 100).toFixed(3);
        layers.push(
          `<div style="position:absolute;left:${x}%;top:${y}%;width:${w}%;height:${h}%;overflow:hidden;padding:4px;">${pHtmls.join('')}</div>`
        );
      } else {
        layers.push(`<div style="padding:12px 32px;">${pHtmls.join('')}</div>`);
      }
    }

    // Slide tables (<a:tbl>)
    const tables = Array.from(slideXml.getElementsByTagNameNS('*', 'tbl'));
    for (const tbl of tables) {
      const rows = Array.from(tbl.getElementsByTagNameNS('*', 'tr'));
      const rowHtml = rows
        .map((tr) => {
          const cells = Array.from(tr.getElementsByTagNameNS('*', 'tc')).map((tc) => {
            const text = Array.from(tc.getElementsByTagNameNS('*', 't'))
              .map((t) => t.textContent ?? '')
              .join(' ');
            return `<td>${escapeHtml(text)}</td>`;
          });
          return `<tr>${cells.join('')}</tr>`;
        })
        .join('');
      if (rowHtml) {
        layers.push(
          `<div style="position:absolute;left:5%;right:5%;top:18%;"><table><tbody>${rowHtml}</tbody></table></div>`
        );
      }
    }

    slideHtmlBlocks.push(
      `<div class="sp-slide" style="position:relative;width:${slideWidthPx}px;height:${slideHeightPx}px;background:#ffffff;overflow:hidden;">${layers.join('')}</div>`
    );
  }

  return renderHtmlToPdfBytes(slideHtmlBlocks.join('\n'), {
    pageWidthPx: slideWidthPx,
    pageHeightPx: slideHeightPx,
    paddingPx: 0,
    explicitPageElementsSelector: '.sp-slide',
  });
}

/**
 * Converts any supported file format into a PDF byte array entirely in the browser.
 */
export async function convertAnyFileToPdfBytes(file: File): Promise<ConvertedToPdfResult> {
  const format = detectSourceFormat(file);
  if (!format) {
    throw new Error(`Unsupported file type: ${file.name}`);
  }

  const baseName = stripFileExtension(file.name);
  const originalBytes = file.size;

  switch (format) {
    case 'pdf': {
      const pdfBytes = new Uint8Array(await file.arrayBuffer());
      return { pdfBytes, sourceFormat: 'pdf', originalBytes, baseName };
    }
    case 'docx': {
      const pdfBytes = await renderDocxBufferToPdfBytes(await file.arrayBuffer());
      return { pdfBytes, sourceFormat: 'docx', originalBytes, baseName };
    }
    case 'doc': {
      const detected = inspectAndParseDocFile(await file.arrayBuffer());
      let pdfBytes: Uint8Array;
      if (detected.kind === 'docx') {
        pdfBytes = await renderDocxBufferToPdfBytes(detected.buffer);
      } else if (detected.kind === 'rtf') {
        pdfBytes = await renderHtmlToPdfBytes(rtfToHtml(detected.rtf), {
          pageWidthPx: 816,
          pageHeightPx: 1056,
          paddingPx: 56,
        });
      } else if (detected.kind === 'html') {
        pdfBytes = await renderHtmlToPdfBytes(detected.html, {
          pageWidthPx: 816,
          pageHeightPx: 1056,
          paddingPx: 48,
        });
      } else {
        pdfBytes = await renderHtmlToPdfBytes(wordRawTextToHtml(detected.text), {
          pageWidthPx: 816,
          pageHeightPx: 1056,
          paddingPx: 56,
        });
      }
      return { pdfBytes, sourceFormat: 'doc', originalBytes, baseName };
    }
    case 'rtf': {
      const text = await file.text();
      const pdfBytes = await renderHtmlToPdfBytes(rtfToHtml(text), {
        pageWidthPx: 816,
        pageHeightPx: 1056,
        paddingPx: 56,
      });
      return { pdfBytes, sourceFormat: 'rtf', originalBytes, baseName };
    }
    case 'odt': {
      const pdfBytes = await convertOdtToPdfBytes(file);
      return { pdfBytes, sourceFormat: 'odt', originalBytes, baseName };
    }
    case 'pptx': {
      const pdfBytes = await convertPptxToPdfBytes(file);
      return { pdfBytes, sourceFormat: 'pptx', originalBytes, baseName };
    }
    case 'spreadsheet': {
      const pdfBytes = await convertSpreadsheetToPdfBytes(file);
      return { pdfBytes, sourceFormat: 'spreadsheet', originalBytes, baseName };
    }
    case 'image': {
      const pdfBytes = await convertImageFileToPdfBytes(file);
      return { pdfBytes, sourceFormat: 'image', originalBytes, baseName };
    }
    case 'html': {
      const html = await file.text();
      const pdfBytes = await renderHtmlToPdfBytes(html, {
        pageWidthPx: 816,
        pageHeightPx: 1056,
        paddingPx: 44,
      });
      return { pdfBytes, sourceFormat: 'html', originalBytes, baseName };
    }
    case 'markdown': {
      const md = await file.text();
      const rendered = await marked.parse(md, { async: true });
      const pdfBytes = await renderHtmlToPdfBytes(rendered, {
        pageWidthPx: 816,
        pageHeightPx: 1056,
        paddingPx: 56,
      });
      return { pdfBytes, sourceFormat: 'markdown', originalBytes, baseName };
    }
    case 'text': {
      const raw = await file.text();
      const ext = getFileExtension(file.name);
      let displayText = raw;
      if (ext === 'json') {
        try {
          displayText = JSON.stringify(JSON.parse(raw), null, 2);
        } catch {
          displayText = raw;
        }
      }
      const isCodeLike = ext === 'json' || ext === 'xml' || ext === 'log';
      const html = isCodeLike
        ? `<pre style="background:#ffffff;border:0;padding:0;">${escapeHtml(displayText)}</pre>`
        : `<div style="white-space:pre-wrap;word-break:break-word;font-size:12.5px;line-height:1.6;">${escapeHtml(displayText)}</div>`;
      const pdfBytes = await renderHtmlToPdfBytes(html, {
        pageWidthPx: 816,
        pageHeightPx: 1056,
        paddingPx: 56,
      });
      return { pdfBytes, sourceFormat: 'text', originalBytes, baseName };
    }
  }
}
