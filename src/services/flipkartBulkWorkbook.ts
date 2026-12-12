// Direct Flipkart Bulk Excel (.xlsx) Generator Powered by SheetJS (xlsx)
// Generates clean, multi-row FLIPKART_BULK_READY.xlsx workbooks (5 up to 500 unique rows)
// with collision-free SKUs, <75% overlap SEO titles, MRP, Selling Price, HSN, Dimensions,
// Weight, Brand-scrubbed Description, Search Keywords, and 4 Direct HTTPS Image URLs.

import * as XLSX from 'xlsx';
import {
  scrubBrandAndMarketplaceText,
  parsePackageDimensionsNumeric,
  parsePackageWeightKg,
  saveFileToNativeDownloads,
  SellerDefaultsProfile,
} from './flipkartPortalBridge';

export const DEFAULT_SELLER_DEFAULTS: SellerDefaultsProfile = {
  countryOfOrigin: 'India',
  manufacturerDetails: 'Authorized Indian Manufacturer, India',
  packerDetails: 'Authorized Indian Packer, India',
  fulfillmentBy: 'Seller',
  procurementType: 'Express',
  procurementSla: '2',
  defaultStock: '50',
  shippingProvider: 'Flipkart',
  taxCode: 'GST_18',
  minOrderQty: '1',
  luxuryCess: '0',
  localHandlingFee: '0',
  zonalHandlingFee: '0',
  nationalHandlingFee: '0',
  manufacturingDate: new Date().toISOString().slice(0, 10),
  idealFor: 'Men & Women',
  skinType: 'All Skin Types',
  organicType: 'Natural',
  appliedFor: 'Daily Care',
  containerType: 'Bottle',
  parabenFree: 'Yes',
};

export interface FlipkartBulkRowInput {
  sku: string;
  brand: string;
  category: string;
  title: string;
  variationLabel: string;
  packInfo: string;
  mrp: string;
  sellingPrice: string;
  stock: string;
  procurementSla?: string;
  hsn: string;
  gst: string;
  origin: string;
  shelfLife: string;
  weight: string;
  dimensions: string;
  bulletPoints: string[];
  description: string;
  keywords: string;
  qcScore: number;
  titleOverlapPct?: number;
  imageLabels?: string[];
  imageUrls?: string[]; // Direct HTTPS URLs from 4-Photo Hosting
  quantityText?: string;
  itemsIncluded?: string[];
  sellerDefaults?: Partial<SellerDefaultsProfile>;
}

const BULK_HEADERS = [
  'Seller SKU ID',
  'Listing Status',
  'Brand',
  'Vertical / Category',
  'Model Name',
  'Product Title',
  'Pack / Variation',
  'MRP',
  'Your Selling Price',
  'Minimum Order Quantity (MinOQ)',
  'Fulfillment by',
  'Procurement type',
  'Procurement SLA',
  'Stock',
  'Shipping provider',
  'Local handling fee',
  'Zonal handling fee',
  'National handling fee',
  'Length (CM)',
  'Breadth (CM)',
  'Height (CM)',
  'Weight (KG)',
  'HSN',
  'Luxury Cess',
  'Tax Code',
  'Country Of Origin',
  'Manufacturer Details',
  'Packer Details',
  'Manufacturing Date',
  'Shelf Life',
  'Quantity',
  'Items Included',
  'Key Features',
  'Description',
  'Search Keywords',
  'Main Image URL',
  'Other Image URL 1',
  'Other Image URL 2',
  'Other Image URL 3',
];

