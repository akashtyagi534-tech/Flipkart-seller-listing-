// Unified Native Android Capacitor + Web Bridge for Embedded Flipkart Seller Hub Desktop WebView,
// Session/Cookie/CSRF Capture, Hardware Back Button Intercept, Brand Scrubbing,
// and the Real Flipkart 5-Tab Form Automation Engine (Label Addressing, Sequential 1-by-1 Uploads,
// Tab-Switch Saves, Pill-Field Keywords, Grouped Numeric & Matrix Read-Back Repair, Auto-Send to QC)

export interface PortalSessionCapture {
  connected: boolean;
  cookies?: string;
  cookieCount?: number;
  csrfToken?: string;
  storeName?: string;
  currentUrl?: string;
  reason?: string;
  capturedAt?: number;
}

export type BulkListingMode = 'bulk_sheet' | 'variant_matrix' | 'auto_queue';

export interface VariantRowSpec {
  sku: string;
  variationLabel: string;
  packInfo: string;
  mrp: string;
  sellingPrice: string;
  stock: string;
  procurementSla: string;
}

export interface AccessibilityStatusResult {
  enabled: boolean;
  connected: boolean;
}

export interface ScreenNodesCaptureResult {
  source: 'accessibility' | 'webview_dom' | 'none';
  nodesJson: string;
  currentUrl?: string;
}

export interface NativeDeviceThermalResult {
  tempC: number;
  batteryPct: number;
  isCharging: boolean;
  thermalCode: number;
  thermalName: string;
  status: 'cool' | 'normal' | 'warm' | 'hot';
  shouldCoolDown: boolean;
}

export interface SellerDefaultsProfile {
  countryOfOrigin: string;
  manufacturerDetails: string;
  packerDetails: string;
  fulfillmentBy: string; // 'Seller' | 'Flipkart'
  procurementType: string; // 'Express' | 'Regular'
  procurementSla: string;
  defaultStock: string;
  shippingProvider: string; // 'Flipkart' | 'Seller'
  taxCode: string; // e.g. 'GST_18'
  minOrderQty: string;
  luxuryCess: string;
  localHandlingFee: string;
  zonalHandlingFee: string;
  nationalHandlingFee: string;
  manufacturingDate: string;
  idealFor: string;
  skinType: string;
  organicType: string;
  appliedFor: string;
  containerType: string;
  parabenFree: string;
}

export interface PortalAutoFillPayload {
  sku: string;
  title: string;
  brand: string;
  category: string;
  mrp: string;
  sellingPrice: string;
  stock: string;
  procurementSla?: string;
  hsn: string;
  gst: string;
  weight: string;
  dimensions: string;
  packageLength?: string;
  packageBreadth?: string;
  packageHeight?: string;
  packageWeightKg?: string;
  origin: string;
  shelfLife: string;
  bulletPoints: string[];
  description: string;
  keywords: string;
  images: string[]; // All 4 1200x1200 AI studio images (Front Hero, 45° Editorial, Infographic, Lifestyle)
  imageUrls?: string[]; // Direct HTTPS URLs from Auto Image-to-URL Hosting Bridge
  autoSendToQc?: boolean; // true = 1-click Send to QC, false = Save & Go Back (validated draft)
  bulkMode?: BulkListingMode; // Mode A: bulk_sheet | Mode B: variant_matrix | Mode C: auto_queue
  bulkFileBase64?: string; // Base64 .xlsx workbook for Mode A ("Add Bulk Listings")
  bulkFileName?: string;
  bulkFileMime?: string;
  variants?: VariantRowSpec[]; // All N variant rows for Mode B ("Multi-Variant Mode")
  batchIndex?: number;
  batchTotal?: number;
  quantityText?: string;
  itemsIncluded?: string[];
  sellerDefaults?: Partial<SellerDefaultsProfile>;
}

export interface DirectPortalUploadResult {
  ok: boolean;
  statusCode?: number;
  needsWebViewFallback: boolean;
  reason: string;
  body?: string;
}

export interface VerifySessionResult {
  active: boolean;
  statusCode?: number;
  cookieCount?: number;
  csrfToken?: string;
  storeName?: string;
  reason?: string;
}

const MARKETPLACE_NAMES_REGEX =
  /\b(flipkart|amazon|meesho|myntra|snapdeal|ajio|nykaa|jiomart|shopify|tata\s*cliq|ebay|walmart)\b/gi;

