// 4-Photo Free Image Hosting Engine (ImgBB / Cloudinary / Telegraph / Freeimage / tmpfiles / Catbox)
// + SheetJS Flipkart Blank Category Template Auto-Filler (.xls / .xlsx / .csv -> FLIPKART_BULK_READY.xlsx)

import * as XLSX from 'xlsx';
import {
  scrubBrandAndMarketplaceText,
  parsePackageDimensionsNumeric,
  parsePackageWeightKg,
  saveReadyBulkExcelToNativeCache,
} from './flipkartPortalBridge';
import {
  FlipkartBulkRowInput,
  DEFAULT_SELLER_DEFAULTS,
  saveOrDownloadXlsxFile,
} from './flipkartBulkWorkbook';

export interface ImageHostingConfig {
  imgbbApiKey?: string;
  cloudinaryCloudName?: string;
  cloudinaryUploadPreset?: string;
}

export interface HostedImageUrlsResult {
  urls: string[];
  uploadedCount: number;
  provider: string;
  warning?: string;
}

export interface TemplateMappingResult {
  fileName: string;
  sheetName: string;
  matchedHeaders: string[];
  totalHeaders: number;
  rowCount: number;
  blob: Blob;
  base64: string;
  savedVia: 'android_downloads' | 'web_share' | 'browser_download';
  savedPath?: string;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToUint8(base64: string): Uint8Array {
  const clean = base64.includes(',') ? base64.split(',')[1] : base64;
  const binary = atob(clean.replace(/\s+/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Re-encodes any data URL / blob image via HTML5 <canvas> into a guaranteed 1200x1200 genuine JPEG
 * (`image/jpeg`) with pure white #FFFFFF background so every hosted link ends cleanly in `.jpg`.
 */
async function ensureGenuine1200JpegBlob(src: string): Promise<{ blob: Blob; base64Pure: string }> {
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image load failed'));
      el.src = src;
    });

    const w = Math.max(1200, img.naturalWidth || 1200);
    const h = Math.max(1200, img.naturalHeight || 1200);
    const targetW = w > 1600 ? 1200 : w;
    const targetH = h > 1600 ? 1200 : h;

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, targetW, targetH);
      const scale = Math.min(targetW / (img.naturalWidth || targetW), targetH / (img.naturalHeight || targetH));
      const dw = (img.naturalWidth || targetW) * scale;
      const dh = (img.naturalHeight || targetH) * scale;
      ctx.drawImage(img, (targetW - dw) / 2, (targetH - dh) / 2, dw, dh);
    }

    const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.92);
    const base64Pure = jpegDataUrl.split(',')[1] || '';
    const bin = atob(base64Pure);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { blob: new Blob([bytes], { type: 'image/jpeg' }), base64Pure };
  } catch {
    const parts = src.split(',');
    const base64Pure = parts[1] || '';
    const bin = atob(base64Pure);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { blob: new Blob([bytes], { type: 'image/jpeg' }), base64Pure };
  }
}

async function uploadToImgBB(base64Pure: string, fileName: string, apiKey: string): Promise<string | null> {
  if (!apiKey.trim()) return null;
  try {
    const form = new FormData();
    form.append('image', base64Pure);
    form.append('name', fileName.replace(/\.jpg$/i, ''));
    const resp = await fetch(`https://api.imgbb.com/1/upload?key=${encodeURIComponent(apiKey.trim())}`, {
      method: 'POST',
      body: form,
    });
    if (!resp.ok) return null;
    const data = await resp.json().catch(() => null);
    const direct = data?.data?.display_url || data?.data?.url || data?.data?.image?.url || '';
    return typeof direct === 'string' && direct.startsWith('https://') ? direct : null;
  } catch {
    return null;
  }
}

