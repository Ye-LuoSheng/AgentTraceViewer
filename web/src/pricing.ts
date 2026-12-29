export interface ModelPricing {
  id: string;
  label: string;
  inputPerM: number;
  outputPerM: number;
  cachePerM: number;
}

export const MODEL_PRICING_PRESETS: ModelPricing[] = [
  { id: 'blended', label: 'Blended (default)', inputPerM: 1.5, outputPerM: 6.0, cachePerM: 0.15 },
  { id: 'claude-sonnet-4', label: 'Claude Sonnet 4', inputPerM: 3.0, outputPerM: 15.0, cachePerM: 0.3 },
  { id: 'claude-opus-4', label: 'Claude Opus 4', inputPerM: 15.0, outputPerM: 75.0, cachePerM: 1.5 },
  { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', inputPerM: 1.25, outputPerM: 10.0, cachePerM: 0.31 },
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', inputPerM: 0.3, outputPerM: 2.5, cachePerM: 0.075 },
  { id: 'deepseek-v3', label: 'DeepSeek V3 / R1', inputPerM: 0.55, outputPerM: 2.19, cachePerM: 0.14 },
  { id: 'gpt-5-codex', label: 'GPT-5 / Codex', inputPerM: 1.25, outputPerM: 10.0, cachePerM: 0.125 },
  { id: 'custom', label: 'Custom…', inputPerM: 1.5, outputPerM: 6.0, cachePerM: 0.15 },
];

const PRICING_STORAGE_KEY = 'atv-pricing-pref';

export interface SavedPricingPref {
  modelId: string;
  customInput: number;
  customOutput: number;
  customCache: number;
}

export function loadPricingPref(): SavedPricingPref {
  try {
    const raw = window.localStorage.getItem(PRICING_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SavedPricingPref>;
      if (typeof parsed.modelId === 'string') {
        return {
          modelId: parsed.modelId,
          customInput: Number.isFinite(parsed.customInput) ? Math.max(0, Number(parsed.customInput)) : 1.5,
          customOutput: Number.isFinite(parsed.customOutput) ? Math.max(0, Number(parsed.customOutput)) : 6.0,
          customCache: Number.isFinite(parsed.customCache) ? Math.max(0, Number(parsed.customCache)) : 0.15,
        };
      }
    }
  } catch {
    // Ignore storage errors inside restricted iframes
  }
  return {
    modelId: 'blended',
    customInput: 1.5,
    customOutput: 6.0,
    customCache: 0.15,
  };
}

export function savePricingPref(pref: SavedPricingPref): void {
  try {
    window.localStorage.setItem(PRICING_STORAGE_KEY, JSON.stringify(pref));
  } catch {
    // Ignore storage errors inside restricted iframes
  }
}

export function resolvePricingRates(pref: SavedPricingPref): {
  inputPerM: number;
  outputPerM: number;
  cachePerM: number;
} {
  if (pref.modelId === 'custom') {
    return {
      inputPerM: pref.customInput,
      outputPerM: pref.customOutput,
      cachePerM: pref.customCache,
    };
  }
  const found = MODEL_PRICING_PRESETS.find((p) => p.id === pref.modelId) ?? MODEL_PRICING_PRESETS[0];
  return {
    inputPerM: found.inputPerM,
    outputPerM: found.outputPerM,
    cachePerM: found.cachePerM,
  };
}

export function estimateCostUSD(
  inTok: number,
  outTok: number,
  cacheTok: number,
  rates: { inputPerM: number; outputPerM: number; cachePerM: number },
): number {
  return (inTok * rates.inputPerM + outTok * rates.outputPerM + cacheTok * rates.cachePerM) / 1_000_000;
}
