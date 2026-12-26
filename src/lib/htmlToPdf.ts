import DOMPurify from 'dompurify';
import { renderAsync } from 'docx-preview';
import html2canvas from 'html2canvas';
import { PDFDocument } from 'pdf-lib';

export interface HtmlRenderOptions {
  /** Page width in CSS pixels (96 DPI). Default US Letter portrait = 816px; A4 landscape = 1123px. */
  pageWidthPx?: number;
  /** Nominal single page height in CSS pixels (96 DPI). Default US Letter portrait = 1056px. */
  pageHeightPx?: number;
  /** Optional extra CSS scoped to the isolated document iframe. */
  extraCss?: string;
  /** Inner page padding in CSS pixels. */
  paddingPx?: number;
  /** If true, renders each top-level `.sp-page` element as its own exact PDF page. */
  explicitPageElementsSelector?: string;
}

/**
 * Finds the whitest horizontal row near `targetY` within `+-searchRadius` pixels
 * so multi-page slicing avoids cutting directly across a line of text.
 */
function findCleanBreakY(
  ctx: CanvasRenderingContext2D,
  width: number,
  targetY: number,
  searchRadius: number,
  minY: number,
  maxY: number
): number {
  const startY = Math.max(minY, Math.floor(targetY - searchRadius));
  const endY = Math.min(maxY, Math.ceil(targetY + searchRadius));
  if (endY <= startY) return Math.round(targetY);

  const bandHeight = endY - startY;
  const imgData = ctx.getImageData(0, startY, width, bandHeight).data;

  let bestY = Math.round(targetY);
  let bestScore = -1;

  for (let row = 0; row < bandHeight; row++) {
    let whiteSum = 0;
    const rowOffset = row * width * 4;
    for (let x = 0; x < width; x += 4) {
      const idx = rowOffset + x * 4;
      const lum = (imgData[idx] + imgData[idx + 1] + imgData[idx + 2]) / 3;
      if (lum > 246) {
        whiteSum += 1;
      }
    }
    const whiteness = whiteSum / Math.max(1, Math.ceil(width / 4));
    const distancePenalty = (Math.abs(startY + row - targetY) / Math.max(1, searchRadius)) * 0.015;
    const score = whiteness - distancePenalty;

    if (score > bestScore) {
      bestScore = score;
      bestY = startY + row;
    }
  }

  return bestY;
}

async function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode rendered page image.'))),
      'image/png'
    );
  });
  return new Uint8Array(await blob.arrayBuffer());
}

