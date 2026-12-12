// Auto Image-to-URL Hosting Bridge + Flipkart Official Category Template Mapper (.xlsx / .csv)
// 1) Uploads the 4 cached 1200x1200 Master Studio Images ONCE to generate direct HTTPS URLs
//    (Main Image URL + Other Image URL 1..3) reused across all 5 to 500 bulk rows.
// 2) Reads any Flipkart-downloaded category .xlsx or .csv template, auto-detects the true
//    product sheet & header row, maps every video-verified field (SKU, MRP, Selling Price,
//    HSN, Tax Code, Dimensions, Seller Defaults, Description, Keywords, Main/Other Image URLs),
//    appends all N rows preserving Flipkart's sheets & validations, and outputs a ready file.

import JSZip from 'jszip';
import {
  scrubBrandAndMarketplaceText,
  parsePackageDimensionsNumeric,
  parsePackageWeightKg,
} from './flipkartPortalBridge';
import { FlipkartBulkRowInput, DEFAULT_SELLER_DEFAULTS } from './flipkartBulkWorkbook';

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
}

function dataUrlToBlob(dataUrl: string): Blob {
  const parts = dataUrl.split(',');
  const mimeMatch = parts[0]?.match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const binaryStr = atob(parts[1] || '');
  const len = binaryStr.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

async function uploadSingleBlobToTmpFiles(blob: Blob, fileName: string): Promise<string | null> {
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
    // Convert viewer URL https://tmpfiles.org/12345/name.jpg -> direct image https://tmpfiles.org/dl/12345/name.jpg
    const directUrl = rawUrl
      .replace(/^http:\/\//i, 'https://')
      .replace(/^https:\/\/tmpfiles\.org\/(?!dl\/)/i, 'https://tmpfiles.org/dl/');
    return directUrl;
  } catch {
    return null;
  }
}

async function uploadSingleBlobToCatbox(blob: Blob, fileName: string): Promise<string | null> {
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
    if (text.startsWith('https://')) return text;
    return null;
  } catch {
    return null;
  }
}

async function uploadSingleBlobToLitterbox(blob: Blob, fileName: string): Promise<string | null> {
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
    if (text.startsWith('https://')) return text;
    return null;
  } catch {
    return null;
  }
}

/**
 * Uploads the 4 Master 1200x1200 Studio Images ONCE and returns 4 direct HTTPS URLs
 * (`Main Image URL`, `Other Image URL 1`, `Other Image URL 2`, `Other Image URL 3`).
 */
export async function uploadFourMasterImagesToUrls(
  images: string[],
  skuPrefix = 'FK_STUDIO',
  onProgress?: (index: number, statusText: string) => void
): Promise<HostedImageUrlsResult> {
  const safeImages = (images || []).filter(Boolean).slice(0, 4);
  if (safeImages.length === 0) {
    return {
      urls: [],
      uploadedCount: 0,
      provider: 'none',
      warning: 'Generate or upload at least 1 Studio Image first.',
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
      onProgress?.(i, `Photo #${i + 1} already hosted`);
      continue;
    }

    onProgress?.(i, `Hosting Photo #${i + 1}/4...`);
    const fileName = `${skuPrefix.replace(/[^a-zA-Z0-9_-]+/g, '_')}_${slotNames[i] || `0${i + 1}.jpg`}`;
    const blob = dataUrlToBlob(src);

    let hostedUrl = await uploadSingleBlobToTmpFiles(blob, fileName);
    if (hostedUrl) {
      lastProvider = 'tmpfiles.org';
    } else {
      hostedUrl = await uploadSingleBlobToCatbox(blob, fileName);
      if (hostedUrl) {
        lastProvider = 'catbox.moe';
      } else {
        hostedUrl = await uploadSingleBlobToLitterbox(blob, fileName);
        if (hostedUrl) {
          lastProvider = 'litterbox.catbox.moe';
        }
      }
    }

    if (hostedUrl) {
      urls.push(hostedUrl);
      uploadedCount += 1;
      onProgress?.(i, `Hosted #${i + 1} via ${lastProvider}`);
    } else {
      urls.push('');
      onProgress?.(i, `Host #${i + 1} blocked by network/CORS`);
    }
  }

  return {
    urls,
    uploadedCount,
    provider: lastProvider,
    warning:
      uploadedCount < safeImages.length
        ? 'Some image hosts blocked browser CORS. You can paste direct HTTPS image links below or retry inside the Android APK.'
        : undefined,
  };
}

