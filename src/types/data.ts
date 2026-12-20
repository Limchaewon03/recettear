export interface EconomyPhaseConfig {
  label: string;
  icon: string;
  desc: string;
  demandMul: Record<string, number>;
  stockBias: number;
  materialCostMul: number;
  baseRate: number;
  rateDelta?: number;
  minMonths: number;
  maxMonths: number;
}

export interface DifficultyPreset {
  label: string;
  startCash: number;
  eventFreqMul: number;
  damageMul: number;
  stockVolMul: number;
  stressMul: number;
  opexMul?: number;
  compAggroMul?: number;
  baseInterestRate?: number;
}

export interface BalanceData {
  initialLoan: number;
  annualInterestRate: number;
  maxMonths: number;
  initialPersonalCash: number;
  monthlyCorpMaintenance: number;
  monthlyLivingCost: number;
  embezzlementBaseCatchProb: number;
  resetDebtCarryRatio: number;
  stockCommissionRate: number;
  stockTaxRate: number;
  tickMsAtSpeed1: number;
  antagonistGlobalCooldown: number;
  antagonistIndividualCooldown: number;
  antagonistProbAfterCooldown: number;
  npcGlobalCooldown: number;
  npcProbAfterCooldown?: number;
  earlyGraceMonths: number;
  tutorialGraceMonths?: number;
  ipoMinValuation: number;
  ipoIndustryPER: number;
  ipoDiscountRate: number;
  ipoTotalShares: number;
  ipoDilutionPct: number;
  ipoLiquidityDiscount?: number;
  demolishRefundRatio?: number;
  moveCostRatio?: number;
  inventoryStorageCostPerUnit?: number;
  inventoryDecayRate?: number;
  forestClearCost?: number;
  stressNaturalRecoveryPerMonth: number;
  stressHighPenalty: number;
  endingThresholds?: { balancedMinRatio: number; specialistMinRatio: number };
  drinkAction?: {
    label: string;
    icon: string;
    cost: number;
    stressReduce: number;
    moodGain: number;
    cooldownMonths: number;
    hangoverEfficiencyPenalty: number;
    overdrinkProb: number;
    overdrinkStressExtra: number;
  };
  planning?: {
    rdCost: number;
    rdSuccessProb: number;
    rdQualityGain: number;
    brandAdCost: number;
    brandAdGain: number;
  };
  companyReportIntervalMonths?: number;
  competitorTotalShares?: number;
  economyPhases?: Record<'boom' | 'normal' | 'recession' | 'stagflation', EconomyPhaseConfig>;
  difficultyPresets: Record<'easy' | 'normal' | 'original', DifficultyPreset>;
}

export interface UIThemeData {
  colors: {
    bg: string;
    panel: string;
    panelBorder: string;
    text: string;
    muted: string;
    accent: string;
    danger: string;
    success: string;
    warn: string;
  };
  fontFamily: string;
  debtBanner: {
    baseFontSizePx: number;
    perCycleFontIncreasePx: number;
    maxFontSizePx: number;
  };
}

export interface StoryLine {
  id: string;
  speaker: string;
  portrait?: string;
  comicImage?: string;
  anim?: string;
  background?: string;
  fallbackBg?: string;
  effect?: 'fade' | 'shake' | 'flash' | 'sparkle';
  text: string;
  isContract?: boolean;
}

export interface OpeningData {
  full: StoryLine[];
  shortReset: StoryLine[];
}

export interface StoryData {
  opening: StoryLine[];
  cycleGreetings: Record<string, string>;
  penalties: { id: string; title: string; text: string }[];
}

export interface IndustryData {
  id: string;
  name: string;
  materialName: string;
  materialIcon: string;
  materialUnitCost: number;
  productName: string;
  productIcon: string;
  baseMarketPrice: number;
  baseMonthlyDemand: number;
  factoryBuildCost: number;
  factoryMonthlyMaint: number;
  factoryBaseCapacity: number;
  storeBuildCost: number;
  storeMonthlyMaint: number;
  storeBaseSalesCap: number;
  rdBuildCost: number;
  rdMonthlyMaint: number;
}

export interface StockSeedData {
  id: string;
  name: string;
  sector: string;
  basePrice: number;
  volatility: number;
  logo?: string;
}

export interface AntagonistResponse {
  id: string;
  label: string;
  cost: number;
  baseSuccessProb: number;
  repWeight: number;
  successText: string;
  successEffect: Record<string, number>;
  failText: string;
  failEffect: Record<string, number>;
}

export interface AntagonistData {
  id: string;
  name: string;
  title: string;
  portrait: string;
  /** 연동된 경쟁사 ID (미출범 신생기업이거나 파산·합병·자회사 편입된 경쟁사는 방해꾼으로 등장하지 않음) */
  competitorId?: string;
  dialogue: string;
  trigger: { minMonth: number; minCycle: number; baseProb: number };
  responses: AntagonistResponse[];
}

