// Real 4-Style Commercial AI Product Photography Engine powered by User's Google Gemini API Keys
// + Multi-Key / Multi-Model 429 Rotation + Offline High-Resolution (1200x1200) Multi-Style Studio Compositor
// Guarantees 4 genuinely distinct, attractive, Flipkart QC-ready 1200x1200 visuals (ZERO blank slots even on 429!)

export interface GeminiStudioStyleSpec {
  id: number;
  name: string;
  subtitle: string;
  badge: string;
}

export const GEMINI_STUDIO_STYLES: GeminiStudioStyleSpec[] = [
  {
    id: 0,
    name: 'Studio Hero',
    subtitle: 'Main Front #FFFFFF QC',
    badge: 'Pure White QC',
  },
  {
    id: 1,
    name: '45° Editorial',
    subtitle: 'Golden Pedestal & 12° Angle',
    badge: 'Editorial',
  },
  {
    id: 2,
    name: 'Benefits Info',
    subtitle: 'Key Features Poster',
    badge: 'Infographic',
  },
  {
    id: 3,
    name: 'Lifestyle Scene',
    subtitle: 'Sunlit Vanity & Bokeh',
    badge: 'Lifestyle',
  },
];

export interface GenerateStudioImageParams {
  baseImageDataUrl: string;
  styleIndex: number; // 0..3
  productName: string;
  brandName: string;
  unitMeasure: string;
  packQty: number;
  highlights: string;
  aspectRatio: '1:1' | '3:4';
  geminiKeysList: string[];
  keyStartOffset?: number;
  variationSeed?: number;
}

export interface GeneratedStudioImageResult {
  dataUrl: string;
  engine: string;
  styleIndex: number;
  isRealAi: boolean;
  isOfflineCompositor?: boolean;
  rateLimited?: boolean;
  error?: string;
}

function parseDataUrlParts(dataUrl: string): { mimeType: string; base64: string } | null {
  if (!dataUrl || !dataUrl.includes(',')) return null;
  const [header, base64] = dataUrl.split(',');
  if (!base64) return null;
  const mimeMatch = header.match(/data:([^;]+);base64/i);
  const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  return { mimeType, base64 };
}