// =========================================================================
// FLIPKART OFFICIAL BULK TEMPLATE HEADER MAPPER (.xlsx & .csv)
// =========================================================================

function escapeXml(val: string): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}

function colIndexToLetter(colIdx: number): string {
  let col = colIdx + 1;
  let letters = '';
  while (col > 0) {
    const rem = (col - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    col = Math.floor((col - 1) / 26);
  }
  return letters;
}

function colLetterToIndex(ref: string): number {
  const letters = (ref.match(/^[A-Z]+/i)?.[0] || 'A').toUpperCase();
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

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
  if (/main\s*image\s*url|image\s*url\s*1\b|main\s*image\s*1/.test(h)) return 'mainImageUrl';
  if (/other\s*image\s*url\s*1\b|image\s*url\s*2\b|image\s*2\b/.test(h)) return 'otherImageUrl1';
  if (/other\s*image\s*url\s*2\b|image\s*url\s*3\b|image\s*3\b/.test(h)) return 'otherImageUrl2';
  if (/other\s*image\s*url\s*3\b|image\s*url\s*4\b|image\s*4\b/.test(h)) return 'otherImageUrl3';

  return null;
}

function resolveFieldValue(item: FlipkartBulkRowInput, field: CanonicalFieldKey): string {
  const d = { ...DEFAULT_SELLER_DEFAULTS, ...(item.sellerDefaults || {}) };
  const dims = parsePackageDimensionsNumeric(item.dimensions);
  const weightKg = parsePackageWeightKg(item.weight);
  const cleanBrand = (item.brand || 'Generic').trim();
  const scrubbedDesc = scrubBrandAndMarketplaceText(item.description, cleanBrand, 'description');
  const scrubbedKw = scrubBrandAndMarketplaceText(item.keywords, cleanBrand, 'keywords');
  const urls = item.imageUrls && item.imageUrls.length > 0 ? item.imageUrls : item.imageLabels || [];

  switch (field) {
    case 'sku':
      return item.sku;
    case 'listingStatus':
      return 'Active';
    case 'brand':
      return cleanBrand;
    case 'category':
      return item.category || 'General';
    case 'title':
      return item.title;
    case 'modelName':
      return item.title.slice(0, 120);
    case 'packInfo':
      return item.variationLabel || item.packInfo || 'Single Pack';
    case 'mrp':
      return String(item.mrp || '499');
    case 'sellingPrice':
      return String(item.sellingPrice || '299');
    case 'minOrderQty':
      return String(d.minOrderQty || '1');
    case 'fulfillmentBy':
      return d.fulfillmentBy || 'Seller';
    case 'procurementType':
      return d.procurementType || 'Express';
    case 'procurementSla':
      return String(item.procurementSla || d.procurementSla || '2');
    case 'stock':
      return String(item.stock || d.defaultStock || '50');
    case 'shippingProvider':
      return d.shippingProvider || 'Flipkart';
    case 'localHandlingFee':
      return String(d.localHandlingFee || '0');
    case 'zonalHandlingFee':
      return String(d.zonalHandlingFee || '0');
    case 'nationalHandlingFee':
      return String(d.nationalHandlingFee || '0');
    case 'lengthCm':
      return dims.length;
    case 'breadthCm':
      return dims.breadth;
    case 'heightCm':
      return dims.height;
    case 'weightKg':
      return weightKg;
    case 'hsn':
      return String(item.hsn || '33049990');
    case 'luxuryCess':
      return String(d.luxuryCess || '0');
    case 'taxCode': {
      const num = String(item.gst || '18').replace(/[^0-9]/g, '') || '18';
      return d.taxCode || `GST_${num}`;
    }
    case 'origin':
      return item.origin || d.countryOfOrigin || 'India';
    case 'manufacturerDetails':
      return d.manufacturerDetails || 'Authorized Indian Manufacturer';
    case 'packerDetails':
      return d.packerDetails || d.manufacturerDetails || 'Authorized Indian Packer';
    case 'manufacturingDate':
      return d.manufacturingDate || new Date().toISOString().slice(0, 10);
    case 'shelfLife':
      return item.shelfLife || '24 Months';
    case 'quantityText':
      return item.quantityText || item.packInfo || '100 g';
    case 'idealFor':
      return d.idealFor || 'Men & Women';
    case 'skinType':
      return d.skinType || 'All Skin Types';
    case 'organicType':
      return d.organicType || 'Natural';
    case 'appliedFor':
      return d.appliedFor || 'Daily Care';
    case 'containerType':
      return d.containerType || 'Bottle';
    case 'parabenFree':
      return d.parabenFree || 'Yes';
    case 'itemsIncluded':
      return (item.itemsIncluded && item.itemsIncluded.length > 0
        ? item.itemsIncluded
        : [`1 x ${item.title.slice(0, 48)}`]).join(', ');
    case 'description':
      return scrubbedDesc;
    case 'keywords':
      return scrubbedKw;
    case 'keyFeatures':
      return (item.bulletPoints || []).join(' :: ');
    case 'mainImageUrl':
      return urls[0] || '';
    case 'otherImageUrl1':
      return urls[1] || '';
    case 'otherImageUrl2':
      return urls[2] || '';
    case 'otherImageUrl3':
      return urls[3] || '';
  }
}

function parseSharedStrings(xmlText: string): string[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const siNodes = Array.from(doc.getElementsByTagName('si'));
  return siNodes.map((si) => {
    const tNodes = Array.from(si.getElementsByTagName('t'));
    return tNodes.map((t) => t.textContent || '').join('');
  });
}

function readCellText(cell: Element, sharedStrings: string[]): string {
  const tAttr = cell.getAttribute('t') || '';
  if (tAttr === 's') {
    const v = cell.getElementsByTagName('v')[0]?.textContent;
    const idx = parseInt(v || '-1', 10);
    return Number.isFinite(idx) && idx >= 0 ? sharedStrings[idx] || '' : '';
  }
  if (tAttr === 'inlineStr') {
    const tNodes = Array.from(cell.getElementsByTagName('t'));
    return tNodes.map((n) => n.textContent || '').join('');
  }
  return cell.getElementsByTagName('v')[0]?.textContent || '';
}

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      cells.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur);
  return cells;
}

