// True 5-in-1 Flipkart Bulk Catalog Workbook Engine (.xlsx OOXML + .csv)
// Generates a genuine Excel .xlsx workbook via JSZip (zero extra dependencies)
// containing ALL N (5 / 10 / 20 / 50) unique variations in a single Flipkart-ready file
// for 1-file upload into "Add Listings in Bulk" + instant local backup download.

import JSZip from 'jszip';
import {
  scrubBrandAndMarketplaceText,
  parsePackageDimensionsNumeric,
  parsePackageWeightKg,
} from './flipkartPortalBridge';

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
}

const BULK_HEADERS = [
  'Seller SKU ID',
  'Listing Status',
  'Brand',
  'Vertical / Category',
  'Product Title',
  'Pack / Variation',
  'MRP (INR)',
  'Your Selling Price (INR)',
  'Stock Count',
  'Procurement SLA (Days)',
  'HSN Code',
  'Tax Code (GST %)',
  'Country of Origin',
  'Shelf Life',
  'Package Weight (kg)',
  'Package Length (cm)',
  'Package Breadth (cm)',
  'Package Height (cm)',
  'Key Features (Bullets)',
  'Description (Brand-Scrubbed)',
  'Search Keywords (Brand-Scrubbed)',
  'Main Image 1 (1200x1200 #FFFFFF)',
  'Image 2 (45° Editorial 1200x1200)',
  'Image 3 (Benefits Infographic 1200x1200)',
  'Image 4 (Lifestyle Scene 1200x1200)',
  'QC Readiness Score',
  'Title Similarity %',
];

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

function buildRowsMatrix(items: FlipkartBulkRowInput[]): string[][] {
  return items.map((item) => {
    const dims = parsePackageDimensionsNumeric(item.dimensions);
    const weightKg = parsePackageWeightKg(item.weight);
    const cleanBrand = (item.brand || 'Generic').trim();
    const scrubbedDesc = scrubBrandAndMarketplaceText(item.description, cleanBrand, 'description');
    const scrubbedKw = scrubBrandAndMarketplaceText(item.keywords, cleanBrand, 'keywords');
    const skuSlug = item.sku.replace(/[^a-zA-Z0-9_-]+/g, '_');
    const imgRefs = item.imageLabels && item.imageLabels.length >= 4
      ? item.imageLabels
      : [
          `${skuSlug}_01_studio_hero_1200x1200.jpg`,
          `${skuSlug}_02_editorial_45deg_1200x1200.jpg`,
          `${skuSlug}_03_benefits_infographic_1200x1200.jpg`,
          `${skuSlug}_04_lifestyle_scene_1200x1200.jpg`,
        ];

    return [
      item.sku,
      'Active',
      cleanBrand,
      item.category || 'General',
      item.title,
      item.variationLabel || item.packInfo || 'Single Pack',
      String(item.mrp || '499'),
      String(item.sellingPrice || '299'),
      String(item.stock || '50'),
      String(item.procurementSla || '2'),
      String(item.hsn || '33049990'),
      `${String(item.gst || '18').replace('%', '')}%`,
      item.origin || 'India',
      item.shelfLife || '24 Months',
      weightKg,
      dims.length,
      dims.breadth,
      dims.height,
      (item.bulletPoints || []).join(' | '),
      scrubbedDesc,
      scrubbedKw,
      imgRefs[0],
      imgRefs[1],
      imgRefs[2],
      imgRefs[3],
      `${item.qcScore ?? 98}/100`,
      `${item.titleOverlapPct ?? 0}%`,
    ];
  });
}

/**
 * Generates a 100% standards-compliant OpenXML Excel Workbook (.xlsx) containing all N rows.
 */
export async function generateFlipkartBulkXlsxBlob(
  items: FlipkartBulkRowInput[],
  sheetName = 'Flipkart_Bulk_Listings'
): Promise<{ blob: Blob; base64: string; fileName: string; rowCount: number }> {
  const safeSheet = sheetName.replace(/[\\/?*[\]:]/g, '_').slice(0, 31) || 'Bulk_Listings';
  const rowsMatrix = buildRowsMatrix(items);
  const allRows = [BULK_HEADERS, ...rowsMatrix];

  const sheetRowsXml = allRows
    .map((row, rIdx) => {
      const rowNum = rIdx + 1;
      const cellsXml = row
        .map((cellVal, cIdx) => {
          const ref = `${colIndexToLetter(cIdx)}${rowNum}`;
          const styleAttr = rIdx === 0 ? ' s="1"' : '';
          const isPureNumber =
            rIdx > 0 &&
            [6, 7, 8, 9, 14, 15, 16, 17].includes(cIdx) &&
            /^\d+(?:\.\d+)?$/.test(String(cellVal).trim());
          if (isPureNumber) {
            return `<c r="${ref}"${styleAttr}><v>${String(cellVal).trim()}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t>${escapeXml(cellVal)}</t></is></c>`;
        })
        .join('');
      return `<row r="${rowNum}">${cellsXml}</row>`;
    })
    .join('');

  const worksheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
  <sheetData>${sheetRowsXml}</sheetData>
</worksheet>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1E3A8A"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
  </cellXfs>
</styleSheet>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="${escapeXml(safeSheet)}" sheetId="1" r:id="rId1"/></sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const zip = new JSZip();
  zip.file('[Content_Types].xml', contentTypesXml);
  zip.file('_rels/.rels', rootRelsXml);
  zip.file('xl/workbook.xml', workbookXml);
  zip.file('xl/_rels/workbook.xml.rels', workbookRelsXml);
  zip.file('xl/styles.xml', stylesXml);
  zip.file('xl/worksheets/sheet1.xml', worksheetXml);

  const base64 = await zip.generateAsync({ type: 'base64' });
  const blob = await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const stamp = new Date().toISOString().slice(0, 10);
  const fileName = `Flipkart_Bulk_${items.length}_Listings_${stamp}.xlsx`;

  return { blob, base64, fileName, rowCount: items.length };
}

export function buildFlipkartBulkCsvString(items: FlipkartBulkRowInput[]): string {
  const rows = buildRowsMatrix(items);
  const csvEscape = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return [
    BULK_HEADERS.map(csvEscape).join(','),
    ...rows.map((r) => r.map(csvEscape).join(',')),
  ].join('\n');
}

export async function downloadFlipkartBulkXlsx(items: FlipkartBulkRowInput[]): Promise<{
  fileName: string;
  base64: string;
  rowCount: number;
}> {
  const res = await generateFlipkartBulkXlsxBlob(items);
  const url = URL.createObjectURL(res.blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = res.fileName;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1800);
  return { fileName: res.fileName, base64: res.base64, rowCount: res.rowCount };
}