function escapeRegexLiteral(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Flipkart QC Brand & Marketplace Scrubber:
 * Strips the seller's brand name and marketplace names from Description and Search Keywords
 * because Flipkart QC rejects brand/marketplace mentions inside description & keyword pills.
 */
export function scrubBrandAndMarketplaceText(
  rawText: string,
  brandName: string,
  mode: 'description' | 'keywords' = 'description'
): string {
  if (!rawText) return '';
  let out = rawText.replace(MARKETPLACE_NAMES_REGEX, ' ');

  const cleanBrand = (brandName || '').trim();
  if (cleanBrand.length >= 2 && cleanBrand.toLowerCase() !== 'generic' && cleanBrand.toLowerCase() !== 'standard') {
    // Strip exact full brand phrase first
    out = out.replace(new RegExp(`\\b${escapeRegexLiteral(cleanBrand)}\\b`, 'gi'), ' ');
    // Strip distinct brand words (length >= 3, excluding common generic nouns)
    const genericWords = new Set(['pure', 'natural', 'herbal', 'care', 'plus', 'pro', 'india', 'home', 'oil', 'pack', 'studio']);
    cleanBrand
      .split(/\s+/)
      .map((w) => w.trim())
      .filter((w) => w.length >= 3 && !genericWords.has(w.toLowerCase()))
      .forEach((word) => {
        out = out.replace(new RegExp(`\\b${escapeRegexLiteral(word)}\\b`, 'gi'), ' ');
      });
  }

  if (mode === 'keywords') {
    const tokens = out
      .split(/[,;\n|]+/)
      .map((t) => t.replace(/\s+/g, ' ').replace(/^[-–•:.\s]+|[-–•:.\s]+$/g, '').trim())
      .filter((t) => t.length >= 3);
    return Array.from(new Set(tokens.map((t) => t.toLowerCase()))).join(', ');
  }

  return out
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/\(\s*\)/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Parses a dimension string like "12x8x6 cm" or "15 x 10 x 5" into crisp numeric L/B/H strings.
 */
export function parsePackageDimensionsNumeric(
  dimStr: string
): { length: string; breadth: string; height: string } {
  const nums = (dimStr || '').match(/\d+(?:\.\d+)?/g) || [];
  return {
    length: nums[0] || '12',
    breadth: nums[1] || '8',
    height: nums[2] || '6',
  };
}

/**
 * Normalizes a weight string like "250 gm" / "0.25 kg" to kg string expected by Flipkart's Package Weight field.
 */
export function parsePackageWeightKg(weightStr: string): string {
  const raw = (weightStr || '').trim().toLowerCase();
  const numMatch = raw.match(/\d+(?:\.\d+)?/);
  const val = numMatch ? parseFloat(numMatch[0]) : 0.25;
  if (!Number.isFinite(val) || val <= 0) return '0.25';
  if (raw.includes('kg')) return String(Number(val.toFixed(3)));
  if (raw.includes('g') || raw.includes('ml') || val > 20) {
    return String(Number(Math.max(0.05, val / 1000).toFixed(3)));
  }
  return String(Number(val.toFixed(3)));
}

interface NativeFlipkartPortalPlugin {
  openPortalWebView: (opts: {
    url: string;
    mode: 'login' | 'autofill';
    autoFillPayloadJson?: string;
    autoFillScript?: string;
    listingIndex?: number;
    totalListings?: number;
    storeHint?: string;
    desktopMode?: boolean;
    autoSendToQc?: boolean;
    autoSelectBulkTab?: boolean;
    expectedRowCount?: number;
    autoAttachEnabled?: boolean;
  }) => Promise<{ opened: boolean; mode: string; desktopMode?: boolean }>;
  getCapturedSession: () => Promise<PortalSessionCapture>;
  verifySession: () => Promise<VerifySessionResult>;
  directPortalUpload: (opts: {
    endpointUrl: string;
    listingJson: string;
  }) => Promise<DirectPortalUploadResult>;
  clearSession: () => Promise<{ cleared: boolean }>;
  getAccessibilityStatus?: () => Promise<AccessibilityStatusResult>;
  openAccessibilitySettings?: () => Promise<{ opened: boolean; reason?: string }>;
  captureScreenNodes?: () => Promise<ScreenNodesCaptureResult>;
  dispatchAutopilotAction?: (opts: {
    action: 'TAP' | 'TYPE' | 'SCROLL';
    targetText?: string;
    inputValue?: string;
    cx?: number;
    cy?: number;
    pressEnter?: boolean;
  }) => Promise<{ ok: boolean; executor: string }>;
  setAutopilotPaused?: (opts: { paused: boolean }) => Promise<{ paused: boolean }>;
  injectScriptIntoOpenWebView?: (opts: {
    script: string;
    navigateUrl?: string;
    stepBanner?: string;
  }) => Promise<{ injected: boolean }>;
  getDeviceThermalStatus?: () => Promise<NativeDeviceThermalResult>;
  saveFileToDownloads?: (opts: {
    fileName: string;
    base64: string;
    mimeType?: string;
    shareAfterSave?: boolean;
  }) => Promise<{ saved: boolean; path?: string; reason?: string }>;
  saveReadyBulkExcelToCache?: (opts: {
    fileName?: string;
    base64: string;
    rowCount?: number;
    saveBackupToDownloads?: boolean;
    bannerText?: string;
  }) => Promise<{
    saved: boolean;
    cachePath?: string;
    downloadsPath?: string;
    sizeBytes?: number;
    reason?: string;
  }>;
  setAutoAttachBulkFile?: (opts: { enabled: boolean }) => Promise<{ enabled: boolean }>;
  getReadyBulkCacheStatus?: () => Promise<{
    exists: boolean;
    path?: string;
    sizeBytes?: number;
    autoAttachEnabled?: boolean;
  }>;
  readCapturedTemplateFromCache?: () => Promise<{
    exists: boolean;
    path?: string;
    base64?: string;
    byteLength?: number;
    reason?: string;
  }>;
  updatePipelineBanner?: (opts: {
    text: string;
    tone?: 'info' | 'filling' | 'ready';
  }) => Promise<{ updated: boolean }>;
  addListener?: (
    eventName:
      | 'sessionCaptured'
      | 'autoFillProgress'
      | 'autoFillStep'
      | 'autopilotPauseToggled'
      | 'gatedBrandAlert'
      | 'flipkartTemplateDownloaded'
      | 'bulkFileAutoAttached'
      | 'autoAttachToggled',
    listenerFunc: (data: Record<string, unknown>) => void
  ) => Promise<{ remove: () => void }> | { remove: () => void };
}

interface NativeCapacitorAppPlugin {
  addListener?: (
    eventName: 'backButton',
    listenerFunc: (data: { canGoBack: boolean }) => void
  ) => Promise<{ remove: () => void }> | { remove: () => void };
}

function getCapacitorWindow(): {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: {
      FlipkartPortal?: NativeFlipkartPortalPlugin;
      App?: NativeCapacitorAppPlugin;
    };
  };
} {
  return window as unknown as {
    Capacitor?: {
      isNativePlatform?: () => boolean;
      Plugins?: {
        FlipkartPortal?: NativeFlipkartPortalPlugin;
        App?: NativeCapacitorAppPlugin;
      };
    };
  };
}

export function isNativeAndroidCapacitor(): boolean {
  try {
    const cap = getCapacitorWindow().Capacitor;
    return Boolean(cap?.isNativePlatform?.() && cap?.Plugins?.FlipkartPortal);
  } catch {
    return false;
  }
}

export async function openNativeEmbeddedPortalWebView(opts: {
  url: string;
  mode: 'login' | 'autofill';
  autoFillPayload?: PortalAutoFillPayload;
  listingIndex?: number;
  totalListings?: number;
  storeHint?: string;
  desktopMode?: boolean;
  autoSendToQc?: boolean;
  autoSelectBulkTab?: boolean;
  expectedRowCount?: number;
  autoAttachEnabled?: boolean;
}): Promise<boolean> {
  try {
    const plugin = getCapacitorWindow().Capacitor?.Plugins?.FlipkartPortal;
    if (!plugin?.openPortalWebView) return false;
    // Direct clean Desktop WebView with optional 1-Click Bulk Upload Bridge (no synthetic form auto-clicker)
    await plugin.openPortalWebView({
      url: opts.url,
      mode: 'login',
      autoFillPayloadJson: '',
      autoFillScript: '',
      listingIndex: 1,
      totalListings: 1,
      storeHint: opts.storeHint ?? '',
      desktopMode: opts.desktopMode !== false,
      autoSendToQc: false,
      autoSelectBulkTab: Boolean(opts.autoSelectBulkTab),
      expectedRowCount: opts.expectedRowCount ?? 5,
      autoAttachEnabled: opts.autoAttachEnabled !== false,
    });
    return true;
  } catch {
    return false;
  }
}

export async function saveFileToNativeDownloads(opts: {
  fileName: string;
  base64: string;
  mimeType?: string;
  shareAfterSave?: boolean;
}): Promise<{ saved: boolean; path?: string; reason?: string } | null> {
  try {
    const plugin = getCapacitorWindow().Capacitor?.Plugins?.FlipkartPortal;
    if (!plugin?.saveFileToDownloads) return null;
    return await plugin.saveFileToDownloads({
      fileName: opts.fileName,
      base64: opts.base64,
      mimeType:
        opts.mimeType || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      shareAfterSave: Boolean(opts.shareAfterSave),
    });
  } catch {
    return null;
  }
}

export async function saveReadyBulkExcelToNativeCache(opts: {
  fileName?: string;
  base64: string;
  rowCount: number;
  saveBackupToDownloads?: boolean;
  bannerText?: string;
}): Promise<{
  saved: boolean;
  cachePath?: string;
  downloadsPath?: string;
  sizeBytes?: number;
  reason?: string;
} | null> {
  try {
    const plugin = getCapacitorWindow().Capacitor?.Plugins?.FlipkartPortal;
    if (!plugin?.saveReadyBulkExcelToCache) return null;
    return await plugin.saveReadyBulkExcelToCache({
      fileName: opts.fileName || 'FLIPKART_BULK_READY.xlsx',
      base64: opts.base64,
      rowCount: opts.rowCount,
      saveBackupToDownloads: opts.saveBackupToDownloads !== false,
      bannerText:
        opts.bannerText ||
        `✅ ${opts.rowCount} Rows Auto-Filled! Tap 'Upload File' on Flipkart — File Will Auto-Attach!`,
    });
  } catch {
    return null;
  }
}

export async function setNativeAutoAttachBulkFile(enabled: boolean): Promise<boolean> {
  try {
    const plugin = getCapacitorWindow().Capacitor?.Plugins?.FlipkartPortal;
    if (!plugin?.setAutoAttachBulkFile) return enabled;
    const res = await plugin.setAutoAttachBulkFile({ enabled });
    return Boolean(res?.enabled);
  } catch {
    return enabled;
  }
}

export async function getNativeReadyBulkCacheStatus(): Promise<{
  exists: boolean;
  path?: string;
  sizeBytes?: number;
  autoAttachEnabled?: boolean;
} | null> {
  try {
    const plugin = getCapacitorWindow().Capacitor?.Plugins?.FlipkartPortal;
    if (!plugin?.getReadyBulkCacheStatus) return null;
    return await plugin.getReadyBulkCacheStatus();
  } catch {
    return null;
  }
}

export async function readNativeCapturedTemplate(): Promise<{
  exists: boolean;
  path?: string;
  base64?: string;
  byteLength?: number;
} | null> {
  try {
    const plugin = getCapacitorWindow().Capacitor?.Plugins?.FlipkartPortal;
    if (!plugin?.readCapturedTemplateFromCache) return null;
    return await plugin.readCapturedTemplateFromCache();
  } catch {
    return null;
  }
}

export async function updateNativePipelineBanner(
  text: string,
  tone: 'info' | 'filling' | 'ready' = 'info'
): Promise<boolean> {
  try {
    const plugin = getCapacitorWindow().Capacitor?.Plugins?.FlipkartPortal;
    if (!plugin?.updatePipelineBanner) return false;
    const res = await plugin.updatePipelineBanner({ text, tone });
    return Boolean(res?.updated);
  } catch {
    return false;
  }
}

export async function verifyNativePortalSession(): Promise<VerifySessionResult | null> {
  try {
    const plugin = getCapacitorWindow().Capacitor?.Plugins?.FlipkartPortal;
    if (!plugin?.verifySession) return null;
    return await plugin.verifySession();
  } catch {
    return null;
  }
}

export async function getNativeCapturedSession(): Promise<PortalSessionCapture | null> {
  try {
    const plugin = getCapacitorWindow().Capacitor?.Plugins?.FlipkartPortal;
    if (!plugin?.getCapturedSession) return null;
    return await plugin.getCapturedSession();
  } catch {
    return null;
  }
}

export async function attemptNativeDirectPortalUpload(
  endpointUrl: string,
  payload: PortalAutoFillPayload
): Promise<DirectPortalUploadResult | null> {
  try {
    const plugin = getCapacitorWindow().Capacitor?.Plugins?.FlipkartPortal;
    if (!plugin?.directPortalUpload) return null;
    return await plugin.directPortalUpload({
      endpointUrl,
      listingJson: JSON.stringify(payload),
    });
  } catch {
    return null;
  }
}

export async function clearNativePortalSession(): Promise<void> {
  try {
    const plugin = getCapacitorWindow().Capacitor?.Plugins?.FlipkartPortal;
    if (plugin?.clearSession) {
      await plugin.clearSession();
    }
  } catch {
    // ignore in browser preview
  }
}

export async function getNativeAccessibilityStatus(): Promise<AccessibilityStatusResult> {
  try {
    const plugin = getCapacitorWindow().Capacitor?.Plugins?.FlipkartPortal;
    if (!plugin?.getAccessibilityStatus) return { enabled: false, connected: false };
    return await plugin.getAccessibilityStatus();
  } catch {
    return { enabled: false, connected: false };
  }
}

export async function openNativeAccessibilitySettings(): Promise<boolean> {
  try {
    const plugin = getCapacitorWindow().Capacitor?.Plugins?.FlipkartPortal;
    if (!plugin?.openAccessibilitySettings) return false;
    const res = await plugin.openAccessibilitySettings();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export async function captureNativeScreenNodes(): Promise<ScreenNodesCaptureResult> {
  try {
    const plugin = getCapacitorWindow().Capacitor?.Plugins?.FlipkartPortal;
    if (!plugin?.captureScreenNodes) return { source: 'none', nodesJson: '[]' };
    return await plugin.captureScreenNodes();
  } catch {
    return { source: 'none', nodesJson: '[]' };
  }
}

export async function dispatchNativeAutopilotAction(opts: {
  action: 'TAP' | 'TYPE' | 'SCROLL';
  targetText?: string;
  inputValue?: string;
  cx?: number;
  cy?: number;
  pressEnter?: boolean;
}): Promise<{ ok: boolean; executor: string }> {
  try {
    const plugin = getCapacitorWindow().Capacitor?.Plugins?.FlipkartPortal;
    if (!plugin?.dispatchAutopilotAction) return { ok: false, executor: 'none' };
    return await plugin.dispatchAutopilotAction(opts);
  } catch {
    return { ok: false, executor: 'none' };
  }
}

export async function setNativeAutopilotPaused(paused: boolean): Promise<boolean> {
  try {
    const plugin = getCapacitorWindow().Capacitor?.Plugins?.FlipkartPortal;
    if (!plugin?.setAutopilotPaused) return false;
    const res = await plugin.setAutopilotPaused({ paused });
    return Boolean(res?.paused);
  } catch {
    return false;
  }
}

export async function injectScriptIntoOpenNativeWebView(opts: {
  payload: PortalAutoFillPayload;
  navigateUrl?: string;
  stepBanner?: string;
}): Promise<boolean> {
  try {
    const plugin = getCapacitorWindow().Capacitor?.Plugins?.FlipkartPortal;
    if (!plugin?.injectScriptIntoOpenWebView) return false;
    const script = buildFullDataTransferAutoInjectorScript(opts.payload);
    const res = await plugin.injectScriptIntoOpenWebView({
      script,
      navigateUrl: opts.navigateUrl,
      stepBanner: opts.stepBanner,
    });
    return Boolean(res?.injected);
  } catch {
    return false;
  }
}

export async function getNativeDeviceThermalStatus(): Promise<NativeDeviceThermalResult | null> {
  try {
    const plugin = getCapacitorWindow().Capacitor?.Plugins?.FlipkartPortal;
    if (!plugin?.getDeviceThermalStatus) return null;
    return await plugin.getDeviceThermalStatus();
  } catch {
    return null;
  }
}

export interface CapturedFlipkartTemplateEvent {
  path: string;
  fileName?: string;
  base64?: string;
  byteLength?: number;
}

export function subscribeNativePortalEvents(handlers: {
  onSessionCaptured?: (data: PortalSessionCapture) => void;
  onAutoFillProgress?: (data: {
    filledFields: number;
    attachedImages: number;
    sku: string;
    tabSummary?: string;
    repairedCells?: number;
    sentToQc?: boolean;
  }) => void;
  onAutoFillStep?: (data: { stepText: string }) => void;
  onAutopilotPauseToggled?: (data: { paused: boolean }) => void;
  onGatedBrandAlert?: (data: { brandName: string; message: string }) => void;
  onTemplateDownloaded?: (data: CapturedFlipkartTemplateEvent) => void;
  onBulkFileAutoAttached?: (data: { fileName: string; path: string; rowCount: number }) => void;
  onAutoAttachToggled?: (data: { enabled: boolean }) => void;
}): () => void {
  const cleanups: Array<() => void> = [];
  try {
    const plugin = getCapacitorWindow().Capacitor?.Plugins?.FlipkartPortal;
    if (plugin?.addListener) {
      if (handlers.onSessionCaptured) {
        const res = plugin.addListener('sessionCaptured', (d) =>
          handlers.onSessionCaptured?.(d as unknown as PortalSessionCapture)
        );
        Promise.resolve(res).then((h) => h?.remove && cleanups.push(h.remove));
      }
      if (handlers.onAutoFillProgress) {
        const res = plugin.addListener('autoFillProgress', (d) =>
          handlers.onAutoFillProgress?.(
            d as unknown as {
              filledFields: number;
              attachedImages: number;
              sku: string;
              tabSummary?: string;
              repairedCells?: number;
              sentToQc?: boolean;
            }
          )
        );
        Promise.resolve(res).then((h) => h?.remove && cleanups.push(h.remove));
      }
      if (handlers.onAutoFillStep) {
        const res = plugin.addListener('autoFillStep', (d) =>
          handlers.onAutoFillStep?.(d as unknown as { stepText: string })
        );
        Promise.resolve(res).then((h) => h?.remove && cleanups.push(h.remove));
      }
      if (handlers.onAutopilotPauseToggled) {
        const res = plugin.addListener('autopilotPauseToggled', (d) =>
          handlers.onAutopilotPauseToggled?.(d as unknown as { paused: boolean })
        );
        Promise.resolve(res).then((h) => h?.remove && cleanups.push(h.remove));
      }
      if (handlers.onGatedBrandAlert) {
        const res = plugin.addListener('gatedBrandAlert', (d) =>
          handlers.onGatedBrandAlert?.(d as unknown as { brandName: string; message: string })
        );
        Promise.resolve(res).then((h) => h?.remove && cleanups.push(h.remove));
      }
      if (handlers.onTemplateDownloaded) {
        const res = plugin.addListener('flipkartTemplateDownloaded', (d) =>
          handlers.onTemplateDownloaded?.(d as unknown as CapturedFlipkartTemplateEvent)
        );
        Promise.resolve(res).then((h) => h?.remove && cleanups.push(h.remove));
      }
      if (handlers.onBulkFileAutoAttached) {
        const res = plugin.addListener('bulkFileAutoAttached', (d) =>
          handlers.onBulkFileAutoAttached?.(
            d as unknown as { fileName: string; path: string; rowCount: number }
          )
        );
        Promise.resolve(res).then((h) => h?.remove && cleanups.push(h.remove));
      }
      if (handlers.onAutoAttachToggled) {
        const res = plugin.addListener('autoAttachToggled', (d) =>
          handlers.onAutoAttachToggled?.(d as unknown as { enabled: boolean })
        );
        Promise.resolve(res).then((h) => h?.remove && cleanups.push(h.remove));
      }
    }
  } catch {
    // ignore outside native Capacitor
  }
  return () => {
    cleanups.forEach((fn) => {
      try {
        fn();
      } catch {
        // ignore
      }
    });
  };
}

export function subscribeAndroidHardwareBackButton(onBack: () => void): () => void {
  let removeFn: (() => void) | null = null;
  try {
    const appPlugin = getCapacitorWindow().Capacitor?.Plugins?.App;
    if (appPlugin?.addListener) {
      const res = appPlugin.addListener('backButton', () => {
        onBack();
      });
      Promise.resolve(res).then((h) => {
        if (h?.remove) removeFn = h.remove;
      });
    }
  } catch {
    // ignore outside native Capacitor
  }

  const handlePopState = () => {
    onBack();
  };
  window.addEventListener('popstate', handlePopState);

  return () => {
    window.removeEventListener('popstate', handlePopState);
    if (removeFn) {
      try {
        removeFn();
      } catch {
        // ignore
      }
    }
  };
}

/**
 * REAL FLIPKART 5-TAB FORM AUTOMATION ENGINE:
 * Encodes all real Flipkart Seller Hub desktop form behaviors:
 *  1. MutationObserver wait until Add a Single Listing form mounts
 *  2. Label-based field addressing (strips '*', stamps controls, React/Angular native setters)
 *  3. Sequential 1-by-1 image upload into #upload-image via DataTransfer + File blobs (awaits each slot!)
 *  4. Tab-Switch Save Model across Price, Stock & Shipping -> Product Description -> Additional Description -> Variant Matrix
 *     with live tab bar (filled/total) status read-back
 *  5. Pill-Field Keyword Writer (clicks pill container, enters each scrubbed keyword individually + dispatches real Enter)
 *  6. Grouped Numeric (Length/Breadth/Height/Weight with settle delays) & Matrix Read-Back Auto-Repair
 *  7. Safe Draft vs. Auto-Send to QC Switch with live floating top-bar step logging
 */
export function buildFullDataTransferAutoInjectorScript(payload: PortalAutoFillPayload): string {
  const dims = parsePackageDimensionsNumeric(payload.dimensions);
  const weightKg = payload.packageWeightKg || parsePackageWeightKg(payload.weight);
  const scrubbedDescription = scrubBrandAndMarketplaceText(
    payload.description,
    payload.brand,
    'description'
  );
  const scrubbedKeywordsStr = scrubBrandAndMarketplaceText(
    payload.keywords,
    payload.brand,
    'keywords'
  );
  const keywordPills = scrubbedKeywordsStr
    .split(',')
    .map((k) => k.trim())
    .filter((k) => k.length >= 3)
    .slice(0, 10);

  // Derive best vertical/category search query for Flipkart's Select Vertical step
  const rawCat = (payload.category || '').trim();
  const rawProd = (payload.title || '').toLowerCase();
  const verticalQuery =
    rawCat && !/^general/i.test(rawCat)
      ? rawCat
      : /massage\s*oil|body\s*oil|herbal\s*oil|ayurvedic\s*oil|turner\s*oil|pain\s*oil/.test(rawProd)
      ? 'Massage Oils'
      : /hair\s*oil/.test(rawProd)
      ? 'Hair Oil'
      : /face\s*cream|moisturiz|lotion/.test(rawProd)
      ? 'Moisturizer'
      : /shampoo/.test(rawProd)
      ? 'Shampoo'
      : /kurti|kurta/.test(rawProd)
      ? 'Kurtas'
      : /t-?shirt/.test(rawProd)
      ? 'T-Shirts'
      : /bottle|flask/.test(rawProd)
      ? 'Water Bottles'
      : /earbud|headphone|bluetooth/.test(rawProd)
      ? 'Headset'
      : (payload.title || 'Body Oil').split(/\s+/).slice(0, 2).join(' ');

  const sd = payload.sellerDefaults || {};
  const shelfMonths = (payload.shelfLife || '24 Months').match(/\d+/)?.[0] || '24';
  const itemsIncludedList =
    Array.isArray(payload.itemsIncluded) && payload.itemsIncluded.length > 0
      ? payload.itemsIncluded
      : [payload.title.split(/\s+/).slice(0, 4).join(' '), payload.quantityText || '1 Pack'];

  const safePayload = {
    sku: payload.sku,
    title: payload.title,
    brand: payload.brand,
    category: payload.category,
    verticalQuery,
    mrp: payload.mrp,
    sellingPrice: payload.sellingPrice,
    stock: payload.stock || sd.defaultStock || '50',
    minOrderQty: sd.minOrderQty || '1',
    fulfillmentBy: sd.fulfillmentBy || 'Seller',
    procurementType: sd.procurementType || 'Express',
    procurementSla: payload.procurementSla || sd.procurementSla || '2',
    shippingProvider: sd.shippingProvider || 'Flipkart',
    localHandlingFee: sd.localHandlingFee || '0',
    zonalHandlingFee: sd.zonalHandlingFee || '0',
    nationalHandlingFee: sd.nationalHandlingFee || '0',
    hsn: payload.hsn || '33049990',
    luxuryCess: sd.luxuryCess || '0',
    gst: payload.gst || '18',
    taxCode: sd.taxCode || `GST_${String(payload.gst || '18').replace(/[^0-9]/g, '') || '18'}`,
    packageLength: payload.packageLength || dims.length,
    packageBreadth: payload.packageBreadth || dims.breadth,
    packageHeight: payload.packageHeight || dims.height,
    packageWeightKg: weightKg,
    origin: payload.origin || sd.countryOfOrigin || 'India',
    manufacturerDetails: sd.manufacturerDetails || `${payload.brand || 'Verified Seller'} India`,
    packerDetails: sd.packerDetails || `${payload.brand || 'Verified Seller'} Packing Unit, India`,
    manufacturingDate: sd.manufacturingDate || new Date().toISOString().slice(0, 7),
    shelfLife: shelfMonths,
    quantityText: payload.quantityText || '100 ml',
    idealFor: sd.idealFor || 'Men & Women',
    skinType: sd.skinType || 'All Skin Types',
    organicType: sd.organicType || 'Natural',
    appliedFor: sd.appliedFor || 'Daily Care',
    containerType: sd.containerType || 'Bottle',
    parabenFree: sd.parabenFree || 'Yes',
    itemsIncluded: itemsIncludedList.slice(0, 6),
    bulletPoints: (payload.bulletPoints || []).slice(0, 5),
    description: scrubbedDescription,
    keywordPills,
    images: (payload.images || []).slice(0, 4),
    autoSendToQc: payload.autoSendToQc !== false,
    bulkMode: payload.bulkMode || 'auto_queue',
    bulkFileBase64: payload.bulkFileBase64 || '',
    bulkFileName: payload.bulkFileName || 'Flipkart_Bulk_Listings.xlsx',
    bulkFileMime:
      payload.bulkFileMime ||
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    variants: Array.isArray(payload.variants) ? payload.variants : [],
    batchIndex: payload.batchIndex || 1,
    batchTotal: payload.batchTotal || 1,
  };

  return `(function(){
  if (window.__alFiveTabEngineRunning) return;
  window.__alFiveTabEngineRunning = true;

  const d = ${JSON.stringify(safePayload)};
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitIfPaused = async () => {
    while (window.__alAutopilotPaused) {
      await sleep(450);
    }
  };

  const logStep = (msg) => {
    try {
      console.log('[Auto-Lister 5-Tab Engine]', msg);
      if (window.FlipkartPortalBridge && window.FlipkartPortalBridge.onAutoFillStep) {
        window.FlipkartPortalBridge.onAutoFillStep(String(msg));
      }
    } catch (_) {}
  };

  const norm = (s) => String(s || '')
    .replace(/[*:\u00a0]/g, ' ')
    .replace(/\\(required\\)|\\(optional\\)|\\(mandatory\\)/gi, ' ')
    .replace(/\\s+/g, ' ')
    .trim()
    .toLowerCase();

  const isVisible = (el) => {
    if (!el || el.disabled) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  const setNativeValue = (el, val, dispatchBlur = true) => {
    if (!el || val === undefined || val === null || String(val).trim() === '') return false;
    try {
      const strVal = String(val).trim();
      el.focus();
      if (el.tagName === 'SELECT') {
        const opts = Array.from(el.options || []);
        const match = opts.find((o) => norm(o.textContent).includes(norm(strVal)) || norm(o.value) === norm(strVal));
        const nextVal = match ? match.value : strVal;
        const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')?.set;
        setter ? setter.call(el, nextVal) : (el.value = nextVal);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        if (dispatchBlur) el.dispatchEvent(new Event('blur', { bubbles: true }));
        el.setAttribute('data-al-filled', '1');
        return true;
      }
      const proto = el.tagName === 'TEXTAREA'
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      setter ? setter.call(el, strVal) : (el.value = strVal);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      if (dispatchBlur) el.dispatchEvent(new Event('blur', { bubbles: true }));
      el.setAttribute('data-al-filled', '1');
      return true;
    } catch (_) {
      return false;
    }
  };

  const clickClickable = (el) => {
    if (!el) return false;
    const target = el.closest('button, a, [role="button"], li') || el;
    if (!isVisible(target)) return false;
    try {
      target.scrollIntoView({ block: 'center', behavior: 'instant' });
      target.click();
      return true;
    } catch (_) {
      return false;
    }
  };

  const findVisibleByRegex = (regex, selectors = 'button, a, span, div[role="button"], li, div') => {
    const nodes = Array.from(document.querySelectorAll(selectors));
    for (const el of nodes) {
      if (!isVisible(el)) continue;
      if (el.children.length > 4) continue;
      const txt = (el.textContent || '').replace(/\\s+/g, ' ').trim();
      if (txt.length <= 70 && regex.test(txt)) {
        return el;
      }
    }
    return null;
  };

  // 1. LABEL-BASED FIELD ADDRESSING (Zero brittle positional indexes!)
  const findControlByLabels = (labelCandidates, fallbackSelectors = []) => {
    const targets = labelCandidates.map(norm);
    const labelNodes = Array.from(
      document.querySelectorAll('label, span, div, th, p, [class*="label" i], [class*="title" i]')
    );

    for (const target of targets) {
      for (const node of labelNodes) {
        if (node.children.length > 3) continue;
        const txt = norm(node.textContent);
        if (!txt || txt.length > 60) continue;
        if (txt === target || txt.startsWith(target + ' ') || (target.length >= 6 && txt.includes(target))) {
          if (node.tagName === 'LABEL' && node.getAttribute('for')) {
            const byFor = document.getElementById(node.getAttribute('for'));
            if (byFor && isVisible(byFor)) return byFor;
          }
          let parent = node.parentElement;
          for (let depth = 0; depth < 4 && parent; depth++) {
            const ctrl = parent.querySelector(
              'input:not([type="hidden"]):not([type="file"]):not([type="checkbox"]):not([type="radio"]), textarea, select'
            );
            if (ctrl && isVisible(ctrl)) return ctrl;
            parent = parent.parentElement;
          }
        }
      }
    }

    for (const sel of fallbackSelectors) {
      const el = document.querySelector(sel);
      if (el && isVisible(el)) return el;
    }
    return null;
  };

  const fillByLabels = (labelCandidates, val, fallbackSelectors = []) => {
    const ctrl = findControlByLabels(labelCandidates, fallbackSelectors);
    if (!ctrl) return false;
    return setNativeValue(ctrl, val, true);
  };

  const readByLabels = (labelCandidates, fallbackSelectors = []) => {
    const ctrl = findControlByLabels(labelCandidates, fallbackSelectors);
    if (!ctrl) return null;
    return String(ctrl.value || '').trim();
  };

  // 2. GENUINE HTML5 CANVAS JPEG RE-ENCODER + SEQUENTIAL 1-BY-1 UPLOAD INTO #upload-image ONLY
  // Always re-encodes every image through <canvas>.toBlob('image/jpeg', 0.94) so Flipkart NEVER sees .webp or invalid formats!
  const reencodeToGenuineJpegFile = (dataUrl, fileName) => new Promise((resolve) => {
    if (!dataUrl || typeof dataUrl !== 'string') { resolve(null); return; }
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const w = Math.max(1200, img.naturalWidth || 1200);
          const h = Math.max(1200, img.naturalHeight || 1200);
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) { resolve(null); return; }
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, w, h);
          const scale = Math.min(w / (img.naturalWidth || w), h / (img.naturalHeight || h));
          const dw = Math.round((img.naturalWidth || w) * scale);
          const dh = Math.round((img.naturalHeight || h) * scale);
          const dx = Math.round((w - dw) / 2);
          const dy = Math.round((h - dh) / 2);
          ctx.drawImage(img, dx, dy, dw, dh);
          canvas.toBlob((blob) => {
            if (blob && blob.size > 0) {
              resolve(new File([blob], fileName, { type: 'image/jpeg', lastModified: Date.now() }));
            } else {
              // Fallback synchronous canvas -> JPEG dataURL -> Uint8Array
              try {
                const jpgUrl = canvas.toDataURL('image/jpeg', 0.94);
                const bin = atob(jpgUrl.split(',')[1] || '');
                const arr = new Uint8Array(bin.length);
                for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
                resolve(new File([arr], fileName, { type: 'image/jpeg', lastModified: Date.now() }));
              } catch (_) {
                resolve(null);
              }
            }
          }, 'image/jpeg', 0.94);
        } catch (_) {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    } catch (_) {
      resolve(null);
    }
  });

  // Read real Flipkart tab counter like "Image addition (4/5)" -> { filled: 4, total: 5 }
  const readTabCounter = (labelRegex) => {
    const nodes = Array.from(document.querySelectorAll('[role="tab"], [class*="tab" i], button, a, li, div, span'));
    for (const el of nodes) {
      if (!isVisible(el) || el.children.length > 4) continue;
      const raw = (el.textContent || '').replace(/\\s+/g, ' ').trim();
      if (raw.length > 75) continue;
      if (labelRegex.test(raw)) {
        const m = raw.match(/\\((\\d+)\\s*\\/\\s*(\\d+)\\)/);
        if (m) {
          return { filled: parseInt(m[1], 10) || 0, total: parseInt(m[2], 10) || 0, text: raw };
        }
      }
    }
    return null;
  };

  const isOnSelectVerticalScreen = () => {
    const txt = (document.body?.innerText || '').toLowerCase();
    const hasVerticalCues =
      txt.includes('select vertical for your product') ||
      txt.includes('your verticals') ||
      txt.includes('upload front view') ||
      txt.includes('enter product name, brand, flipkart url') ||
      txt.includes('search for a vertical');
    const hasFiveTabForm = Boolean(
      document.querySelector('#upload-image') ||
      findTabElement(['Price, Stock and Shipping Information', 'Price, Stock & Shipping', 'Additional Description'])
    );
    return hasVerticalCues && !hasFiveTabForm;
  };

  const countUploadedThumbnails = () => {
    const tabStat = readTabCounter(/image\\s+addition|product\\s+photos|photos|images/i);
    if (tabStat && tabStat.total > 0) return tabStat.filled;
    const imgs = Array.from(document.querySelectorAll('img[src*="rukminim"], img[src*="flipkart"], img[src^="blob:"], [class*="thumbnail" i] img, [class*="image-preview" i] img, [class*="uploaded" i] img'));
    return imgs.filter((im) => im.offsetWidth >= 24 && im.offsetHeight >= 24).length;
  };

  const waitForSingleImageUpload = (prevCount, timeoutMs = 8500) => new Promise((resolve) => {
    const start = Date.now();
    let done = false;
    const finish = (confirmed) => {
      if (done) return;
      done = true;
      try { obs.disconnect(); } catch (_) {}
      resolve(confirmed);
    };
    const check = () => {
      const hasSpinner = Boolean(document.querySelector('[class*="spinner" i], [class*="uploading" i], [role="progressbar"]'));
      if (countUploadedThumbnails() > prevCount && !hasSpinner) {
        finish(true);
        return;
      }
      if (Date.now() - start >= timeoutMs) finish(false);
    };
    const obs = new MutationObserver(check);
    if (document.body) obs.observe(document.body, { childList: true, subtree: true, attributes: true });
    const interval = setInterval(() => {
      if (done) { clearInterval(interval); return; }
      check();
    }, 320);
    setTimeout(() => { clearInterval(interval); finish(false); }, timeoutMs);
  });

  const uploadImagesSequentially = async (images) => {
    // STRICT GUARD: NEVER touch "Upload Front View" on the Select Vertical screen!
    if (isOnSelectVerticalScreen()) return 0;
    if (!Array.isArray(images) || images.length === 0 || typeof DataTransfer === 'undefined') return 0;

    const names = [
      'product_front_1200x1200.jpg',
      'product_editorial_1200x1200.jpg',
      'product_infographic_1200x1200.jpg',
      'product_lifestyle_1200x1200.jpg',
    ];
    let verifiedUploaded = 0;
    for (let idx = 0; idx < Math.min(4, images.length); idx++) {
      await waitIfPaused();
      await dismissKnownFlipkartModals();
      if (isOnSelectVerticalScreen()) break;

      const file = await reencodeToGenuineJpegFile(
        images[idx],
        names[idx] || ('product_angle_' + (idx + 1) + '_1200x1200.jpg')
      );
      if (!file) continue;

      const fileInput =
        document.querySelector('#upload-image') ||
        document.querySelector('input#upload-image[type="file"]') ||
        Array.from(document.querySelectorAll('input[type="file"]')).find((fi) => {
          const acc = (fi.getAttribute('accept') || '').toLowerCase();
          const ctxText = ((fi.closest('section, form, div')?.textContent) || '').toLowerCase();
          if (ctxText.includes('upload front view') || ctxText.includes('select vertical')) return false;
          return acc.includes('image') || acc.includes('jpg') || acc.includes('jpeg') || acc.includes('png') || fi.id === 'upload-image';
        });

      if (!fileInput) break;
      const beforeCount = countUploadedThumbnails();
      logStep('Tab 1/5: Uploading ' + file.name + ' (' + (idx + 1) + '/4)...');
      try {
        const dt = new DataTransfer();
        dt.items.add(file);
        fileInput.files = dt.files;
        fileInput.dispatchEvent(new Event('change', { bubbles: true }));
        fileInput.dispatchEvent(new Event('input', { bubbles: true }));
        const confirmed = await waitForSingleImageUpload(beforeCount, 8500);
        const afterCount = countUploadedThumbnails();
        if (confirmed || afterCount > beforeCount) {
          verifiedUploaded = Math.max(verifiedUploaded + 1, afterCount);
          const slotStat = readTabCounter(/image\\s+addition|product\\s+photos|photos|images/i);
          logStep('Tab 1/5: Verified Image ' + verifiedUploaded + '/4' + (slotStat ? ' (' + slotStat.filled + '/' + slotStat.total + ')' : ''));
        }
        await sleep(500);
      } catch (_) {}
    }
    return verifiedUploaded;
  };

  // 3. TAB-SWITCH SAVE MODEL + REAL (filled/total) TAB BAR STATUS READ-BACK
  const findTabElement = (patterns) => {
    const candidates = Array.from(
      document.querySelectorAll('[role="tab"], button, a, li, [class*="tab" i], [class*="section-header" i]')
    );
    for (const pat of patterns) {
      const target = norm(pat);
      for (const el of candidates) {
        if (!isVisible(el)) continue;
        const txt = norm(el.textContent);
        if (txt.length <= 65 && txt.includes(target)) return el;
      }
    }
    return null;
  };

  const readTabBarSummary = () => {
    const tabs = Array.from(document.querySelectorAll('[role="tab"], [class*="tab" i], button, li'));
    const stats = [];
    for (const t of tabs) {
      if (!isVisible(t)) continue;
      const raw = (t.textContent || '').replace(/\\s+/g, ' ').trim();
      if (/\\(\\d+\\s*\\/\\s*\\d+\\)/.test(raw) && raw.length <= 65) {
        stats.push(raw);
      }
    }
    return Array.from(new Set(stats)).slice(0, 5).join(' · ');
  };

  const switchTabAndConfirmSave = async (patterns, labelName) => {
    await dismissKnownFlipkartModals();
    const tabEl = findTabElement(patterns);
    if (tabEl) {
      try {
        tabEl.scrollIntoView({ block: 'center', behavior: 'instant' });
        tabEl.click();
        await sleep(600);
        await dismissKnownFlipkartModals();
        const summary = readTabBarSummary();
        if (summary) logStep('Tab -> ' + labelName + ' | ' + summary);
        return true;
      } catch (_) {}
    }
    return false;
  };

  // 4. GENERIC PILL-FIELD ENTER WRITER (Search Keywords, Key Features, Items Included — individual Enter keypress per value!)
  const writePillValues = async (labelCandidates, fallbackSelectors, values) => {
    if (!Array.isArray(values) || values.length === 0) return 0;
    const ctrl = findControlByLabels(labelCandidates, fallbackSelectors);
    if (!ctrl) return 0;
    const container = ctrl.closest('[class*="pill" i], [class*="chip" i], [class*="tag" i], [class*="multi" i]') || ctrl.parentElement;
    let added = 0;
    for (const rawItem of values) {
      await waitIfPaused();
      const cleanVal = String(rawItem || '').trim();
      if (!cleanVal) continue;
      try {
        if (container && container.click) container.click();
        ctrl.focus();
        const proto = ctrl.tagName === 'TEXTAREA'
          ? window.HTMLTextAreaElement.prototype
          : window.HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        setter ? setter.call(ctrl, cleanVal) : (ctrl.value = cleanVal);
        ctrl.dispatchEvent(new Event('input', { bubbles: true }));
        await sleep(90);
        const enterInit = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
        ctrl.dispatchEvent(new KeyboardEvent('keydown', enterInit));
        ctrl.dispatchEvent(new KeyboardEvent('keypress', enterInit));
        ctrl.dispatchEvent(new KeyboardEvent('keyup', enterInit));
        added++;
        await sleep(180);
      } catch (_) {}
    }
    return added;
  };

  // 5. GROUPED NUMERIC FILLER (Length, Breadth, Height CM, Weight KG one at a time with 260ms settle delay!)
  const fillGroupedDimensionsSequentially = async () => {
    let count = 0;
    const dimQueue = [
      { labels: ['Length', 'Package Length', 'Length (cm)'], sels: ['input[name*="length" i]'], val: d.packageLength },
      { labels: ['Breadth', 'Package Breadth', 'Breadth (cm)', 'Package Width'], sels: ['input[name*="breadth" i]', 'input[name*="width" i]'], val: d.packageBreadth },
      { labels: ['Height', 'Package Height', 'Height (cm)'], sels: ['input[name*="height" i]'], val: d.packageHeight },
      { labels: ['Weight', 'Package Weight', 'Weight (kg)', 'Shipping Weight'], sels: ['input[name*="weight" i]'], val: d.packageWeightKg },
    ];
    for (const field of dimQueue) {
      await waitIfPaused();
      if (fillByLabels(field.labels, field.val, field.sels)) {
        count++;
        await sleep(260);
      }
    }
    return count;
  };

  // AUTO-DISMISS ALL VIDEO-VERIFIED FLIPKART TUTORIAL, 3-STEP BULK & VARIANT POPUP MODALS BEFORE ANY TAB/FORM ACTION
  const findModalTopRightClose = (scope) => {
    if (!scope) return null;
    const explicitClose = scope.querySelector(
      'button[aria-label*="close" i], [aria-label*="close" i], [data-testid*="close" i], button[class*="close" i], [class*="close-icon" i], [class*="closeIcon" i], [class*="cross" i], svg[class*="close" i]'
    );
    if (explicitClose && isVisible(explicitClose)) return explicitClose;

    const sRect = scope.getBoundingClientRect ? scope.getBoundingClientRect() : null;
    const candidates = Array.from(scope.querySelectorAll('button, a, span, div[role="button"], svg, i')).filter(isVisible);
    for (const el of candidates) {
      const txt = (el.textContent || '').replace(/\\s+/g, '').trim();
      if (/^(✕|×|✖|x|close)$/i.test(txt)) return el;
    }
    if (sRect && sRect.width > 120 && sRect.height > 80) {
      const cornerBtn = candidates.find((el) => {
        const r = el.getBoundingClientRect();
        const isSmall = r.width >= 12 && r.width <= 56 && r.height >= 12 && r.height <= 56;
        const isTopRight = r.right >= sRect.right - 95 && r.top <= sRect.top + 95;
        const txt = (el.textContent || '').trim();
        return isSmall && isTopRight && txt.length <= 5;
      });
      if (cornerBtn) return cornerBtn;
    }
    return null;
  };

  const dismissKnownFlipkartModals = async () => {
    const bodyTxt = (document.body?.innerText || '').toLowerCase();

    // Modal 0 (HIGHEST PRIORITY): "List listings in bulk with 3 steps" walkthrough modal ->
    // Click top-right × close button immediately, OR step through bottom-right blue Next -> Next -> Done!
    if (/listings?\\s+in\\s+bulk\\s+with\\s+3\\s+steps|list\\s+listings?\\s+in\\s+bulk|in\\s+bulk\\s+with\\s+3\\s+steps|step\\s+[123]\\s+of\\s+3/i.test(bodyTxt)) {
      const modalScopes = Array.from(
        document.querySelectorAll('[role="dialog"], [aria-modal="true"], [class*="modal" i], [class*="popup" i], [class*="overlay" i], [class*="tour" i], [class*="walkthrough" i], [class*="onboarding" i]')
      ).filter(isVisible);
      const bulkModal = modalScopes.find((m) =>
        /bulk|3\\s+steps|step\\s+[123]|next|done|template|vertical/i.test((m.textContent || '').toLowerCase())
      ) || modalScopes[0] || null;

      // Priority 1: Top-right × close button
      const closeX = findModalTopRightClose(bulkModal) ||
        findVisibleByRegex(/^\\s*(✕|×|✖|x|close|skip)\\s*$/i, 'button, span, a, div[role="button"]');
      if (closeX && clickClickable(closeX)) {
        logStep('Auto-Closed "List listings in bulk with 3 steps" Modal (×)');
        await sleep(650);
        return true;
      }

      // Priority 2: Bottom-right blue Next / Done / Got it / Finish button (Next -> Next -> Done)
      let stepBtn = null;
      if (bulkModal) {
        stepBtn = Array.from(bulkModal.querySelectorAll('button, a, span, div[role="button"]')).find(
          (b) => isVisible(b) && /^\\s*(done|finish|got\\s+it|next|continue|skip|ok)\\s*$/i.test((b.textContent || '').trim())
        );
      }
      if (!stepBtn) {
        stepBtn = findVisibleByRegex(/^\\s*(done|finish|got\\s+it|next|skip)\\s*$/i, 'button, a, div[role="button"]');
      }
      if (stepBtn && clickClickable(stepBtn)) {
        logStep('Auto-Stepped "List listings in bulk with 3 steps" Modal -> ' + ((stepBtn.textContent || 'Next').trim()));
        await sleep(650);
        return true;
      }
    }

    // Modal A: "A new way to add your variants!" -> immediately click blue "Continue" button
    if (/a\\s+new\\s+way\\s+to\\s+add\\s+your\\s+variants|new\\s+way\\s+to\\s+add.*variant/i.test(bodyTxt)) {
      const modalScopes = Array.from(document.querySelectorAll('[role="dialog"], [class*="modal" i], [class*="popup" i], [class*="overlay" i]')).filter(isVisible);
      let contBtn = null;
      for (const scope of modalScopes) {
        const btns = Array.from(scope.querySelectorAll('button, a, span, div[role="button"]'));
        contBtn = btns.find((b) => isVisible(b) && /^\\s*(continue|got\\s+it|ok,??\\s*got\\s+it|okay)\\s*$/i.test((b.textContent || '').trim()));
        if (contBtn) break;
      }
      if (!contBtn) {
        contBtn = findVisibleByRegex(/^\\s*(continue|got\\s+it|okay)\\s*$/i, 'button, a, span, div[role="button"]');
      }
      if (contBtn && clickClickable(contBtn)) {
        logStep('Auto-Dismissed "A new way to add your variants!" Modal -> Continue');
        await sleep(650);
        return true;
      }
    }

    // Modal B: "How to Create a Single Listing" YouTube modal or generic tutorial modal -> click top-right X or Next/Done/Continue
    if (/how\\s+to\\s+create\\s+a\\s+single\\s+listing|watch\\s+video|quick\\s+guide|tutorial|3\\s+steps/i.test(bodyTxt)) {
      const visibleModals = Array.from(document.querySelectorAll('[role="dialog"], [aria-modal="true"], [class*="modal" i]')).filter(isVisible);
      const closeBtn =
        findModalTopRightClose(visibleModals[0]) ||
        document.querySelector('[role="dialog"] button[aria-label*="close" i], [class*="modal" i] button[class*="close" i], [class*="modal" i] [class*="close" i], [role="dialog"] svg[class*="close" i]') ||
        findVisibleByRegex(/^\\s*(✕|×|x|close|skip|done|next|continue|got\\s+it)\\s*$/i, 'button, span, a, div[role="button"]');
      if (closeBtn && clickClickable(closeBtn)) {
        logStep('Auto-Dismissed Tutorial Modal (' + ((closeBtn.textContent || '×').trim().slice(0, 16)) + ')');
        await sleep(650);
        return true;
      }
    }

    // Modal C: Any visible dialog with an explicit Close X / Next / Done / Continue / Got It button
    const visibleDialog = Array.from(document.querySelectorAll('[role="dialog"], [aria-modal="true"]')).find(isVisible);
    if (visibleDialog) {
      const dialogTxt = (visibleDialog.textContent || '').toLowerCase();
      if (!/gated\\s+brand|brand\\s+approval|confirm\\s+delete/i.test(dialogTxt)) {
        const closeX = findModalTopRightClose(visibleDialog);
        const actionBtn =
          closeX ||
          Array.from(visibleDialog.querySelectorAll('button, a, div[role="button"]')).find(
            (b) => isVisible(b) && /^\\s*(done|finish|next|continue|got\\s+it|skip|close|✕|×)\\s*$/i.test((b.textContent || '').trim())
          ) ||
          visibleDialog.querySelector('button[aria-label*="close" i], [class*="close" i]');
        if (actionBtn && clickClickable(actionBtn)) {
          logStep('Auto-Dismissed Overlay Modal -> ' + ((actionBtn.textContent || '×').trim().slice(0, 20)));
          await sleep(600);
          return true;
        }
      }
    }

    return false;
  };

  // Wait for real Flipkart confirmation toast/modal/navigation after clicking Send to QC
  const waitForRealQcConfirmation = async (timeoutMs = 6500) => {
    const startUrl = window.location.href;
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      await sleep(450);
      const txt = (document.body?.innerText || '').toLowerCase();
      if (
        /sent\\s+to\\s+qc|submitted\\s+for\\s+qc|qc\\s+in\\s+progress|listing\\s+created\\s+successfully|saved\\s+successfully|catalog\\s+sent\\s+for\\s+qc/i.test(txt)
      ) {
        return true;
      }
      if (window.location.href !== startUrl && /listings-management|qc-progress|my-listings/i.test(window.location.href)) {
        return true;
      }
      // If a real Flipkart validation error appears, do NOT claim Sent to QC!
      if (/please\\s+fill\\s+all\\s+mandatory|invalid\\s+format|mandatory\\s+fields?\\s+missing|error\\s+saving/i.test(txt)) {
        return false;
      }
    }
    return false;
  };

  const runFiveTabAutomation = async () => {
    // STRICT GUARD: NEVER run 5-Tab Form Automation on Select Vertical / Dashboard screens!
    if (isOnSelectVerticalScreen() || !hasListingFormMounted()) {
      window.__alFiveTabEngineRunning = false;
      return;
    }

    let filledFields = 0;
    await dismissKnownFlipkartModals();

    // TAB 1: Image addition (0/5 -> 4/5) — Sequential 1-by-1 upload of 4 genuine Canvas JPEG files
    logStep('Tab 1/5: Image addition — Uploading 4× 1200×1200 JPEG Studio Photos...');
    await switchTabAndConfirmSave(['Image addition', 'Product Photos', 'Photos', 'Images'], 'Image addition');
    const attachedImages = await uploadImagesSequentially(d.images);

    // TAB 2: Price, Stock and Shipping Information (0/23)
    await waitIfPaused();
    logStep('Tab 2/5: Filling Price, Stock, Shipping, Dimensions, HSN & Manufacturing...');
    await switchTabAndConfirmSave(['Price, Stock and Shipping Information', 'Price, Stock & Shipping', 'Price, Stock', 'Pricing'], 'Price, Stock & Shipping');
    if (fillByLabels(['Seller SKU ID', 'Seller SKU', 'SKU ID', 'SKU'], d.sku, ['input[name*="sku" i]', 'input[placeholder*="SKU" i]'])) filledFields++;
    if (fillByLabels(['Listing Status'], 'Active', ['select[name*="status" i]'])) filledFields++;
    if (fillByLabels(['MRP', 'Maximum Retail Price'], d.mrp, ['input[name*="mrp" i]', 'input[placeholder*="MRP" i]'])) filledFields++;
    if (fillByLabels(['Your selling price', 'Your Selling Price', 'Selling Price', 'Offer Price'], d.sellingPrice, ['input[name*="selling" i]', 'input[placeholder*="Selling Price" i]'])) filledFields++;
    if (fillByLabels(['Minimum Order Quantity', 'MinOQ', 'Minimum Order Quantity (MinOQ)'], d.minOrderQty, ['input[name*="minoq" i]', 'input[name*="minOrder" i]'])) filledFields++;
    if (fillByLabels(['Fulfillment by', 'Fulfilment by'], d.fulfillmentBy, ['select[name*="fulfil" i]', 'input[name*="fulfil" i]'])) filledFields++;
    if (fillByLabels(['Procurement type', 'Procurement Type'], d.procurementType, ['select[name*="procurementType" i]', 'input[name*="procurementType" i]'])) filledFields++;
    if (fillByLabels(['Procurement SLA', 'Dispatch SLA', 'SLA'], d.procurementSla, ['input[name*="sla" i]'])) filledFields++;
    if (fillByLabels(['Stock', 'Inventory', 'Stock Count', 'Quantity'], d.stock, ['input[name*="stock" i]', 'input[name*="inventory" i]'])) filledFields++;
    if (fillByLabels(['Shipping provider', 'Shipping Provider'], d.shippingProvider, ['select[name*="shippingProvider" i]', 'input[name*="shippingProvider" i]'])) filledFields++;
    if (fillByLabels(['Local handling fee', 'Local delivery charge'], d.localHandlingFee, ['input[name*="local" i]'])) filledFields++;
    if (fillByLabels(['Zonal handling fee', 'Zonal delivery charge'], d.zonalHandlingFee, ['input[name*="zonal" i]'])) filledFields++;
    if (fillByLabels(['National handling fee', 'National delivery charge'], d.nationalHandlingFee, ['input[name*="national" i]'])) filledFields++;
    filledFields += await fillGroupedDimensionsSequentially();
    if (fillByLabels(['HSN', 'HSN Code'], d.hsn, ['input[name*="hsn" i]', 'input[placeholder*="HSN" i]'])) filledFields++;
    if (fillByLabels(['Luxury Cess', 'Cess'], d.luxuryCess, ['input[name*="cess" i]'])) filledFields++;
    if (fillByLabels(['Tax Code', 'GST', 'GST %'], d.taxCode, ['select[name*="tax" i]', 'input[name*="gst" i]'])) filledFields++;
    if (fillByLabels(['Country Of Origin', 'Country of Origin', 'Origin'], d.origin, ['input[name*="origin" i]', 'select[name*="origin" i]'])) filledFields++;
    if (fillByLabels(['Manufacturer Details', 'Manufacturer'], d.manufacturerDetails, ['input[name*="manufacturer" i]', 'textarea[name*="manufacturer" i]'])) filledFields++;
    if (fillByLabels(['Packer Details', 'Packer'], d.packerDetails, ['input[name*="packer" i]', 'textarea[name*="packer" i]'])) filledFields++;
    if (fillByLabels(['Manufacturing date', 'Manufacturing Date'], d.manufacturingDate, ['input[name*="mfg" i]', 'input[name*="manufactur" i][type="date"]'])) filledFields++;
    if (fillByLabels(['Shelf Life', 'Maximum Shelf Life'], d.shelfLife, ['input[name*="shelf" i]'])) filledFields++;

    // TAB 3: Product Description (0/9) — triggers Tab 2 auto-save!
    await waitIfPaused();
    logStep('Tab 3/5: Filling Product Description, Vertical Attributes & Items Included...');
    await switchTabAndConfirmSave(['Product Description'], 'Product Description');
    if (fillByLabels(['Model Name', 'Product Title', 'Title', 'Product Name'], d.title, ['input[name*="model" i]', 'input[name*="title" i]'])) filledFields++;
    if (fillByLabels(['Brand', 'Brand Name'], d.brand, ['input[name*="brand" i]'])) filledFields++;
    if (fillByLabels(['Quantity', 'Net Quantity'], d.quantityText, ['input[name*="quantity" i]'])) filledFields++;
    if (fillByLabels(['Ideal For'], d.idealFor, ['select[name*="ideal" i]', 'input[name*="ideal" i]'])) filledFields++;
    if (fillByLabels(['Skin Type'], d.skinType, ['select[name*="skin" i]', 'input[name*="skin" i]'])) filledFields++;
    if (fillByLabels(['Organic Type'], d.organicType, ['select[name*="organic" i]', 'input[name*="organic" i]'])) filledFields++;
    if (fillByLabels(['Applied For'], d.appliedFor, ['select[name*="applied" i]', 'input[name*="applied" i]'])) filledFields++;
    if (fillByLabels(['Container Type'], d.containerType, ['select[name*="container" i]', 'input[name*="container" i]'])) filledFields++;
    if (fillByLabels(['Paraben Free'], d.parabenFree, ['select[name*="paraben" i]', 'input[name*="paraben" i]'])) filledFields++;
    const incCount = await writePillValues(
      ['Items Included', 'Sales Package', 'In The Box'],
      ['input[name*="included" i]', 'input[placeholder*="Enter" i]'],
      d.itemsIncluded
    );
    if (incCount > 0) filledFields++;

    // TAB 4: Additional Description (Optional) (0/24) — Brand-Scrubbed Description + Enter-Dispatched Pill Keywords & Key Features!
    await waitIfPaused();
    logStep('Tab 4/5: Filling Brand-Scrubbed Description, Search Keywords & Key Features Pills...');
    await switchTabAndConfirmSave(['Additional Description'], 'Additional Description');
    if (fillByLabels(['Description', 'Product Description'], d.description, ['textarea[name*="desc" i]', 'textarea[placeholder*="Description" i]'])) filledFields++;
    const kwWritten = await writePillValues(
      ['Search Keywords', 'Keywords', 'Search Tags', 'Product Keywords'],
      ['input[name*="keyword" i]', 'input[placeholder*="keyword" i]', '[class*="tag" i] input', '[class*="pill" i] input'],
      d.keywordPills
    );
    if (kwWritten > 0) filledFields++;
    const featWritten = await writePillValues(
      ['Key Features', 'Highlights', 'Other Features'],
      ['input[name*="feature" i]', 'textarea[name*="feature" i]'],
      d.bulletPoints
    );
    if (featWritten > 0) filledFields++;

    // TAB 5: Variant addition (optional) — Multi-Variant Mode + Tab-Switch Save & Matrix Read-Back Auto-Repair
    await waitIfPaused();
    logStep('Tab 5/5: Variant addition ' + (d.bulkMode === 'variant_matrix' && d.variants.length > 1 ? ('(' + d.variants.length + ' Variants) ') : '') + '& Matrix Read-Back Repair...');
    await switchTabAndConfirmSave(['Variant addition', 'Variant Matrix', 'Variant', 'Variants'], 'Variant addition');
    await sleep(450);
    await dismissKnownFlipkartModals();

    if (d.bulkMode === 'variant_matrix' && Array.isArray(d.variants) && d.variants.length > 1) {
      const targetVariants = d.variants;
      for (let vIdx = 1; vIdx < targetVariants.length; vIdx++) {
        await waitIfPaused();
        await dismissKnownFlipkartModals();
        const addVarBtn = findVisibleByRegex(/add\\s+variant|add\\s+another\\s+variant|\\+\\s*variant/i, 'button, a, span, div[role="button"]');
        if (addVarBtn) {
          logStep('Multi-Variant Mode: Tapping "Add Variant" (' + (vIdx + 1) + '/' + targetVariants.length + ')...');
          clickClickable(addVarBtn);
          await sleep(650);
          await dismissKnownFlipkartModals();
        } else {
          break;
        }
      }

      const rows = Array.from(document.querySelectorAll('tr, [class*="variant-row" i], [class*="matrix-row" i]')).filter(
        (r) => r.querySelectorAll('input:not([type="hidden"])').length >= 2
      );
      for (let rIdx = 0; rIdx < Math.min(rows.length, targetVariants.length); rIdx++) {
        await waitIfPaused();
        const vSpec = targetVariants[rIdx];
        const rowEl = rows[rIdx];
        const fillRowInput = (selList, val) => {
          for (const sel of selList) {
            const inp = rowEl.querySelector(sel);
            if (inp && isVisible(inp)) {
              if (setNativeValue(inp, val, true)) return true;
            }
          }
          return false;
        };
        if (fillRowInput(['input[name*="sku" i]', 'input[placeholder*="SKU" i]'], vSpec.sku)) filledFields++;
        if (fillRowInput(['input[name*="pack" i]', 'input[name*="size" i]', 'input[placeholder*="Pack" i]'], vSpec.packInfo || vSpec.variationLabel)) filledFields++;
        if (fillRowInput(['input[name*="mrp" i]', 'input[placeholder*="MRP" i]'], vSpec.mrp)) filledFields++;
        if (fillRowInput(['input[name*="selling" i]', 'input[name*="price" i]'], vSpec.sellingPrice)) filledFields++;
        if (fillRowInput(['input[name*="stock" i]', 'input[name*="inventory" i]'], vSpec.stock)) filledFields++;
        if (fillRowInput(['input[name*="sla" i]'], vSpec.procurementSla)) filledFields++;
        await sleep(220);
      }
      logStep('Multi-Variant Mode: Filled ' + Math.min(rows.length || targetVariants.length, targetVariants.length) + ' Variant Rows');
    }

    await switchTabAndConfirmSave(['Price, Stock and Shipping Information', 'Price, Stock & Shipping', 'Price, Stock', 'Pricing'], 'Verify Tab 2');
    await sleep(450);

    let repairedCells = 0;
    const matrixAudit = [
      { labels: ['Procurement SLA', 'Dispatch SLA', 'SLA'], sels: ['input[name*="sla" i]'], expected: d.procurementSla },
      { labels: ['Stock', 'Inventory', 'Stock Count'], sels: ['input[name*="stock" i]', 'input[name*="inventory" i]'], expected: d.stock },
      { labels: ['MRP', 'Maximum Retail Price'], sels: ['input[name*="mrp" i]'], expected: d.mrp },
      { labels: ['Your selling price', 'Your Selling Price', 'Selling Price'], sels: ['input[name*="selling" i]'], expected: d.sellingPrice },
      { labels: ['Length', 'Package Length'], sels: ['input[name*="length" i]'], expected: d.packageLength },
      { labels: ['Breadth', 'Package Breadth', 'Package Width'], sels: ['input[name*="breadth" i]', 'input[name*="width" i]'], expected: d.packageBreadth },
      { labels: ['Height', 'Package Height'], sels: ['input[name*="height" i]'], expected: d.packageHeight },
      { labels: ['Weight', 'Package Weight'], sels: ['input[name*="weight" i]'], expected: d.packageWeightKg },
    ];

    for (let pass = 1; pass <= 2; pass++) {
      await waitIfPaused();
      let droppedInPass = 0;
      for (const cell of matrixAudit) {
        const current = readByLabels(cell.labels, cell.sels);
        if (current !== null && (current === '' || current === '0') && cell.expected) {
          if (fillByLabels(cell.labels, cell.expected, cell.sels)) {
            droppedInPass++;
            repairedCells++;
            await sleep(260);
          }
        }
      }
      if (droppedInPass === 0) break;
      logStep('Matrix Repair Pass #' + pass + ': Restored ' + droppedInPass + ' dropped cell(s)...');
      await switchTabAndConfirmSave(['Product Description'], 'Save Repaired Matrix');
      await switchTabAndConfirmSave(['Price, Stock and Shipping Information', 'Price, Stock & Shipping', 'Price, Stock'], 'Verify Matrix');
    }

    // Read ACTUAL Flipkart DOM tab header counters (e.g. Image addition (4/5) · Price, Stock (23/23) · Product Description (9/9))
    const tabSummary = readTabBarSummary();
    const imgStat = readTabCounter(/image\\s+addition|product\\s+photos|photos|images/i);
    const verifiedImageCount = imgStat ? imgStat.filled : attachedImages;

    // FINAL ACTION: Real DOM-Verified "Send to QC" (Auto-Send ON) OR "Save & Go Back" (Safe Validated Draft)
    await waitIfPaused();
    await dismissKnownFlipkartModals();
    let confirmedSentToQc = false;
    const buttons = Array.from(document.querySelectorAll('button, [role="button"]'));
    if (d.autoSendToQc && (filledFields > 0 || verifiedImageCount > 0)) {
      const qcBtn = buttons.find((b) => isVisible(b) && !b.disabled && b.getAttribute('aria-disabled') !== 'true' && /send\\s*to\\s*qc|submit\\s*for\\s*qc/i.test(b.textContent || ''));
      if (qcBtn) {
        logStep('Final Step: Clicking "Send to QC" & verifying Flipkart confirmation...');
        qcBtn.scrollIntoView({ block: 'center', behavior: 'instant' });
        qcBtn.click();
        confirmedSentToQc = await waitForRealQcConfirmation(6500);
        if (confirmedSentToQc) {
          logStep('Sent to QC ✅ (' + (tabSummary || (filledFields + ' fields, ' + verifiedImageCount + ' imgs')) + ')');
        } else {
          logStep('Clicked Send to QC — Review highlighted required fields in Flipkart (' + (tabSummary || (filledFields + ' fields')) + ')');
        }
      } else {
        logStep('Form Filled (' + filledFields + ' fields, ' + verifiedImageCount + ' imgs) — Waiting for Send to QC button to enable');
      }
    } else {
      const saveBackBtn = buttons.find((b) => isVisible(b) && !b.disabled && /save\\s*&\\s*go\\s*back|save\\s+and\\s+go\\s+back/i.test(b.textContent || ''));
      if (saveBackBtn) {
        saveBackBtn.scrollIntoView({ block: 'center', behavior: 'instant' });
        saveBackBtn.click();
        logStep('Saved Draft via "Save & Go Back" ✅ (' + filledFields + ' fields, ' + verifiedImageCount + ' imgs)');
      } else {
        logStep('Safe Draft Ready (' + filledFields + ' fields, ' + verifiedImageCount + ' imgs)' + (tabSummary ? ' | ' + tabSummary : ''));
      }
    }

    // Only notify completion when real DOM milestones actually occurred
    if (filledFields > 0 || verifiedImageCount > 0) {
      if (window.FlipkartPortalBridge && window.FlipkartPortalBridge.onAutoFillProgress) {
        window.FlipkartPortalBridge.onAutoFillProgress(filledFields, verifiedImageCount, d.sku || '', tabSummary, repairedCells, confirmedSentToQc);
      }
    }
    window.__alFiveTabEngineRunning = false;
  };

  // Detect ONLY when the ACTUAL 5-Tab Add Single Listing Form is mounted (NEVER on Select Vertical or Dashboard!)
  const hasListingFormMounted = () => {
    if (isOnSelectVerticalScreen()) return false;
    const hasUploadOrTabs = Boolean(
      document.querySelector('#upload-image') ||
      findTabElement(['Price, Stock and Shipping Information', 'Price, Stock & Shipping', 'Product Description', 'Additional Description'])
    );
    const hasSkuOrMrp = Boolean(
      findControlByLabels(['Seller SKU ID', 'Your selling price', 'MRP'], ['input[name*="sku" i]', 'input[name*="mrp" i]'])
    );
    return hasUploadOrTabs || hasSkuOrMrp;
  };

  // Mode A: Attach Multi-Row Bulk Workbook (.xlsx / .csv) STRICTLY into Flipkart's real Bulk Spreadsheet dropzone (NEVER "Upload Front View" image input!)
  const tryUploadBulkWorkbookFile = async () => {
    if (d.bulkMode !== 'bulk_sheet' || !d.bulkFileBase64 || typeof DataTransfer === 'undefined') return false;
    // CRITICAL GUARD: NEVER inject an Excel/CSV file on "Select Vertical For Your Product" (prevents invalid JPG/PNG error!)
    if (isOnSelectVerticalScreen()) return false;

    const pageTxt = (document.body?.innerText || '').toLowerCase();
    const isBulkUploadSurface =
      /upload\\s+bulk|upload\\s+catalog|upload\\s+file|upload\\s+template|upload\\s+excel|upload\\s+sheet|drag\\s+and\\s+drop.*(?:xls|csv|file|sheet)|bulk\\s+listing|download\\s+template/i.test(pageTxt) &&
      !/select\\s+vertical\\s+for\\s+your\\s+product|upload\\s+front\\s+view/i.test(pageTxt);
    if (!isBulkUploadSurface) return false;

    // ONLY select spreadsheet/CSV file inputs — explicitly reject any accept*="image" input!
    const bulkInput = Array.from(document.querySelectorAll('input[type="file"]')).find((fi) => {
      if (fi.id === 'upload-image') return false;
      const acc = (fi.getAttribute('accept') || '').toLowerCase();
      if (acc.includes('image') || acc.includes('jpg') || acc.includes('jpeg') || acc.includes('png')) return false;
      const ctx = ((fi.closest('section, form, div')?.textContent) || '').toLowerCase();
      if (ctx.includes('upload front view') || ctx.includes('select vertical')) return false;
      return acc.includes('xls') || acc.includes('csv') || acc.includes('sheet') || acc.includes('spreadsheet') || acc === '' || acc === '*/*';
    });
    if (!bulkInput) return false;

    try {
      logStep('Mode A Bulk: Injecting ' + d.bulkFileName + ' (' + d.batchTotal + ' rows) into Flipkart Bulk Upload Dropzone...');
      const bin = atob(d.bulkFileBase64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      const file = new File([arr], d.bulkFileName, { type: d.bulkFileMime });
      const dt = new DataTransfer();
      dt.items.add(file);
      bulkInput.files = dt.files;
      bulkInput.dispatchEvent(new Event('input', { bubbles: true }));
      bulkInput.dispatchEvent(new Event('change', { bubbles: true }));

      // Also dispatch synthetic Drop event on nearest dropzone container for React dropzone compatibility
      const dropzone = bulkInput.closest('[class*="drop" i], [class*="upload" i], [role="button"], form, section') || bulkInput.parentElement;
      if (dropzone && typeof DragEvent !== 'undefined') {
        try {
          dropzone.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: dt }));
          dropzone.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
          dropzone.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
        } catch (_) {}
      }
      await sleep(1200);

      // Click ONLY an explicit Bulk Upload/Submit button — NEVER "Upload Front View"!
      const submitBtn = findVisibleByRegex(/^\\s*(upload\\s+bulk\\s+file|upload\\s+file|upload\\s+catalog|submit\\s+bulk|upload\\s+sheet|submit|upload)\\s*$/i, 'button, [role="button"]');
      let confirmedUpload = false;
      if (submitBtn && !submitBtn.disabled && submitBtn.getAttribute('aria-disabled') !== 'true') {
        const sTxt = (submitBtn.textContent || '').toLowerCase();
        if (!sTxt.includes('front view') && !sTxt.includes('image')) {
          clickClickable(submitBtn);
          confirmedUpload = await waitForRealQcConfirmation(6500);
        }
      }
      if (confirmedUpload) {
        logStep('Bulk Catalog Uploaded ✅ (' + d.batchTotal + ' rows confirmed by Flipkart)');
        if (window.FlipkartPortalBridge && window.FlipkartPortalBridge.onAutoFillProgress) {
          window.FlipkartPortalBridge.onAutoFillProgress(d.batchTotal, 4, d.sku || '', 'Bulk File Uploaded (' + d.batchTotal + ' rows)', 0, true);
        }
      } else {
        logStep('Bulk File Attached (' + d.bulkFileName + ') — Waiting for Flipkart confirmation');
      }
      return true;
    } catch (_) {
      return false;
    }
  };

  // AUTO-NAVIGATOR FROM "ALL LISTINGS" -> "SELECT VERTICAL" -> "SELECT BRAND" -> "CREATE NEW LISTING" / BULK UPLOAD:
  const autoNavigateToFiveTabForm = async () => {
    const doneSteps = {
      clickedAddNew: false,
      clickedModeChoice: false,
      selectedVerticalCardAt: 0,
      searchedVertical: false,
      clickedSelectBrand: false,
      checkedBrand: false,
      clickedCreateNew: false,
      uploadedBulkFile: false,
    };

    const startTime = Date.now();
    // Stay active across modal dismissal, vertical selection, brand check & bulk sheet upload (never quit early!)
    while (Date.now() - startTime < 600000) {
      await waitIfPaused();
      // ALWAYS dismiss "List listings in bulk with 3 steps" (× / Next -> Done), "A new way to add your variants!" ("Continue") & Tutorial ("✕") modals FIRST!
      if (await dismissKnownFlipkartModals()) {
        continue;
      }

      // Gated Brand Guard: pause & alert immediately if Flipkart shows Gated Brand
      const liveText = (document.body?.innerText || '').toLowerCase();
      if (/gated\\s+brand|apply\\s+for\\s+brand\\s+approval|brand\\s+approval\\s+is\\s+required/i.test(liveText)) {
        window.__alAutopilotPaused = true;
        const alertMsg = 'Gated Brand detected for "' + d.brand + '" — Autopilot paused. Enter an approved brand & resume.';
        logStep('⚠ ' + alertMsg);
        if (window.FlipkartPortalBridge && window.FlipkartPortalBridge.onGatedBrandAlert) {
          window.FlipkartPortalBridge.onGatedBrandAlert(d.brand || '', alertMsg);
        }
        await waitIfPaused();
      }

      // Mode A: Attach Bulk Workbook ONLY when on the real Bulk Upload surface (never on Select Vertical!)
      if (d.bulkMode === 'bulk_sheet' && !doneSteps.uploadedBulkFile) {
        const uploaded = await tryUploadBulkWorkbookFile();
        if (uploaded) {
          doneSteps.uploadedBulkFile = true;
          window.__alFiveTabEngineRunning = false;
          return;
        }
      }

      // Mode B / Mode C: Real 5-Tab Form Mounted
      if (d.bulkMode !== 'bulk_sheet' && hasListingFormMounted()) {
        logStep('5-Tab Listing Form Mounted (' + d.batchIndex + '/' + d.batchTotal + ') — Starting Auto-Fill...');
        await sleep(500);
        await runFiveTabAutomation();
        return;
      }

      // 1. After Brand Verified ("You can start selling under this brand"):
      //    Click "Create New Listing" / "Continue" (Single/Variant) OR "Upload Bulk File" / "Create New Listing" / "Continue" / "Download Template" (Bulk)
      if (!doneSteps.clickedCreateNew) {
        const onBrandVerifiedScreen =
          doneSteps.checkedBrand ||
          /you\\s+can\\s+start\\s+selling|brand\\s+is\\s+eligible|create\\s+new\\s+listing|enter\\s+brand\\s+name|select\\s+brand/i.test(liveText);

        if (d.bulkMode === 'bulk_sheet') {
          const bulkProceedBtn =
            findVisibleByRegex(/^\\s*(upload\\s+bulk\\s+file|upload\\s+file|create\\s+new\\s+listing|download\\s+template)\\s*$/i, 'button, a, span, div[role="button"]') ||
            (onBrandVerifiedScreen ? findVisibleByRegex(/^\\s*continue\\s*$/i, 'button, a, span, div[role="button"]') : null);
          if (bulkProceedBtn && !bulkProceedBtn.disabled && bulkProceedBtn.getAttribute('aria-disabled') !== 'true') {
            logStep('Nav 5/5 (Bulk): Clicking "' + (bulkProceedBtn.textContent || '').trim() + '"...');
            if (clickClickable(bulkProceedBtn)) {
              doneSteps.clickedCreateNew = true;
              await sleep(1300);
              continue;
            }
          }
        } else {
          const createBtn =
            findVisibleByRegex(/^\\s*create\\s+new\\s+listing\\s*$/i, 'button, a, span, div[role="button"]') ||
            (onBrandVerifiedScreen ? findVisibleByRegex(/^\\s*continue\\s*$/i, 'button, a, span, div[role="button"]') : null);
          if (createBtn && !createBtn.disabled && createBtn.getAttribute('aria-disabled') !== 'true') {
            logStep('Nav 5/5: Brand Verified — Clicking "' + (createBtn.textContent || 'Create New Listing').trim() + '"...');
            if (clickClickable(createBtn)) {
              doneSteps.clickedCreateNew = true;
              await sleep(1400);
              continue;
            }
          }
        }
      }

      // 2. "Enter Brand Name" Input + "Check Brand" button
      if (!doneSteps.checkedBrand) {
        const checkBrandBtn = findVisibleByRegex(/^\\s*check\\s+brand\\s*$/i, 'button, a, span, div[role="button"]')
          || findVisibleByRegex(/check\\s+brand/i, 'button, a, span, div[role="button"]');
        if (checkBrandBtn) {
          const brandInput = findControlByLabels(
            ['Enter Brand Name', 'Enter Brand', 'Brand Name', 'Brand'],
            ['input[placeholder*="Enter Brand" i]', 'input[placeholder*="brand" i]', 'input[name*="brand" i]', 'input[type="text"]']
          );
          const brandToUse = (d.brand && d.brand.trim()) ? d.brand.trim() : 'Generic';
          if (brandInput && norm(brandInput.value) !== norm(brandToUse)) {
            logStep('Nav 4/5: Entering Brand "' + brandToUse + '" & Clicking "Check Brand"...');
            setNativeValue(brandInput, brandToUse, true);
            await sleep(400);
          } else {
            logStep('Nav 4/5: Clicking "Check Brand"...');
          }
          if (clickClickable(checkBrandBtn)) {
            doneSteps.checkedBrand = true;
            await sleep(1400);
            continue;
          }
        }
      }

      // 3. Bottom-Right Blue "Select Brand" button (click immediately once enabled after clicking a Vertical card!)
      if (!doneSteps.clickedSelectBrand) {
        const selectBrandBtn = findVisibleByRegex(/^\\s*select\\s+brand\\s*$/i, 'button, a, span, div[role="button"]');
        if (selectBrandBtn && !selectBrandBtn.disabled && selectBrandBtn.getAttribute('aria-disabled') !== 'true') {
          const style = window.getComputedStyle(selectBrandBtn);
          const looksEnabled = parseFloat(style.opacity || '1') > 0.65 && style.pointerEvents !== 'none';
          if (looksEnabled) {
            logStep('Nav 3/5: Vertical Selected — Clicking Blue "Select Brand"...');
            if (clickClickable(selectBrandBtn)) {
              doneSteps.clickedSelectBrand = true;
              await sleep(1100);
              continue;
            }
          }
        }
      }

      // 4. "Select Vertical For Your Product" Screen:
      //    STRICT RULE: NEVER touch "Upload Front View" (causes invalid image format error)!
      //    Priority 1: Click matching vertical card DIRECTLY under "Your Verticals" (e.g. Toners, Lubricants, Ayurvedic)
      //    Priority 2: Type into right-hand search input ("Enter Product Name, Brand, Flipkart URL here") ONLY if no Your Verticals card exists
      const verticalRetryReady = !doneSteps.selectedVerticalCardAt || (Date.now() - doneSteps.selectedVerticalCardAt > 3000 && !doneSteps.clickedSelectBrand);
      if (isOnSelectVerticalScreen() && verticalRetryReady) {
        const rawQuery = ((d.verticalQuery || '') + ' ' + (d.category || '') + ' ' + (d.title || '')).toLowerCase();
        const queryTokens = rawQuery
          .split(/[^a-z0-9]+/)
          .filter((w) => w.length >= 3 && !/^(the|and|for|with|pack|general|marketplace|catalog|new|best|premium|pro)$/.test(w));

        // Smart vertical synonym boosts for common Flipkart seller verticals (Toners, Lubricants, Ayurvedic, etc.)
        const boostWords = [];
        if (/toner|mist|serum|face|skin|rose|cleanser|glow/.test(rawQuery)) boostWords.push('toner', 'toners', 'skin');
        if (/lubricant|gel|glide|intimate|massage|lube/.test(rawQuery)) boostWords.push('lubricant', 'lubricants');
        if (/ayurved|herbal|oil|booster|capsule|churna|tablet|wellness|kesar|shilajit|ashwagandha|stamina|vitality|hair\\s*oil|body\\s*oil/.test(rawQuery)) {
          boostWords.push('ayurvedic', 'ayurveda', 'herbal', 'oil', 'lubricants');
        }

        const isExcludedCardText = (tl) =>
          /select\\s+vertical|your\\s+verticals|upload\\s+front\\s+view|enter\\s+product\\s+name|select\\s+brand|search|add\\s+listing|add\\s+single|add\\s+bulk|how\\s+to|back|cancel|next|continue|home|all\\s+listings|invalid\\s+format|jpg|png|3\\s+steps|listings\\s+in\\s+bulk|browse\\s+verticals|recently\\s+used/i.test(tl);

        // Locate "Your Verticals" heading and inspect cards visually under it first
        const yourVertHeading = findVisibleByRegex(/^\\s*your\\s+verticals\\s*$/i, 'h1, h2, h3, h4, h5, div, span, p, label');
        const headingRect = yourVertHeading ? yourVertHeading.getBoundingClientRect() : null;
        const yourVertScope = yourVertHeading
          ? (yourVertHeading.closest('section, [class*="vertical" i], [class*="card" i], [class*="panel" i]') || yourVertHeading.parentElement || document)
          : document;

        const collectCards = (root) => Array.from(root.querySelectorAll('div, li, button, a, span, p')).filter((el) => {
          if (!isVisible(el) || el.children.length > 5) return false;
          if (el.closest('input, textarea, select')) return false;
          const t = (el.textContent || '').replace(/\\s+/g, ' ').trim();
          if (t.length < 3 || t.length > 55) return false;
          const tl = t.toLowerCase();
          if (isExcludedCardText(tl)) return false;
          const rect = el.getBoundingClientRect();
          if (rect.top < 110 || rect.width < 48 || rect.height < 20 || rect.height > 150) return false;
          // Exclude anything inside the "Upload Front View" panel
          const parentTxt = ((el.closest('section, [class*="upload" i], [class*="front" i]')?.textContent) || '').toLowerCase();
          if (parentTxt.includes('upload front view')) return false;
          return true;
        });

        let yourVerticalCards = collectCards(yourVertScope);
        if (headingRect) {
          const underHeading = collectCards(document).filter((el) => {
            const r = el.getBoundingClientRect();
            return r.top >= headingRect.bottom - 6 && r.top <= headingRect.bottom + 360 && r.left >= Math.max(0, headingRect.left - 40) && r.left <= headingRect.right + 420;
          });
          if (underHeading.length > yourVerticalCards.length) yourVerticalCards = underHeading;
        }
        const allCards = yourVerticalCards.length > 0 ? yourVerticalCards : collectCards(document);

        let bestCard = null;
        let bestScore = 0;
        for (const card of allCards) {
          const tl = (card.textContent || '').replace(/\\s+/g, ' ').trim().toLowerCase();
          let score = 0;
          for (const tok of queryTokens) {
            if (tl === tok) score += 12;
            else if (tl.includes(tok) || tok.includes(tl)) score += 5;
          }
          for (const bw of boostWords) {
            if (tl === bw) score += 10;
            else if (tl.includes(bw) || bw.includes(tl)) score += 6;
          }
          if (score > bestScore) {
            bestScore = score;
            bestCard = card;
          }
        }

        // Priority 1A: Click exact/synonym-matched vertical card directly under "Your Verticals"
        // Priority 1B: If "Your Verticals" cards are visible (e.g. Toners, Lubricants, Ayurvedic), click the first vertical card directly!
        const targetVerticalCard =
          (bestCard && bestScore > 0)
            ? bestCard
            : (yourVerticalCards.length > 0 ? yourVerticalCards[0] : null);

        if (targetVerticalCard) {
          // Prefer clicking the closest interactive card wrapper if the match is an inner label
          const clickableCard = targetVerticalCard.closest('button, a, li, [role="button"], [tabindex], [class*="vertical" i], [class*="card" i]') || targetVerticalCard;
          const labelTxt = (targetVerticalCard.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 32);
          logStep('Nav 3/5: Clicking Vertical Card "' + labelTxt + '" under Your Verticals...');
          if (clickClickable(clickableCard)) {
            doneSteps.selectedVerticalCardAt = Date.now();
            await sleep(850);
            continue;
          }
        }

        // Priority 2: Type into right-hand search box ONLY when no Your Verticals card was clickable
        if (!doneSteps.searchedVertical) {
          const searchBox =
            document.querySelector('input[placeholder*="Enter Product Name" i]') ||
            document.querySelector('input[placeholder*="Flipkart URL" i]') ||
            document.querySelector('input[placeholder*="vertical" i]') ||
            document.querySelector('input[placeholder*="category" i]') ||
            document.querySelector('input[placeholder*="search" i][type="text"]') ||
            document.querySelector('input[type="search"]');

          if (searchBox && isVisible(searchBox)) {
            const query = (d.verticalQuery || d.title || 'Ayurvedic').trim().slice(0, 40);
            logStep('Nav 3/5: Searching Vertical "' + query + '" in right-hand search bar...');
            setNativeValue(searchBox, query, false);
            searchBox.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
            searchBox.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
            doneSteps.searchedVertical = true;
            await sleep(1100);
            continue;
          }
        }

        // Fallback after search results render
        if (doneSteps.searchedVertical && allCards.length > 0) {
          const fallbackCard = allCards.find((c) => {
            const r = c.getBoundingClientRect();
            return r.width >= 60 && r.height >= 24 && !/upload|image|jpg|png|invalid|format|error/i.test(c.textContent || '');
          });
          if (fallbackCard && clickClickable(fallbackCard)) {
            logStep('Nav 3/5: Selecting Vertical Card "' + (fallbackCard.textContent || '').trim().slice(0, 32) + '"...');
            doneSteps.selectedVerticalCardAt = Date.now();
            await sleep(850);
            continue;
          }
        }
      }

      // 5. Mode A -> "Add Bulk Listings" / "Add Listings in Bulk" OR Mode B/C -> "Add Single Listing" / "Add a Single Listing"
      if (!doneSteps.clickedModeChoice) {
        if (d.bulkMode === 'bulk_sheet') {
          const bulkBtn = findVisibleByRegex(/add\\s+(?:bulk\\s+listings?|listings?\\s+in\\s+bulk)/i, 'button, a, span, div, li');
          if (bulkBtn) {
            logStep('Nav 2/5 (Mode A Bulk): Clicking "Add Bulk Listings"...');
            if (clickClickable(bulkBtn)) {
              doneSteps.clickedModeChoice = true;
              await sleep(1200);
              continue;
            }
          }
        } else {
          const singleBtn = findVisibleByRegex(/add\\s+(?:a\\s+)?single\\s+listing/i, 'button, a, span, div, li');
          if (singleBtn) {
            logStep('Nav 2/5: Clicking "Add Single Listing"...');
            if (clickClickable(singleBtn)) {
              doneSteps.clickedModeChoice = true;
              await sleep(1200);
              continue;
            }
          }
        }
      }

      // 6. All Listings Page: Top-Right Blue "Add Listing" / "Add New Listing" Button
      if (!doneSteps.clickedAddNew) {
        const addNewBtn = findVisibleByRegex(/^\\s*add\\s+(?:new\\s+)?listing\\s*$/i, 'button, a, span, div[role="button"]')
          || findVisibleByRegex(/add\\s+(?:new\\s+)?listing/i, 'button, a, span, div[role="button"]');
        if (addNewBtn) {
          logStep('Nav 1/5: Clicking "Add Listing" on All Listings...');
          if (clickClickable(addNewBtn)) {
            doneSteps.clickedAddNew = true;
            await sleep(1200);
            continue;
          }
        }
      }

      await sleep(750);
    }

    window.__alFiveTabEngineRunning = false;
  };

  autoNavigateToFiveTabForm();
})();`;
}
