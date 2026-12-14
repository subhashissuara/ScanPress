/**
 * Authentic printed-and-scanned rasterization processor.
 *
 * Transforms a clean digital PDF page canvas into an image that looks genuinely
 * printed on neutral bright white office paper and scanned through a calibrated
 * flatbed/ADF scanner, with zero yellow cast and full customer-ready readability.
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

  // 1. Subtle neutral scanner lid backing behind the sheet edges
  ctx.fillStyle = '#E8EAED';
  ctx.fillRect(0, 0, width, height);

  // 2. Deterministic natural feeder micro-skew (-0.50° to +0.50°) & tiny offset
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
  ctx.shadowColor = 'rgba(20, 24, 32, 0.14)';
  ctx.shadowBlur = shadowSize;
  ctx.shadowOffsetX = Math.max(1, Math.round(shadowSize * 0.3));
  ctx.shadowOffsetY = Math.max(1, Math.round(shadowSize * 0.35));

  // Crisp neutral bright white office paper base (no warm/yellow cast)
  ctx.fillStyle = '#FCFCFD';
  ctx.fillRect(-width / 2, -height / 2, width, height);

  // Reset shadow before drawing printed ink
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;

  // 3. Draw the digital page with subtle fused-toner softness & multiply blend onto paper
  const tonerBlurPx = Math.max(0.18, Math.min(0.45, (dpi / 150) * 0.26));
  ctx.filter = `blur(${tonerBlurPx.toFixed(2)}px) contrast(1.04) saturate(0.92)`;
  ctx.globalCompositeOperation = 'multiply';
  ctx.drawImage(sourceCanvas, -width / 2, -height / 2, width, height);
  ctx.filter = 'none';
  ctx.globalCompositeOperation = 'source-over';

  // 4. Strictly neutral achromatic scanner bar illumination falloff
  const lampGrad = ctx.createRadialGradient(
    -width * 0.06,
    -height * 0.04,
    Math.min(width, height) * 0.18,
    0,
    0,
    Math.max(width, height) * 0.78
  );
  lampGrad.addColorStop(0, 'rgba(255, 255, 255, 0.015)');
  lampGrad.addColorStop(0.75, 'rgba(226, 228, 232, 0.018)');
  lampGrad.addColorStop(1, 'rgba(176, 180, 186, 0.075)');
  ctx.fillStyle = lampGrad;
  ctx.fillRect(-width / 2, -height / 2, width, height);

  // Faint neutral left-edge feeder shading typical of scanned pages
  const edgeShade = ctx.createLinearGradient(-width / 2, 0, -width / 2 + width * 0.045, 0);
  edgeShade.addColorStop(0, 'rgba(58, 62, 70, 0.05)');
  edgeShade.addColorStop(1, 'rgba(58, 62, 70, 0)');
  ctx.fillStyle = edgeShade;
  ctx.fillRect(-width / 2, -height / 2, width * 0.045, height);

  ctx.restore();

  // 5. Pixel-level neutral optical scanner sensor pass:
  //    - Lift pure digital black (#000) to natural charcoal laser toner (~24)
  //    - Keep paper highlights crisp neutral white (~252) with zero color cast
  //    - Apply identical zero-mean monochrome grain across R, G, B channels
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;

  // Fast inline xorshift32 PRNG for high-speed per-pixel neutral grain
  let rng = ((pageNumber * 2654435761) ^ 0x9e3779b9) >>> 0;
  if (rng === 0) rng = 123456789;

  const lut = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const normalized = i / 255;
    const contrasted =
      normalized < 0.5
        ? 0.5 * Math.pow(2 * normalized, 1.07)
        : 1 - 0.5 * Math.pow(2 * (1 - normalized), 1.04);
    const mapped = Math.round(24 + contrasted * 228);
    lut[i] = mapped < 0 ? 0 : mapped > 255 ? 255 : mapped;
  }

  const len = data.length;
  for (let i = 0; i < len; i += 4) {
    rng ^= rng << 13;
    rng ^= rng >>> 17;
    rng ^= rng << 5;

    // Pure neutral monochrome grain (no yellow/warm channel skew)
    const grain = ((rng & 15) - 7.5) * 0.68;
    const r = lut[data[i]] + grain;
    const g = lut[data[i + 1]] + grain;
    const b = lut[data[i + 2]] + grain;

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