async function appendElementToPdf(
  pdfDoc: PDFDocument,
  element: HTMLElement,
  iframeWin: Window,
  nominalPageHeightCss: number | null,
  renderScale: number,
  sliceMarginCss: number
): Promise<void> {
  const cssWidth = Math.max(240, Math.round(element.scrollWidth || element.offsetWidth));
  const cssHeight = Math.max(180, Math.round(element.scrollHeight || element.offsetHeight));

  const renderedCanvas = await html2canvas(element, {
    backgroundColor: '#ffffff',
    scale: renderScale,
    useCORS: true,
    allowTaint: false,
    logging: false,
    width: cssWidth,
    height: cssHeight,
    windowWidth: Math.max(1280, cssWidth + 80),
    windowHeight: Math.max(1800, cssHeight + 80),
  });

  const fullWidthPx = renderedCanvas.width;
  const fullHeightPx = renderedCanvas.height;

  // Determine target single-page height in CSS px (96 DPI)
  const computedMinHeight = parseFloat(iframeWin.getComputedStyle(element).minHeight || '0');
  const isA4Width = Math.abs(cssWidth - 794) <= 22;
  const fallbackPortraitHeight = isA4Width
    ? Math.round(cssWidth * (297 / 210))
    : Math.round(cssWidth * (11 / 8.5));

  const targetPageHeightCss =
    nominalPageHeightCss && nominalPageHeightCss > 200
      ? nominalPageHeightCss
      : computedMinHeight >= 400 && computedMinHeight <= 1600
        ? Math.round(computedMinHeight)
        : fallbackPortraitHeight;

  const pageHeightPx = Math.round(targetPageHeightCss * renderScale);
  const widthPt = (cssWidth * 72) / 96;

  if (fullHeightPx <= pageHeightPx * 1.08) {
    const heightPt =
      nominalPageHeightCss && fullHeightPx < pageHeightPx
        ? (targetPageHeightCss * 72) / 96
        : (Math.max(cssHeight, nominalPageHeightCss ? targetPageHeightCss : cssHeight) * 72) / 96;

    // Pad onto full white page if element is shorter than target nominal page
    if (nominalPageHeightCss && fullHeightPx < pageHeightPx - 4) {
      const pageCanvas = document.createElement('canvas');
      pageCanvas.width = fullWidthPx;
      pageCanvas.height = pageHeightPx;
      const pCtx = pageCanvas.getContext('2d');
      if (!pCtx) throw new Error('Unable to initialize page canvas.');
      pCtx.fillStyle = '#ffffff';
      pCtx.fillRect(0, 0, fullWidthPx, pageHeightPx);
      pCtx.drawImage(renderedCanvas, 0, 0);

      const pngBytes = await canvasToPngBytes(pageCanvas);
      pageCanvas.width = 0;
      pageCanvas.height = 0;
      const embedded = await pdfDoc.embedPng(pngBytes);
      const page = pdfDoc.addPage([widthPt, (targetPageHeightCss * 72) / 96]);
      page.drawImage(embedded, { x: 0, y: 0, width: widthPt, height: (targetPageHeightCss * 72) / 96 });
    } else {
      const pngBytes = await canvasToPngBytes(renderedCanvas);
      const embedded = await pdfDoc.embedPng(pngBytes);
      const page = pdfDoc.addPage([widthPt, heightPt]);
      page.drawImage(embedded, { x: 0, y: 0, width: widthPt, height: heightPt });
    }
  } else {
    // Continuous document: slice cleanly along horizontal whitespace boundaries
    const fullCtx = renderedCanvas.getContext('2d', { willReadFrequently: true });
    const pageHeightPt = (targetPageHeightCss * 72) / 96;
    const sliceMarginPx = Math.round(sliceMarginCss * renderScale);
    const usableSliceHeightPx = Math.max(200, pageHeightPx - sliceMarginPx * 2);

    let cursorY = 0;
    let safetyCount = 0;

    while (cursorY < fullHeightPx - 8 && safetyCount < 160) {
      safetyCount += 1;
      const isFirstSlice = cursorY === 0;
      const targetNextY =
        cursorY + (isFirstSlice ? pageHeightPx - sliceMarginPx : usableSliceHeightPx);

      let nextY: number;
      if (targetNextY >= fullHeightPx - 20) {
        nextY = fullHeightPx;
      } else if (fullCtx) {
        nextY = findCleanBreakY(
          fullCtx,
          fullWidthPx,
          targetNextY,
          Math.round(52 * renderScale),
          cursorY + Math.round(120 * renderScale),
          fullHeightPx
        );
      } else {
        nextY = Math.min(fullHeightPx, targetNextY);
      }

      const sliceH = Math.max(1, nextY - cursorY);

      const pageCanvas = document.createElement('canvas');
      pageCanvas.width = fullWidthPx;
      pageCanvas.height = pageHeightPx;
      const pageCtx = pageCanvas.getContext('2d');
      if (!pageCtx) {
        throw new Error('Unable to initialize page slicing canvas.');
      }
      pageCtx.fillStyle = '#ffffff';
      pageCtx.fillRect(0, 0, fullWidthPx, pageHeightPx);

      const destY = isFirstSlice ? 0 : sliceMarginPx;
      pageCtx.drawImage(
        renderedCanvas,
        0,
        cursorY,
        fullWidthPx,
        sliceH,
        0,
        destY,
        fullWidthPx,
        sliceH
      );

      const pngBytes = await canvasToPngBytes(pageCanvas);
      pageCanvas.width = 0;
      pageCanvas.height = 0;

      const embedded = await pdfDoc.embedPng(pngBytes);
      const page = pdfDoc.addPage([widthPt, pageHeightPt]);
      page.drawImage(embedded, { x: 0, y: 0, width: widthPt, height: pageHeightPt });

      cursorY = nextY;
    }
  }

  renderedCanvas.width = 0;
  renderedCanvas.height = 0;
}

