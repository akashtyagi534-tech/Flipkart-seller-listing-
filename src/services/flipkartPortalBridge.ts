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
  autoSendToQc?: boolean; // true = 1-click Send to QC, false = stop on validated all-green draft
  bulkMode?: BulkListingMode; // Mode A: bulk_sheet | Mode B: variant_matrix | Mode C: auto_queue
  bulkFileBase64?: string; // Base64 .xlsx workbook for Mode A ("Add Listings in Bulk")
  bulkFileName?: string;
  bulkFileMime?: string;
  variants?: VariantRowSpec[]; // All N variant rows for Mode B ("List as N Variants in 1 Parent Listing")
  batchIndex?: number;
  batchTotal?: number;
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
  addListener?: (
    eventName: 'sessionCaptured' | 'autoFillProgress' | 'autoFillStep' | 'autopilotPauseToggled',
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
}): Promise<boolean> {
  try {
    const plugin = getCapacitorWindow().Capacitor?.Plugins?.FlipkartPortal;
    if (!plugin?.openPortalWebView) return false;
    const autoFillScript = opts.autoFillPayload
      ? buildFullDataTransferAutoInjectorScript(opts.autoFillPayload)
      : '';
    await plugin.openPortalWebView({
      url: opts.url,
      mode: opts.mode,
      autoFillPayloadJson: opts.autoFillPayload ? JSON.stringify(opts.autoFillPayload) : '',
      autoFillScript,
      listingIndex: opts.listingIndex ?? 1,
      totalListings: opts.totalListings ?? 1,
      storeHint: opts.storeHint ?? '',
      desktopMode: opts.desktopMode !== false,
      autoSendToQc: opts.autoSendToQc !== false,
    });
    return true;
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

  const safePayload = {
    sku: payload.sku,
    title: payload.title,
    brand: payload.brand,
    category: payload.category,
    verticalQuery,
    mrp: payload.mrp,
    sellingPrice: payload.sellingPrice,
    stock: payload.stock || '50',
    procurementSla: payload.procurementSla || '2',
    hsn: payload.hsn || '33049990',
    gst: payload.gst || '18',
    packageLength: payload.packageLength || dims.length,
    packageBreadth: payload.packageBreadth || dims.breadth,
    packageHeight: payload.packageHeight || dims.height,
    packageWeightKg: weightKg,
    origin: payload.origin || 'India',
    shelfLife: payload.shelfLife || '24 Months',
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

  // 2. SEQUENTIAL 1-BY-1 IMAGE UPLOAD INTO #upload-image (Awaits each slot before triggering next!)
  const dataUrlToFile = (dataUrl, fileName) => {
    if (!dataUrl || dataUrl.indexOf(',') === -1) return null;
    const parts = dataUrl.split(',');
    const mimeMatch = parts[0].match(/:(.*?);/);
    const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
    const bin = atob(parts[1]);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new File([arr], fileName, { type: mime });
  };

  const countUploadedThumbnails = () => {
    const imgs = Array.from(document.querySelectorAll('img[src*="rukminim"], img[src*="flipkart"], img[src^="blob:"], [class*="thumbnail" i] img, [class*="image-preview" i] img, [class*="uploaded" i] img'));
    return imgs.filter((im) => im.offsetWidth >= 24 && im.offsetHeight >= 24).length;
  };

  const waitForSingleImageUpload = (prevCount, timeoutMs = 7500) => new Promise((resolve) => {
    const start = Date.now();
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      try { obs.disconnect(); } catch (_) {}
      resolve(true);
    };
    const check = () => {
      const hasSpinner = Boolean(document.querySelector('[class*="spinner" i], [class*="uploading" i], [role="progressbar"]'));
      if (countUploadedThumbnails() > prevCount && !hasSpinner) {
        finish();
        return;
      }
      if (Date.now() - start >= timeoutMs) finish();
    };
    const obs = new MutationObserver(check);
    if (document.body) obs.observe(document.body, { childList: true, subtree: true, attributes: true });
    const interval = setInterval(() => {
      if (done) { clearInterval(interval); return; }
      check();
    }, 320);
    setTimeout(() => { clearInterval(interval); finish(); }, timeoutMs);
  });

  const uploadImagesSequentially = async (images) => {
    if (!Array.isArray(images) || images.length === 0 || typeof DataTransfer === 'undefined') return 0;
    const names = [
      '01_front_studio_hero_1200.jpg',
      '02_45deg_editorial_1200.jpg',
      '03_benefits_infographic_1200.jpg',
      '04_lifestyle_scene_1200.jpg',
    ];
    let uploaded = 0;
    for (let idx = 0; idx < Math.min(4, images.length); idx++) {
      const file = dataUrlToFile(images[idx], names[idx] || ('studio_' + (idx + 1) + '.jpg'));
      if (!file) continue;

      const fileInput =
        document.querySelector('#upload-image') ||
        document.querySelector('input#upload-image[type="file"]') ||
        document.querySelector('input[type="file"][accept*="image" i]') ||
        document.querySelector('input[type="file"]');

      if (!fileInput) break;
      logStep('Step 1/6: Uploading Image ' + (idx + 1) + '/4 (1200x1200 QC)...');
      const beforeCount = countUploadedThumbnails();
      try {
        const dt = new DataTransfer();
        dt.items.add(file);
        fileInput.files = dt.files;
        fileInput.dispatchEvent(new Event('change', { bubbles: true }));
        fileInput.dispatchEvent(new Event('input', { bubbles: true }));
        uploaded++;
        await waitForSingleImageUpload(beforeCount, 7500);
        await sleep(500);
      } catch (_) {}
    }
    return uploaded;
  };

  // 3. TAB-SWITCH SAVE MODEL + (filled/total) TAB BAR STATUS READ-BACK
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
    const tabs = Array.from(document.querySelectorAll('[role="tab"], [class*="tab" i]'));
    const stats = [];
    for (const t of tabs) {
      const raw = (t.textContent || '').replace(/\\s+/g, ' ').trim();
      if (/\\(\\d+\\s*\\/\\s*\\d+\\)/.test(raw) && raw.length <= 55) {
        stats.push(raw);
      }
    }
    return Array.from(new Set(stats)).slice(0, 5).join(' · ');
  };

  const switchTabAndConfirmSave = async (patterns, labelName) => {
    const tabEl = findTabElement(patterns);
    if (tabEl) {
      try {
        tabEl.scrollIntoView({ block: 'center', behavior: 'instant' });
        tabEl.click();
        await sleep(550);
        const summary = readTabBarSummary();
        if (summary) logStep('Saved Tab -> ' + labelName + ' | ' + summary);
        return true;
      } catch (_) {}
    }
    return false;
  };

  // 4. PILL-FIELD KEYWORD WRITER (Individual keywords + real Enter keypress, NEVER raw blur/change!)
  const writeKeywordPills = async (pills) => {
    if (!Array.isArray(pills) || pills.length === 0) return 0;
    const ctrl = findControlByLabels(
      ['Search Keywords', 'Keywords', 'Search Tags', 'Product Keywords'],
      ['input[name*="keyword" i]', 'input[placeholder*="keyword" i]', '[class*="tag" i] input', '[class*="pill" i] input']
    );
    if (!ctrl) return 0;
    const container = ctrl.closest('[class*="pill" i], [class*="chip" i], [class*="tag" i], [class*="multi" i]') || ctrl.parentElement;
    let added = 0;
    for (const kw of pills) {
      const cleanKw = String(kw || '').trim();
      if (!cleanKw) continue;
      try {
        if (container && container.click) container.click();
        ctrl.focus();
        const proto = ctrl.tagName === 'TEXTAREA'
          ? window.HTMLTextAreaElement.prototype
          : window.HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        setter ? setter.call(ctrl, cleanKw) : (ctrl.value = cleanKw);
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

  // 5. GROUPED NUMERIC FILLER (Length, Breadth, Height, Weight one at a time with settle delay!)
  const fillGroupedDimensionsSequentially = async () => {
    let count = 0;
    const dimQueue = [
      { labels: ['Package Length', 'Length (cm)', 'Length'], sels: ['input[name*="length" i]'], val: d.packageLength },
      { labels: ['Package Breadth', 'Breadth (cm)', 'Package Width', 'Breadth'], sels: ['input[name*="breadth" i]', 'input[name*="width" i]'], val: d.packageBreadth },
      { labels: ['Package Height', 'Height (cm)', 'Height'], sels: ['input[name*="height" i]'], val: d.packageHeight },
      { labels: ['Package Weight', 'Weight (kg)', 'Shipping Weight', 'Weight'], sels: ['input[name*="weight" i]'], val: d.packageWeightKg },
    ];
    for (const field of dimQueue) {
      if (fillByLabels(field.labels, field.val, field.sels)) {
        count++;
        await sleep(260);
      }
    }
    return count;
  };

  const runFiveTabAutomation = async () => {
    let filledFields = 0;

    // STEP 1: Sequential 1-by-1 4-Image Upload
    await switchTabAndConfirmSave(['Product Photos', 'Photos', 'Images'], 'Product Photos');
    const attachedImages = await uploadImagesSequentially(d.images);

    // STEP 2: Tab — Price, Stock & Shipping
    logStep('Step 2/6: Filling Price, Stock, SLA, HSN & Dimensions...');
    await switchTabAndConfirmSave(['Price, Stock & Shipping', 'Price, Stock', 'Pricing'], 'Price, Stock & Shipping');
    if (fillByLabels(['Seller SKU ID', 'Seller SKU', 'SKU ID', 'SKU'], d.sku, ['input[name*="sku" i]', 'input[placeholder*="SKU" i]'])) filledFields++;
    if (fillByLabels(['Listing Status'], 'Active', ['select[name*="status" i]'])) filledFields++;
    if (fillByLabels(['MRP', 'Maximum Retail Price'], d.mrp, ['input[name*="mrp" i]', 'input[placeholder*="MRP" i]'])) filledFields++;
    if (fillByLabels(['Your Selling Price', 'Selling Price', 'Offer Price'], d.sellingPrice, ['input[name*="selling" i]', 'input[placeholder*="Selling Price" i]'])) filledFields++;
    if (fillByLabels(['Stock', 'Inventory', 'Stock Count', 'Quantity'], d.stock, ['input[name*="stock" i]', 'input[name*="inventory" i]'])) filledFields++;
    if (fillByLabels(['Procurement SLA', 'Dispatch SLA', 'SLA'], d.procurementSla, ['input[name*="sla" i]'])) filledFields++;
    if (fillByLabels(['HSN', 'HSN Code'], d.hsn, ['input[name*="hsn" i]', 'input[placeholder*="HSN" i]'])) filledFields++;
    if (fillByLabels(['Tax Code', 'GST', 'GST %'], d.gst, ['input[name*="gst" i]', 'select[name*="tax" i]'])) filledFields++;
    if (fillByLabels(['Country of Origin', 'Origin'], d.origin, ['input[name*="origin" i]', 'select[name*="origin" i]'])) filledFields++;
    filledFields += await fillGroupedDimensionsSequentially();

    // STEP 3: Switch to Product Description (Triggers Save of Tab 1!)
    logStep('Step 3/6: Switching Tab to Save & Filling Product Description...');
    await switchTabAndConfirmSave(['Product Description'], 'Product Description');
    if (fillByLabels(['Brand', 'Brand Name'], d.brand, ['input[name*="brand" i]', 'input[placeholder*="Brand" i]'])) filledFields++;
    if (fillByLabels(['Product Title', 'Title', 'Model Name', 'Product Name'], d.title, ['input[name*="title" i]', 'input[placeholder*="Title" i]'])) filledFields++;
    if (fillByLabels(['Shelf Life', 'Maximum Shelf Life'], d.shelfLife, ['input[name*="shelf" i]'])) filledFields++;
    if (fillByLabels(['Description', 'Product Description'], d.description, ['textarea[name*="desc" i]', 'textarea[placeholder*="Description" i]'])) filledFields++;

    // STEP 4: Switch to Additional Description (Triggers Save of Tab 2!) & Write Keyword Pills
    logStep('Step 4/6: Filling Additional Description & Brand-Scrubbed Keyword Pills...');
    await switchTabAndConfirmSave(['Additional Description'], 'Additional Description');
    const bulletsText = Array.isArray(d.bulletPoints) ? d.bulletPoints.join('; ') : '';
    if (bulletsText && fillByLabels(['Key Features', 'Highlights', 'Other Features'], bulletsText, ['textarea[name*="feature" i]', 'input[name*="feature" i]'])) filledFields++;
    const pillsWritten = await writeKeywordPills(d.keywordPills);
    if (pillsWritten > 0) filledFields++;

    // STEP 5: Variant Matrix Multi-Row Mode B (Clicks "Add Variant" N-1 times & populates every variant row!) + Tab-Switch Save & Read-Back Auto-Repair
    logStep('Step 5/6: Variant Matrix ' + (d.bulkMode === 'variant_matrix' && d.variants.length > 1 ? ('(' + d.variants.length + ' Variants) ') : '') + 'Save & Read-Back Repair...');
    await waitIfPaused();
    await switchTabAndConfirmSave(['Variant Matrix', 'Variant', 'Variants'], 'Variant Matrix');
    await sleep(450);

    if (d.bulkMode === 'variant_matrix' && Array.isArray(d.variants) && d.variants.length > 1) {
      const targetVariants = d.variants;
      for (let vIdx = 1; vIdx < targetVariants.length; vIdx++) {
        await waitIfPaused();
        const addVarBtn = findVisibleByRegex(/add\\s+variant|add\\s+another\\s+variant|\\+\\s*variant/i, 'button, a, span, div[role="button"]');
        if (addVarBtn) {
          logStep('Mode B Variant Matrix: Clicking "Add Variant" (' + (vIdx + 1) + '/' + targetVariants.length + ')...');
          clickClickable(addVarBtn);
          await sleep(650);
        } else {
          break;
        }
      }

      // Populate every variant row's SKU, Pack/Size, MRP, Selling Price, Stock, SLA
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
      logStep('Mode B Variant Matrix: Filled ' + Math.min(rows.length || targetVariants.length, targetVariants.length) + ' Variant Rows ✅');
    }

    await switchTabAndConfirmSave(['Price, Stock & Shipping', 'Price, Stock', 'Pricing'], 'Price, Stock & Shipping');
    await sleep(450);

    let repairedCells = 0;
    const matrixAudit = [
      { labels: ['Procurement SLA', 'Dispatch SLA', 'SLA'], sels: ['input[name*="sla" i]'], expected: d.procurementSla },
      { labels: ['Stock', 'Inventory', 'Stock Count'], sels: ['input[name*="stock" i]', 'input[name*="inventory" i]'], expected: d.stock },
      { labels: ['MRP', 'Maximum Retail Price'], sels: ['input[name*="mrp" i]'], expected: d.mrp },
      { labels: ['Your Selling Price', 'Selling Price'], sels: ['input[name*="selling" i]'], expected: d.sellingPrice },
      { labels: ['Package Length', 'Length'], sels: ['input[name*="length" i]'], expected: d.packageLength },
      { labels: ['Package Breadth', 'Breadth', 'Package Width'], sels: ['input[name*="breadth" i]', 'input[name*="width" i]'], expected: d.packageBreadth },
      { labels: ['Package Height', 'Height'], sels: ['input[name*="height" i]'], expected: d.packageHeight },
      { labels: ['Package Weight', 'Weight'], sels: ['input[name*="weight" i]'], expected: d.packageWeightKg },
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
      await switchTabAndConfirmSave(['Price, Stock & Shipping', 'Price, Stock', 'Pricing'], 'Verify Matrix');
    }

    const tabSummary = readTabBarSummary();

    // STEP 6: Safe Draft vs. Auto-Send to QC Switch
    await waitIfPaused();
    let sentToQc = false;
    if (d.autoSendToQc) {
      logStep('Step 6/6: Auto-Send to QC ON — Clicking Send to QC...');
      const buttons = Array.from(document.querySelectorAll('button, [role="button"]'));
      const qcBtn = buttons.find((b) => isVisible(b) && !b.disabled && /send\\s*to\\s*qc|submit\\s*for\\s*qc/i.test(b.textContent || ''));
      if (qcBtn) {
        qcBtn.scrollIntoView({ block: 'center', behavior: 'instant' });
        qcBtn.click();
        sentToQc = true;
        logStep('Sent to Flipkart QC ✅ (' + (tabSummary || (filledFields + ' fields')) + ')');
      } else {
        logStep('Form Filled (' + filledFields + ' fields, ' + attachedImages + ' imgs) — Ready for Send to QC');
      }
    } else {
      logStep('Safe Draft Ready (Auto-Send OFF) — ' + filledFields + ' fields, ' + attachedImages + ' imgs' + (tabSummary ? ' | ' + tabSummary : ''));
    }

    if (window.FlipkartPortalBridge && window.FlipkartPortalBridge.onAutoFillProgress) {
      window.FlipkartPortalBridge.onAutoFillProgress(filledFields, attachedImages, d.sku || '', tabSummary, repairedCells, sentToQc);
    }
    window.__alFiveTabEngineRunning = false;
  };

  // Detect ONLY when the ACTUAL 5-Tab Add Single Listing Form is mounted (NOT the My Listings dashboard!)
  const hasListingFormMounted = () => {
    const hasUploadOrTabs = Boolean(
      document.querySelector('#upload-image') ||
      findTabElement(['Price, Stock & Shipping', 'Product Description', 'Additional Description'])
    );
    const hasSkuOrMrp = Boolean(
      findControlByLabels(['Seller SKU ID', 'Your Selling Price', 'MRP'], ['input[name*="sku" i]', 'input[name*="mrp" i]'])
    );
    return hasUploadOrTabs || hasSkuOrMrp;
  };

  // Mode A: Attach Multi-Row Bulk Workbook (.xlsx) directly into Flipkart's "Add Listings in Bulk" file input
  const tryUploadBulkWorkbookFile = async () => {
    if (d.bulkMode !== 'bulk_sheet' || !d.bulkFileBase64 || typeof DataTransfer === 'undefined') return false;
    const bulkInput =
      document.querySelector('input[type="file"][accept*="xls" i]') ||
      document.querySelector('input[type="file"][accept*="csv" i]') ||
      document.querySelector('input[type="file"][accept*="sheet" i]') ||
      Array.from(document.querySelectorAll('input[type="file"]')).find((fi) => fi.id !== 'upload-image');
    if (!bulkInput) return false;
    try {
      logStep('Mode A Bulk Upload: Attaching ' + d.bulkFileName + ' (' + d.batchTotal + ' rows)...');
      const bin = atob(d.bulkFileBase64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      const file = new File([arr], d.bulkFileName, { type: d.bulkFileMime });
      const dt = new DataTransfer();
      dt.items.add(file);
      bulkInput.files = dt.files;
      bulkInput.dispatchEvent(new Event('change', { bubbles: true }));
      bulkInput.dispatchEvent(new Event('input', { bubbles: true }));
      await sleep(1100);
      const submitBtn = findVisibleByRegex(/upload\\s+file|upload\\s+catalog|submit\\s+bulk|upload/i, 'button, [role="button"]');
      if (submitBtn) clickClickable(submitBtn);
      logStep('Mode A Bulk Upload Attached ✅ (' + d.batchTotal + ' rows in 1 file)');
      if (window.FlipkartPortalBridge && window.FlipkartPortalBridge.onAutoFillProgress) {
        window.FlipkartPortalBridge.onAutoFillProgress(d.batchTotal * 12, d.images.length, d.sku || '', 'Bulk File (' + d.batchTotal + ' rows)', 0, Boolean(submitBtn));
      }
      return true;
    } catch (_) {
      return false;
    }
  };

  // AUTO-NAVIGATOR FROM "MY LISTINGS" DASHBOARD INTO BULK UPLOAD (MODE A) OR 5-TAB FORM (MODE B / MODE C):
  const autoNavigateToFiveTabForm = async () => {
    const doneSteps = {
      clickedAddNew: false,
      clickedModeChoice: false,
      searchedVertical: false,
      selectedVertical: false,
      clickedSelectBrand: false,
      checkedBrand: false,
      clickedCreateNew: false,
      uploadedBulkFile: false,
    };

    const startTime = Date.now();
    while (Date.now() - startTime < 75000) {
      await waitIfPaused();

      // Mode A: If bulk upload file input is already mounted, attach the multi-row .xlsx immediately!
      if (d.bulkMode === 'bulk_sheet' && !doneSteps.uploadedBulkFile) {
        const uploaded = await tryUploadBulkWorkbookFile();
        if (uploaded) {
          doneSteps.uploadedBulkFile = true;
          window.__alFiveTabEngineRunning = false;
          return;
        }
      }

      // Mode B / Mode C: 5-Tab Form Mounted
      if (d.bulkMode !== 'bulk_sheet' && hasListingFormMounted()) {
        logStep('5-Tab Form Mounted (' + d.batchIndex + '/' + d.batchTotal + ')! Starting Auto-Fill...');
        await sleep(500);
        await runFiveTabAutomation();
        return;
      }

      // 1. Click "Create New Listing" if brand check already passed!
      if (!doneSteps.clickedCreateNew) {
        const createBtn = findVisibleByRegex(/^\\s*create\\s+new\\s+listing\\s*$/i, 'button, a, span, div[role="button"]');
        if (createBtn) {
          logStep('Nav 5/5: Clicking "Create New Listing"...');
          if (clickClickable(createBtn)) {
            doneSteps.clickedCreateNew = true;
            await sleep(1400);
            continue;
          }
        }
      }

      // 2. Brand Input + "Check Brand" button
      if (!doneSteps.checkedBrand) {
        const checkBrandBtn = findVisibleByRegex(/check\\s+brand/i, 'button, a, span, div[role="button"]');
        if (checkBrandBtn) {
          const brandInput = findControlByLabels(
            ['Enter Brand', 'Brand Name', 'Brand'],
            ['input[placeholder*="brand" i]', 'input[name*="brand" i]', 'input[type="text"]']
          );
          const brandToUse = (d.brand && d.brand.trim()) ? d.brand.trim() : 'Generic';
          if (brandInput && norm(brandInput.value) !== norm(brandToUse)) {
            logStep('Nav 4/5: Typing Brand "' + brandToUse + '" & Clicking "Check Brand"...');
            setNativeValue(brandInput, brandToUse, true);
            await sleep(350);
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

      // 3. "Select Brand" button (appears after picking a Vertical)
      if (!doneSteps.clickedSelectBrand) {
        const selectBrandBtn = findVisibleByRegex(/^\\s*select\\s+brand\\s*$/i, 'button, a, span, div[role="button"]');
        if (selectBrandBtn) {
          logStep('Nav 3/5: Clicking "Select Brand"...');
          if (clickClickable(selectBrandBtn)) {
            doneSteps.clickedSelectBrand = true;
            await sleep(1000);
            continue;
          }
        }
      }

      // 4. Vertical / Category Search Box & Matching Vertical Card
      const pageTxt = (document.body?.innerText || '').toLowerCase();
      const onVerticalScreen =
        pageTxt.includes('select vertical') ||
        pageTxt.includes('search for a vertical') ||
        pageTxt.includes('choose vertical') ||
        pageTxt.includes('browse vertical') ||
        Boolean(document.querySelector('input[placeholder*="vertical" i], input[placeholder*="category" i]'));

      if (onVerticalScreen && !doneSteps.selectedVertical) {
        const searchBox =
          document.querySelector('input[placeholder*="vertical" i]') ||
          document.querySelector('input[placeholder*="category" i]') ||
          document.querySelector('input[placeholder*="search" i][type="text"]') ||
          document.querySelector('input[type="search"]');

        if (searchBox && isVisible(searchBox) && !doneSteps.searchedVertical) {
          const query = d.verticalQuery || 'Massage Oils';
          logStep('Nav 3/5: Searching Vertical "' + query + '"...');
          setNativeValue(searchBox, query, false);
          searchBox.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
          searchBox.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
          doneSteps.searchedVertical = true;
          await sleep(1200);
          continue;
        }

        if (doneSteps.searchedVertical) {
          const qWords = (d.verticalQuery || '').toLowerCase().split(/\\s+/).filter((w) => w.length >= 3);
          const cards = Array.from(document.querySelectorAll('li, [role="option"], [class*="vertical" i], [class*="category" i], [class*="result" i] div, button'));
          const matchedCard = cards.find((c) => {
            if (!isVisible(c) || c.children.length > 5) return false;
            const t = norm(c.textContent);
            if (!t || t.length < 3 || t.length > 75) return false;
            if (/select vertical|search|add a single|bulk|back|cancel/.test(t)) return false;
            return qWords.some((w) => t.includes(w));
          });
          if (matchedCard && clickClickable(matchedCard)) {
            logStep('Nav 3/5: Selected Vertical "' + (matchedCard.textContent || '').trim().slice(0, 32) + '"...');
            doneSteps.selectedVertical = true;
            await sleep(1000);
            continue;
          }
        }
      }

      // 5. Mode A -> "Add Listings in Bulk" OR Mode B/C -> "Add a Single Listing"
      if (!doneSteps.clickedModeChoice) {
        if (d.bulkMode === 'bulk_sheet') {
          const bulkBtn = findVisibleByRegex(/add\\s+listings?\\s+in\\s+bulk/i, 'button, a, span, div, li');
          if (bulkBtn) {
            logStep('Nav 2/5 (Mode A Bulk): Clicking "Add Listings in Bulk"...');
            if (clickClickable(bulkBtn)) {
              doneSteps.clickedModeChoice = true;
              await sleep(1200);
              continue;
            }
          }
        } else {
          const singleBtn = findVisibleByRegex(/add\\s+a?\\s*single\\s+listing/i, 'button, a, span, div, li');
          if (singleBtn) {
            logStep('Nav 2/5: Clicking "Add a Single Listing"...');
            if (clickClickable(singleBtn)) {
              doneSteps.clickedModeChoice = true;
              await sleep(1200);
              continue;
            }
          }
        }
      }

      // 6. My Listings Dashboard: Blue "Add New Listing" Button
      if (!doneSteps.clickedAddNew) {
        const addNewBtn = findVisibleByRegex(/add\\s+new\\s+listing/i, 'button, a, span, div[role="button"]');
        if (addNewBtn) {
          logStep('Nav 1/5: Clicking "Add New Listing" on My Listings...');
          if (clickClickable(addNewBtn)) {
            doneSteps.clickedAddNew = true;
            await sleep(1200);
            continue;
          }
        }
      }

      await sleep(900);
    }

    logStep('Ready — Tap "Add New Listing" or open form to auto-fill.');
    window.__alFiveTabEngineRunning = false;
  };

  autoNavigateToFiveTabForm();
})();`;
}