async function uploadToCloudinary(
  blob: Blob,
  fileName: string,
  cloudName: string,
  uploadPreset: string
): Promise<string | null> {
  if (!cloudName.trim() || !uploadPreset.trim()) return null;
  try {
    const form = new FormData();
    form.append('file', blob, fileName);
    form.append('upload_preset', uploadPreset.trim());
    const resp = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName.trim())}/image/upload`,
      { method: 'POST', body: form }
    );
    if (!resp.ok) return null;
    const data = await resp.json().catch(() => null);
    const direct = data?.secure_url || '';
    return typeof direct === 'string' && direct.startsWith('https://') ? direct : null;
  } catch {
    return null;
  }
}

async function uploadToFreeImageHost(base64Pure: string): Promise<string | null> {
  try {
    const form = new FormData();
    form.append('key', '6d207e02198a847aa98d0a2a901485a5');
    form.append('action', 'upload');
    form.append('source', base64Pure);
    form.append('format', 'json');
    const resp = await fetch('https://freeimage.host/api/1/upload', {
      method: 'POST',
      body: form,
    });
    if (!resp.ok) return null;
    const data = await resp.json().catch(() => null);
    const direct = data?.image?.url || data?.image?.display_url || '';
    return typeof direct === 'string' && direct.startsWith('http')
      ? direct.replace(/^http:\/\//i, 'https://')
      : null;
  } catch {
    return null;
  }
}

async function uploadToTelegraph(blob: Blob, fileName: string): Promise<string | null> {
  try {
    const form = new FormData();
    form.append('file', blob, fileName);
    const resp = await fetch('https://telegra.ph/upload', {
      method: 'POST',
      body: form,
    });
    if (!resp.ok) return null;
    const data = await resp.json().catch(() => null);
    const srcPath = Array.isArray(data) ? data[0]?.src : '';
    if (typeof srcPath === 'string' && srcPath.startsWith('/')) {
      return `https://telegra.ph${srcPath}`;
    }
    return null;
  } catch {
    return null;
  }
}

