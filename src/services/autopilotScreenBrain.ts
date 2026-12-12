// Gemini AI Screen-Reading Decision Brain (Read -> Decide -> Act -> Verify @ 1.5s interval)
// 1. Instant 0ms Fast-Rule Matcher for exact video-verified Flipkart Seller Hub flow:
//    - Auto-dismiss "How to Create a Single Listing" YouTube modal (top-right X)
//    - Auto-dismiss "A new way to add your variants!" modal (bottom blue "Continue")
//    - Detect "Gated Brand" warning and immediately pause with user alert
//    - Exact "Add Listing" -> "Add Single Listing" / "Add Bulk Listings" -> Select Vertical -> Select Brand -> Check Brand -> Create New Listing
// 2. Active Gemini 2.5 Flash JSON Vision/DOM fallback with multi-key 429 rotation.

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
  action: 'TAP' | 'TYPE' | 'SCROLL' | 'WAIT' | 'PAUSE_ALERT' | 'DONE';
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
 * Step B1: Zero-Latency 0ms Fast-Rule Matcher for exact video-verified Flipkart Seller Hub controls & popups.
 */
export function matchFastFlipkartRule(
  nodes: ScreenNodeSnapshot[],
  ctx: AutopilotScreenContext
): AutopilotDecision | null {
  if (!Array.isArray(nodes) || nodes.length === 0) return null;

  const fullScreenText = nodes.map(normLabel).join(' | ');

  // 0. HIGHEST PRIORITY: Auto-Dismiss "List listings in bulk with 3 steps" walkthrough modal ->
  //    Tap top-right × close button immediately OR step through bottom-right blue Next -> Next -> Done!
  if (/listings?\s+in\s+bulk\s+with\s+3\s+steps|list\s+listings?\s+in\s+bulk|in\s+bulk\s+with\s+3\s+steps|step\s+[123]\s+of\s+3/i.test(fullScreenText)) {
    const closeX =
      findNodeMatching(nodes, /^(✕|×|✖|x|close|dismiss|skip)$/i, { clickablePreferred: true }) ||
      nodes
        .filter((n) => n.clickable && n.cy < 560 && n.cx > 450 && normLabel(n).length <= 10)
        .sort((a, b) => b.cx - a.cx)[0];
    if (closeX) {
      return {
        action: 'TAP',
        targetText: closeX.text || 'Close 3-Steps Modal (×)',
        boundsCenter: [closeX.cx, closeX.cy],
        source: 'fast-rule',
        reason: 'Auto-closing "List listings in bulk with 3 steps" modal (×)',
      };
    }
    const nextOrDoneBtn = findNodeMatching(nodes, /^(done|finish|got\s+it|next|continue|skip|ok)$/i, {
      clickablePreferred: true,
    });
    if (nextOrDoneBtn) {
      return {
        action: 'TAP',
        targetText: nextOrDoneBtn.text || 'Next',
        boundsCenter: [nextOrDoneBtn.cx, nextOrDoneBtn.cy],
        source: 'fast-rule',
        reason: `Stepping through "List listings in bulk with 3 steps" modal -> "${nextOrDoneBtn.text || 'Next'}"`,
      };
    }
  }

  // 0A. Auto-Dismiss Video-Verified Modal #1: "A new way to add your variants!" -> immediately tap blue "Continue" BEFORE any tab/form action!
  if (/a\s+new\s+way\s+to\s+add\s+your\s+variants|new\s+way\s+to\s+add.*variant/i.test(fullScreenText)) {
    const continueBtn = findNodeMatching(nodes, /^(continue|got\s+it|ok,?\s*got\s+it|okay)$/i, { clickablePreferred: true });
    if (continueBtn) {
      return {
        action: 'TAP',
        targetText: continueBtn.text || 'Continue',
        boundsCenter: [continueBtn.cx, continueBtn.cy],
        source: 'fast-rule',
        reason: 'Auto-dismissing "A new way to add your variants!" modal -> Continue',
      };
    }
  }

  // 0B. Auto-Dismiss Video-Verified Modal #2: "How to Create a Single Listing" YouTube/Tutorial Modal -> tap top-right X or Next/Done/Continue
  if (/how\s+to\s+create\s+a\s+single\s+listing|watch\s+video|quick\s+guide|tutorial/i.test(fullScreenText)) {
    const closeBtn =
      findNodeMatching(nodes, /^(✕|×|✖|x|close|dismiss|skip|done|next|continue|got\s+it)$/i, { clickablePreferred: true }) ||
      nodes
        .filter((n) => n.clickable && n.cy < 500 && n.cx > 450 && normLabel(n).length <= 12)
        .sort((a, b) => b.cx - a.cx)[0];
    if (closeBtn) {
      return {
        action: 'TAP',
        targetText: closeBtn.text || 'Close Tutorial Modal (✕)',
        boundsCenter: [closeBtn.cx, closeBtn.cy],
        source: 'fast-rule',
        reason: 'Auto-dismissing Flipkart tutorial modal (✕ / Next / Continue)',
      };
    }
  }

  // 0C. Gated Brand Guard: immediately pause & alert user if brand requires approval!
  if (/gated\s+brand|apply\s+for\s+brand\s+approval|brand\s+approval\s+is\s+required/i.test(fullScreenText)) {
    return {
      action: 'PAUSE_ALERT',
      targetText: 'Gated Brand',
      source: 'fast-rule',
      reason: `Gated Brand detected for "${ctx.brand}" — Autopilot paused so you can enter an approved/ungated brand.`,
    };
  }

  // 1. After Brand Verification: "Create New Listing" / "Continue" (Single/Variant) OR "Upload Bulk File" / "Create New Listing" / "Continue" / "Download Template" (Bulk)
  const onBrandVerifiedScreen = /you\s+can\s+start\s+selling|brand\s+is\s+eligible|brand\s+verified|select\s+brand/i.test(fullScreenText);
  if (ctx.mode === 'bulk_sheet') {
    const bulkProceedBtn =
      findNodeMatching(nodes, /^(upload\s+bulk\s+file|upload\s+file|download\s+template|create\s+new\s+listing)$/i, {
        clickablePreferred: true,
      }) ||
      (onBrandVerifiedScreen ? findNodeMatching(nodes, /^continue$/i, { clickablePreferred: true }) : null);
    if (bulkProceedBtn) {
      return {
        action: 'TAP',
        targetText: bulkProceedBtn.text || 'Upload Bulk File',
        boundsCenter: [bulkProceedBtn.cx, bulkProceedBtn.cy],
        nextGoal: 'UPLOAD_BULK_FILE',
        source: 'fast-rule',
        reason: `Brand verified (Bulk) — Tapping "${bulkProceedBtn.text}"`,
      };
    }
  } else {
    const createNewBtn =
      findNodeMatching(nodes, /^create\s+new\s+listing$/i, { clickablePreferred: true }) ||
      (onBrandVerifiedScreen ? findNodeMatching(nodes, /^continue$/i, { clickablePreferred: true }) : null);
    if (createNewBtn) {
      return {
        action: 'TAP',
        targetText: createNewBtn.text || 'Create New Listing',
        boundsCenter: [createNewBtn.cx, createNewBtn.cy],
        nextGoal: 'UPLOAD_4_IMAGES',
        source: 'fast-rule',
        reason: `Brand verified — Tapping "${createNewBtn.text || 'Create New Listing'}"`,
      };
    }
  }

  // 2. "Check Brand" & "Enter Brand Name" Input
  const checkBrandBtn = findNodeMatching(nodes, /check\s+brand/i, { clickablePreferred: true });
  if (checkBrandBtn) {
    const brandInput = findNodeMatching(nodes, /enter\s+brand\s+name|enter\s+brand|brand\s+name|brand/i, {
      editableOnly: true,
    });
    const desiredBrand = (ctx.brand || 'Generic').trim();
    if (brandInput && (brandInput.text || '').trim().toLowerCase() !== desiredBrand.toLowerCase()) {
      return {
        action: 'TYPE',
        targetText: brandInput.hint || brandInput.text || 'Enter Brand Name',
        boundsCenter: [brandInput.cx, brandInput.cy],
        inputValue: desiredBrand,
        pressEnter: false,
        nextGoal: 'CHECK_BRAND',
        source: 'fast-rule',
        reason: `Typing Brand "${desiredBrand}" into "Enter Brand Name"`,
      };
    }
    return {
      action: 'TAP',
      targetText: checkBrandBtn.text || 'Check Brand',
      boundsCenter: [checkBrandBtn.cx, checkBrandBtn.cy],
      nextGoal: 'CHECK_BRAND',
      source: 'fast-rule',
      reason: 'Tapping "Check Brand" to verify brand eligibility',
    };
  }

  // 3. "Select Vertical For Your Product" Screen -> Click matching vertical card directly under "Your Verticals", then "Select Brand"
  //    STRICT RULE: NEVER tap "Upload Front View" on this screen!
  const onSelectVertical = /select\s+vertical\s+for\s+your\s+product|your\s+verticals|enter\s+product\s+name,\s*brand,\s*flipkart\s+url/i.test(fullScreenText);
  if (onSelectVertical) {
    const selectBrandBtn = findNodeMatching(nodes, /^select\s+brand$/i, { clickablePreferred: true });
    const rawQ = `${ctx.verticalQuery || ''} ${ctx.title || ''}`.toLowerCase();
    const qTokens = rawQ
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3 && !/^(the|and|for|with|pack|general|marketplace|catalog|new|best|premium|pro)$/.test(w));

    const boostWords: string[] = [];
    if (/toner|mist|serum|face|skin|rose|cleanser|glow/.test(rawQ)) boostWords.push('toner', 'toners', 'skin');
    if (/lubricant|gel|glide|intimate|massage|lube/.test(rawQ)) boostWords.push('lubricant', 'lubricants');
    if (/ayurved|herbal|oil|booster|capsule|churna|tablet|wellness|kesar|shilajit|ashwagandha|stamina|vitality/.test(rawQ)) {
      boostWords.push('ayurvedic', 'ayurveda', 'herbal', 'oil', 'lubricants');
    }

    const yourVertHeader = findNodeMatching(nodes, /^your\s+verticals$/i);
    const candidateVerticalCards = nodes.filter((n) => {
      if (n.editable) return false;
      const lbl = normLabel(n);
      if (!lbl || lbl.length < 3 || lbl.length > 55) return false;
      if (/select\s+vertical|your\s+verticals|upload\s+front\s+view|enter\s+product\s+name|select\s+brand|search|add\s+listing|back|cancel|continue|next|done|3\s+steps|invalid\s+format|jpg|png/.test(lbl)) {
        return false;
      }
      if (yourVertHeader) {
        return n.cy >= yourVertHeader.cy + 10 && n.cy <= yourVertHeader.cy + 420;
      }
      return n.clickable;
    });

    let bestCard: ScreenNodeSnapshot | null = null;
    let bestScore = 0;
    for (const card of candidateVerticalCards) {
      const lbl = normLabel(card);
      let score = 0;
      for (const tok of qTokens) {
        if (lbl === tok) score += 12;
        else if (lbl.includes(tok) || tok.includes(lbl)) score += 5;
      }
      for (const bw of boostWords) {
        if (lbl === bw) score += 10;
        else if (lbl.includes(bw) || bw.includes(lbl)) score += 6;
      }
      if (score > bestScore) {
        bestScore = score;
        bestCard = card;
      }
    }

    const targetCard = bestCard || (yourVertHeader && candidateVerticalCards.length > 0 ? candidateVerticalCards[0] : null);
    if (targetCard && ctx.goal !== 'CHECK_BRAND') {
      return {
        action: 'TAP',
        targetText: targetCard.text || 'Vertical Card',
        boundsCenter: [targetCard.cx, targetCard.cy],
        nextGoal: 'CHECK_BRAND',
        source: 'fast-rule',
        reason: `Clicking vertical card "${targetCard.text}" directly under Your Verticals (skipping Upload Front View)`,
      };
    }

    if (selectBrandBtn && ctx.goal === 'CHECK_BRAND') {
      return {
        action: 'TAP',
        targetText: selectBrandBtn.text || 'Select Brand',
        boundsCenter: [selectBrandBtn.cx, selectBrandBtn.cy],
        nextGoal: 'CHECK_BRAND',
        source: 'fast-rule',
        reason: 'Vertical selected — Tapping bottom-right blue "Select Brand"',
      };
    }

    // 3B. Right-hand search input ONLY if no Your Verticals card was available
    const rightSearchInput = findNodeMatching(
      nodes,
      /enter\s+product\s+name|flipkart\s+url|search.*vertical|vertical|category/i,
      { editableOnly: true }
    );
    if (rightSearchInput) {
      const q = (ctx.verticalQuery || ctx.title || 'Ayurvedic').trim().slice(0, 40);
      if ((rightSearchInput.text || '').trim().toLowerCase() !== q.toLowerCase()) {
        return {
          action: 'TYPE',
          targetText: rightSearchInput.hint || 'Enter Product Name, Brand, Flipkart URL here',
          boundsCenter: [rightSearchInput.cx, rightSearchInput.cy],
          inputValue: q,
          pressEnter: true,
          nextGoal: 'SELECT_VERTICAL',
          source: 'fast-rule',
          reason: `Typing "${q}" into Vertical search box (skipping Upload Front View)`,
        };
      }
    }

    if (selectBrandBtn) {
      return {
        action: 'TAP',
        targetText: selectBrandBtn.text || 'Select Brand',
        boundsCenter: [selectBrandBtn.cx, selectBrandBtn.cy],
        nextGoal: 'CHECK_BRAND',
        source: 'fast-rule',
        reason: 'Tapping blue "Select Brand" on Select Vertical screen',
      };
    }
  } else {
    // 3C. Blue "Select Brand" button outside Select Vertical
    const selectBrandBtn = findNodeMatching(nodes, /^select\s+brand$/i, { clickablePreferred: true });
    if (selectBrandBtn) {
      return {
        action: 'TAP',
        targetText: selectBrandBtn.text || 'Select Brand',
        boundsCenter: [selectBrandBtn.cx, selectBrandBtn.cy],
        nextGoal: 'CHECK_BRAND',
        source: 'fast-rule',
        reason: 'Vertical selected — Tapping blue "Select Brand"',
      };
    }
  }

  // 4. Dropdown Choice: "Add Bulk Listings" / "Add Listings in Bulk" (Mode A) vs "Add Single Listing" / "Add a Single Listing" (Mode B / C)
  if (ctx.mode === 'bulk_sheet') {
    const bulkBtn =
      findNodeMatching(nodes, /^add\s+bulk\s+listings?$/i, { clickablePreferred: true }) ||
      findNodeMatching(nodes, /add\s+(?:bulk\s+listings?|listings?\s+in\s+bulk)/i, { clickablePreferred: true });
    if (bulkBtn) {
      return {
        action: 'TAP',
        targetText: bulkBtn.text || 'Add Bulk Listings',
        boundsCenter: [bulkBtn.cx, bulkBtn.cy],
        nextGoal: 'SELECT_VERTICAL',
        source: 'fast-rule',
        reason: 'Mode A Bulk: Tapping "Add Bulk Listings" from dropdown',
      };
    }
  } else {
    const singleBtn =
      findNodeMatching(nodes, /^add\s+(?:a\s+)?single\s+listing$/i, { clickablePreferred: true }) ||
      findNodeMatching(nodes, /add\s+(?:a\s+)?single\s+listing/i, { clickablePreferred: true });
    if (singleBtn) {
      return {
        action: 'TAP',
        targetText: singleBtn.text || 'Add Single Listing',
        boundsCenter: [singleBtn.cx, singleBtn.cy],
        nextGoal: 'SELECT_VERTICAL',
        source: 'fast-rule',
        reason: 'Tapping "Add Single Listing" from dropdown',
      };
    }
  }

  // 5. All Listings Page -> Exact Top-Right Blue "Add Listing" (or "Add New Listing")
  const addNewBtn =
    findNodeMatching(nodes, /^add\s+(?:new\s+)?listing$/i, { clickablePreferred: true }) ||
    findNodeMatching(nodes, /add\s+(?:new\s+)?listing/i, { clickablePreferred: true });
  if (addNewBtn) {
    return {
      action: 'TAP',
      targetText: addNewBtn.text || 'Add Listing',
      boundsCenter: [addNewBtn.cx, addNewBtn.cy],
      nextGoal: 'CHOOSE_BULK_OR_SINGLE',
      source: 'fast-rule',
      reason: 'Tapping top-right blue "Add Listing" button',
    };
  }

  // 6. Send to QC (only when Auto-Send to QC is ON and goal is SEND_TO_QC)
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

  // 7. Save & Go Back / Save / Next buttons during SAVE_AND_NEXT
  if (ctx.goal === 'SAVE_AND_NEXT') {
    const saveNextBtn = findNodeMatching(nodes, /^(save\s*&\s*go\s+back|save\s+and\s+go\s+back|save\s*&\s*continue|save|next)$/i, {
      clickablePreferred: true,
    });
    if (saveNextBtn) {
      return {
        action: 'TAP',
        targetText: saveNextBtn.text || 'Save & Go Back',
        boundsCenter: [saveNextBtn.cx, saveNextBtn.cy],
        nextGoal: 'SEND_TO_QC',
        source: 'fast-rule',
        reason: `Tapping "${saveNextBtn.text}" to save listing`,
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
  const fastMatch = matchFastFlipkartRule(nodes, ctx);
  if (fastMatch) return fastMatch;

  const validKeys = geminiApiKeys.map((k) => k.trim()).filter(Boolean);
  if (validKeys.length === 0 || nodes.length === 0) {
    return {
      action: 'WAIT',
      targetText: '',
      source: 'fast-rule',
      reason:
        validKeys.length === 0
          ? 'Waiting for known Flipkart button (add Gemini Key for AI popup handling)'
          : 'Waiting for Flipkart screen controls to load...',
    };
  }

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
    `RULES: 1) Always close "List listings in bulk with 3 steps" modal immediately by tapping top-right "×" (or tapping "Next" -> "Next" -> "Done"), and dismiss "A new way to add your variants!" ("Continue") and tutorial popups ("✕"). 2) On "Select Vertical For Your Product", NEVER tap "Upload Front View" — immediately click a matching vertical card under "Your Verticals" (e.g. Toners, Lubricants, Ayurvedic), then click bottom-right blue "Select Brand". 3) On Select Brand, type brand into "Enter Brand Name", tap "Check Brand", then tap "Create New Listing" or "Continue" (or "Upload Bulk File" in bulk_sheet mode).`,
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
        continue;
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
