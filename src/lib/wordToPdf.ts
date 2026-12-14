import { renderAsync } from 'docx-preview';
import html2canvas from 'html2canvas';
import { PDFDocument } from 'pdf-lib';

export interface WordToPdfResult {
  pdfBytes: Uint8Array;
  pdfFileName: string;
  originalBytes: number;
}

export function isWordDocxFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return (
    lower.endsWith('.docx') ||
    file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
}

export function isLegacyWordDocFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return (
    (lower.endsWith('.doc') && !lower.endsWith('.docx')) ||
    file.type === 'application/msword'
  );
}

export function isPdfFile(file: File): boolean {
  return file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
}

function getPdfFileNameFromWord(wordName: string): string {
  const base = wordName.replace(/\.docx$/i, '').trim() || 'document';
  return `${base}.pdf`;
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
    // Sample every 4th pixel horizontally for fast evaluation
    for (let x = 0; x < width; x += 4) {
      const idx = rowOffset + x * 4;
      const lum = (imgData[idx] + imgData[idx + 1] + imgData[idx + 2]) / 3;
      if (lum > 246) {
        whiteSum += 1;
      }
    }
    const whiteness = whiteSum / Math.max(1, Math.ceil(width / 4));
    // Slight preference for staying close to the natural page boundary when equally white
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
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode Word page image.'))),
      'image/png'
    );
  });
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Converts a Word (.docx) file into a real multi-page PDF entirely locally in the browser.
 * Renders inside an isolated offscreen iframe so application stylesheets (Tailwind v4)
 * never interfere with Word document typography or html2canvas rendering.
 */
export async function convertWordDocxToPdf(file: File): Promise<WordToPdfResult> {
  const arrayBuffer = await file.arrayBuffer();

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.left = '-12000px';
  iframe.style.top = '0';
  iframe.style.width = '1280px';
  iframe.style.height = '1800px';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  iframe.style.border = '0';

  document.body.appendChild(iframe);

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

    // Wait for embedded images & fonts inside the iframe to finish loading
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
    await new Promise((r) => iframeWin.requestAnimationFrame(() => iframeWin.requestAnimationFrame(r)));

    let pageElements = Array.from(
      bodyHost.querySelectorAll<HTMLElement>('section.docx')
    ).filter((el) => el.offsetWidth > 0 && el.offsetHeight > 0);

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

    const renderScale = 2;

    for (const section of pageElements) {
      const cssWidth = Math.max(300, Math.round(section.offsetWidth));
      const cssHeight = Math.max(300, Math.round(section.offsetHeight));

      // Detect nominal single-page height in CSS px (96 DPI):
      // A4 width is ~794px (height ~1123px); US Letter width is ~816px (height ~1056px)
      const computedMinHeight = parseFloat(iframeWin.getComputedStyle(section).minHeight || '0');
      const isA4Width = Math.abs(cssWidth - 794) <= 22;
      const defaultPortraitHeight = isA4Width
        ? Math.round(cssWidth * (297 / 210))
        : Math.round(cssWidth * (11 / 8.5));
      const nominalPageHeightCss =
        computedMinHeight >= 400 && computedMinHeight <= 1600
          ? Math.round(computedMinHeight)
          : defaultPortraitHeight;

      const renderedCanvas = await html2canvas(section, {
        backgroundColor: '#ffffff',
        scale: renderScale,
        useCORS: true,
        logging: false,
        width: cssWidth,
        height: cssHeight,
        windowWidth: Math.max(1280, cssWidth + 80),
        windowHeight: Math.max(1800, cssHeight + 80),
      });

      const fullWidthPx = renderedCanvas.width;
      const fullHeightPx = renderedCanvas.height;
      const pageHeightPx = Math.round(nominalPageHeightCss * renderScale);

      // Convert CSS pixels (96 DPI) to exact PDF points (72 DPI)
      const widthPt = (cssWidth * 72) / 96;

      if (fullHeightPx <= pageHeightPx * 1.08) {
        // Standard single page from Word
        const heightPt = (cssHeight * 72) / 96;
        const pngBytes = await canvasToPngBytes(renderedCanvas);
        const embedded = await pdfDoc.embedPng(pngBytes);
        const page = pdfDoc.addPage([widthPt, heightPt]);
        page.drawImage(embedded, { x: 0, y: 0, width: widthPt, height: heightPt });
      } else {
        // Continuous unpaginated Word section: slice cleanly along whitespace boundaries
        const fullCtx = renderedCanvas.getContext('2d', { willReadFrequently: true });
        const pageHeightPt = (nominalPageHeightCss * 72) / 96;
        const sliceMarginPx = Math.round(28 * renderScale);
        const usableSliceHeightPx = Math.max(200, pageHeightPx - sliceMarginPx * 2);

        let cursorY = 0;
        let safetyCount = 0;

        while (cursorY < fullHeightPx - 8 && safetyCount < 150) {
          safetyCount += 1;
          const isFirstSlice = cursorY === 0;
          const targetNextY = cursorY + (isFirstSlice ? pageHeightPx - sliceMarginPx : usableSliceHeightPx);

          let nextY: number;
          if (targetNextY >= fullHeightPx - 20) {
            nextY = fullHeightPx;
          } else if (fullCtx) {
            nextY = findCleanBreakY(
              fullCtx,
              fullWidthPx,
              targetNextY,
              Math.round(48 * renderScale),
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

    const pdfBytes = await pdfDoc.save({ useObjectStreams: true });

    return {
      pdfBytes,
      pdfFileName: getPdfFileNameFromWord(file.name),
      originalBytes: file.size,
    };
  } finally {
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
  }
}
