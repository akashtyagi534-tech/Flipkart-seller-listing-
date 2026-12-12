// Unified Native Android Capacitor + Web Bridge for Embedded Flipkart Seller Hub WebView,
// Session/Cookie/CSRF Capture, Hardware Back Button Intercept, and Direct Portal Upload + Auto-Injector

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

export interface PortalAutoFillPayload {
  sku: string;
  title: string;
  brand: string;
  category: string;
  mrp: string;
  sellingPrice: string;
  stock: string;
  hsn: string;
  gst: string;
  weight: string;
  dimensions: string;
  origin: string;
  shelfLife: string;
  bulletPoints: string[];
  description: string;
  keywords: string;
  images: string[]; // All 4 generated base64 studio images (Front, Back, Side, Lifestyle)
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

interface NativeFlipkartPortalPlugin {
  openPortalWebView: (opts: {
    url: string;
    mode: 'login' | 'autofill';
    autoFillPayloadJson?: string;
    listingIndex?: number;
    totalListings?: number;
    storeHint?: string;
    desktopMode?: boolean;
  }) => Promise<{ opened: boolean; mode: string; desktopMode?: boolean }>;
  getCapturedSession: () => Promise<PortalSessionCapture>;
  verifySession: () => Promise<VerifySessionResult>;
  directPortalUpload: (opts: {
    endpointUrl: string;
    listingJson: string;
  }) => Promise<DirectPortalUploadResult>;
  clearSession: () => Promise<{ cleared: boolean }>;
  addListener?: (
    eventName: 'sessionCaptured' | 'autoFillProgress',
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
}): Promise<boolean> {
  try {
    const plugin = getCapacitorWindow().Capacitor?.Plugins?.FlipkartPortal;
    if (!plugin?.openPortalWebView) return false;
    await plugin.openPortalWebView({
      url: opts.url,
      mode: opts.mode,
      autoFillPayloadJson: opts.autoFillPayload ? JSON.stringify(opts.autoFillPayload) : '',
      listingIndex: opts.listingIndex ?? 1,
      totalListings: opts.totalListings ?? 1,
      storeHint: opts.storeHint ?? '',
      desktopMode: opts.desktopMode !== false,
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

export function subscribeNativePortalEvents(handlers: {
  onSessionCaptured?: (data: PortalSessionCapture) => void;
  onAutoFillProgress?: (data: { filledFields: number; attachedImages: number; sku: string }) => void;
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
            d as unknown as { filledFields: number; attachedImages: number; sku: string }
          )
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
 * Generates the MutationObserver-backed Flipkart Desktop Seller Hub Live Auto-Injector JS snippet
 * that waits until the desktop Add New Listing form inputs mount, then populates all catalog fields
 * AND attaches all 4 generated AI image blobs via DataTransfer.
 */
export function buildFullDataTransferAutoInjectorScript(payload: PortalAutoFillPayload): string {
  const safePayload = {
    ...payload,
    images: payload.images.slice(0, 4),
  };
  return `(() => {
  const d = ${JSON.stringify(safePayload)};
  const fill = (selectors, val) => {
    if (val === undefined || val === null || val === '') return false;
    for (const s of selectors) {
      const el = document.querySelector(s);
      if (el && !el.disabled && el.offsetParent !== null) {
        const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        setter ? setter.call(el, String(val)) : (el.value = String(val));
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        el.dispatchEvent(new Event('blur', { bubbles: true }));
        return true;
      }
    }
    return false;
  };
  const tryInject = () => {
    let filled = 0;
    if (fill(['input[name*="sku" i]', 'input[placeholder*="SKU" i]', 'input[id*="sku" i]'], d.sku)) filled++;
    if (fill(['input[name*="title" i]', 'input[placeholder*="Title" i]', 'input[placeholder*="Product Name" i]'], d.title)) filled++;
    if (fill(['input[name*="brand" i]', 'input[placeholder*="Brand" i]'], d.brand)) filled++;
    if (fill(['input[name*="mrp" i]', 'input[placeholder*="MRP" i]'], d.mrp)) filled++;
    if (fill(['input[name*="selling" i]', 'input[name*="price" i]', 'input[placeholder*="Selling Price" i]'], d.sellingPrice)) filled++;
    if (fill(['input[name*="stock" i]', 'input[name*="inventory" i]', 'input[placeholder*="Stock" i]'], d.stock)) filled++;
    if (fill(['input[name*="hsn" i]', 'input[placeholder*="HSN" i]'], d.hsn)) filled++;
    if (fill(['input[name*="gst" i]', 'input[name*="tax" i]'], d.gst)) filled++;
    if (fill(['input[name*="weight" i]'], d.weight)) filled++;
    if (fill(['textarea[name*="desc" i]', 'textarea[placeholder*="Description" i]'], d.description)) filled++;
    if (fill(['input[name*="keyword" i]', 'textarea[name*="keyword" i]'], d.keywords)) filled++;

    let attached = 0;
    const fileInputs = document.querySelectorAll('input[type="file"]');
    if (Array.isArray(d.images) && d.images.length > 0 && fileInputs.length > 0 && typeof DataTransfer !== 'undefined') {
      const dt = new DataTransfer();
      d.images.forEach((dataUrl, idx) => {
        if (!dataUrl || !dataUrl.includes(',')) return;
        const [meta, b64] = dataUrl.split(',');
        const mime = (meta.match(/:(.*?);/) || [])[1] || 'image/jpeg';
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        dt.items.add(new File([bytes], 'flipkart-studio-' + (idx + 1) + '.jpg', { type: mime }));
        attached++;
      });
      fileInputs.forEach((input) => {
        try {
          input.files = dt.files;
          input.dispatchEvent(new Event('change', { bubbles: true }));
          input.dispatchEvent(new Event('input', { bubbles: true }));
        } catch {}
      });
    }
    if (filled > 0 || attached > 0) {
      console.log('Auto-Lister Pro Max: Injected ' + filled + ' desktop fields + ' + attached + ' AI images for', d.sku);
      return true;
    }
    return false;
  };

  if (tryInject()) return;
  const observer = new MutationObserver(() => {
    if (tryInject()) observer.disconnect();
  });
  if (document.body) observer.observe(document.body, { childList: true, subtree: true });
  setTimeout(() => observer.disconnect(), 30000);
})();`;
}