async function waitForIframeAssets(iframeDoc: Document, iframeWin: Window): Promise<void> {
  const images = Array.from(iframeDoc.querySelectorAll('img'));
  await Promise.all(
    images.map((img) =>
      img.complete
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            img.onload = () => resolve();
            img.onerror = () => resolve();
          })
    )
  );
  if (iframeDoc.fonts && iframeDoc.fonts.ready) {
    await iframeDoc.fonts.ready;
  }
  await new Promise((r) =>
    iframeWin.requestAnimationFrame(() => iframeWin.requestAnimationFrame(r))
  );
}

function createHiddenIframe(): HTMLIFrameElement {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.left = '-14000px';
  iframe.style.top = '0';
  iframe.style.width = '1400px';
  iframe.style.height = '1800px';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  iframe.style.border = '0';
  document.body.appendChild(iframe);
  return iframe;
}

/**
 * Renders a Word (.docx) ArrayBuffer to a real multi-page PDF via docx-preview inside an isolated iframe.
 */
export async function renderDocxBufferToPdfBytes(arrayBuffer: ArrayBuffer): Promise<Uint8Array> {
  const iframe = createHiddenIframe();
  try {
    const iframeDoc = iframe.contentDocument;
    const iframeWin = iframe.contentWindow;
    if (!iframeDoc || !iframeWin) {
      throw new Error('Unable to initialize isolated document renderer.');
    }

    iframeDoc.open();
    iframeDoc.write(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
      * { box-sizing: border-box; }
      html, body {
        margin: 0;
        padding: 0;
        background: #ffffff;
        color: #111111;
        -webkit-font-smoothing: antialiased;
      }
      #docx-wrapper .docx-wrapper {
        background: #ffffff !important;
        padding: 0 !important;
        display: block !important;
      }
      #docx-wrapper section.docx {
        box-shadow: none !important;
        margin: 0 !important;
        background: #ffffff !important;
      }
    </style>
  </head>
  <body>
    <div id="docx-styles"></div>
    <div id="docx-wrapper"></div>
  </body>
</html>`);
    iframeDoc.close();

    const styleHost = iframeDoc.getElementById('docx-styles') as HTMLElement;
    const bodyHost = iframeDoc.getElementById('docx-wrapper') as HTMLElement;

    await renderAsync(arrayBuffer, bodyHost, styleHost, {
      className: 'docx',
      inWrapper: true,
      ignoreWidth: false,
      ignoreHeight: false,
      ignoreFonts: false,
      breakPages: true,
      useBase64URL: true,
      renderHeaders: true,
      renderFooters: true,
      renderFootnotes: true,
      renderEndnotes: true,
    });

    await waitForIframeAssets(iframeDoc, iframeWin);

    let pageElements = Array.from(bodyHost.querySelectorAll<HTMLElement>('section.docx')).filter(
      (el) => el.offsetWidth > 0 && el.offsetHeight > 0
    );

    if (pageElements.length === 0) {
      const fallback = (bodyHost.firstElementChild as HTMLElement) || bodyHost;
      if (!fallback || fallback.offsetHeight === 0) {
        throw new Error('The Word document appears to be empty.');
      }
      pageElements = [fallback];
    }

    const pdfDoc = await PDFDocument.create();
    pdfDoc.setCreator('ScanPress');
    pdfDoc.setProducer('ScanPress Word-to-PDF Engine');
    pdfDoc.setCreationDate(new Date());

    for (const section of pageElements) {
      await appendElementToPdf(pdfDoc, section, iframeWin, null, 2, 28);
    }

    return await pdfDoc.save({ useObjectStreams: true });
  } finally {
    iframe.parentNode?.removeChild(iframe);
  }
}

/**
 * Renders sanitized HTML content inside an isolated iframe and paginates it into a crisp PDF.
 */
export async function renderHtmlToPdfBytes(
  rawHtml: string,
  options: HtmlRenderOptions = {}
): Promise<Uint8Array> {
  const pageWidthPx = options.pageWidthPx ?? 816; // US Letter width at 96 DPI
  const pageHeightPx = options.pageHeightPx ?? 1056; // US Letter height at 96 DPI
  const paddingPx = options.paddingPx ?? 56;

  // Sanitize HTML strictly to prevent any script execution inside the iframe
  const safeHtml = DOMPurify.sanitize(rawHtml, {
    WHOLE_DOCUMENT: false,
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus'],
    ADD_ATTR: ['style', 'class', 'colspan', 'rowspan', 'align', 'valign', 'border'],
  });

  const iframe = createHiddenIframe();
  iframe.style.width = `${Math.max(1280, pageWidthPx + 120)}px`;

  try {
    const iframeDoc = iframe.contentDocument;
    const iframeWin = iframe.contentWindow;
    if (!iframeDoc || !iframeWin) {
      throw new Error('Unable to initialize isolated document renderer.');
    }

    iframeDoc.open();
    iframeDoc.write(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
      * { box-sizing: border-box; }
      html, body {
        margin: 0;
        padding: 0;
        background: #ffffff;
        color: #111827;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
        font-size: 13px;
        line-height: 1.5;
        -webkit-font-smoothing: antialiased;
      }
      #sp-root {
        width: ${pageWidthPx}px;
        padding: ${paddingPx}px;
        background: #ffffff;
        overflow-wrap: anywhere;
      }
      #sp-root h1 { font-size: 22px; font-weight: 700; margin: 0 0 12px; line-height: 1.25; }
      #sp-root h2 { font-size: 18px; font-weight: 600; margin: 18px 0 8px; line-height: 1.3; }
      #sp-root h3 { font-size: 15px; font-weight: 600; margin: 14px 0 6px; line-height: 1.35; }
      #sp-root h4, #sp-root h5, #sp-root h6 { font-size: 13px; font-weight: 600; margin: 10px 0 4px; }
      #sp-root p { margin: 0 0 8px; }
      #sp-root ul, #sp-root ol { margin: 0 0 10px; padding-left: 22px; }
      #sp-root li { margin: 2px 0; }
      #sp-root blockquote {
        margin: 10px 0;
        padding: 6px 12px;
        border-left: 3px solid #cbd5e1;
        color: #334155;
        background: #f8fafc;
      }
      #sp-root pre {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 11px;
        line-height: 1.45;
        background: #f8fafc;
        border: 1px solid #e2e8f0;
        padding: 12px;
        white-space: pre-wrap;
        word-break: break-word;
        margin: 0 0 12px;
      }
      #sp-root code {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 0.92em;
        background: #f1f5f9;
        padding: 1px 4px;
      }
      #sp-root pre code { background: transparent; padding: 0; }
      #sp-root hr { border: 0; border-top: 1px solid #cbd5e1; margin: 14px 0; }
      #sp-root table {
        width: 100%;
        border-collapse: collapse;
        margin: 8px 0 14px;
        font-size: 12px;
      }
      #sp-root th, #sp-root td {
        border: 1px solid #cbd5e1;
        padding: 5px 8px;
        text-align: left;
        vertical-align: top;
        word-break: break-word;
      }
      #sp-root th {
        background: #f1f5f9;
        font-weight: 600;
      }
      #sp-root img {
        max-width: 100%;
        height: auto;
      }
      .sp-page-break {
        height: 1px;
        margin: 0;
        padding: 0;
      }
      ${options.extraCss ?? ''}
    </style>
  </head>
  <body>
    <div id="sp-root">${safeHtml}</div>
  </body>
</html>`);
    iframeDoc.close();

    await waitForIframeAssets(iframeDoc, iframeWin);

    const rootEl = iframeDoc.getElementById('sp-root') as HTMLElement;
    const pdfDoc = await PDFDocument.create();
    pdfDoc.setCreator('ScanPress');
    pdfDoc.setProducer('ScanPress Document-to-PDF Engine');
    pdfDoc.setCreationDate(new Date());

    if (options.explicitPageElementsSelector) {
      const pages = Array.from(
        rootEl.querySelectorAll<HTMLElement>(options.explicitPageElementsSelector)
      );
      if (pages.length === 0) {
        throw new Error('The document appears to be empty.');
      }
      for (const pageEl of pages) {
        await appendElementToPdf(pdfDoc, pageEl, iframeWin, pageHeightPx, 2, 24);
      }
    } else {
      await appendElementToPdf(pdfDoc, rootEl, iframeWin, pageHeightPx, 2, Math.min(34, paddingPx * 0.5));
    }

    return await pdfDoc.save({ useObjectStreams: true });
  } finally {
    iframe.parentNode?.removeChild(iframe);
  }
}

/**
 * Escapes raw text safely for embedding inside generated HTML documents.
 */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