/**
 * Reads an official Flipkart category `.xlsx` or `.csv` template, automatically detects the
 * product header row and column positions, populates ALL `N` rows (5 to 500) with Seller Defaults
 * + Direct Image URLs, and returns/downloads the populated file ready for "Add Bulk Listings".
 */
export async function mapAndPopulateFlipkartTemplate(
  templateFile: File,
  rows: FlipkartBulkRowInput[]
): Promise<TemplateMappingResult> {
  const isCsv = templateFile.name.toLowerCase().endsWith('.csv');

  if (isCsv) {
    const rawText = await templateFile.text();
    const lines = rawText.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length === 0) {
      throw new Error('The uploaded CSV template is empty.');
    }

    let bestHeaderIdx = 0;
    let bestMap: Array<{ colIdx: number; header: string; field: CanonicalFieldKey }> = [];

    for (let r = 0; r < Math.min(8, lines.length); r++) {
      const cols = parseCsvLine(lines[r]);
      const mapped: Array<{ colIdx: number; header: string; field: CanonicalFieldKey }> = [];
      cols.forEach((h, cIdx) => {
        const field = matchFlipkartHeaderToField(h);
        if (field) mapped.push({ colIdx: cIdx, header: h.trim(), field });
      });
      if (mapped.length > bestMap.length) {
        bestMap = mapped;
        bestHeaderIdx = r;
      }
    }

    const headerCols = parseCsvLine(lines[bestHeaderIdx]);
    const csvEscape = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const appendedLines = rows.map((item) => {
      const rowCells = new Array<string>(headerCols.length).fill('');
      bestMap.forEach(({ colIdx, field }) => {
        rowCells[colIdx] = resolveFieldValue(item, field);
      });
      return rowCells.map(csvEscape).join(',');
    });

    const outCsv = [...lines, ...appendedLines].join('\n');
    const blob = new Blob([outCsv], { type: 'text/csv;charset=utf-8;' });
    const base64 = btoa(unescape(encodeURIComponent(outCsv)));
    const fileName = `Flipkart_Mapped_${rows.length}_Rows_${templateFile.name}`;

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1800);

    return {
      fileName,
      sheetName: 'CSV',
      matchedHeaders: bestMap.map((m) => m.header),
      totalHeaders: headerCols.length,
      rowCount: rows.length,
      blob,
      base64,
    };
  }

  // .xlsx OOXML parsing & preservation via JSZip
  const arrayBuffer = await templateFile.arrayBuffer();
  const zip = await JSZip.loadAsync(arrayBuffer);

  const sharedStringsFile = zip.file('xl/sharedStrings.xml');
  const sharedStrings = sharedStringsFile
    ? parseSharedStrings(await sharedStringsFile.async('string'))
    : [];

  const sheetPaths = Object.keys(zip.files)
    .filter((p) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(p))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  if (sheetPaths.length === 0) {
    throw new Error('No worksheets found inside this Excel (.xlsx) template.');
  }

  let bestSheetPath = sheetPaths[0];
  let bestSheetXml = '';
  let bestMap: Array<{ colIdx: number; header: string; field: CanonicalFieldKey }> = [];
  let bestTotalHeaders = 0;
  let bestLastRowNum = 1;

  const parser = new DOMParser();

  for (const sheetPath of sheetPaths) {
    const xmlStr = await zip.file(sheetPath)!.async('string');
    const doc = parser.parseFromString(xmlStr, 'application/xml');
    const rowNodes = Array.from(doc.getElementsByTagName('row'));
    let sheetBestMap: Array<{ colIdx: number; header: string; field: CanonicalFieldKey }> = [];
    let sheetTotalCols = 0;
    let lastRowNum = 1;

    for (const rowNode of rowNodes) {
      const rNum = parseInt(rowNode.getAttribute('r') || '0', 10);
      if (rNum > lastRowNum) lastRowNum = rNum;
    }

    for (let i = 0; i < Math.min(12, rowNodes.length); i++) {
      const rowNode = rowNodes[i];
      const cells = Array.from(rowNode.getElementsByTagName('c'));
      const mapped: Array<{ colIdx: number; header: string; field: CanonicalFieldKey }> = [];
      let nonEmptyCount = 0;

      for (const cell of cells) {
        const ref = cell.getAttribute('r') || '';
        const text = readCellText(cell, sharedStrings).trim();
        if (!text) continue;
        nonEmptyCount += 1;
        const field = matchFlipkartHeaderToField(text);
        if (field) {
          mapped.push({ colIdx: colLetterToIndex(ref), header: text, field });
        }
      }

      if (mapped.length > sheetBestMap.length) {
        sheetBestMap = mapped;
        sheetTotalCols = nonEmptyCount;
      }
    }

    if (sheetBestMap.length > bestMap.length) {
      bestMap = sheetBestMap;
      bestSheetPath = sheetPath;
      bestSheetXml = xmlStr;
      bestTotalHeaders = sheetTotalCols;
      bestLastRowNum = lastRowNum;
    }
  }

  if (bestMap.length === 0) {
    throw new Error(
      'Could not detect Flipkart column headers (e.g., Seller SKU ID, MRP, Brand) in this template.'
    );
  }

  const numericFields = new Set<CanonicalFieldKey>([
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

  const sortedMap = [...bestMap].sort((a, b) => a.colIdx - b.colIdx);
  const appendedRowsXml = rows
    .map((item, idx) => {
      const rowNum = bestLastRowNum + 1 + idx;
      const cellsXml = sortedMap
        .map(({ colIdx, field }) => {
          const val = resolveFieldValue(item, field);
          const ref = `${colIndexToLetter(colIdx)}${rowNum}`;
          if (numericFields.has(field) && /^\d+(?:\.\d+)?$/.test(val.trim())) {
            return `<c r="${ref}"><v>${val.trim()}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr"><is><t>${escapeXml(val)}</t></is></c>`;
        })
        .join('');
      return `<row r="${rowNum}">${cellsXml}</row>`;
    })
    .join('');

  const updatedSheetXml = bestSheetXml.replace(/<\/sheetData>/i, `${appendedRowsXml}</sheetData>`);
  zip.file(bestSheetPath, updatedSheetXml);

  const base64 = await zip.generateAsync({ type: 'base64' });
  const blob = await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const fileName = `Flipkart_Mapped_${rows.length}_Rows_${templateFile.name}`;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1800);

  return {
    fileName,
    sheetName: bestSheetPath.replace('xl/worksheets/', ''),
    matchedHeaders: sortedMap.map((m) => m.header),
    totalHeaders: bestTotalHeaders,
    rowCount: rows.length,
    blob,
    base64,
  };
}