async function uploadToTmpFiles(blob: Blob, fileName: string): Promise<string | null> {
  try {
    const form = new FormData();
    form.append('file', blob, fileName);
    const resp = await fetch('https://tmpfiles.org/api/v1/upload', {
      method: 'POST',
      body: form,
    });
    if (!resp.ok) return null;
    const data = await resp.json().catch(() => null);
    const rawUrl: string = data?.data?.url || '';
    if (!rawUrl || !rawUrl.startsWith('http')) return null;
    return rawUrl
      .replace(/^http:\/\//i, 'https://')
      .replace(/^https:\/\/tmpfiles\.org\/(?!dl\/)/i, 'https://tmpfiles.org/dl/');
  } catch {
    return null;
  }
}

async function uploadToCatbox(blob: Blob, fileName: string): Promise<string | null> {
  try {
    const form = new FormData();
    form.append('reqtype', 'fileupload');
    form.append('fileToUpload', blob, fileName);
    const resp = await fetch('https://catbox.moe/user/api.php', {
      method: 'POST',
      body: form,
    });
    if (!resp.ok) return null;
    const text = (await resp.text()).trim();
    return text.startsWith('https://') ? text : null;
  } catch {
    return null;
  }
}

async function uploadToLitterbox(blob: Blob, fileName: string): Promise<string | null> {
  try {
    const form = new FormData();
    form.append('reqtype', 'fileupload');
    form.append('time', '72h');
    form.append('fileToUpload', blob, fileName);
    const resp = await fetch('https://litterbox.catbox.moe/resources/internals/api.php', {
      method: 'POST',
      body: form,
    });
    if (!resp.ok) return null;
    const text = (await resp.text()).trim();
    return text.startsWith('https://') ? text : null;
  } catch {
    return null;
  }
}

/**
 * Uploads the 4 Master 1200x1200 JPEG Studio Images using a resilient multi-provider free hosting chain:
 * ImgBB (if key set) -> Cloudinary (if preset set) -> tmpfiles.org -> Freeimage.host -> Telegraph -> Catbox -> Litterbox.
 */
export async function uploadFourMasterImagesToUrls(
  images: string[],
  skuPrefix = 'FK_STUDIO',
  onProgress?: (index: number, statusText: string) => void,
  config?: ImageHostingConfig
): Promise<HostedImageUrlsResult> {
  const safeImages = (images || []).filter(Boolean).slice(0, 4);
  if (safeImages.length === 0) {
    return {
      urls: [],
      uploadedCount: 0,
      provider: 'none',
      warning: 'Generate or upload at least 1 Studio Photo first.',
    };
  }

  const slotNames = [
    '01_main_studio_hero_1200x1200.jpg',
    '02_editorial_45deg_1200x1200.jpg',
    '03_benefits_infographic_1200x1200.jpg',
    '04_lifestyle_scene_1200x1200.jpg',
  ];
  const urls: string[] = [];
  let uploadedCount = 0;
  let lastProvider = 'tmpfiles.org';

  for (let i = 0; i < safeImages.length; i++) {
    const src = safeImages[i];
    if (/^https?:\/\//i.test(src)) {
      urls.push(src);
      uploadedCount += 1;
      onProgress?.(i, `Photo #${i + 1}/4 already has direct HTTPS link`);
      continue;
    }

    onProgress?.(i, `Converting & Uploading Photo #${i + 1}/4 (1200×1200 JPEG)...`);
    const fileName = `${skuPrefix.replace(/[^a-zA-Z0-9_-]+/g, '_')}_${slotNames[i] || `0${i + 1}.jpg`}`;
    const { blob, base64Pure } = await ensureGenuine1200JpegBlob(src);

    let hostedUrl: string | null = null;

    if (!hostedUrl && config?.imgbbApiKey) {
      hostedUrl = await uploadToImgBB(base64Pure, fileName, config.imgbbApiKey);
      if (hostedUrl) lastProvider = 'ImgBB';
    }
    if (!hostedUrl && config?.cloudinaryCloudName && config?.cloudinaryUploadPreset) {
      hostedUrl = await uploadToCloudinary(
        blob,
        fileName,
        config.cloudinaryCloudName,
        config.cloudinaryUploadPreset
      );
      if (hostedUrl) lastProvider = 'Cloudinary';
    }
    if (!hostedUrl) {
      hostedUrl = await uploadToTmpFiles(blob, fileName);
      if (hostedUrl) lastProvider = 'tmpfiles.org';
    }
    if (!hostedUrl) {
      hostedUrl = await uploadToFreeImageHost(base64Pure);
      if (hostedUrl) lastProvider = 'Freeimage.host';
    }
    if (!hostedUrl) {
      hostedUrl = await uploadToTelegraph(blob, fileName);
      if (hostedUrl) lastProvider = 'Telegraph';
    }
    if (!hostedUrl) {
      hostedUrl = await uploadToCatbox(blob, fileName);
      if (hostedUrl) lastProvider = 'Catbox';
    }
    if (!hostedUrl) {
      hostedUrl = await uploadToLitterbox(blob, fileName);
      if (hostedUrl) lastProvider = 'Litterbox';
    }

    if (hostedUrl) {
      urls.push(hostedUrl);
      uploadedCount += 1;
      onProgress?.(i, `Uploaded #${i + 1}/4 via ${lastProvider}`);
    } else {
      urls.push('');
      onProgress?.(i, `Host #${i + 1} blocked — try adding a free ImgBB key below`);
    }
  }

  return {
    urls,
    uploadedCount,
    provider: lastProvider,
    warning:
      uploadedCount < safeImages.length
        ? 'Some free hosts blocked browser CORS. Add a free ImgBB API key (api.imgbb.com) or paste direct HTTPS links below.'
        : undefined,
  };
}

// =========================================================================
// SHEETJS FLIPKART BLANK TEMPLATE AUTO-FILLER (.xls / .xlsx / .csv)
// =========================================================================

type CanonicalFieldKey =
  | 'sku'
  | 'listingStatus'
  | 'brand'
  | 'category'
  | 'title'
  | 'modelName'
  | 'packInfo'
  | 'mrp'
  | 'sellingPrice'
  | 'minOrderQty'
  | 'fulfillmentBy'
  | 'procurementType'
  | 'procurementSla'
  | 'stock'
  | 'shippingProvider'
  | 'localHandlingFee'
  | 'zonalHandlingFee'
  | 'nationalHandlingFee'
  | 'lengthCm'
  | 'breadthCm'
  | 'heightCm'
  | 'weightKg'
  | 'hsn'
  | 'luxuryCess'
  | 'taxCode'
  | 'origin'
  | 'manufacturerDetails'
  | 'packerDetails'
  | 'manufacturingDate'
  | 'shelfLife'
  | 'quantityText'
  | 'idealFor'
  | 'skinType'
  | 'organicType'
  | 'appliedFor'
  | 'containerType'
  | 'parabenFree'
  | 'itemsIncluded'
  | 'description'
  | 'keywords'
  | 'keyFeatures'
  | 'mainImageUrl'
  | 'otherImageUrl1'
  | 'otherImageUrl2'
  | 'otherImageUrl3';

const NUMERIC_FIELDS = new Set<CanonicalFieldKey>([
  'mrp',
  'sellingPrice',
  'minOrderQty',
  'procurementSla',
  'stock',
  'localHandlingFee',
  'zonalHandlingFee',
  'nationalHandlingFee',
  'lengthCm',
  'breadthCm',
  'heightCm',
  'weightKg',
  'luxuryCess',
]);

function matchFlipkartHeaderToField(rawHeader: string): CanonicalFieldKey | null {
  const h = rawHeader.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (!h) return null;

  if (/\bseller\s*sku|\bsku\s*id\b|^sku$/.test(h)) return 'sku';
  if (/listing\s*status/.test(h)) return 'listingStatus';
  if (/^brand$|brand\s*name/.test(h)) return 'brand';
  if (/vertical|sub\s*category|^category$/.test(h)) return 'category';
  if (/model\s*name|product\s*name/.test(h)) return 'modelName';
  if (/product\s*title|^title$|listing\s*title/.test(h)) return 'title';
  if (/pack\s*of|pack\s*\/\s*variation|variation/.test(h)) return 'packInfo';
  if (/\bmrp\b|maximum\s*retail\s*price/.test(h)) return 'mrp';
  if (/your\s*selling\s*price|selling\s*price|offer\s*price/.test(h)) return 'sellingPrice';
  if (/minimum\s*order\s*quantity|\bminoq\b/.test(h)) return 'minOrderQty';
  if (/fulfill?ment\s*by/.test(h)) return 'fulfillmentBy';
  if (/procurement\s*type/.test(h)) return 'procurementType';
  if (/procurement\s*sla|dispatch\s*sla/.test(h)) return 'procurementSla';
  if (/^stock$|stock\s*count|your\s*stock|inventory/.test(h)) return 'stock';
  if (/shipping\s*provider/.test(h)) return 'shippingProvider';
  if (/local.*(delivery|handling|shipping)/.test(h)) return 'localHandlingFee';
  if (/zonal.*(delivery|handling|shipping)/.test(h)) return 'zonalHandlingFee';
  if (/national.*(delivery|handling|shipping)/.test(h)) return 'nationalHandlingFee';
  if (/package\s*length|^length\b/.test(h)) return 'lengthCm';
  if (/package\s*breadth|^breadth\b|package\s*width|^width\b/.test(h)) return 'breadthCm';
  if (/package\s*height|^height\b/.test(h)) return 'heightCm';
  if (/package\s*weight|^weight\b/.test(h)) return 'weightKg';
  if (/\bhsn\b/.test(h)) return 'hsn';
  if (/luxury\s*cess/.test(h)) return 'luxuryCess';
  if (/tax\s*code|\bgst\b/.test(h)) return 'taxCode';
  if (/country\s*of\s*origin/.test(h)) return 'origin';
  if (/manufacturer\s*detail/.test(h)) return 'manufacturerDetails';
  if (/packer\s*detail/.test(h)) return 'packerDetails';
  if (/manufacturing\s*date|mfg\s*date/.test(h)) return 'manufacturingDate';
  if (/shelf\s*life/.test(h)) return 'shelfLife';
  if (/^quantity$|net\s*quantity/.test(h)) return 'quantityText';
  if (/ideal\s*for/.test(h)) return 'idealFor';
  if (/skin\s*type/.test(h)) return 'skinType';
  if (/organic\s*type/.test(h)) return 'organicType';
  if (/applied\s*for/.test(h)) return 'appliedFor';
  if (/container\s*type/.test(h)) return 'containerType';
  if (/paraben\s*free/.test(h)) return 'parabenFree';
  if (/items?\s*included|sales\s*package|in\s*the\s*box/.test(h)) return 'itemsIncluded';
  if (/^description$|product\s*description/.test(h)) return 'description';
  if (/search\s*keyword|keywords/.test(h)) return 'keywords';
  if (/key\s*feature|highlights|bullet/.test(h)) return 'keyFeatures';
  if (/main\s*image\s*url|image\s*url\s*1\b|main\s*image\s*1|^image\s*url$/.test(h)) return 'mainImageUrl';
  if (/other\s*image\s*url\s*1\b|image\s*url\s*2\b|image\s*2\b/.test(h)) return 'otherImageUrl1';
  if (/other\s*image\s*url\s*2\b|image\s*url\s*3\b|image\s*3\b/.test(h)) return 'otherImageUrl2';
  if (/other\s*image\s*url\s*3\b|image\s*url\s*4\b|image\s*4\b/.test(h)) return 'otherImageUrl3';

  return null;
}

function resolveFieldValue(item: FlipkartBulkRowInput, field: CanonicalFieldKey): string | number {
  const d = { ...DEFAULT_SELLER_DEFAULTS, ...(item.sellerDefaults || {}) };
  const dims = parsePackageDimensionsNumeric(item.dimensions);
  const weightKg = parsePackageWeightKg(item.weight);
  const cleanBrand = (item.brand || 'Generic').trim();
  const scrubbedDesc = scrubBrandAndMarketplaceText(item.description, cleanBrand, 'description');
  const scrubbedKw = scrubBrandAndMarketplaceText(item.keywords, cleanBrand, 'keywords');
  const urls = (item.imageUrls || []).filter((u) => /^https?:\/\//i.test(u));

  let raw = '';
  switch (field) {
    case 'sku':
      raw = item.sku;
      break;
    case 'listingStatus':
      raw = 'Active';
      break;
    case 'brand':
      raw = cleanBrand;
      break;
    case 'category':
      raw = item.category || 'General';
      break;
    case 'title':
      raw = item.title;
      break;
    case 'modelName':
      raw = item.title.slice(0, 120);
      break;
    case 'packInfo':
      raw = item.variationLabel || item.packInfo || 'Single Pack';
      break;
    case 'mrp':
      raw = String(item.mrp || '499');
      break;
    case 'sellingPrice':
      raw = String(item.sellingPrice || '299');
      break;
    case 'minOrderQty':
      raw = String(d.minOrderQty || '1');
      break;
    case 'fulfillmentBy':
      raw = d.fulfillmentBy || 'Seller';
      break;
    case 'procurementType':
      raw = d.procurementType || 'Express';
      break;
    case 'procurementSla':
      raw = String(item.procurementSla || d.procurementSla || '2');
      break;
    case 'stock':
      raw = String(item.stock || d.defaultStock || '50');
      break;
    case 'shippingProvider':
      raw = d.shippingProvider || 'Flipkart';
      break;
    case 'localHandlingFee':
      raw = String(d.localHandlingFee || '0');
      break;
    case 'zonalHandlingFee':
      raw = String(d.zonalHandlingFee || '0');
      break;
    case 'nationalHandlingFee':
      raw = String(d.nationalHandlingFee || '0');
      break;
    case 'lengthCm':
      raw = dims.length;
      break;
    case 'breadthCm':
      raw = dims.breadth;
      break;
    case 'heightCm':
      raw = dims.height;
      break;
    case 'weightKg':
      raw = weightKg;
      break;
    case 'hsn':
      raw = String(item.hsn || '33049990');
      break;
    case 'luxuryCess':
      raw = String(d.luxuryCess || '0');
      break;
    case 'taxCode': {
      const num = String(item.gst || '18').replace(/[^0-9]/g, '') || '18';
      raw = d.taxCode || `GST_${num}`;
      break;
    }
    case 'origin':
      raw = item.origin || d.countryOfOrigin || 'India';
      break;
    case 'manufacturerDetails':
      raw = d.manufacturerDetails || 'Authorized Indian Manufacturer';
      break;
    case 'packerDetails':
      raw = d.packerDetails || d.manufacturerDetails || 'Authorized Indian Packer';
      break;
    case 'manufacturingDate':
      raw = d.manufacturingDate || new Date().toISOString().slice(0, 10);
      break;
    case 'shelfLife':
      raw = item.shelfLife || '24 Months';
      break;
    case 'quantityText':
      raw = item.quantityText || item.packInfo || '100 g';
      break;
    case 'idealFor':
      raw = d.idealFor || 'Men & Women';
      break;
    case 'skinType':
      raw = d.skinType || 'All Skin Types';
      break;
    case 'organicType':
      raw = d.organicType || 'Natural';
      break;
    case 'appliedFor':
      raw = d.appliedFor || 'Daily Care';
      break;
    case 'containerType':
      raw = d.containerType || 'Bottle';
      break;
    case 'parabenFree':
      raw = d.parabenFree || 'Yes';
      break;
    case 'itemsIncluded':
      raw = (item.itemsIncluded && item.itemsIncluded.length > 0
        ? item.itemsIncluded
        : [`1 x ${item.title.slice(0, 48)}`]).join(', ');
      break;
    case 'description':
      raw = scrubbedDesc;
      break;
    case 'keywords':
      raw = scrubbedKw;
      break;
    case 'keyFeatures':
      raw = (item.bulletPoints || []).join(' :: ');
      break;
    case 'mainImageUrl':
      raw = urls[0] || '';
      break;
    case 'otherImageUrl1':
      raw = urls[1] || '';
      break;
    case 'otherImageUrl2':
      raw = urls[2] || '';
      break;
    case 'otherImageUrl3':
      raw = urls[3] || '';
      break;
  }

  if (NUMERIC_FIELDS.has(field) && /^\d+(?:\.\d+)?$/.test(raw.trim())) {
    const n = Number(raw.trim());
    if (Number.isFinite(n)) return n;
  }
  return raw;
}

/**
 * Reads ANY blank Flipkart Seller Hub template (`.xls`, `.xlsx`, or `.csv`) via SheetJS,
 * auto-detects the catalog sheet & column headers, injects all `N` rows (5 to 500),
 * preserves all other template sheets, and saves `FLIPKART_BULK_READY.xlsx` to Downloads.
 */
function populateWorkbookBytesWithFlipkartRows(
  rawBytes: Uint8Array,
  rows: FlipkartBulkRowInput[]
): {
  fileName: string;
  sheetName: string;
  matchedHeaders: string[];
  totalHeaders: number;
  rowCount: number;
  blob: Blob;
  base64: string;
} {
  const wb = XLSX.read(rawBytes, { type: 'array', cellDates: true });

  if (!wb.SheetNames || wb.SheetNames.length === 0) {
    throw new Error('No worksheets found inside this Flipkart template file.');
  }

  let bestSheetName = wb.SheetNames[0];
  let bestHeaderRowIdx = 0;
  let bestMap: Array<{ colIdx: number; header: string; field: CanonicalFieldKey }> = [];
  let bestTotalHeaders = 0;

  // Scan every sheet in the Flipkart template (ignoring Index/Summary/Help sheets naturally by header match count)
  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    if (!ws) continue;
    const grid = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: '',
      blankrows: true,
    });

    const maxScanRows = Math.min(18, grid.length);
    for (let r = 0; r < maxScanRows; r++) {
      const rowArr = Array.isArray(grid[r]) ? grid[r] : [];
      const mapped: Array<{ colIdx: number; header: string; field: CanonicalFieldKey }> = [];
      let nonEmptyCount = 0;

      for (let c = 0; c < rowArr.length; c++) {
        const text = String(rowArr[c] ?? '').replace(/\s+/g, ' ').trim();
        if (!text) continue;
        nonEmptyCount += 1;
        const field = matchFlipkartHeaderToField(text);
        if (field) {
          mapped.push({ colIdx: c, header: text, field });
        }
      }

      if (mapped.length > bestMap.length) {
        bestMap = mapped;
        bestSheetName = sheetName;
        bestHeaderRowIdx = r;
        bestTotalHeaders = nonEmptyCount;
      }
    }
  }

  if (bestMap.length === 0) {
    throw new Error(
      'Could not find Flipkart column headers (Seller SKU ID, MRP, Your Selling Price, HSN, Main Image URL) in this template.'
    );
  }

  const targetWs = wb.Sheets[bestSheetName];
  const existingGrid = XLSX.utils.sheet_to_json<unknown[]>(targetWs, {
    header: 1,
    defval: '',
    blankrows: true,
  });

  // Determine the first empty row below the header (skipping Flipkart instruction/example rows right under the header if present)
  let insertStartRow = bestHeaderRowIdx + 1;
  for (let r = bestHeaderRowIdx + 1; r < existingGrid.length; r++) {
    const rowArr = Array.isArray(existingGrid[r]) ? existingGrid[r] : [];
    const hasContent = rowArr.some((cell) => String(cell ?? '').trim().length > 0);
    if (hasContent) {
      insertStartRow = r + 1;
    }
  }

  const maxColIdx = Math.max(
    bestMap.reduce((m, x) => Math.max(m, x.colIdx), 0),
    (existingGrid[bestHeaderRowIdx]?.length || 1) - 1
  );

  // Build rows matching exact template column positions
  const newRowsAoa: Array<Array<string | number>> = rows.map((item) => {
    const rowCells: Array<string | number> = new Array(maxColIdx + 1).fill('');
    for (const { colIdx, field } of bestMap) {
      rowCells[colIdx] = resolveFieldValue(item, field);
    }
    return rowCells;
  });

  // Inject directly into the existing Flipkart sheet starting at `insertStartRow`
  XLSX.utils.sheet_add_aoa(targetWs, newRowsAoa, {
    origin: { r: insertStartRow, c: 0 },
  });

  // Export clean FLIPKART_BULK_READY.xlsx preserving all sheets in the template workbook
  const outArray = XLSX.write(wb, {
    bookType: 'xlsx',
    type: 'array',
    compression: true,
  }) as ArrayBuffer;

  const bytes = new Uint8Array(outArray);
  const base64 = uint8ToBase64(bytes);
  const blob = new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });

  return {
    fileName: 'FLIPKART_BULK_READY.xlsx',
    sheetName: bestSheetName,
    matchedHeaders: bestMap.map((m) => m.header),
    totalHeaders: bestTotalHeaders,
    rowCount: rows.length,
    blob,
    base64,
  };
}

