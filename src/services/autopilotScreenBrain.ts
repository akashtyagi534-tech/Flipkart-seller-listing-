// Gemini AI Screen-Reading Decision Brain (Read -> Decide -> Act -> Verify)
// 1. Instant 0ms Fast-Rule Matcher for known Flipkart Seller Hub controls
// 2. Active Gemini 2.5 Flash JSON Vision/DOM fallback with multi-key 429 rotation
//    whenever an unfamiliar popup, vertical selector, or validation error appears.

export type AutopilotGoal =
  | 'OPEN_ADD_LISTING'
  | 'CHOOSE_BULK_OR_SINGLE'
  | 'SELECT_VERTICAL'
  | 'CHECK_BRAND'
  | 'UPLOAD_BULK_FILE'
  | 'UPLOAD_4_IMAGES'
  | 'FILL_PRICE_STOCK_SHIPPING'
  | 'FILL_DESCRIPTION_KEYWORDS'
  | 'FILL_VARIANTS'
  | 'SAVE_AND_NEXT'
  | 'SEND_TO_QC';

export interface ScreenNodeSnapshot {
  text: string;
  desc?: string;
  hint?: string;
  cls?: string;
  clickable: boolean;
  editable: boolean;
  scrollable?: boolean;
  bounds: [number, number, number, number];
  cx: number;
  cy: number;
}

export interface AutopilotDecision {
  action: 'TAP' | 'TYPE' | 'SCROLL' | 'WAIT' | 'DONE';
  targetText: string;
  boundsCenter?: [number, number];
  inputValue?: string;
  pressEnter?: boolean;
  nextGoal?: AutopilotGoal;
  source: 'fast-rule' | 'gemini-vision';
  reason: string;
}

export interface AutopilotScreenContext {
  goal: AutopilotGoal;
  mode: 'bulk_sheet' | 'variant_matrix' | 'auto_queue';
  brand: string;
  verticalQuery: string;
  sku: string;
  title: string;
  mrp: string;
  sellingPrice: string;
  stock: string;
  autoSendToQc: boolean;
  currentUrl?: string;
  batchIndex: number;
  batchTotal: number;
}