function toNumericOrString(val: string | number): string | number {
  const s = String(val ?? '').trim();
  if (/^\d+(?:\.\d+)?$/.test(s)) {
    const n = Number(s);
    if (Number.isFinite(n)) return n;
  }
  return s;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function buildRowsMatrix(items: FlipkartBulkRowInput[]): Array<Array<string | number>> {
  return items.map((item) => {
    const d = { ...DEFAULT_SELLER_DEFAULTS, ...(item.sellerDefaults || {}) };
    const dims = parsePackageDimensionsNumeric(item.dimensions);
    const weightKg = parsePackageWeightKg(item.weight);
    const cleanBrand = (item.brand || 'Generic').trim();
    const scrubbedDesc = scrubBrandAndMarketplaceText(item.description, cleanBrand, 'description');
    const scrubbedKw = scrubBrandAndMarketplaceText(item.keywords, cleanBrand, 'keywords');
    const gstNum = String(item.gst || '18').replace(/[^0-9]/g, '') || '18';

    const hosted = (item.imageUrls || []).filter((u) => /^https?:\/\//i.test(u));
    const imgCols = [
      hosted[0] || '',
      hosted[1] || '',
      hosted[2] || '',
      hosted[3] || '',
    ];

    const itemsIncludedText =
      item.itemsIncluded && item.itemsIncluded.length > 0
        ? item.itemsIncluded.join(', ')
        : `1 x ${item.title.slice(0, 50)}`;

    return [
      item.sku,
      'Active',
      cleanBrand,
      item.category || 'General',
      item.title.slice(0, 120),
      item.title,
      item.variationLabel || item.packInfo || 'Single Pack',
      toNumericOrString(item.mrp || '499'),
      toNumericOrString(item.sellingPrice || '299'),
      toNumericOrString(d.minOrderQty || '1'),
      d.fulfillmentBy || 'Seller',
      d.procurementType || 'Express',
      toNumericOrString(item.procurementSla || d.procurementSla || '2'),
      toNumericOrString(item.stock || d.defaultStock || '50'),
      d.shippingProvider || 'Flipkart',
      toNumericOrString(d.localHandlingFee || '0'),
      toNumericOrString(d.zonalHandlingFee || '0'),
      toNumericOrString(d.nationalHandlingFee || '0'),
      toNumericOrString(dims.length),
      toNumericOrString(dims.breadth),
      toNumericOrString(dims.height),
      toNumericOrString(weightKg),
      String(item.hsn || '33049990'),
      toNumericOrString(d.luxuryCess || '0'),
      d.taxCode || `GST_${gstNum}`,
      item.origin || d.countryOfOrigin || 'India',
      d.manufacturerDetails || 'Authorized Indian Manufacturer',
      d.packerDetails || d.manufacturerDetails || 'Authorized Indian Packer',
      d.manufacturingDate || new Date().toISOString().slice(0, 10),
      item.shelfLife || '24 Months',
      item.quantityText || item.packInfo || '100 g',
      itemsIncludedText,
      (item.bulletPoints || []).join(' :: '),
      scrubbedDesc,
      scrubbedKw,
      imgCols[0],
      imgCols[1],
      imgCols[2],
      imgCols[3],
    ];
  });
}

/**
 * Saves an Excel .xlsx file directly to the phone's Downloads folder (on Android APK)
 * or triggers an immediate browser download (with Web Share option when requested).
 */
export async function saveOrDownloadXlsxFile(opts: {
  blob: Blob;
  base64: string;
  fileName: string;
  shareOnMobile?: boolean;
}): Promise<{ savedVia: 'android_downloads' | 'web_share' | 'browser_download'; path?: string }> {
  const mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

  // 1. Native Android APK -> Save straight to Phone Downloads folder (Downloads/FLIPKART_BULK_READY.xlsx)
  const nativeSaved = await saveFileToNativeDownloads({
    fileName: opts.fileName,
    base64: opts.base64,
    mimeType,
    shareAfterSave: Boolean(opts.shareOnMobile),
  });
  if (nativeSaved?.saved) {
    return { savedVia: 'android_downloads', path: nativeSaved.path || `Downloads/${opts.fileName}` };
  }

  // 2. Optional Mobile Web Share Sheet (if explicitly requested and supported)
  if (opts.shareOnMobile && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const shareFile = new File([opts.blob], opts.fileName, { type: mimeType });
      if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [shareFile] })) {
        await navigator.share({
          title: opts.fileName,
          text: 'Flipkart Seller Hub Ready-to-Upload Bulk File',
          files: [shareFile],
        });
        return { savedVia: 'web_share' };
      }
    } catch {
      // User cancelled share or browser rejected; fall back cleanly to direct download
    }
  }

  // 3. Direct Browser Download -> Downloads folder
  const url = URL.createObjectURL(opts.blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = opts.fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 2500);
  return { savedVia: 'browser_download' };
}

/**
 * Generates a 100% standards-compliant Excel Workbook (.xlsx) via SheetJS containing all N rows (5 to 500).
 */
export async function generateFlipkartBulkXlsxBlob(
  items: FlipkartBulkRowInput[],
  sheetName = 'Flipkart_Bulk_Listings',
  fileName = 'FLIPKART_BULK_READY.xlsx'
): Promise<{ blob: Blob; base64: string; fileName: string; rowCount: number }> {
  const safeSheet = sheetName.replace(/[\\/?*[\]:]/g, '_').slice(0, 31) || 'Flipkart_Bulk';
  const rowsMatrix = buildRowsMatrix(items);
  const aoa: Array<Array<string | number>> = [BULK_HEADERS, ...rowsMatrix];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(aoa);

  // Set clean readable column widths for Flipkart Seller Hub / Excel inspection
  ws['!cols'] = BULK_HEADERS.map((h) => {
    if (/title|description|keyword|feature|image url/i.test(h)) return { wch: 36 };
    if (/sku|brand|vertical|manufacturer|packer|included/i.test(h)) return { wch: 24 };
    return { wch: 16 };
  });

  XLSX.utils.book_append_sheet(wb, ws, safeSheet);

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

  return { blob, base64, fileName, rowCount: items.length };
}

export function buildFlipkartBulkCsvString(items: FlipkartBulkRowInput[]): string {
  const rows = buildRowsMatrix(items);
  const csvEscape = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return [
    BULK_HEADERS.map(csvEscape).join(','),
    ...rows.map((r) => r.map(csvEscape).join(',')),
  ].join('\n');
}

export async function downloadFlipkartBulkXlsx(
  items: FlipkartBulkRowInput[],
  opts?: { fileName?: string; shareOnMobile?: boolean }
): Promise<{
  fileName: string;
  base64: string;
  rowCount: number;
  savedVia: 'android_downloads' | 'web_share' | 'browser_download';
  savedPath?: string;
}> {
  const targetName = opts?.fileName || 'FLIPKART_BULK_READY.xlsx';
  const res = await generateFlipkartBulkXlsxBlob(items, 'Flipkart_Bulk_Listings', targetName);
  const saved = await saveOrDownloadXlsxFile({
    blob: res.blob,
    base64: res.base64,
    fileName: res.fileName,
    shareOnMobile: opts?.shareOnMobile,
  });
  return {
    fileName: res.fileName,
    base64: res.base64,
    rowCount: res.rowCount,
    savedVia: saved.savedVia,
    savedPath: saved.path,
  };
}