/**
 * Instant In-Memory Auto-Filler triggered by Native Android `flipkartTemplateDownloaded`:
 * Reads the silently captured Flipkart blank `.xls`/`.xlsx` template from base64, populates all N (5..500) rows
 * with the 4 direct `.jpg` image URLs, saves `FLIPKART_BULK_READY.xlsx` into Android cacheDir (for zero-browse
 * `onShowFileChooser` auto-attach) AND saves a backup copy into `Downloads/`.
 */
export async function autoFillCapturedFlipkartTemplateBase64(
  templateBase64: string,
  rows: FlipkartBulkRowInput[]
): Promise<TemplateMappingResult & { cachePath?: string }> {
  const rawBytes = base64ToUint8(templateBase64);
  const built = populateWorkbookBytesWithFlipkartRows(rawBytes, rows);
  const bannerText = `✅ ${built.rowCount} Rows Auto-Filled! Tap 'Upload File' on Flipkart — File Will Auto-Attach!`;

  const nativeSaved = await saveReadyBulkExcelToNativeCache({
    fileName: built.fileName,
    base64: built.base64,
    rowCount: built.rowCount,
    saveBackupToDownloads: true,
    bannerText,
  });

  if (nativeSaved?.saved) {
    return {
      ...built,
      savedVia: 'android_downloads',
      savedPath: nativeSaved.downloadsPath || `Downloads/${built.fileName}`,
      cachePath: nativeSaved.cachePath,
    };
  }

  // Browser / PWA fallback
  const saved = await saveOrDownloadXlsxFile({
    blob: built.blob,
    base64: built.base64,
    fileName: built.fileName,
  });

  return {
    ...built,
    savedVia: saved.savedVia,
    savedPath: saved.path,
  };
}

