// Real 4-Style Commercial AI Product Photography Engine powered by User's Google Gemini API Keys
// Uses official Gemini image editing/generation models (gemini-3.1-flash-lite-image / gemini-nano-banana-3)
// with automatic multi-key 429 rotation — generates 4 genuinely distinct, high-converting 1000x1000 studio photos!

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
    subtitle: 'Luxury Stone & Props',
    badge: '45° Luxury',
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
    subtitle: 'Real-Life Home Action',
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

/**
 * Downscales large uploaded reference photos cleanly to max 1024px JPEG before sending to Gemini
 * so uploads stay fast on mobile 4G/5G while preserving crisp bottle/label typography.
 */
async function prepareReferenceImageForGemini(dataUrl: string): Promise<{ mimeType: string; base64: string } | null> {
  if (typeof window === 'undefined') return parseDataUrlParts(dataUrl);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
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
        if (!ctx) {
          resolve(parseDataUrlParts(dataUrl));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, outW, outH);
        ctx.drawImage(img, 0, 0, outW, outH);
        const compressed = canvas.toDataURL('image/jpeg', 0.9);
        resolve(parseDataUrlParts(compressed));
      } catch {
        resolve(parseDataUrlParts(dataUrl));
      }
    };
    img.onerror = () => resolve(parseDataUrlParts(dataUrl));
    img.src = dataUrl;
  });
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

  // Step 1: If upscaling significantly (< 75% of target), do an intermediate pass first for cleaner edges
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

  // Contain-fill for #1 pure white hero (preserves exact margin), cover-fill for editorial/infographic/lifestyle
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
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const targetW = 1200;
        const targetH = aspectRatio === '3:4' ? 1600 : 1200;
        const out = drawProgressiveHighQuality(img, targetW, targetH, pureWhiteBg);
        resolve(out || rawDataUrl);
      } catch {
        resolve(rawDataUrl);
      }
    };
    img.onerror = () => resolve(rawDataUrl);
    img.src = rawDataUrl;
  });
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
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const iw = img.naturalWidth || img.width || 0;
      const ih = img.naturalHeight || img.height || 0;
      const minRequired = 1100;
      if (iw >= minRequired && ih >= minRequired) {
        resolve({ dataUrl, width: iw, height: ih, upscaled: false });
        return;
      }
      try {
        const targetW = 1200;
        const targetH = aspectRatio === '3:4' ? 1600 : 1200;
        const upscaledUrl = drawProgressiveHighQuality(img, targetW, targetH, pureWhiteBg);
        resolve({
          dataUrl: upscaledUrl || dataUrl,
          width: targetW,
          height: targetH,
          upscaled: Boolean(upscaledUrl),
        });
      } catch {
        resolve({ dataUrl, width: iw, height: ih, upscaled: false });
      }
    };
    img.onerror = () =>
      resolve({ dataUrl, width: 1200, height: aspectRatio === '3:4' ? 1600 : 1200, upscaled: false });
    img.src = dataUrl;
  });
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
      : ['100% Authentic Formula', 'Fast Visible Results', 'Safe & Quality Tested', `Value ${packDesc}`];

  const seedHint = params.variationSeed ? ` Creative variation seed #${params.variationSeed}: refresh lighting angle, prop placement, and composition subtly.` : '';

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
 * Generates ONE genuinely distinct 1000x1000 AI commercial image via the user's Google Gemini API keys
 * with automatic multi-key 429 rotation.
 */
export async function generateGeminiStudioStyleImage(
  params: GenerateStudioImageParams
): Promise<GeneratedStudioImageResult> {
  const keys = (params.geminiKeysList || []).map((k) => k.trim()).filter(Boolean);
  if (keys.length === 0) {
    return {
      dataUrl: '',
      engine: 'No Gemini Key',
      styleIndex: params.styleIndex,
      isRealAi: false,
      error: 'Add at least 1 Google Gemini API Key in Tab 2 (Multi-AI Keys) to generate 4 real AI photos.',
    };
  }

  const refImg = await prepareReferenceImageForGemini(params.baseImageDataUrl);
  if (!refImg) {
    return {
      dataUrl: '',
      engine: 'Invalid Photo',
      styleIndex: params.styleIndex,
      isRealAi: false,
      error: 'Reference product image could not be decoded.',
    };
  }

  const prompt = buildFourStylePrompt(params);
  // Official active Gemini image generation & editing models (per gemini-api skill — zero deprecated models!)
  const modelChain = ['gemini-3.1-flash-lite-image', 'gemini-nano-banana-3'];
  const startOffset = params.keyStartOffset ?? params.styleIndex;
  let lastError = 'Gemini image generation unavailable';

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
          lastError = `${model} Key #${keyIdx + 1} rate-limited (${res.status}) — rotating key`;
          continue;
        }
        if (res.status === 404) {
          lastError = `${model} not available on this key (404)`;
          break; // Try next model in modelChain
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
            };
          }
        }
        lastError = `${model} returned no image part`;
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'Network error';
      }
    }
  }

  return {
    dataUrl: '',
    engine: 'Gemini Image Error',
    styleIndex: params.styleIndex,
    isRealAi: false,
    error: lastError,
  };
}

/**
 * Generates all 4 genuinely distinct commercial AI studio images (Hero, 45° Editorial, Benefits Infographic, Lifestyle)
 * with parallel staggered execution and live progress callbacks.
 */
export async function generateAllFourAiStudioImages(
  baseParams: Omit<GenerateStudioImageParams, 'styleIndex' | 'keyStartOffset'>,
  onStyleReady?: (styleIndex: number, result: GeneratedStudioImageResult) => void
): Promise<GeneratedStudioImageResult[]> {
  const results: GeneratedStudioImageResult[] = new Array(4);
  const keys = (baseParams.geminiKeysList || []).map((k) => k.trim()).filter(Boolean);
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