function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  if (typeof window === 'undefined' || !src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * Downscales large uploaded reference photos cleanly to max 1024px JPEG before sending to Gemini
 * so uploads stay fast on mobile 4G/5G while preserving crisp bottle/label typography.
 */
async function prepareReferenceImageForGemini(dataUrl: string): Promise<{ mimeType: string; base64: string } | null> {
  if (typeof window === 'undefined') return parseDataUrlParts(dataUrl);
  const img = await loadImageElement(dataUrl);
  if (!img) return parseDataUrlParts(dataUrl);
  try {
    const maxDim = 1024;
    const w = img.naturalWidth || img.width || 800;
    const h = img.naturalHeight || img.height || 800;
    const scale = Math.min(1, maxDim / Math.max(w, h));
    const outW = Math.max(64, Math.round(w * scale));
    const outH = Math.max(64, Math.round(h * scale));
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return parseDataUrlParts(dataUrl);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(img, 0, 0, outW, outH);
    return parseDataUrlParts(canvas.toDataURL('image/jpeg', 0.9));
  } catch {
    return parseDataUrlParts(dataUrl);
  }
}

/**
 * High-quality progressive bicubic canvas scaler (multi-step when upscaling >1.4x to avoid blur/aliasing)
 * so every image sent to Flipkart meets or exceeds the mandatory 1200x1200 QC resolution threshold.
 */
function drawProgressiveHighQuality(
  img: HTMLImageElement,
  targetW: number,
  targetH: number,
  pureWhiteBg: boolean
): string {
  const iw = img.naturalWidth || img.width || targetW;
  const ih = img.naturalHeight || img.height || targetH;

  let sourceCanvas: HTMLCanvasElement | HTMLImageElement = img;
  let curW = iw;
  let curH = ih;

  if (Math.max(curW, curH) < Math.max(targetW, targetH) * 0.72) {
    const midW = Math.round((curW + targetW) / 2);
    const midH = Math.round((curH + targetH) / 2);
    const midCanvas = document.createElement('canvas');
    midCanvas.width = midW;
    midCanvas.height = midH;
    const midCtx = midCanvas.getContext('2d');
    if (midCtx) {
      midCtx.imageSmoothingEnabled = true;
      midCtx.imageSmoothingQuality = 'high';
      midCtx.fillStyle = '#ffffff';
      midCtx.fillRect(0, 0, midW, midH);
      midCtx.drawImage(img, 0, 0, midW, midH);
      sourceCanvas = midCanvas;
      curW = midW;
      curH = midH;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetW, targetH);

  const scale = pureWhiteBg
    ? Math.min(targetW / curW, targetH / curH)
    : Math.max(targetW / curW, targetH / curH);
  const dw = curW * scale;
  const dh = curH * scale;
  ctx.drawImage(sourceCanvas, (targetW - dw) / 2, (targetH - dh) / 2, dw, dh);
  return canvas.toDataURL('image/jpeg', 0.93);
}

/**
 * Normalizes any Gemini-returned image to crisp Flipkart QC resolution (1200x1200 for 1:1 or 1200x1600 for 3:4).
 */
async function normalizeToMarketplaceResolution(
  rawDataUrl: string,
  aspectRatio: '1:1' | '3:4',
  pureWhiteBg: boolean
): Promise<string> {
  if (typeof window === 'undefined') return rawDataUrl;
  const img = await loadImageElement(rawDataUrl);
  if (!img) return rawDataUrl;
  try {
    const targetW = 1200;
    const targetH = aspectRatio === '3:4' ? 1600 : 1200;
    const out = drawProgressiveHighQuality(img, targetW, targetH, pureWhiteBg);
    return out || rawDataUrl;
  } catch {
    return rawDataUrl;
  }
}

export interface ResolutionGuardResult {
  dataUrl: string;
  width: number;
  height: number;
  upscaled: boolean;
}

/**
 * Mandatory 1200x1200 Flipkart QC Resolution Guard:
 * Measures any image before Flipkart upload and upscales any image below 1100px minimum
 * cleanly to 1200x1200 (1:1) or 1200x1600 (3:4) using high-quality progressive bicubic scaling.
 */
export async function ensureMin1200Resolution(
  dataUrl: string,
  aspectRatio: '1:1' | '3:4' = '1:1',
  pureWhiteBg = false
): Promise<ResolutionGuardResult> {
  if (!dataUrl || typeof window === 'undefined') {
    return { dataUrl, width: 1200, height: aspectRatio === '3:4' ? 1600 : 1200, upscaled: false };
  }
  const img = await loadImageElement(dataUrl);
  if (!img) {
    return { dataUrl, width: 1200, height: aspectRatio === '3:4' ? 1600 : 1200, upscaled: false };
  }
  const iw = img.naturalWidth || img.width || 0;
  const ih = img.naturalHeight || img.height || 0;
  const minRequired = 1100;
  if (iw >= minRequired && ih >= minRequired) {
    return { dataUrl, width: iw, height: ih, upscaled: false };
  }
  try {
    const targetW = 1200;
    const targetH = aspectRatio === '3:4' ? 1600 : 1200;
    const upscaledUrl = drawProgressiveHighQuality(img, targetW, targetH, pureWhiteBg);
    return {
      dataUrl: upscaledUrl || dataUrl,
      width: targetW,
      height: targetH,
      upscaled: Boolean(upscaledUrl),
    };
  } catch {
    return { dataUrl, width: iw, height: ih, upscaled: false };
  }
}

/**
 * Runs the 1200x1200 QC Resolution Guard across all 4 studio images before Flipkart Portal upload.
 */
export async function enforceMin1200OnGallery(
  images: string[],
  aspectRatio: '1:1' | '3:4' = '1:1'
): Promise<{ images: string[]; upscaledCount: number }> {
  let upscaledCount = 0;
  const guarded = await Promise.all(
    images.map(async (src, idx) => {
      const res = await ensureMin1200Resolution(src, aspectRatio, idx === 0);
      if (res.upscaled) upscaledCount += 1;
      return res.dataUrl;
    })
  );
  return { images: guarded, upscaledCount };
}

/**
 * Extracts a clean transparent product cutout by edge-connected flood-fill background removal
 * (samples corners so white/light studio backdrops become transparent for natural compositing).
 */
function buildTransparentProductCutout(img: HTMLImageElement): {
  canvas: HTMLCanvasElement;
  cropX: number;
  cropY: number;
  cropW: number;
  cropH: number;
} {
  const maxWork = 900;
  const nw = img.naturalWidth || img.width || 600;
  const nh = img.naturalHeight || img.height || 600;
  const scale = Math.min(1, maxWork / Math.max(nw, nh));
  const w = Math.max(64, Math.round(nw * scale));
  const h = Math.max(64, Math.round(nh * scale));

  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { canvas: c, cropX: 0, cropY: 0, cropW: w, cropH: h };

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);

  try {
    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;

    // Sample corner pixels to estimate background color
    const corners = [
      0,
      (w - 1) * 4,
      (h - 1) * w * 4,
      ((h - 1) * w + (w - 1)) * 4,
    ];
    let bgR = 0, bgG = 0, bgB = 0;
    corners.forEach((o) => {
      bgR += data[o];
      bgG += data[o + 1];
      bgB += data[o + 2];
    });
    bgR /= 4;
    bgG /= 4;
    bgB /= 4;

    const visited = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let qHead = 0;
    let qTail = 0;

    const colorDist = (idx4: number) => {
      const dr = data[idx4] - bgR;
      const dg = data[idx4 + 1] - bgG;
      const db = data[idx4 + 2] - bgB;
      return Math.sqrt(dr * dr + dg * dg + db * db);
    };

    const seedBorder = (x: number, y: number) => {
      const p = y * w + x;
      if (visited[p]) return;
      if (colorDist(p * 4) < 42) {
        visited[p] = 1;
        queue[qTail++] = p;
      }
    };

    for (let x = 0; x < w; x++) {
      seedBorder(x, 0);
      seedBorder(x, h - 1);
    }
    for (let y = 0; y < h; y++) {
      seedBorder(0, y);
      seedBorder(w - 1, y);
    }

    while (qHead < qTail) {
      const p = queue[qHead++];
      const idx4 = p * 4;
      const d = colorDist(idx4);
      // Soft feather at edge boundary
      if (d < 28) {
        data[idx4 + 3] = 0;
      } else {
        data[idx4 + 3] = Math.round(((d - 28) / 24) * 255);
      }
      const x = p % w;
      const y = (p - x) / w;
      const neighbors = [
        x > 0 ? p - 1 : -1,
        x < w - 1 ? p + 1 : -1,
        y > 0 ? p - w : -1,
        y < h - 1 ? p + w : -1,
      ];
      for (const n of neighbors) {
        if (n >= 0 && !visited[n] && colorDist(n * 4) < 50) {
          visited[n] = 1;
          queue[qTail++] = n;
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);

    // Compute tight bounding box of non-transparent product pixels
    let minX = w, minY = h, maxX = 0, maxY = 0;
    let opaqueCount = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (data[(y * w + x) * 4 + 3] > 35) {
          opaqueCount++;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (opaqueCount > w * h * 0.04 && maxX > minX + 16 && maxY > minY + 16) {
      return {
        canvas: c,
        cropX: minX,
        cropY: minY,
        cropW: maxX - minX + 1,
        cropH: maxY - minY + 1,
      };
    }
  } catch {
    // Fallback cleanly to full image
  }
  return { canvas: c, cropX: 0, cropY: 0, cropW: w, cropH: h };
}

/**
 * Offline High-Resolution (1200x1200 / 1200x1600) Multi-Style Studio Compositor:
 * Runs automatically when Gemini API keys hit 429 rate limits (or before a key is added)
 * so all 4 slots ALWAYS deliver distinct, attractive, non-identical Flipkart-ready visuals!
 */
export async function composeOfflineStudioStyleImage(
  params: GenerateStudioImageParams,
  reasonLabel = 'Offline 1200px Studio Compositor'
): Promise<GeneratedStudioImageResult> {
  const img = await loadImageElement(params.baseImageDataUrl);
  if (!img) {
    return {
      dataUrl: params.baseImageDataUrl,
      engine: reasonLabel,
      styleIndex: params.styleIndex,
      isRealAi: false,
      isOfflineCompositor: true,
    };
  }

  const W = 1200;
  const H = params.aspectRatio === '3:4' ? 1600 : 1200;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      dataUrl: params.baseImageDataUrl,
      engine: reasonLabel,
      styleIndex: params.styleIndex,
      isRealAi: false,
      isOfflineCompositor: true,
    };
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const cutout = buildTransparentProductCutout(img);
  const slot = params.styleIndex % 4;
  const seed = params.variationSeed || 0;
  const netQty = params.unitMeasure.trim() || 'Standard';
  const packTag = params.packQty > 1 ? `Pack of ${params.packQty} · ${netQty}` : `Net Qty: ${netQty}`;
  const benefitTokens = (params.highlights || '')
    .split(/[,|\n•]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 3)
    .slice(0, 3);
  const benefits = [
    benefitTokens[0] || '100% Authentic Formula',
    benefitTokens[1] || 'Fast Absorption & Care',
    benefitTokens[2] || (params.packQty > 1 ? `Value Pack of ${params.packQty}` : 'Hygienic Value Pack'),
  ];

  const drawCutout = (
    cx: number,
    cy: number,
    maxW: number,
    maxH: number,
    rotDeg = 0,
    shadowBlur = 0,
    shadowColor = 'rgba(15,23,42,0.22)'
  ) => {
    const s = Math.min(maxW / cutout.cropW, maxH / cutout.cropH);
    const dw = cutout.cropW * s;
    const dh = cutout.cropH * s;
    ctx.save();
    ctx.translate(cx, cy);
    if (rotDeg !== 0) ctx.rotate((rotDeg * Math.PI) / 180);
    if (shadowBlur > 0) {
      ctx.shadowColor = shadowColor;
      ctx.shadowBlur = shadowBlur;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = Math.round(shadowBlur * 0.45);
    }
    ctx.drawImage(
      cutout.canvas,
      cutout.cropX,
      cutout.cropY,
      cutout.cropW,
      cutout.cropH,
      -dw / 2,
      -dh / 2,
      dw,
      dh
    );
    ctx.restore();
    return { dw, dh };
  };

  // ==================== #1 STUDIO HERO: 100% Pure White #FFFFFF + 82% Frame + Ground Contact Shadow ====================
  if (slot === 0) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    // Subtle contact ground shadow directly beneath base
    const maxW = W * 0.78;
    const maxH = H * 0.82;
    const fitScale = Math.min(maxW / cutout.cropW, maxH / cutout.cropH);
    const dw = cutout.cropW * fitScale;
    const dh = cutout.cropH * fitScale;
    const centerY = H * 0.495;
    const baseY = centerY + dh / 2;

    const shadowGrad = ctx.createRadialGradient(W / 2, baseY, dw * 0.05, W / 2, baseY, dw * 0.46);
    shadowGrad.addColorStop(0, 'rgba(15, 23, 42, 0.22)');
    shadowGrad.addColorStop(0.55, 'rgba(15, 23, 42, 0.08)');
    shadowGrad.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.save();
    ctx.translate(W / 2, baseY + 6);
    ctx.scale(1, 0.22);
    ctx.fillStyle = shadowGrad;
    ctx.beginPath();
    ctx.arc(0, 0, dw * 0.46, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.filter = 'contrast(1.04) brightness(1.02)';
    drawCutout(W / 2, centerY, maxW, maxH, 0, 0);
    ctx.restore();
  }

  // ==================== #2 EDITORIAL ANGLE: Warm Golden Pedestal + Dynamic 12° Tilt + Vignette ====================
  else if (slot === 1) {
    const palettes = [
      ['#fff6e5', '#ecc88d', '#8e5e26'],
      ['#f8efe6', '#d8b48c', '#6e4c2e'],
      ['#f3f1ed', '#d4c3ab', '#5c5043'],
    ];
    const pal = palettes[seed % palettes.length];
    const bgGrad = ctx.createRadialGradient(W * 0.46, H * 0.32, 60, W * 0.5, H * 0.5, W * 0.82);
    bgGrad.addColorStop(0, pal[0]);
    bgGrad.addColorStop(0.58, pal[1]);
    bgGrad.addColorStop(1, pal[2]);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // Warm golden spotlight beam from upper left
    const beam = ctx.createLinearGradient(0, 0, W * 0.8, H * 0.85);
    beam.addColorStop(0, 'rgba(255, 250, 235, 0.42)');
    beam.addColorStop(0.5, 'rgba(255, 238, 195, 0.12)');
    beam.addColorStop(1, 'rgba(40, 20, 5, 0.22)');
    ctx.fillStyle = beam;
    ctx.fillRect(0, 0, W, H);

    // Architectural back podium arch
    ctx.save();
    ctx.fillStyle = 'rgba(255, 250, 240, 0.22)';
    ctx.beginPath();
    ctx.roundRect(W * 0.18, H * 0.08, W * 0.64, H * 0.72, [380, 380, 0, 0]);
    ctx.fill();
    ctx.restore();

    // Sculpted 3D cylindrical marble/stone pedestal
    const pedY = H * 0.78;
    const pedW = W * 0.66;
    const pedH = H * 0.28;
    const pedGrad = ctx.createLinearGradient(W * 0.17, pedY, W * 0.83, pedY);
    pedGrad.addColorStop(0, '#c8a982');
    pedGrad.addColorStop(0.35, '#f6ebd8');
    pedGrad.addColorStop(0.75, '#e2caa7');
    pedGrad.addColorStop(1, '#9c7c57');
    ctx.fillStyle = pedGrad;
    ctx.fillRect((W - pedW) / 2, pedY, pedW, pedH);

    // Pedestal elliptical top rim
    const topGrad = ctx.createRadialGradient(W * 0.48, pedY - 8, 20, W * 0.5, pedY, pedW * 0.52);
    topGrad.addColorStop(0, '#fffaf0');
    topGrad.addColorStop(0.7, '#ead4b4');
    topGrad.addColorStop(1, '#bfa078');
    ctx.fillStyle = topGrad;
    ctx.beginPath();
    ctx.ellipse(W / 2, pedY, pedW / 2, 54, 0, 0, Math.PI * 2);
    ctx.fill();

    // Soft cast shadow on pedestal
    ctx.fillStyle = 'rgba(58, 34, 10, 0.28)';
    ctx.beginPath();
    ctx.ellipse(W * 0.53, pedY + 4, 210, 34, 0, 0, Math.PI * 2);
    ctx.fill();

    // Subtle botanical accent leaves around pedestal base
    ctx.save();
    ctx.fillStyle = 'rgba(46, 92, 58, 0.55)';
    ctx.beginPath();
    ctx.ellipse(W * 0.22, pedY + 10, 82, 24, -0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(62, 115, 72, 0.45)';
    ctx.beginPath();
    ctx.ellipse(W * 0.79, pedY + 14, 72, 20, 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Dynamic 12° tilted product hero
    const tiltAngle = seed % 2 === 0 ? -12 : 12;
    ctx.save();
    ctx.filter = 'contrast(1.07) saturate(1.08) brightness(1.02)';
    drawCutout(W * 0.5, H * 0.48, W * 0.62, H * 0.64, tiltAngle, 44, 'rgba(64, 34, 8, 0.34)');
    ctx.restore();

    // Soft editorial lighting vignette
    const vig = ctx.createRadialGradient(W / 2, H / 2, W * 0.34, W / 2, H / 2, W * 0.75);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(45, 22, 6, 0.24)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H);
  }

  // ==================== #3 BENEFITS INFOGRAPHIC: Light-Teal/Cream Split Card + 3 Benefit Badges + Net Qty ====================
  else if (slot === 2) {
    // Clean split background (soft teal left + warm cream right)
    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, '#dff4f0');
    bgGrad.addColorStop(0.5, '#f2faf7');
    bgGrad.addColorStop(1, '#fff8eb');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // Decorative curved studio accent panel on left
    ctx.fillStyle = '#cbece5';
    ctx.beginPath();
    ctx.arc(W * 0.24, H * 0.54, W * 0.36, 0, Math.PI * 2);
    ctx.fill();

    // Header strip
    ctx.fillStyle = '#0f766e';
    ctx.beginPath();
    ctx.roundRect(56, 48, 390, 56, 28);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 26px sans-serif';
    ctx.fillText('KEY PRODUCT BENEFITS', 88, 85);

    // Product hero on left with soft studio shadow
    drawCutout(W * 0.27, H * 0.54, W * 0.43, H * 0.66, -3, 32, 'rgba(15, 118, 110, 0.24)');

    // Net Quantity pill tag under product
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.roundRect(76, H - 126, 370, 68, 34);
    ctx.fill();
    ctx.fillStyle = '#5eead4';
    ctx.font = '800 26px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(packTag.slice(0, 26), 261, H - 83);
    ctx.textAlign = 'left';

    // 3 Crisp Benefit Callout Cards on the right
    const cardX = W * 0.52;
    const cardW = W * 0.43;
    const cardH = 210;
    const startY = H * 0.19;
    const gapY = 248;
    const badgeLabels = ['VERIFIED QUALITY', 'DAILY PERFORMANCE', 'SMART VALUE'];

    benefits.forEach((bText, i) => {
      const cy = startY + i * gapY;
      // Card shadow & body
      ctx.save();
      ctx.shadowColor = 'rgba(15, 23, 42, 0.10)';
      ctx.shadowBlur = 24;
      ctx.shadowOffsetY = 10;
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#99f6e4';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(cardX, cy, cardW, cardH, 28);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Teal check circle icon
      ctx.fillStyle = '#0d9488';
      ctx.beginPath();
      ctx.arc(cardX + 54, cy + 62, 28, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 30px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('✓', cardX + 54, cy + 73);
      ctx.textAlign = 'left';

      // Micro label
      ctx.fillStyle = '#0f766e';
      ctx.font = '800 20px sans-serif';
      ctx.fillText(badgeLabels[i] || `BENEFIT #${i + 1}`, cardX + 98, cy + 70);

      // Benefit headline (cleanly wrapped up to 2 lines)
      ctx.fillStyle = '#0f172a';
      ctx.font = '700 30px sans-serif';
      const words = bText.split(/\s+/);
      let line1 = '';
      let line2 = '';
      for (const word of words) {
        if ((line1 + ' ' + word).trim().length <= 21) {
          line1 = (line1 + ' ' + word).trim();
        } else {
          line2 = (line2 + ' ' + word).trim();
        }
      }
      ctx.fillText(line1.slice(0, 24), cardX + 32, cy + 132);
      if (line2) {
        ctx.fillText(line2.slice(0, 24), cardX + 32, cy + 172);
      }
    });
  }

  // ==================== #4 LIFESTYLE BACKDROP: Sunlit Marble/Wood Vanity + Soft Bokeh Depth Blur ====================
  else {
    // Warm sunlit morning home room backdrop
    const wallGrad = ctx.createLinearGradient(0, 0, W, H * 0.72);
    wallGrad.addColorStop(0, '#fdf6ea');
    wallGrad.addColorStop(0.5, '#f4e3c8');
    wallGrad.addColorStop(1, '#e6cfb2');
    ctx.fillStyle = wallGrad;
    ctx.fillRect(0, 0, W, H);

    // Creamy sunlit bokeh orbs (shallow depth of field feel)
    const bokehOrbs = [
      { x: 180, y: 190, r: 120, a: 0.34 },
      { x: 980, y: 160, r: 150, a: 0.30 },
      { x: 860, y: 390, r: 95, a: 0.24 },
      { x: 260, y: 440, r: 85, a: 0.22 },
      { x: 640, y: 140, r: 110, a: 0.28 },
      { x: 1080, y: 490, r: 75, a: 0.20 },
    ];
    bokehOrbs.forEach((o) => {
      const og = ctx.createRadialGradient(o.x, o.y, 4, o.x, o.y, o.r);
      og.addColorStop(0, `rgba(255, 252, 240, ${o.a})`);
      og.addColorStop(0.7, `rgba(255, 243, 214, ${o.a * 0.45})`);
      og.addColorStop(1, 'rgba(255, 243, 214, 0)');
      ctx.fillStyle = og;
      ctx.beginPath();
      ctx.arc(o.x, o.y, o.r, 0, Math.PI * 2);
      ctx.fill();
    });

    // Diagonal warm window sunlight rays
    ctx.save();
    ctx.fillStyle = 'rgba(255, 250, 232, 0.24)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(W * 0.46, 0);
    ctx.lineTo(W * 0.92, H * 0.78);
    ctx.lineTo(W * 0.38, H * 0.78);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Warm marble/wood vanity tabletop surface
    const tableY = H * 0.69;
    const tableGrad = ctx.createLinearGradient(0, tableY, 0, H);
    tableGrad.addColorStop(0, '#f8f2e8');
    tableGrad.addColorStop(0.18, '#efe4d4');
    tableGrad.addColorStop(1, '#d8c5ab');
    ctx.fillStyle = tableGrad;
    ctx.fillRect(0, tableY, W, H - tableY);

    // Subtle tabletop bevel edge line
    ctx.fillStyle = 'rgba(130, 102, 72, 0.18)';
    ctx.fillRect(0, tableY, W, 4);

    // Subtle warm marble veins on vanity surface
    ctx.save();
    ctx.strokeStyle = 'rgba(166, 142, 114, 0.16)';
    ctx.lineWidth = 4;
    for (let v = 0; v < 4; v++) {
      ctx.beginPath();
      ctx.moveTo(v * 260, tableY + 40 + v * 50);
      ctx.bezierCurveTo(v * 260 + 220, tableY + 95, v * 260 + 420, tableY + 25, v * 260 + 680, tableY + 170);
      ctx.stroke();
    }
    ctx.restore();

    // Ceramic vanity tray under product
    ctx.save();
    ctx.fillStyle = 'rgba(255, 253, 249, 0.92)';
    ctx.strokeStyle = 'rgba(196, 174, 146, 0.45)';
    ctx.lineWidth = 3;
    ctx.shadowColor = 'rgba(72, 48, 22, 0.16)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 12;
    ctx.beginPath();
    ctx.ellipse(W * 0.5, tableY + 110, 310, 56, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Grounded soft contact shadow on ceramic tray
    ctx.fillStyle = 'rgba(54, 34, 14, 0.22)';
    ctx.beginPath();
    ctx.ellipse(W * 0.52, tableY + 98, 175, 28, 0, 0, Math.PI * 2);
    ctx.fill();

    // Soft botanical indoor leaf in foreground corner
    ctx.save();
    ctx.fillStyle = 'rgba(52, 104, 66, 0.38)';
    ctx.beginPath();
    ctx.ellipse(110, H * 0.26, 160, 48, 0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(72, 128, 82, 0.28)';
    ctx.beginPath();
    ctx.ellipse(150, H * 0.34, 130, 36, 0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Hero product placed naturally on the sunlit vanity tray
    ctx.save();
    ctx.filter = 'saturate(1.08) contrast(1.04) brightness(1.02)';
    drawCutout(W * 0.5, H * 0.47, W * 0.60, H * 0.62, 0, 36, 'rgba(66, 42, 16, 0.26)');
    ctx.restore();
  }

  return {
    dataUrl: canvas.toDataURL('image/jpeg', 0.93),
    engine: reasonLabel,
    styleIndex: params.styleIndex,
    isRealAi: false,
    isOfflineCompositor: true,
  };
}

function buildFourStylePrompt(params: GenerateStudioImageParams): string {
  const brand = params.brandName.trim() || 'the exact brand shown on the label';
  const product = params.productName.trim() || 'the uploaded product';
  const netQty = params.unitMeasure.trim() || 'Standard Pack';
  const packDesc = params.packQty > 1 ? `Pack of ${params.packQty} (${netQty} each)` : netQty;
  const benefitTokens = (params.highlights || '')
    .split(/[,|\n•]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 3)
    .slice(0, 4);
  const callouts =
    benefitTokens.length >= 3
      ? benefitTokens
      : ['100% Authentic Formula', 'Fast Absorption', 'Safe & Quality Tested', `Value ${packDesc}`];

  const seedHint = params.variationSeed
    ? ` Creative variation seed #${params.variationSeed}: refresh lighting angle, prop placement, and composition subtly.`
    : '';

  const identityLock =
    `CRITICAL IDENTITY LOCK: Strictly preserve the exact bottle/package silhouette, cap, brand name ("${brand}"), label typography, logo, and packaging colors from the attached reference photo of "${product}" (${packDesc}). Do NOT invent a different container or alter the brand label.`;

  const idx = params.styleIndex % 4;
  if (idx === 0) {
    return `${identityLock}

TASK — IMAGE #1: FLIPKART MAIN QC STUDIO HERO SHOT.
Generate a crisp, ultra-clean straight-on front commercial e-commerce studio photograph of this exact product isolated completely on a 100% PURE SOLID WHITE background (#FFFFFF).
- Centered symmetrically, filling roughly 82% of the frame height.
- Soft, balanced studio rim lighting with a tiny, realistic soft ground contact shadow directly under the base.
- Razor-sharp label details, zero dust, zero glare.
- STRICTLY ZERO text overlays, ZERO badges, ZERO stickers, ZERO borders, ZERO props, ZERO watermarks.${seedHint}`;
  }

  if (idx === 1) {
    const surfaces = [
      'a sculpted warm travertine marble podium with subtle botanical leaves and sunlit stone texture',
      'a rich dark slate stone slab with warm golden-hour rim lighting and natural organic props around the base',
      'a warm brushed oak wood studio plinth with soft architectural sunlight shadows and subtle natural accents',
    ];
    const pickedSurface = surfaces[(params.variationSeed || 0) % surfaces.length];
    return `${identityLock}

TASK — IMAGE #2: 45-DEGREE LUXURY EDITORIAL & PACKAGING TEXTURE ANGLE.
Generate a dramatic three-quarter (45-degree) angled commercial advertising photograph of this exact product placed proudly on ${pickedSurface}.
- Camera angled at 45 degrees to showcase real 3D bottle/packaging depth, surface finish, embossed/printed curvature, and side-to-back label contours.
- Rich golden-hour commercial studio lighting with soft directional shadows and gentle specular highlights.
- Subtle natural complementary props near the base without obscuring the product label.
- Photorealistic editorial magazine quality, completely distinct background and camera angle from Image #1. Zero watermarks or text overlays.${seedHint}`;
  }

  if (idx === 2) {
    return `${identityLock}

TASK — IMAGE #3: HIGH-CONVERTING BENEFITS & KEY FEATURES INFOGRAPHIC POSTER.
Design a clean, modern, high-converting Indian e-commerce infographic poster (Flipkart / Amazon A+ catalog graphic) featuring this exact product prominently on the left/right side at a crisp studio angle.
- Set against a fresh, bright pastel-to-soft-gradient commercial studio backdrop (not plain white, not dark).
- Include 4 bold, high-contrast modern icon callout badges with clean, legible English text highlighting:
  1. "${callouts[0]}"
  2. "${callouts[1]}"
  3. "${callouts[2]}"
  4. "${callouts[3] || `Net Qty: ${packDesc}`}"
- Also display a crisp net quantity badge "${packDesc}".
- Balanced layout, sharp readable modern sans-serif typography, designed to maximize buyer clicks and conversion. Zero blurry gibberish text.${seedHint}`;
  }

  const scenes = [
    'a bright, sunlit modern Indian home vanity table with a soft linen cloth, ceramic tray, indoor plant leaf, and warm morning bokeh background',
    'being held naturally in a clean hand in warm golden daylight inside a contemporary bright Indian home interior with creamy softly blurred bokeh background',
    'a stylish minimalist wooden bedside/dressing table bathed in warm natural window light with subtle home decor softly blurred in the background',
  ];
  const pickedScene = scenes[(params.variationSeed || 0) % scenes.length];
  return `${identityLock}

TASK — IMAGE #4: REAL-LIFE LIFESTYLE ACTION SCENE.
Generate a bright, authentic, photorealistic lifestyle photograph showing this exact product in real everyday use on ${pickedScene}.
- Warm, inviting natural sunlight with realistic reflections and shallow depth-of-field (creamy bokeh background).
- Product remains the crisp, unmistakable hero in sharp focus with exact original packaging and label intact.
- Completely distinct warm real-life environment compared to studio/infographic shots. Zero text overlays, zero watermarks.${seedHint}`;
}

/**
 * Generates ONE genuinely distinct 1200x1200 commercial studio image:
 *  1. Cycles through ALL saved Gemini API keys AND active image-capable models on 429/503
 *  2. If all keys hit 429 rate-limits (or no key is saved), automatically runs the Offline 1200x1200 Multi-Style Studio Compositor
 *     so ZERO slots ever fail or stay blank!
 */
export async function generateGeminiStudioStyleImage(
  params: GenerateStudioImageParams
): Promise<GeneratedStudioImageResult> {
  const keys = (params.geminiKeysList || []).map((k) => k.trim()).filter(Boolean);
  if (keys.length === 0) {
    const offline = await composeOfflineStudioStyleImage(params, '1200px Offline Studio');
    return {
      ...offline,
      error: 'Using 1200×1200 Offline Studio Compositor (add a Google Gemini Key in Tab 2 for Gemini Vision AI rendering).',
    };
  }

  const refImg = await prepareReferenceImageForGemini(params.baseImageDataUrl);
  if (!refImg) {
    return composeOfflineStudioStyleImage(params, '1200px Offline Studio');
  }

  const prompt = buildFourStylePrompt(params);
  // Active image-capable Gemini models cycled cleanly on 429/404 (no deprecated legacy models)
  const modelChain = [
    'gemini-3.1-flash-lite-image',
    'gemini-2.5-flash-image',
    'gemini-3-pro-image',
    'gemini-nano-banana-3',
  ];
  const startOffset = params.keyStartOffset ?? params.styleIndex;
  let lastError = 'Gemini image generation unavailable';
  let hit429 = false;

  for (let mIdx = 0; mIdx < modelChain.length; mIdx++) {
    const model = modelChain[mIdx];
    for (let kAttempt = 0; kAttempt < keys.length; kAttempt++) {
      const keyIdx = (startOffset + kAttempt) % keys.length;
      const apiKey = keys[keyIdx];
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    {
                      inlineData: {
                        mimeType: refImg.mimeType,
                        data: refImg.base64,
                      },
                    },
                    { text: prompt },
                  ],
                },
              ],
              generationConfig: {
                responseModalities: ['TEXT', 'IMAGE'],
                imageConfig: {
                  aspectRatio: params.aspectRatio === '3:4' ? '3:4' : '1:1',
                },
              },
            }),
          }
        );

        if (res.status === 429 || res.status === 503) {
          hit429 = true;
          lastError = `${model} Key #${keyIdx + 1} rate-limited (${res.status})`;
          continue;
        }
        if (res.status === 404) {
          lastError = `${model} unavailable (404)`;
          break; // Move to next model in modelChain
        }
        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          lastError = errJson?.error?.message || `HTTP ${res.status}`;
          if (res.status === 400 || res.status === 403) {
            continue; // Try next user key
          }
          break;
        }

        const data = await res.json();
        const parts: Array<{
          thought?: boolean;
          inlineData?: { data?: string; mimeType?: string };
          inline_data?: { data?: string; mime_type?: string };
        }> = data?.candidates?.[0]?.content?.parts || [];

        for (const part of parts) {
          if (part.thought) continue;
          const b64 = part.inlineData?.data || part.inline_data?.data;
          const mime = part.inlineData?.mimeType || part.inline_data?.mime_type || 'image/png';
          if (b64) {
            const rawUrl = `data:${mime};base64,${b64}`;
            const normalized = await normalizeToMarketplaceResolution(
              rawUrl,
              params.aspectRatio,
              params.styleIndex === 0
            );
            return {
              dataUrl: normalized,
              engine: `Gemini Vision (${model} · Key #${keyIdx + 1})`,
              styleIndex: params.styleIndex,
              isRealAi: true,
              isOfflineCompositor: false,
            };
          }
        }
        lastError = `${model} returned no image part`;
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'Network error';
      }
    }
  }

  // Automatic 429 / Quota Fallback: run Offline High-Res (1200x1200) Multi-Style Studio Compositor so ZERO slots stay blank!
  const offlineFallback = await composeOfflineStudioStyleImage(
    params,
    hit429 ? '1200px Studio Compositor (429 Fallback)' : '1200px Studio Compositor'
  );
  return {
    ...offlineFallback,
    rateLimited: hit429,
    error: lastError,
  };
}

/**
 * Generates all 4 genuinely distinct 1200x1200 commercial studio images (Hero, 45° Editorial, Benefits Infographic, Lifestyle)
 * with live progress callbacks and zero blank slots even under 429 rate-limits.
 */
export async function generateAllFourAiStudioImages(
  baseParams: Omit<GenerateStudioImageParams, 'styleIndex' | 'keyStartOffset'>,
  onStyleReady?: (styleIndex: number, result: GeneratedStudioImageResult) => void
): Promise<GeneratedStudioImageResult[]> {
  const results: GeneratedStudioImageResult[] = new Array(4);
  const keys = (baseParams.geminiKeysList || []).map((k) => k.trim()).filter(Boolean);
  // Stagger requests cleanly (concurrency 2 when >=2 keys, 1 when single key so we minimize 429 bursts)
  const concurrency = keys.length >= 2 ? 2 : 1;

  let cursor = 0;
  const worker = async () => {
    while (cursor < 4) {
      const idx = cursor++;
      const res = await generateGeminiStudioStyleImage({
        ...baseParams,
        styleIndex: idx,
        keyStartOffset: idx,
      });
      results[idx] = res;
      onStyleReady?.(idx, res);
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return results;
}