function normLabel(node: ScreenNodeSnapshot): string {
  return `${node.text || ''} ${node.desc || ''} ${node.hint || ''}`
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function findNodeMatching(
  nodes: ScreenNodeSnapshot[],
  regex: RegExp,
  opts?: { editableOnly?: boolean; clickablePreferred?: boolean }
): ScreenNodeSnapshot | null {
  const filtered = nodes.filter((n) => {
    if (opts?.editableOnly && !n.editable) return false;
    return regex.test(normLabel(n));
  });
  if (filtered.length === 0) return null;
  if (opts?.clickablePreferred) {
    const clickable = filtered.find((n) => n.clickable);
    if (clickable) return clickable;
  }
  return filtered[0];
}

/**
 * Step B1: Zero-Latency 0ms Fast-Rule Matcher for known Flipkart Seller Hub controls.
 */
export function matchFastFlipkartRule(
  nodes: ScreenNodeSnapshot[],
  ctx: AutopilotScreenContext
): AutopilotDecision | null {
  if (!Array.isArray(nodes) || nodes.length === 0) return null;

  // 1. "Create New Listing" after brand check succeeds
  const createNewBtn = findNodeMatching(nodes, /^create\s+new\s+listing$/i, { clickablePreferred: true });
  if (createNewBtn) {
    return {
      action: 'TAP',
      targetText: createNewBtn.text || 'Create New Listing',
      boundsCenter: [createNewBtn.cx, createNewBtn.cy],
      nextGoal: ctx.mode === 'bulk_sheet' ? 'UPLOAD_BULK_FILE' : 'UPLOAD_4_IMAGES',
      source: 'fast-rule',
      reason: 'Matched "Create New Listing" button',
    };
  }

  // 2. "Check Brand" & Brand Input
  const checkBrandBtn = findNodeMatching(nodes, /check\s+brand/i, { clickablePreferred: true });
  if (checkBrandBtn) {
    const brandInput = findNodeMatching(nodes, /brand|enter\s+brand/i, { editableOnly: true });
    const desiredBrand = (ctx.brand || 'Generic').trim();
    if (brandInput && (brandInput.text || '').trim().toLowerCase() !== desiredBrand.toLowerCase()) {
      return {
        action: 'TYPE',
        targetText: brandInput.hint || brandInput.text || 'Brand',
        boundsCenter: [brandInput.cx, brandInput.cy],
        inputValue: desiredBrand,
        pressEnter: false,
        nextGoal: 'CHECK_BRAND',
        source: 'fast-rule',
        reason: `Typing Brand "${desiredBrand}" before Check Brand`,
      };
    }
    return {
      action: 'TAP',
      targetText: checkBrandBtn.text || 'Check Brand',
      boundsCenter: [checkBrandBtn.cx, checkBrandBtn.cy],
      nextGoal: 'CHECK_BRAND',
      source: 'fast-rule',
      reason: 'Tapping "Check Brand" button',
    };
  }

  // 3. "Select Brand"
  const selectBrandBtn = findNodeMatching(nodes, /^select\s+brand$/i, { clickablePreferred: true });
  if (selectBrandBtn) {
    return {
      action: 'TAP',
      targetText: selectBrandBtn.text || 'Select Brand',
      boundsCenter: [selectBrandBtn.cx, selectBrandBtn.cy],
      nextGoal: 'CHECK_BRAND',
      source: 'fast-rule',
      reason: 'Tapping "Select Brand" button',
    };
  }

  // 4. Choose "Add Listings in Bulk" (Mode A) vs "Add a Single Listing" (Mode B / C)
  if (ctx.mode === 'bulk_sheet') {
    const bulkBtn = findNodeMatching(nodes, /add\s+listings?\s+in\s+bulk/i, { clickablePreferred: true });
    if (bulkBtn) {
      return {
        action: 'TAP',
        targetText: bulkBtn.text || 'Add Listings in Bulk',
        boundsCenter: [bulkBtn.cx, bulkBtn.cy],
        nextGoal: 'SELECT_VERTICAL',
        source: 'fast-rule',
        reason: 'Mode A (5-in-1 Bulk): Tapping "Add Listings in Bulk"',
      };
    }
  } else {
    const singleBtn = findNodeMatching(nodes, /add\s+a?\s*single\s+listing/i, { clickablePreferred: true });
    if (singleBtn) {
      return {
        action: 'TAP',
        targetText: singleBtn.text || 'Add a Single Listing',
        boundsCenter: [singleBtn.cx, singleBtn.cy],
        nextGoal: 'SELECT_VERTICAL',
        source: 'fast-rule',
        reason: 'Tapping "Add a Single Listing"',
      };
    }
  }

  // 5. My Listings Dashboard -> "Add New Listing"
  const addNewBtn = findNodeMatching(nodes, /add\s+new\s+listing/i, { clickablePreferred: true });
  if (addNewBtn) {
    return {
      action: 'TAP',
      targetText: addNewBtn.text || 'Add New Listing',
      boundsCenter: [addNewBtn.cx, addNewBtn.cy],
      nextGoal: 'CHOOSE_BULK_OR_SINGLE',
      source: 'fast-rule',
      reason: 'Tapping "Add New Listing" on My Listings dashboard',
    };
  }

  // 6. Vertical search box
  const verticalInput = findNodeMatching(nodes, /search.*vertical|vertical|category/i, { editableOnly: true });
  if (verticalInput && ctx.goal === 'SELECT_VERTICAL') {
    const q = (ctx.verticalQuery || 'Massage Oils').trim();
    if ((verticalInput.text || '').trim().toLowerCase() !== q.toLowerCase()) {
      return {
        action: 'TYPE',
        targetText: verticalInput.hint || 'Search Vertical',
        boundsCenter: [verticalInput.cx, verticalInput.cy],
        inputValue: q,
        pressEnter: true,
        nextGoal: 'SELECT_VERTICAL',
        source: 'fast-rule',
        reason: `Searching Vertical "${q}"`,
      };
    }
  }

  // 7. Send to QC (only when Auto-Send to QC is ON and goal is SEND_TO_QC)
  if (ctx.autoSendToQc && ctx.goal === 'SEND_TO_QC') {
    const qcBtn = findNodeMatching(nodes, /send\s+to\s+qc|submit\s+for\s+qc/i, { clickablePreferred: true });
    if (qcBtn) {
      return {
        action: 'TAP',
        targetText: qcBtn.text || 'Send to QC',
        boundsCenter: [qcBtn.cx, qcBtn.cy],
        nextGoal: 'SEND_TO_QC',
        source: 'fast-rule',
        reason: 'Auto-Send to QC ON: Tapping "Send to QC"',
      };
    }
  }

  // 8. Save and Go Back / Next / Save buttons during SAVE_AND_NEXT
  if (ctx.goal === 'SAVE_AND_NEXT') {
    const saveNextBtn = findNodeMatching(nodes, /^(save\s+and\s+go\s+back|save\s+&\s+continue|save|next)$/i, {
      clickablePreferred: true,
    });
    if (saveNextBtn) {
      return {
        action: 'TAP',
        targetText: saveNextBtn.text || 'Save',
        boundsCenter: [saveNextBtn.cx, saveNextBtn.cy],
        nextGoal: 'SEND_TO_QC',
        source: 'fast-rule',
        reason: `Tapping "${saveNextBtn.text}" to persist section`,
      };
    }
  }

  return null;
}

/**
 * Step B2: Gemini 2.5 Flash AI Screen-Reader Decision Fallback.
 * Called when an unfamiliar popup, vertical selector, dialog, or validation banner appears.
 * Automatically rotates across all saved Google Gemini API keys on 429 rate-limits.
 */
export async function decideNextAutopilotAction(
  nodes: ScreenNodeSnapshot[],
  ctx: AutopilotScreenContext,
  geminiApiKeys: string[]
): Promise<AutopilotDecision> {
  // 1. Instant 0ms rule match first
  const fastMatch = matchFastFlipkartRule(nodes, ctx);
  if (fastMatch) return fastMatch;

  const validKeys = geminiApiKeys.map((k) => k.trim()).filter(Boolean);
  if (validKeys.length === 0 || nodes.length === 0) {
    return {
      action: 'WAIT',
      targetText: '',
      source: 'fast-rule',
      reason: validKeys.length === 0
        ? 'Waiting for known Flipkart button (add Gemini Key for AI popup handling)'
        : 'Waiting for Flipkart screen controls to load...',
    };
  }

  // Compact node summary (max 45 interactive/labeled elements to stay ultra-fast & token-lean)
  const compactNodes = nodes.slice(0, 45).map((n) => ({
    t: n.text || n.desc || n.hint || '',
    ed: n.editable ? 1 : 0,
    cl: n.clickable ? 1 : 0,
    c: [n.cx, n.cy],
  }));

  const prompt = [
    `You are the Flipkart Seller Hub Accessibility Autopilot Brain.`,
    `Current Step Goal: ${ctx.goal}`,
    `Listing Mode: ${ctx.mode} (Item ${ctx.batchIndex} of ${ctx.batchTotal})`,
    `Product Context: Vertical="${ctx.verticalQuery}", Brand="${ctx.brand}", SKU="${ctx.sku}", MRP="${ctx.mrp}", SellingPrice="${ctx.sellingPrice}", Stock="${ctx.stock}", AutoSendToQC=${ctx.autoSendToQc}`,
    `Visible Screen Nodes (t=label, ed=editable, cl=clickable, c=[cx,cy]):`,
    JSON.stringify(compactNodes),
    `Return ONLY valid JSON: {"action":"TAP"|"TYPE"|"SCROLL"|"WAIT","targetText":"string","boundsCenter":[x,y],"inputValue":"string","pressEnter":false,"reason":"short reason"}`,
    `Pick the exact next UI action to advance this Flipkart listing (dismiss blocking popups, pick matching vertical, fill required field, or tap Next/Save).`,
  ].join('\n');

  for (let i = 0; i < validKeys.length; i++) {
    const key = validKeys[i];
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.1,
              responseMimeType: 'application/json',
            },
          }),
        }
      );

      if (resp.status === 429 || resp.status === 403) {
        continue; // Rotate to next Gemini key
      }
      if (!resp.ok) continue;

      const data = await resp.json();
      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const parsed = JSON.parse(rawText);
      const act = String(parsed.action || 'WAIT').toUpperCase();
      if (act === 'TAP' || act === 'TYPE' || act === 'SCROLL' || act === 'WAIT') {
        const bc =
          Array.isArray(parsed.boundsCenter) && parsed.boundsCenter.length === 2
            ? ([Number(parsed.boundsCenter[0]) || 0, Number(parsed.boundsCenter[1]) || 0] as [number, number])
            : undefined;
        return {
          action: act,
          targetText: String(parsed.targetText || ''),
          boundsCenter: bc,
          inputValue: parsed.inputValue !== undefined ? String(parsed.inputValue) : undefined,
          pressEnter: Boolean(parsed.pressEnter),
          source: 'gemini-vision',
          reason: String(parsed.reason || `Gemini AI chose ${act}`),
        };
      }
    } catch {
      // Try next key on transient parse/network error
    }
  }

  return {
    action: 'WAIT',
    targetText: '',
    source: 'fast-rule',
    reason: 'Waiting for Flipkart screen transition...',
  };
}
