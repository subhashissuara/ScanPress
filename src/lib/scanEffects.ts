/**
 * Authentic printed-and-scanned rasterization processor.
 *
 * Transforms a clean digital PDF page canvas into an image that looks genuinely
 * printed on 80gsm office paper and scanned through an office flatbed/ADF scanner,
 * while preserving full customer-ready readability at all DPI settings.
 */

function createSeededRandom(seed: number): () => number {
  let state = (seed ^ 0x6d2b79f5) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Applies realistic printed + scanned physical characteristics to a rendered PDF page canvas.
 * Uses deterministic per-page seeding so preview matches the final exported PDF identically.
 */
export function applyPrintedScanEffect(
  sourceCanvas: HTMLCanvasElement,
  pageNumber: number,
  dpi: number
): HTMLCanvasElement {
  const width = sourceCanvas.width;
  const height = sourceCanvas.height;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = width;
  outCanvas.height = height;

  const ctx = outCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Unable to initialize 2D canvas context for scan processing.');
  }

  const rand = createSeededRandom(pageNumber * 7919 + 104729);

  // 1. Subtle scanner lid backing (very pale cool gray behind the sheet edges)
  ctx.fillStyle = '#E6E7EA';
  ctx.fillRect(0, 0, width, height);

  // 2. Deterministic natural feeder micro-skew (-0.52° to +0.52°) & tiny offset
  const direction = pageNumber % 2 === 1 ? 1 : -1;
  const skewDegrees = direction * (0.22 + rand() * 0.28);
  const skewRadians = (skewDegrees * Math.PI) / 180;
  const offsetX = (rand() - 0.5) * width * 0.004;
  const offsetY = (rand() - 0.5) * height * 0.004;
  const paperScale = 0.991;

  ctx.save();
  ctx.translate(width / 2 + offsetX, height / 2 + offsetY);
  ctx.rotate(skewRadians);
  ctx.scale(paperScale, paperScale);

  // Subtle sheet shadow against the scanner backing glass
  const shadowSize = Math.max(2, Math.round((dpi / 150) * 4));
  ctx.shadowColor = 'rgba(20, 24, 32, 0.16)';
  ctx.shadowBlur = shadowSize;
  ctx.shadowOffsetX = Math.max(1, Math.round(shadowSize * 0.3));
  ctx.shadowOffsetY = Math.max(1, Math.round(shadowSize * 0.35));

  // Slightly warm matte office paper base (#F8F7F4)
  ctx.fillStyle = '#F8F7F4';
  ctx.fillRect(-width / 2, -height / 2, width, height);

  // Reset shadow before drawing printed ink
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;

  // 3. Draw the digital page with subtle fused-toner softness & multiply blend onto paper
  // Very subtle blur mimics laser toner spread on paper fibers without harming readability
  const tonerBlurPx = Math.max(0.18, Math.min(0.45, (dpi / 150) * 0.26));
  ctx.filter = `blur(${tonerBlurPx.toFixed(2)}px) contrast(1.04) saturate(0.88)`;
  ctx.globalCompositeOperation = 'multiply';
  ctx.drawImage(sourceCanvas, -width / 2, -height / 2, width, height);
  ctx.filter = 'none';
  ctx.globalCompositeOperation = 'source-over';

  // 4. Subtle scanner bar illumination falloff (slightly brighter center, softly shaded outer margins)
  const lampGrad = ctx.createRadialGradient(
    -width * 0.06,
    -height * 0.04,
    Math.min(width, height) * 0.18,
    0,
    0,
    Math.max(width, height) * 0.78
  );
  lampGrad.addColorStop(0, 'rgba(255, 255, 255, 0.02)');
  lampGrad.addColorStop(0.72, 'rgba(235, 232, 224, 0.025)');
  lampGrad.addColorStop(1, 'rgba(180, 176, 168, 0.095)');
  ctx.fillStyle = lampGrad;
  ctx.fillRect(-width / 2, -height / 2, width, height);

  // Faint left-edge binding/feeder shading typical of scanned pages
  const edgeShade = ctx.createLinearGradient(-width / 2, 0, -width / 2 + width * 0.045, 0);
  edgeShade.addColorStop(0, 'rgba(60, 64, 72, 0.055)');
  edgeShade.addColorStop(1, 'rgba(60, 64, 72, 0)');
  ctx.fillStyle = edgeShade;
  ctx.fillRect(-width / 2, -height / 2, width * 0.045, height);

  ctx.restore();

  // 5. Pixel-level optical scanner sensor pass:
  //    - Lift pure digital black (#000) to natural charcoal laser toner (~24-28)
  //    - Clamp pure digital white (#FFF) slightly to paper reflectance (~248)
  //    - Add very fine, natural paper-fiber & CCD sensor grain
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;

  // Fast inline xorshift32 PRNG for high-speed per-pixel grain
  let rng = ((pageNumber * 2654435761) ^ 0x9e3779b9) >>> 0;
  if (rng === 0) rng = 123456789;

  // Precomputed tonal lookup table for speed (0..255 -> 0..255)
  // Gently lifts deep blacks to realistic toner charcoal and compresses highlights slightly
  const lut = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const normalized = i / 255;
    // Slight S-curve + black floor at 24 + paper ceiling at 249
    const contrasted =
      normalized < 0.5
        ? 0.5 * Math.pow(2 * normalized, 1.07)
        : 1 - 0.5 * Math.pow(2 * (1 - normalized), 1.04);
    const mapped = Math.round(24 + contrasted * 225);
    lut[i] = mapped < 0 ? 0 : mapped > 255 ? 255 : mapped;
  }

  const len = data.length;
  for (let i = 0; i < len; i += 4) {
    rng ^= rng << 13;
    rng ^= rng >>> 17;
    rng ^= rng << 5;

    // Fine zero-mean monochrome grain in range [-5, +5]
    const grain = ((rng & 15) - 7) * 0.72;
    // Very faint warm-paper tint offset (+1 R, +0.5 G, -1.5 B)
    const r = lut[data[i]] + grain + 1;
    const g = lut[data[i + 1]] + grain + 0.3;
    const b = lut[data[i + 2]] + grain - 1.5;

    data[i] = r < 0 ? 0 : r > 255 ? 255 : r;
    data[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
    data[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
  }

  ctx.putImageData(imageData, 0, 0);

  return outCanvas;
}

/**
 * Encodes a canvas to JPEG bytes at the requested quality (1..100).
 */
export async function canvasToJpegBytes(
  canvas: HTMLCanvasElement,
  qualityPercent: number
): Promise<{ bytes: Uint8Array; blob: Blob }> {
  const clampedQuality = Math.max(0.2, Math.min(0.98, qualityPercent / 100));

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => {
        if (result) {
          resolve(result);
        } else {
          reject(new Error('Failed to encode rasterized page to JPEG.'));
        }
      },
      'image/jpeg',
      clampedQuality
    );
  });

  const buffer = await blob.arrayBuffer();
  return {
    bytes: new Uint8Array(buffer),
    blob,
  };
}