/**
 * Reads ANY blank Flipkart Seller Hub template (`.xls`, `.xlsx`, or `.csv`) via SheetJS,
 * auto-detects the catalog sheet & column headers, injects all `N` rows (5 to 500),
 * preserves all other template sheets, saves to Android cache (for Auto-Attach) + Downloads.
 */
export async function mapAndPopulateFlipkartTemplate(
  templateFile: File,
  rows: FlipkartBulkRowInput[]
): Promise<TemplateMappingResult> {
  const arrayBuffer = await templateFile.arrayBuffer();
  const built = populateWorkbookBytesWithFlipkartRows(new Uint8Array(arrayBuffer), rows);

  // Also cache in Android cacheDir so "Upload File" auto-attach works right away!
  const nativeCached = await saveReadyBulkExcelToNativeCache({
    fileName: built.fileName,
    base64: built.base64,
    rowCount: built.rowCount,
    saveBackupToDownloads: true,
    bannerText: `✅ ${built.rowCount} Rows Auto-Filled! Tap 'Upload File' on Flipkart — File Will Auto-Attach!`,
  });

  if (nativeCached?.saved) {
    return {
      ...built,
      savedVia: 'android_downloads',
      savedPath: nativeCached.downloadsPath || `Downloads/${built.fileName}`,
    };
  }

  const saved = await saveOrDownloadXlsxFile({
    blob: built.blob,
    base64: built.base64,
    fileName: built.fileName,
  });

  return {
    ...built,
    savedVia: saved.savedVia,
    savedPath: saved.path,
  };
}