export interface NPCData {
  id: string;
  name: string;
  title: string;
  portrait: string;
  dialogue: string;
  contractText: string;
  unlockTrigger: { minMonth: number; baseProb: number };
  hireCost: number;
  buffs: {
    moraleBonus: number;
    antagonistBonus: number;
    materialCostDiscount?: number;
    productionBonus?: number;
    feeDiscount?: number;
    surveillanceGainReduction?: number;
    catchProbReduction?: number;
  };
}

export interface MarketEventData {
  id: string;
  title: string;
  portrait: string;
  text: string;
  autoPause?: boolean;
  trigger: { minMonth: number; baseProb: number };
  effect: { sectorBoost: string; stockPct: number; mood?: number; stress?: number };
}

export interface StatTierRule {
  min: number;
  max: number;
  label: string;
  effect: string;
}

export interface StatGuideEntry {
  label: string;
  meaning: string;
  up: string;
  down: string;
  tiers: StatTierRule[];
}

export interface ExploitData {
  id: string;
  name: string;
  icon?: string;
  image?: string;
  category: 'illegal' | 'legal';
  description: string;
  cooldownMonths: number;
  baseProfit: number;
  baseCatchProb: number;
  surveillanceGain: number;
  reputationDelta: number;
  catchFineRatio: number;
}

export interface TutorialStepData {
  id: string;
  chapter?: string;
  step: number;
  targetSelector: string;
  title: string;
  text: string;
  detail?: string;
  allowManualNext?: boolean;
  advanceOn?: string | null;
  hintIfIdle?: string;
  stepBadges?: string[];
  previewImages?: { src: string; caption: string; silhouette?: boolean }[];
}

export interface HintData {
  id: string;
  trigger: string;
  title: string;
  text: string;
  shownOnce: boolean;
}

export interface TooltipData {
  title: string;
  definition: string;
  meaning: string;
  dynamicFormula?: string;
}

export interface GlossaryItemData {
  id: string;
  category: string;
  term: string;
  desc: string;
  example: string;
  related: string[];
}

export interface TipRuleData {
  id: string;
  condition: string;
  text: string;
  cooldownMonths: number;
}

export interface BuildingDefData {
  type: 'hq' | 'material_hub' | 'factory' | 'warehouse' | 'store' | 'rd_lab';
  name: string;
  icon: string;
  asset: string;
  scale?: number;
  offsetX?: number;
  offsetY?: number;
  cost: number;
  monthlyMaint: number;
  desc: string;
}

export interface EndingMangaPanelData {
  image: string;
  rightMiniCharacter?: string;
  hallAnnouncement?: string;
  finalCaption?: string;
  durationMs?: number;
}

export interface EndingDefData {
  id: string;
  title: string;
  subtitle: string;
  tierDialogue: string;
  bonusText: string;
  scrollingNarration?: string;
  finalCaption?: string;
  cuts?: { speaker: string; portrait?: string; background?: string; effect?: string; text: string }[];
  mangaPanels?: EndingMangaPanelData[];
}

export interface CompetitorSeedData {
  id: string;
  name: string;
  industryId: string;
  personality: '공격적' | '보수적' | '모방형';
  price: number;
  quality: number;
  brand: number;
  cash: number;
  stockId: string;
  logo?: string;
  bankruptImage?: string;
  tier?: 'large' | 'mid';
  totalShares?: number;
}

export interface TextsData {
  planning: {
    title: string;
    lockedNotice: string;
    lockedTooltip: string;
    insufficientFundsTooltip: string;
    rdTitle: string;
    rdIcon: string;
    rdFallbackEmoji: string;
    brandTitle: string;
    brandIcon: string;
    brandFallbackEmoji: string;
    industryStyles: Record<string, { accent: string; emoji: string; label: string }>;
  };
}

export interface ReportsTemplateData {
  paperName: string;
  headlines: Record<string, string>;
  summaries: Record<string, string>;
}

export interface GameDataBundle {
  balance: BalanceData;
  theme: UIThemeData;
  story: StoryData;
  opening: OpeningData;
  texts: TextsData;
  reports: ReportsTemplateData;
  industries: IndustryData[];
  stocks: StockSeedData[];
  events: MarketEventData[];
  antagonists: AntagonistData[];
  npcs: NPCData[];
  exploits: ExploitData[];
  stats: Record<string, StatGuideEntry>;
  tutorial: TutorialStepData[];
  hints: HintData[];
  tooltips: Record<string, TooltipData>;
  glossary: GlossaryItemData[];
  tips: TipRuleData[];
  buildings: BuildingDefData[];
  endings: Record<string, EndingDefData>;
  competitors: CompetitorSeedData[];
  map: string[][];
}
