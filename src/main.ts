import './ui/styles.css';
import { BotSimResult, runBalanceSimulation } from './core/simulator';
import { GameDataBundle } from './types/data';
import { GameSpeed, GameState } from './types/game';
import { loadAllGameData } from './core/dataLoader';
import { applyUITheme } from './core/theme';
import {
  advanceOneMonth,
  createInitialGameState,
  embezzleCorpFunds,
  formatKRW,
  formatUnitKRW,
} from './core/finance';
import {
  clearSave as clearLocalSave,
  loadGame as loadLocalGame,
  loadSeenHints,
  markHintSeen,
  resetSeenHints,
  saveGame as saveLocalGame,
} from './core/storage';
import {
  AuthUserInfo,
  clearCloudGame,
  initFirebaseAuth,
  loadCloudGame,
  scheduleCloudSave,
  signInWithGoogle,
  signOutGoogle,
} from './core/firebaseAuth';
import { checkBankruptcy, determineEndingKey, executeCycleReset, getBusinessValuation, getTotalCorpAssets } from './core/reset';
import { renderCandleChart, renderDebtChart, renderSparkline, renderWaterfallChart } from './stock/chart';
import { createInitialStocks } from './stock/market';
import { borrowMarginLoan, buyStock, calculateIPOValuation, defendHostileTakeover, getStockPortfolioValue, launchPlayerIPO, repayMarginLoan, sellStock } from './stock/trading';
import {
  buyMaterial,
  calcDynamicBrandAdCost,
  calcDynamicRdCost,
  calcQualityBrandMaint,
  calcStaffEfficiencyPct,
  createBusinessUnit,
  estimateBusinessMonth,
  getCeoConditionEffects,
  getMaterialPrice,
  getPriceFloor,
  getSalaryEffect,
  getStaffHireCost,
  hireEmployees,
  StaffRole,
  syncRecipeBusinesses,
} from './business/operations';
import { buyLandTile, calcGridLogisticsBonus, clearForestTile, demolishBuildingOnGrid, getEffectiveTileType, moveBuildingOnGrid, placeBuildingOnGrid, upgradeBuildingOnGrid } from './business/grid';
import { renderIsoGridCanvas, screenToTile } from './business/isoCanvas';
import {
  acquireBigCorp,
  acquireCompetitor,
  bankruptCompetitor,
  BIG_CORP_MA_COST,
  createInitialCompetitors,
  getCompetitorStakePct,
  getCompetitorTotalShares,
  mergeCompetitor,
  pressureCompetitor,
} from './business/competitors';
import { borrowBankLoan, getBankLoanTerms, getDifficultyBaseRate, getEconomyConfig, getEffectiveBaseRate, repayBankLoan } from './core/bank';
import {
  getAntagonistTimeScale,
  getScaledAntagonistCost,
  getScaledAntagonistProb,
  resolveAntagonistChoice,
  resolveMarketEvent,
  resolveNpcChoice,
  rollMonthlyEvent,
} from './events/engine';
import { calcExploitCatchProb, executeExploit } from './events/exploits';

type ActiveTab = 'dashboard' | 'business' | 'stock' | 'bank' | 'exploits' | 'cycles';
type FinSubTab = 'income' | 'balance' | 'cashflow';
type BizSubTab = 'my_biz' | 'market' | 'competitors' | 'planning';
type StockFilter = 'all' | 'owned' | 'up' | 'down' | 'mine';

let data: GameDataBundle;
let state: GameState;
let activeTab: ActiveTab = 'dashboard';
let finSubTab: FinSubTab = 'income';
let bizSubTab: BizSubTab = 'my_biz';
let finExpanded = false;
let useLogScale = false;
let devMode = false;
let darkTheme = false;
let disableAnimations = false;
let lastCashDelta: { month: number; amount: number } | null = null;
let activeStatGuide: 'stress' | 'reputation' | 'mood' | null = null;
let showTitleScreen = true;
let activeTooltipKey: string | null = null;
let activeHintId: string | null = null;
let tutorialStepIdx: number | null = null;
let tutorialSnapshot: string | null = null;
let tutorialFinishChoiceOpen = false;
let tutDebug = false;
let showFootprint = false;
let tutRafId: number | null = null;
let glossaryOpen = false;
let ipoModalOpen = false;
let simResults: BotSimResult[] | null = null;
let glossaryCategory = '전체';
let glossarySearch = '';
let tipFrequency: 'high' | 'normal' | 'low' | 'off' = 'normal';
let stockFilter: StockFilter = 'all';
let chartType: 'candle' | 'line' = 'candle';
let chartRange: '1M' | '3M' | '1Y' | 'ALL' = 'ALL';
let tradeQty = 100;
let selectedStockId = 'STK01';
let selectedIndustryId = 'apparel';
let selectedBuildingType: 'select' | 'hq' | 'material_hub' | 'factory' | 'warehouse' | 'store' | 'rd_lab' = 'select';
let selectedGridBuildingId: string | null = null;
let gridIndustryFilter: 'all' | 'apparel' | 'electronics' | 'food' = 'all';
let movingBuildingId: string | null = null;
let portModalOpen = false;
let tierToast: string | null = null;

function showTierToast(msg: string): void {
  tierToast = msg;
  render();
  window.setTimeout(() => {
    tierToast = null;
    render();
  }, 5000);
}
let pendingLandAction: { x: number; y: number; kind: 'forest' | 'land'; cost: number } | null = null;
let newsDigestOpen = false;
let disableNewsDigest = localStorage.getItem('cap_no_news_digest') === '1';
let scanningMarketIndId: string | null = null;
let exploitEffectBanner: { msg: string; caught: boolean; isLegal: boolean } | null = null;
let stockSortKey: 'none' | 'price' | 'change' | 'holding' = 'none';
let stockSortDir: 'desc' | 'asc' = 'desc';
let planningAnimState: 'none' | 'rd' | 'brand' = 'none';
let activeCompanyReport: import('./types/game').CompanyReportRecord | null = null;
let pendingCompanyReport: import('./types/game').CompanyReportRecord | null = null;
let reportReactionSeed = 0;
let activeEconomyNews: { prevPhase: import('./types/game').EconomyPhase; nextPhase: import('./types/game').EconomyPhase; month: number } | null = null;
let pendingEconomyNews: { prevPhase: import('./types/game').EconomyPhase; nextPhase: import('./types/game').EconomyPhase; month: number } | null = null;
let economyCycleModalOpen = false;
let drinkCutscene: { stage: 1 | 2; text: string; overdrank: boolean } | null = null;
let drinkCutsceneTimers: number[] = [];

function triggerDrinkCutscene(overdrank: boolean, stressRed: number): void {
  drinkCutsceneTimers.forEach((id) => window.clearTimeout(id));
  drinkCutsceneTimers = [];
  if (disableAnimations) return;
  drinkCutscene = { stage: 1, text: '🍺 루세트: "크으… 오늘 하루도 고생했다, 딱 한 잔만!"', overdrank };
  const t1 = window.setTimeout(() => {
    if (!drinkCutscene) return;
    drinkCutscene = {
      stage: 2,
      text: overdrank
        ? `🍻 꿀꺽꿀꺽!! "어우 취한다~!" (스트레스 -${stressRed} · 다음 달 숙취 -10%)`
        : `🍻 꿀꺽꿀꺽!! "크으~~ 살아난다!!" (스트레스 -${stressRed})`,
      overdrank,
    };
    render();
  }, 950);
  const t2 = window.setTimeout(() => {
    drinkCutscene = null;
    render();
  }, 2500);
  drinkCutsceneTimers.push(t1, t2);
}
let authUser: AuthUserInfo | null = null;
let authModalOpen = false;
let authBusy = false;

function saveGame(st: GameState, immediate = false): void {
  const uid = authUser?.uid ?? null;
  saveLocalGame(st, uid);
  if (uid) {
    scheduleCloudSave(uid, st, immediate);
  }
}

function loadGame(): GameState | null {
  return loadLocalGame(authUser?.uid ?? null);
}

function clearSave(): void {
  const uid = authUser?.uid ?? null;
  clearLocalSave(uid);
  if (uid) {
    void clearCloudGame(uid);
  }
}

async function handleGoogleLoginClick(): Promise<void> {
  if (authBusy) return;
  authBusy = true;
  // 팝업 차단 방지를 위해 클릭 직후 동기적으로 signInWithGoogle() 호출 (render()를 먼저 호출하지 않음)
  const res = await signInWithGoogle();
  if (res.redirecting) {
    return;
  }
  authBusy = false;
  if (!res.ok) {
    if (res.error === 'NOT_CONFIGURED') {
      authModalOpen = true;
    } else if (res.error && !res.error.includes('popup-closed-by-user')) {
      alert(`Google 로그인 실패: ${res.error}`);
    }
    render();
    return;
  }
  if (res.user) {
    await loadStateForAccount(res.user);
  } else {
    render();
  }
}
let prevSpeedBeforeReport: GameSpeed = 1;
let startComicIdx: number | null = null;
const START_COMIC_PANELS = [
  '/images/comic/start_1.jpg',
  '/images/comic/start_2.jpg',
  '/images/comic/start_3.jpg',
  '/images/comic/start_4.jpg',
];
let bgmAudio: HTMLAudioElement | null = null;
let bgmCurrentSrc = '/audio/cave_bgm.mp3';
let bgmMuted = localStorage.getItem('capitalism_ho_bgm_muted_v1') === '1';
let bgmVolume = (() => {
  const raw = Number(localStorage.getItem('capitalism_ho_bgm_volume_v1'));
  return Number.isFinite(raw) && raw >= 0 && raw <= 1 ? raw : 0.5;
})();

function getEffectiveBgmVolume(src = bgmCurrentSrc): number {
  if (src === '/audio/happy_ending_bgm.mp3' && bgmVolume > 0) {
    return Math.max(0.02, Math.min(bgmVolume * 0.8, Number((bgmVolume - 0.1).toFixed(2))));
  }
  return bgmVolume;
}

function setBgmVolume(vol: number): void {
  bgmVolume = Math.max(0, Math.min(1, Number(vol.toFixed(2))));
  localStorage.setItem('capitalism_ho_bgm_volume_v1', String(bgmVolume));
  if (bgmAudio) {
    bgmAudio.volume = getEffectiveBgmVolume(bgmCurrentSrc);
  }
  const pctEl = document.getElementById('bgm-vol-pct');
  if (pctEl) pctEl.textContent = `${Math.round(bgmVolume * 100)}%`;
  if (bgmVolume > 0 && bgmMuted) {
    bgmMuted = false;
    localStorage.setItem('capitalism_ho_bgm_muted_v1', '0');
    playGameBgm();
  }
}

function updateBgmButtonLabel(): void {
  const btn = document.getElementById('btn-bgm-toggle');
  if (!btn) return;
  const playing = !bgmMuted && !!bgmAudio && !bgmAudio.paused;
  btn.textContent = playing ? '🔊' : '🔇';
}

function ensureBgmAudio(src = bgmCurrentSrc): HTMLAudioElement {
  if (!bgmAudio) {
    bgmAudio = new Audio(src);
    bgmCurrentSrc = src;
    bgmAudio.loop = true;
    bgmAudio.volume = getEffectiveBgmVolume(src);
    bgmAudio.preload = 'auto';
    bgmAudio.addEventListener('play', updateBgmButtonLabel);
    bgmAudio.addEventListener('pause', updateBgmButtonLabel);
    bgmAudio.addEventListener('error', () => {
      console.error('BGM 로드 실패:', bgmAudio?.error);
    });
  } else if (bgmCurrentSrc !== src) {
    bgmCurrentSrc = src;
    bgmAudio.src = src;
    bgmAudio.volume = getEffectiveBgmVolume(src);
    bgmAudio.load();
  } else {
    bgmAudio.volume = getEffectiveBgmVolume(src);
  }
  return bgmAudio;
}

function getExpectedBgmSrc(): string {
  if (state.phase === 'prison' || previewEndingMode === 'prison') return '/audio/prison_bgm.mp3';
  if (state.phase === 'labor_ship' || previewEndingMode === 'bad') return '/audio/bad_ending_bgm.mp3';
  if (previewEndingMode === 'happy') return '/audio/happy_ending_bgm.mp3';
  if (state.phase === 'ended') {
    const key = determineEndingKey(state, data?.balance);
    return key === 'happy' ? '/audio/happy_ending_bgm.mp3' : '/audio/bad_ending_bgm.mp3';
  }
  if (state.phase === 'bankrupt' || state.phase === 'penalty' || (state.phase === 'opening' && state.cycle > 1)) {
    return '/audio/reincarnation_bgm.mp3';
  }
  if (state.phase === 'opening' || tutorialStepIdx !== null || startComicIdx !== null) return '/audio/space_bgm.mp3';
  if (state.month >= 180) return '/audio/art_bgm.mp3'; // 중반(15년차, 180개월) 이후
  return '/audio/cave_bgm.mp3';
}

function playGameBgm(src?: string): void {
  const target = src ?? getExpectedBgmSrc();
  const audio = ensureBgmAudio(target);
  if (bgmMuted) return;
  if (!audio.paused && bgmCurrentSrc === target) return;
  audio
    .play()
    .then(updateBgmButtonLabel)
    .catch((err) => {
      console.warn('BGM 자동재생 대기 중:', err);
      updateBgmButtonLabel();
    });
}

function toggleGameBgm(): void {
  const target = getExpectedBgmSrc();
  const audio = ensureBgmAudio(target);
  if (bgmMuted || audio.paused) {
    bgmMuted = false;
    localStorage.setItem('capitalism_ho_bgm_muted_v1', '0');
    audio
      .play()
      .then(updateBgmButtonLabel)
      .catch((err) => {
        console.error('BGM 재생 실패:', err);
      });
  } else {
    bgmMuted = true;
    localStorage.setItem('capitalism_ho_bgm_muted_v1', '1');
    audio.pause();
    updateBgmButtonLabel();
  }
}
let isoHoverTile: { gx: number; gy: number } | null = null;
let isoOrigin = { originX: 430, originY: 90 };
let lastPlacedUndo: { indId: string; buildingId: string; month: number; cost: number } | null = null;
let isoShipRafId: number | null = null;
let timerId: number | null = null;

const app = document.getElementById('app')!;

function generateCompanyReport(): import('./types/game').CompanyReportRecord {
  const interval = data.balance.companyReportIntervalMonths ?? 15;
  const recent = state.history.slice(-interval);
  const periodRev = recent.reduce((s, r) => s + r.revenue, 0);
  const periodOpProfit = recent.reduce((s, r) => s + r.operatingProfit, 0);
  const operatingMarginPct = periodRev > 0 ? Number(((periodOpProfit / periodRev) * 100).toFixed(1)) : 0;

  const activeBiz = state.businesses.filter((b) => b.factories > 0 || b.lastMonthRevenue > 0);
  const bizPool = activeBiz.length > 0 ? activeBiz : state.businesses;
  const avgQuality = bizPool.length > 0 ? Number((bizPool.reduce((s, b) => s + b.quality, 0) / bizPool.length).toFixed(1)) : 50;
  const avgBrand = bizPool.length > 0 ? Number((bizPool.reduce((s, b) => s + b.brand, 0) / bizPool.length).toFixed(1)) : 20;
  const avgShare = bizPool.length > 0 ? Number((bizPool.reduce((s, b) => s + b.marketShare, 0) / bizPool.length).toFixed(1)) : 0;

  const prev = state.lastReportSnapshot ?? { month: 0, marginPct: 0, quality: 50, brand: 20, share: 0 };
  const marginDeltaPct = Number((operatingMarginPct - prev.marginPct).toFixed(1));
  const qualityDelta = Number((avgQuality - prev.quality).toFixed(1));
  const brandDelta = Number((avgBrand - prev.brand).toFixed(1));
  const shareDelta = Number((avgShare - prev.share).toFixed(1));

  const sortedBiz = [...state.businesses].sort((a, b) => b.lastMonthRevenue - a.lastMonthRevenue);
  const topBiz = sortedBiz[0];
  const topInd = topBiz ? data.industries.find((i) => i.id === topBiz.industryId) : null;
  const bestProduct = topBiz && topInd && topBiz.lastMonthRevenue > 0
    ? `${topInd.productName} (${topBiz.lastMonthSold.toLocaleString()}개 / ${formatKRW(topBiz.lastMonthRevenue)})`
    : '판매 실적 집계 중';

  const totalStock = state.businesses.reduce((s, b) => s + b.productStock, 0);
  const totalStaff = state.businesses.reduce((s, b) => s + b.employees, 0);
  const totalFactories = state.businesses.reduce((s, b) => s + b.factories, 0);
  const internalSummary = `총 인력 ${totalStaff}명 · 공장 ${totalFactories}동 · 완제품 재고 ${totalStock.toLocaleString()}개`;

  const allShares = [
    { name: '내 회사', share: avgShare },
    ...(state.competitors ?? []).map((c) => ({ name: c.name, share: c.marketShare })),
  ].sort((a, b) => b.share - a.share);
  const myRank = Math.max(1, allShares.findIndex((x) => x.name === '내 회사') + 1);
  const competitorRank = `${allShares.length}개사 중 ${myRank}위 (평균 점유율 ${avgShare}%)`;

  const tpl = data.reports;
  let key = 'default';
  if (periodOpProfit > 0 && marginDeltaPct >= 5) key = 'marginSurge';
  else if (qualityDelta <= -3) key = 'qualityDrop';
  else if (shareDelta <= -3) key = 'shareDrop';
  else if (periodOpProfit > 0) key = 'profit';
  else if (periodOpProfit < 0) key = 'deficit';

  const report: import('./types/game').CompanyReportRecord = {
    id: `rep_${state.cycle}_${state.month}`,
    month: state.month,
    cycle: state.cycle,
    headline: tpl?.headlines?.[key] ?? tpl?.headlines?.default ?? '📰 15개월 정기 경영 결산 리포트',
    summary: tpl?.summaries?.[key] ?? tpl?.summaries?.default ?? '',
    isPositive: periodOpProfit >= 0 && key !== 'qualityDrop' && key !== 'shareDrop',
    periodProfit: periodOpProfit,
    operatingMarginPct,
    marginDeltaPct,
    avgQuality,
    qualityDelta,
    avgBrand,
    brandDelta,
    avgShare,
    shareDelta,
    bestProduct,
    internalSummary,
    competitorRank,
  };

  state.lastReportSnapshot = { month: state.month, marginPct: operatingMarginPct, quality: avgQuality, brand: avgBrand, share: avgShare };
  if (!Array.isArray(state.companyReports)) state.companyReports = [];
  state.companyReports.unshift(report);
  if (state.companyReports.length > 40) state.companyReports.pop();
  return report;
}

function setSpeed(_speed: GameSpeed): void {
  state.speed = 0;
  if (timerId !== null) {
    window.clearInterval(timerId);
    timerId = null;
  }
  render();
}

function advanceTurns(months: number): void {
  if (state.phase !== 'playing') return;
  if (state.activeEvent || antagonistResultPopup || newsDigestOpen || activeCompanyReport || activeEconomyNews) {
    return;
  }
  if (timerId !== null) {
    window.clearInterval(timerId);
    timerId = null;
  }
  state.speed = 0;

  const startCash = state.corpCash;
  const repInterval = data.balance.companyReportIntervalMonths ?? 15;
  let done = 0;
  let stoppedReason = '';

  while (done < months) {
    const prevEconPhase = state.economy?.phase ?? 'normal';
    advanceOneMonth(state, data.balance, data.industries, data.map);
    done += 1;

    if (state.month === 180) {
      playGameBgm('/audio/art_bgm.mp3');
    }

    if (!checkBankruptcy(state)) {
      rollMonthlyEvent(state, data, tutorialStepIdx !== null);
    }

    if (state.month > 0 && state.month % repInterval === 0 && tutorialStepIdx === null && state.phase === 'playing') {
      const rep = generateCompanyReport();
      reportReactionSeed = Math.random();
      activeCompanyReport = rep;
    }

    const nextEconPhase = state.economy?.phase ?? 'normal';
    if (prevEconPhase !== nextEconPhase && tutorialStepIdx === null && state.phase === 'playing') {
      const econAlert = { prevPhase: prevEconPhase, nextPhase: nextEconPhase, month: state.month };
      if (activeCompanyReport) {
        pendingEconomyNews = econAlert;
      } else {
        activeEconomyNews = econAlert;
      }
    }

    if (state.lastStartupSpawned && state.lastStartupSpawned.month === state.month && state.phase === 'playing') {
      const sp = state.lastStartupSpawned;
      showTierToast(`🚀 [신규 기업!] ${sp.sector} 독점 시장을 노리고 신생 스타트업 '${sp.name}'이(가) 출범했습니다! (주식 시장 신규 상장)`);
      break;
    }

    if (
      state.month > 0 &&
      state.month % 10 === 0 &&
      tutorialStepIdx === null &&
      state.phase === 'playing' &&
      done === months &&
      !disableNewsDigest &&
      !activeCompanyReport &&
      !activeEconomyNews &&
      !state.activeEvent
    ) {
      newsDigestOpen = true;
    }

    if (state.phase !== 'playing') {
      stoppedReason = '중요 단계 전환';
      break;
    }
    const triggeredEvt = state.activeEvent as GameState['activeEvent'];
    if (triggeredEvt) {
      stoppedReason =
        triggeredEvt.kind === 'antagonist'
          ? '방해꾼 등장'
          : triggeredEvt.kind === 'npc'
          ? '조력자 등장'
          : '시장 속보';
      break;
    }
    if (activeCompanyReport) {
      stoppedReason = '15개월 회사 리포트';
      break;
    }
    if (activeEconomyNews) {
      stoppedReason = '거시 경기 전환 속보';
      break;
    }
  }

  lastCashDelta = { month: state.month, amount: state.corpCash - startCash };
  if (done < months && stoppedReason) {
    showTierToast(`⏭ ${months}개월 중 ${done}개월 진행 후 [${stoppedReason}] 발생으로 멈췄습니다!`);
  }
  saveGame(state);
  render();
}

function getNextRecommendation(): string {
  if (tipFrequency === 'off') return '';
  const evalCond = (cond: string): boolean => {
    if (cond === 'no_business') return state.businesses.length === 0;
    if (cond === 'low_cash') return state.corpCash < 500_000_000;
    if (cond === 'no_stock') return state.holdings.length === 0;
    if (cond === 'high_stress') return state.player.stress >= 80;
    if (cond === 'ipo_ready') return state.businesses.length > 0 && !state.ipo.isListed;
    return cond === 'default';
  };
  const matched = data.tips.find((t) => evalCond(t.condition));
  return matched?.text ?? '사업 확장과 주식 투자로 50년 만기 목표를 향해 자산을 불려봐!';
}

function checkContextualHints(): void {
  if (tutorialStepIdx !== null || activeHintId !== null) return;
  const seen = loadSeenHints();
  const triggerHit = (trig: string): boolean => {
    if (trig === 'first_antagonist') return state.activeEvent?.kind === 'antagonist';
    if (trig === 'first_npc') return state.activeEvent?.kind === 'npc';
    if (trig === 'low_cash') return state.corpCash < 500_000_000;
    if (trig === 'open_exploits') return activeTab === 'exploits';
    if (trig === 'ipo_ready') return state.businesses.length > 0 && !state.ipo.isListed;
    if (trig === 'high_stress') return state.player.stress >= 80;
    if (trig === 'first_reset') return state.cycle > 1;
    return false;
  };
  for (const h of data.hints) {
    if (!seen.includes(h.id) && triggerHit(h.trigger)) {
      activeHintId = h.id;
      markHintSeen(h.id);
      if (state.speed > 0) setSpeed(0);
      return;
    }
  }
}

let openingTypeTimer: number | null = null;
let openingKeyHandler: ((e: KeyboardEvent) => void) | null = null;

function renderOpening(): void {
  playGameBgm(state.cycle > 1 ? '/audio/reincarnation_bgm.mp3' : '/audio/space_bgm.mp3');
  if (openingTypeTimer !== null) {
    window.clearInterval(openingTypeTimer);
    openingTypeTimer = null;
  }
  if (openingKeyHandler) {
    window.removeEventListener('keydown', openingKeyHandler);
    openingKeyHandler = null;
  }

  const isResetCycle = state.cycle > 1;
  const rawScript = isResetCycle && data.opening?.shortReset?.length
    ? data.opening.shortReset
    : data.opening?.full ?? data.story.opening;
  const carriedDebtAmt = Math.max(0, state.loanPrincipal - data.balance.initialLoan);
  const script = rawScript.map((item) => ({
    ...item,
    text: item.text
      .replace(/\{cycle\}/g, String(state.cycle))
      .replace(/\{carriedDebt\}/g, formatKRW(carriedDebtAmt)),
  }));

  const stepIdx = Math.max(0, Math.min(state.openingStep, script.length - 1));
  const line = script[stepIdx] ?? script[script.length - 1];
  const isLast = stepIdx >= script.length - 1;
  const fallbackBg = line.fallbackBg || 'linear-gradient(180deg, #1b2432 0%, #0d121b 100%)';
  const bgStyle = line.background
    ? `background: linear-gradient(rgba(9,13,20,0.55), rgba(9,13,20,0.85)), url('${encodeURI(line.background)}') center/cover no-repeat, ${fallbackBg};`
    : `background: ${fallbackBg};`;
  const effectCls = line.effect ? `vn-effect-${line.effect}` : '';

  const isComicCut = Boolean(line.comicImage);
  const comicAnimCls = `comic-anim-${line.anim ?? 'slide'}`;
  const progressPct = Math.round(((stepIdx + 1) / Math.max(1, script.length)) * 100);

  app.innerHTML = `
    <div class="vn-overlay ${effectCls}" style="${isComicCut ? 'background:radial-gradient(circle at top, #1e293b 0%, #090d16 100%);justify-content:center;gap:12px;padding:18px;' : bgStyle}">
      <div style="position:absolute;top:14px;left:22px;right:22px;display:flex;align-items:center;justify-content:space-between;gap:12px;z-index:5;">
        <div style="flex:1;max-width:340px;height:6px;background:rgba(255,255,255,0.16);border-radius:999px;overflow:hidden;">
          <div style="width:${progressPct}%;height:100%;background:var(--accent);transition:width 0.35s ease;"></div>
        </div>
        <div style="display:flex;gap:8px;align-items:center;">
          <span style="font-size:12px;color:#cbd5e1;padding:5px 10px;background:rgba(15,23,42,0.75);border-radius:999px;font-weight:700;">${stepIdx + 1} / ${script.length}</span>
          ${!isLast ? `<button id="btn-skip-opening" style="background:rgba(15,23,42,0.82);color:#fff;border:1px solid rgba(255,255,255,0.25);">건너뛰기 ⏭</button>` : ''}
        </div>
      </div>
      ${
        isComicCut
          ? `<div id="opening-comic-frame" class="${comicAnimCls}" style="background:#fff;border-radius:16px;padding:10px;max-width:620px;width:94%;max-height:${isLast ? '46vh' : '62vh'};overflow-y:auto;box-shadow:0 24px 64px rgba(0,0,0,0.6);text-align:center;margin-top:26px;cursor:${isLast ? 'default' : 'pointer'};">
              <img src="${encodeURI(line.comicImage!)}" alt="오프닝 만화 ${stepIdx + 1}" style="width:100%;height:auto;display:block;border-radius:8px;" />
            </div>`
          : `<div class="vn-stage">
              <img src="${encodeURI(state.cycle > 1 ? '/images/characters/루세트_깊은생각.png' : (line.speaker === '루세트' || line.speaker === '나레이션') && line.portrait ? line.portrait : '/images/characters/루세트.png')}" alt="루세트" class="vn-portrait ${state.cycle > 1 || line.speaker === '루세트' || line.speaker === '나레이션' ? '' : 'dimmed'}" />
              <img src="${line.portrait && line.speaker === '티어' ? encodeURI(line.portrait) : '/images/characters/티어.png'}" alt="티어" class="vn-portrait ${line.speaker === '티어' ? '' : 'dimmed'}" />
            </div>`
      }
      <div class="vn-box ${isComicCut ? 'comic-anim-slide' : ''}" id="vn-opening-box" style="cursor:${isLast ? 'default' : 'pointer'};max-width:${isComicCut ? '720px' : '780px'};width:94%;">
        <div class="vn-speaker">${line.speaker}</div>
        <div class="vn-text" id="vn-opening-text">${disableAnimations ? line.text : ''}</div>
        ${
          isLast
            ? (() => {
                const p = data.balance.difficultyPresets?.[state.difficulty ?? 'normal'];
                if (state.cycle > 1) {
                  return `<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:14px;padding:10px 14px;background:var(--soft-bg);border-radius:10px;font-size:12px;">
                    <span><b>난이도:</b> ${p?.label ?? '보통'} (기존 난이도 유지)</span>
                    <span><b>진행 경과:</b> ${state.month}개월 유지 · <b>시작 부채:</b> <b style="color:var(--danger);">${formatKRW(state.currentDebt)}</b></span>
                  </div>`;
                }
                return `<div style="display:flex;flex-direction:column;gap:8px;margin-bottom:14px;padding:12px;background:var(--soft-bg);border-radius:10px;font-size:13px;">
                  <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;">
                    <label><b>난이도 선택:</b>
                      <select id="sel-opening-diff" style="margin-left:6px;padding:4px 8px;border-radius:6px;border:1px solid var(--panel-border);background:var(--panel);color:var(--text);">
                        <option value="easy" ${state.difficulty === 'easy' ? 'selected' : ''}>쉬움 (자금 150억)</option>
                        <option value="normal" ${state.difficulty === 'normal' ? 'selected' : ''}>보통 (기본 · 100억)</option>
                        <option value="original" ${state.difficulty === 'original' ? 'selected' : ''}>원작급 (극하드 · 70억 시작)</option>
                      </select>
                    </label>
                    <span style="font-size:11px;color:var(--muted);">※ 대출 원금은 100억 고정 (원작급은 선이자·수수료 30억 차감 시작) · 리셋 시 부채 100% 이월</span>
                  </div>
                  ${
                    p
                      ? `<div style="display:grid;grid-template-columns:repeat(7,1fr);gap:6px;font-size:11px;text-align:center;">
                          <div style="padding:5px;border-radius:8px;background:var(--panel);border:1px solid var(--panel-border);"><div style="color:var(--muted);">시작 자금</div><b style="color:${p.startCash < 10_000_000_000 ? 'var(--danger)' : 'inherit'};">${formatKRW(p.startCash)}</b></div>
                          <div style="padding:5px;border-radius:8px;background:var(--panel);border:1px solid var(--panel-border);"><div style="color:var(--muted);">방해꾼 빈도</div><b>${p.eventFreqMul}배</b></div>
                          <div style="padding:5px;border-radius:8px;background:var(--panel);border:1px solid var(--panel-border);"><div style="color:var(--muted);">방해꾼 피해</div><b>${p.damageMul}배</b></div>
                          <div style="padding:5px;border-radius:8px;background:var(--panel);border:1px solid var(--panel-border);"><div style="color:var(--muted);">운영 고정비</div><b>${p.opexMul ?? 1.0}배</b></div>
                          <div style="padding:5px;border-radius:8px;background:var(--panel);border:1px solid var(--panel-border);"><div style="color:var(--muted);">경쟁사 공세</div><b>${p.compAggroMul ?? 1.0}배</b></div>
                          <div style="padding:5px;border-radius:8px;background:var(--panel);border:1px solid var(--panel-border);"><div style="color:var(--muted);">주식 변동성</div><b>${p.stockVolMul}배</b></div>
                          <div style="padding:5px;border-radius:8px;background:var(--panel);border:1px solid var(--panel-border);"><div style="color:var(--muted);">스트레스</div><b>${p.stressMul}배</b></div>
                        </div>`
                      : ''
                  }
                </div>`;
              })()
            : `<div style="font-size:11px;color:var(--muted);margin-bottom:8px;">클릭 · Space · 방향키(←/→)로 만화 넘기기 (긴 컷은 스크롤 가능)</div>`
        }
        <div class="vn-actions" style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          ${stepIdx > 0 ? `<button id="btn-prev-opening">◀ 이전</button>` : `<span></span>`}
          ${
            isLast
              ? `<button id="btn-sign" class="primary">✨ "캐피탈리즘 호!" (계약서 도장 찍기)</button>`
              : `<button id="btn-next" class="primary">다음 ▶</button>`
          }
        </div>
      </div>
    </div>
  `;

  let typingDone = disableAnimations;
  const textEl = document.getElementById('vn-opening-text');
  const finishTyping = () => {
    if (openingTypeTimer !== null) {
      window.clearInterval(openingTypeTimer);
      openingTypeTimer = null;
    }
    typingDone = true;
    if (textEl) textEl.textContent = line.text;
  };
  if (!disableAnimations && textEl) {
    let idx = 0;
    openingTypeTimer = window.setInterval(() => {
      idx += 1;
      textEl.textContent = line.text.slice(0, idx);
      if (idx >= line.text.length) finishTyping();
    }, 22);
  }

  const advanceOpening = () => {
    playGameBgm(state.cycle > 1 ? '/audio/reincarnation_bgm.mp3' : '/audio/space_bgm.mp3');
    if (!typingDone) {
      finishTyping();
      return;
    }
    if (!isLast) {
      state.openingStep = stepIdx + 1;
      render();
    }
  };

  document.getElementById('btn-prev-opening')?.addEventListener('click', (e) => {
    e.stopPropagation();
    finishTyping();
    state.openingStep = Math.max(0, stepIdx - 1);
    render();
  });

  document.getElementById('opening-comic-frame')?.addEventListener('click', () => {
    if (!isLast) advanceOpening();
  });

  document.getElementById('btn-skip-opening')?.addEventListener('click', (e) => {
    e.stopPropagation();
    finishTyping();
    state.openingStep = script.length - 1;
    render();
  });

  if (isLast) {
    document.getElementById('sel-opening-diff')?.addEventListener('change', (e) => {
      const diff = (e.target as HTMLSelectElement).value as 'easy' | 'normal' | 'original';
      state.difficulty = diff;
      const preset = data.balance.difficultyPresets?.[diff];
      if (preset) {
        state.corpCash = preset.startCash;
        state.maxAssetsThisCycle = preset.startCash;
        if (state.economy) {
          state.economy.baseRate = getEffectiveBaseRate(state, data.balance, state.economy.phase);
        }
      }
      render();
    });
    document.getElementById('btn-sign')?.addEventListener('click', () => {
      if (openingTypeTimer !== null) {
        window.clearInterval(openingTypeTimer);
        openingTypeTimer = null;
      }
      if (openingKeyHandler) {
        window.removeEventListener('keydown', openingKeyHandler);
        openingKeyHandler = null;
      }
      state.phase = 'playing';
      state.logs.unshift({
        month: state.month,
        text: `📣 "캐피탈리즘 호!" ${formatKRW(state.loanPrincipal)} 대출 계약 체결. 만기 목표: ${formatKRW(state.maturityTargetDebt)}`,
        type: 'good',
      });
      saveGame(state);
      if (state.cycle > 1) {
        tutorialStepIdx = null;
        playGameBgm();
        showTierToast('다시 열심히 해보자구요~ 이번엔 진짜 갚을 수 있을지도?');
        setSpeed(0);
      } else {
        tutorialStepIdx = 0;
        playGameBgm('/audio/space_bgm.mp3');
        render();
      }
    });
  } else {
    document.getElementById('btn-next')?.addEventListener('click', (e) => {
      e.stopPropagation();
      advanceOpening();
    });
    document.getElementById('vn-opening-box')?.addEventListener('click', () => {
      advanceOpening();
    });
    openingKeyHandler = (e: KeyboardEvent) => {
      if (state.phase !== 'opening') return;
      if (e.code === 'Space' || e.code === 'ArrowRight') {
        e.preventDefault();
        advanceOpening();
      } else if (e.code === 'ArrowLeft' && stepIdx > 0) {
        e.preventDefault();
        finishTyping();
        state.openingStep = stepIdx - 1;
        render();
      }
    };
    window.addEventListener('keydown', openingKeyHandler);
  }
}

function renderFinancialPanel(): string {
  const last = state.history[state.history.length - 1];
  const netWorth = getTotalCorpAssets(state) - state.currentDebt;

  let body = '';
  if (finSubTab === 'income') {
    body = `
      <canvas id="waterfall-chart" width="680" height="190" style="width:100%;max-width:680px;border-radius:10px;margin-bottom:12px;"></canvas>
      <table class="fin-table">
        <tr><th>항목</th><th class="num">금액</th></tr>
        <tr><td>매출액</td><td class="num">${formatKRW(last?.revenue ?? 0)}</td></tr>
        <tr><td>매출원가</td><td class="num">${formatKRW(last?.cogs ?? 0)}</td></tr>
        <tr><td>판매비와관리비</td><td class="num">${formatKRW(last?.operatingExpense ?? 0)}</td></tr>
        <tr><td><strong>영업이익</strong></td><td class="num"><strong>${formatKRW(last?.operatingProfit ?? 0)}</strong></td></tr>
        <tr><td>당월 발생 이자 (미지급 복리)</td><td class="num" style="color:var(--danger)">-${formatKRW(last?.interestAccrued ?? 0)}</td></tr>
        <tr><td><strong>당기순이익</strong></td><td class="num"><strong>${formatKRW(last?.netIncome ?? 0)}</strong></td></tr>
      </table>`;
  } else if (finSubTab === 'balance') {
    body = `
      <table class="fin-table">
        <tr><th>항목</th><th class="num">금액</th></tr>
        <tr><td>법인 현금</td><td class="num">${formatKRW(state.corpCash)}</td></tr>
        <tr><td>보유 주식 평가액</td><td class="num">${formatKRW(getTotalCorpAssets(state) - state.corpCash)}</td></tr>
        <tr><td><strong>자산 총계</strong></td><td class="num"><strong>${formatKRW(getTotalCorpAssets(state))}</strong></td></tr>
        <tr><td>장기차입금 (원금+누적이자)</td><td class="num" style="color:var(--danger)">${formatKRW(state.currentDebt)}</td></tr>
        <tr><td><strong>자본 총계 (순자산)</strong></td><td class="num"><strong>${formatKRW(netWorth)}</strong></td></tr>
      </table>`;
  } else {
    body = `
      <table class="fin-table">
        <tr><th>항목</th><th class="num">금액</th></tr>
        <tr><td>영업활동 현금흐름</td><td class="num">${formatKRW(last?.operatingProfit ?? 0)}</td></tr>
        <tr><td>기말 법인 현금</td><td class="num"><strong>${formatKRW(state.corpCash)}</strong></td></tr>
      </table>`;
  }

  return `
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <h3 style="margin:0;">📊 재무제표 요약 (전월 순이익: ${formatKRW(last?.netIncome ?? 0)})</h3>
        <button id="btn-toggle-fin">${finExpanded ? '접기 ▲' : '상세 보기 ▼'}</button>
      </div>
      ${
        finExpanded
          ? `<div style="margin-top:12px;">
              <div class="tabs" style="margin-bottom:8px;">
                <button class="fin-sub ${finSubTab === 'income' ? 'active' : ''}" data-fin="income">손익계산서</button>
                <button class="fin-sub ${finSubTab === 'balance' ? 'active' : ''}" data-fin="balance">대차대조표</button>
                <button class="fin-sub ${finSubTab === 'cashflow' ? 'active' : ''}" data-fin="cashflow">현금흐름표</button>
              </div>
              ${body}
            </div>`
          : ''
      }
    </div>
  `;
}

function renderMonthAtAGlance(): string {
  const last = state.history[state.history.length - 1];
  const prev = state.history[state.history.length - 2];
  const earned = last?.revenue ?? 0;
  const spent = (last?.cogs ?? 0) + (last?.operatingExpense ?? 0);
  const remain = last?.operatingProfit ?? 0;
  const prevRemain = prev?.operatingProfit ?? 0;
  const diff = remain - prevRemain;

  const tierComment =
    remain > 100_000_000
      ? '어머, 대박 났네? 이제 이자도 슬슬 갚을 수 있겠어~'
      : remain > 0
      ? '흑자네요? 근데 복리 이자는 안 보이시나 봐요~'
      : state.corpCash < 500_000_000
      ? '현금이 바닥나고 있어! 또 한강에 뛰어들기 전에 어서 자금을 확보해~'
      : '적자 행진이네~ 가격이나 직원을 손봐봐!';

  return `
    <div class="card" style="padding:14px 18px;">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
        <div style="font-size:14px;font-weight:700;">
          💡 이번 달 한눈에:
          번 돈 <span style="color:var(--success)">+${formatKRW(earned)}</span> /
          쓴 돈 <span style="color:var(--danger)">-${formatKRW(spent)}</span> /
          남은 돈 <span style="color:${remain >= 0 ? 'var(--success)' : 'var(--danger)'}">${remain >= 0 ? '+' : ''}${formatKRW(remain)}</span>
          <span style="font-size:12px;color:var(--muted);margin-left:6px;">(${diff >= 0 ? '▲' : '▼'} ${formatKRW(Math.abs(diff))})</span>
        </div>
        <div style="font-size:12px;color:var(--muted);">🧚 "${tierComment}"</div>
      </div>
    </div>
  `;
}

function renderDashboard(): string {
  const last = state.history[state.history.length - 1];
  const topHoldings = [...state.holdings]
    .map((h) => {
      const st = state.stocks.find((s) => s.id === h.stockId);
      const val = st ? st.price * h.shares : 0;
      const pnl = st ? (st.price - h.avgPrice) * h.shares : 0;
      return { name: st?.name ?? h.stockId, val, pnl };
    })
    .sort((a, b) => b.val - a.val)
    .slice(0, 3);

  const deltaHtml =
    lastCashDelta && lastCashDelta.month === state.month && lastCashDelta.amount !== 0
      ? `<span class="float-delta" style="font-size:${Math.abs(lastCashDelta.amount) >= 100_000_000 ? '16px' : '13px'};color:${lastCashDelta.amount >= 0 ? 'var(--success)' : 'var(--danger)'};">${lastCashDelta.amount >= 0 ? '+' : ''}${formatKRW(lastCashDelta.amount)}</span>`
      : '';

  const totalAssets = getTotalCorpAssets(state);
  const yearsElapsed = Math.max(1 / 12, state.month / 12);
  const cagr = state.month > 0 && totalAssets > 0
    ? (Math.pow(totalAssets / Math.max(1, state.loanPrincipal), 1 / yearsElapsed) - 1) * 100
    : 0;
  const beatingDebt = cagr >= state.annualInterestRate * 100;
  const nextMs =
    state.month < 60
      ? { label: '5년차 목표', target: 20_000_000_000 }
      : state.month < 120
      ? { label: '10년차 목표', target: 40_000_000_000 }
      : state.month < 240
      ? { label: '20년차 목표', target: 120_000_000_000 }
      : { label: '50년 만기 목표', target: state.maturityTargetDebt };
  const msPct = Math.min(100, Math.round((Math.max(0, totalAssets) / nextMs.target) * 100));

  const goals = [
    { done: state.businesses.length > 0 && state.businesses.some((b) => b.lastMonthSold > 0), text: '1단계: 사업부 설립 및 첫 제품 판매' },
    { done: (last?.operatingProfit ?? 0) > 0 && state.businesses.some((b) => b.rdLabs > 0), text: '2단계: 월 영업이익 흑자 & R&D 연구소 건설' },
    { done: state.ipo.isListed || state.acquiredBigCorp, text: '3단계: 자사주 상장(IPO) 또는 대기업 M&A' },
  ];

  const extStockVal = state.holdings.reduce((sum, h) => {
    if (h.stockId === state.ipo.stockId) return sum;
    const st = state.stocks.find((s) => s.id === h.stockId);
    return sum + (st ? st.price * h.shares : 0);
  }, 0);
  const selfStock = state.stocks.find((s) => s.id === state.ipo.stockId);
  const selfRawVal = state.ipo.isListed && selfStock ? Math.round(selfStock.price * (data.balance.ipoTotalShares ?? 1_000_000) * (state.ipo.friendlySharePct / 100)) : 0;
  const selfDiscVal = Math.round(selfRawVal * (1 - (data.balance.ipoLiquidityDiscount ?? 0.3)));

  return `
    <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:12px;margin-bottom:14px;">
      <div id="card-corp-cash" class="card ${state.corpCash < 0 ? 'danger-pulse' : ''}" style="margin:0;border-left:4px solid ${state.corpCash < 0 ? 'var(--danger)' : 'var(--success)'};">
        <div class="stat-label">💰 법인 자금 <button class="tip-btn" data-tip="corp_vs_personal" style="padding:1px 6px;font-size:11px;">ⓘ</button></div>
        <div class="stat-value cash" style="font-size:24px;">${formatKRW(state.corpCash)}${deltaHtml}</div>
      </div>
      <div class="card" style="margin:0;border-left:4px solid var(--danger);">
        <div class="stat-label">⚠️ 현재 누적 부채 (만기 목표 ${formatKRW(state.maturityTargetDebt)}) <button class="tip-btn" data-tip="compound_debt" style="padding:1px 6px;font-size:11px;">ⓘ</button></div>
        <div class="stat-value debt" style="font-size:24px;">${formatKRW(state.currentDebt)}</div>
      </div>
      <div class="card" style="margin:0;border-left:4px solid var(--accent);">
        <div class="stat-label">📈 보유 주식 평가액 <button class="tip-btn" data-tip="stock_pnl" style="padding:1px 6px;font-size:11px;">ⓘ</button></div>
        <div class="stat-value" style="font-size:18px;">① 타사: ${formatKRW(extStockVal)}</div>
        <div style="font-size:12px;color:var(--muted);margin-top:2px;">② 자사주: ${state.ipo.isListed ? `${formatKRW(selfDiscVal)} (원값 ${formatKRW(selfRawVal)})` : '미상장'}</div>
      </div>
      <div class="card" style="margin:0;border-left:4px solid ${(last?.operatingProfit ?? 0) >= 0 ? 'var(--success)' : 'var(--warn)'};">
        <div class="stat-label">📊 이번 달 영업이익 (개인 자금 ${formatKRW(state.personalCash)}) <button class="tip-btn" data-tip="operating_profit" style="padding:1px 6px;font-size:11px;">ⓘ</button></div>
        <div class="stat-value" style="font-size:22px;color:${(last?.operatingProfit ?? 0) >= 0 ? 'var(--danger)' : 'var(--accent)'};">${formatKRW(last?.operatingProfit ?? 0)}</div>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:1.15fr 1fr;gap:12px;margin-bottom:14px;">
      <div class="card" style="margin:0;padding:12px 16px;display:flex;flex-direction:column;justify-content:center;gap:6px;">
        <div style="font-size:13px;">
          ⚡ <b>복리 페이스:</b> 자산 <b style="color:${beatingDebt ? 'var(--success)' : 'var(--danger)'}">${cagr.toFixed(1)}%/년</b> vs 부채 <b>10.0%/년</b>
          <span style="font-size:11px;font-weight:700;margin-left:4px;color:${beatingDebt ? 'var(--success)' : 'var(--warn)'};">${beatingDebt ? '🔥 추월 중!' : '⚠️ 추격 필요'}</span>
        </div>
        <div style="font-size:12px;">
          🎯 ${nextMs.label} (${formatKRW(nextMs.target)}): <b>${msPct}%</b>
          <div class="bar-track" style="height:6px;margin-top:4px;"><div class="bar-fill" style="width:${msPct}%;background:var(--accent);"></div></div>
        </div>
      </div>
      <div class="card" style="margin:0;padding:12px 16px;">
        <div style="font-size:12px;font-weight:800;margin-bottom:6px;">✅ 현재 목표 3개</div>
        <div style="display:flex;flex-direction:column;gap:3px;font-size:11px;">
          ${goals.map((g) => `<span style="color:${g.done ? 'var(--success)' : 'var(--muted)'};">${g.done ? '☑' : '☐'} ${g.text}</span>`).join('')}
        </div>
      </div>
    </div>

    ${renderMonthAtAGlance()}
    <div class="card" style="border:1px solid var(--accent);background:var(--soft-blue);padding:11px 16px;">
      <div style="display:flex;align-items:center;gap:12px;">
        <img src="/images/characters/티어.png" style="width:38px;height:38px;object-fit:contain;" />
        <div style="font-size:13px;">
          <b style="color:var(--accent);">티어의 추천:</b> ${getNextRecommendation()}
        </div>
      </div>
    </div>

    ${
      topHoldings.length > 0
        ? `<div class="card">
            <h3>💼 보유 주식 Top 3</h3>
            <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;font-size:12px;">
              ${topHoldings
                .map(
                  (h) => `<div class="stat-pill">
                    <b>${h.name}</b><br/>
                    평가: ${formatKRW(h.val)}<br/>
                    손익: <span style="color:${h.pnl >= 0 ? 'var(--danger)' : 'var(--accent)'}">${h.pnl >= 0 ? '+' : ''}${formatKRW(h.pnl)}</span>
                  </div>`
                )
                .join('')}
            </div>
          </div>`
        : ''
    }

    ${renderFinancialPanel()}

    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <h3 style="margin:0;">📈 부채 & 총자산 추이 (단일 축 · 목표 대비 ${((Math.max(0, totalAssets) / Math.max(1, state.maturityTargetDebt)) * 100).toFixed(2)}%)</h3>
        <label style="font-size:12px;cursor:pointer;">
          <input type="checkbox" id="chk-log-scale" ${useLogScale ? 'checked' : ''} /> 로그 스케일
        </label>
      </div>
      <canvas id="debt-chart" width="760" height="240" style="width:100%;max-width:760px;border-radius:8px;"></canvas>
    </div>

    <div class="card">
      <h3>📜 경영 로그</h3>
      <div class="log-list">
        ${state.logs
          .slice(0, 25)
          .map(
            (l) =>
              `<div class="log-item ${l.type}">[${l.month}개월] ${l.text}${
                (l.count ?? 1) > 1 ? ` <b>×${l.count}</b>` : ''
              }</div>`
          )
          .join('')}
      </div>
    </div>
  `;
}

function renderTabContent(): string {
  if (activeTab === 'dashboard') {
    return renderDashboard();
  }

  if (activeTab === 'bank') {
    const bank = getBankLoanTerms(state, data.balance);
    const econPhase = state.economy?.phase ?? 'normal';
    const econ = getEconomyConfig(econPhase, data.balance);
    const diffBase = getDifficultyBaseRate(state, data.balance);
    const effBase = getEffectiveBaseRate(state, data.balance);
    const econDelta = effBase - diffBase;
    const creditSpread = bank.annualRate - effBase;
    const monthlyInt = Math.round(bank.currentLoan * (bank.annualRate / 12));
    const usagePct = bank.maxLimit > 0 ? Math.min(100, Math.round((bank.currentLoan / bank.maxLimit) * 100)) : 0;
    const bankerLine =
      bank.rating === 'C'
        ? '죄송합니다 사장님, 현재 신용등급이 C등급이라 신규 대출 심사가 어렵습니다. 현금과 평판을 회복해 주세요!'
        : econPhase === 'stagflation'
        ? '스태그플레이션으로 금리가 많이 올랐습니다! 불필요한 대출은 빠르게 상환하시는 편이 안전합니다.'
        : econPhase === 'recession'
        ? '불황기 저금리 찬스입니다! 신용등급이 좋으시니 시설 확장이나 저점 매수에 자금을 활용해보세요.'
        : bank.rating === 'AAA' || bank.rating === 'AA'
        ? `최우량 고객님 어서 오세요! ${bank.rating}등급 우대 금리로 넉넉한 한도를 준비해 두었습니다.`
        : '안녕하세요 루세트 사장님! 시중은행 기업금융 창구입니다. 언제든 빌리고 수수료 없이 상환하실 수 있어요.';

    return `
      <div class="card" style="padding:0;overflow:hidden;border:1.5px solid var(--panel-border);">
        <div style="display:grid;grid-template-columns:180px 1fr 140px;gap:16px;align-items:center;padding:18px 20px;background:linear-gradient(135deg, rgba(37,99,235,0.10), rgba(16,185,129,0.06));">
          <img src="/images/bank_building.png" alt="시중은행" style="width:170px;height:120px;object-fit:contain;border-radius:12px;background:rgba(255,255,255,0.85);padding:6px;border:1px solid var(--panel-border);" />
          <div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
              <h2 style="margin:0;font-size:20px;">🏦 시중은행 기업금융 창구</h2>
              <span style="padding:3px 10px;border-radius:999px;font-size:12px;font-weight:800;background:${bank.color};color:#fff;">신용등급 ${bank.rating}</span>
            </div>
            <div style="font-size:13px;line-height:1.55;background:var(--panel);padding:10px 14px;border-radius:10px;border:1px solid var(--panel-border);">
              💬 <b>은행 지점장:</b> "${bankerLine}"
            </div>
          </div>
          <div style="text-align:center;">
            <img src="${encodeURI('/images/characters/은행직원_프로필.png')}" alt="은행 직원" style="width:116px;height:132px;object-fit:contain;border-radius:12px;background:rgba(255,255,255,0.9);border:2px solid var(--accent);padding:4px;" />
          </div>
        </div>

        <div style="padding:18px 20px;display:flex;flex-direction:column;gap:16px;">
          <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;">
            <div class="stat-pill">
              <div class="stat-label">난이도 기본금리</div>
              <div class="stat-value">${(diffBase * 100).toFixed(1)}%</div>
              <div style="font-size:11px;color:var(--muted);">${state.difficulty === 'original' ? '원작급(극하드) 7.5%' : '쉬움·보통 5.0%'}</div>
            </div>
            <div class="stat-pill">
              <div class="stat-label">경기 금리 조정</div>
              <div class="stat-value" style="color:${econDelta > 0 ? 'var(--danger)' : econDelta < 0 ? 'var(--success)' : 'var(--text)'};">${econDelta > 0 ? '+' : ''}${(econDelta * 100).toFixed(1)}%p</div>
              <div style="font-size:11px;color:var(--muted);">${econ.icon} ${econ.label} (기준 ${(effBase * 100).toFixed(1)}%)</div>
            </div>
            <div class="stat-pill">
              <div class="stat-label">신용 가산금리</div>
              <div class="stat-value">+${(creditSpread * 100).toFixed(1)}%p</div>
              <div style="font-size:11px;color:var(--muted);">등급 ${bank.rating} 기준</div>
            </div>
            <div class="stat-pill" style="border:1.5px solid var(--accent);">
              <div class="stat-label">최종 적용 연이율</div>
              <div class="stat-value" style="color:var(--accent);font-size:18px;">연 ${(bank.annualRate * 100).toFixed(1)}%</div>
              <div style="font-size:11px;color:var(--muted);">매월 단리 이자 출금</div>
            </div>
          </div>

          <div class="stat-pill" style="padding:14px 16px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:8px;">
              <div style="font-size:14px;font-weight:800;">💳 기업 대출 한도 및 잔액</div>
              <div style="font-size:13px;">
                현재 잔액 <b style="color:${bank.currentLoan > 0 ? 'var(--danger)' : 'var(--text)'};">${formatKRW(bank.currentLoan)}</b>
                / 최대 한도 <b>${formatKRW(bank.maxLimit)}</b>
                <span style="color:var(--muted);"> (추가 가능: ${formatKRW(bank.available)})</span>
              </div>
            </div>
            <div class="bar-track" style="height:10px;margin-bottom:8px;">
              <div class="bar-fill" style="width:${usagePct}%;background:${usagePct >= 80 ? 'var(--danger)' : 'var(--accent)'};"></div>
            </div>
            <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--muted);margin-bottom:12px;">
              <span>보유 법인 현금: <b style="color:var(--success);">${formatKRW(state.corpCash)}</b></span>
              <span>예상 월 이자: <b style="color:${monthlyInt > 0 ? 'var(--danger)' : 'var(--muted)'};">${formatKRW(monthlyInt)}</b></span>
            </div>

            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button id="btn-bank-borrow-5" ${bank.available < 500_000_000 ? 'disabled' : ''}>+5억 대출</button>
                <button id="btn-bank-borrow-10" ${bank.available < 1_000_000_000 ? 'disabled' : ''}>+10억 대출</button>
                <button id="btn-bank-borrow-20" class="primary" ${bank.available < 2_000_000_000 ? 'disabled' : ''}>+20억 대출</button>
                <button id="btn-bank-borrow-50" class="primary" ${bank.available < 5_000_000_000 ? 'disabled' : ''}>+50억 대출</button>
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button id="btn-bank-repay-5" ${bank.currentLoan <= 0 || state.corpCash <= 0 ? 'disabled' : ''}>5억 상환</button>
                <button id="btn-bank-repay-20" ${bank.currentLoan <= 0 || state.corpCash <= 0 ? 'disabled' : ''}>20억 상환</button>
                <button id="btn-bank-repay-all" class="warn" ${bank.currentLoan <= 0 || state.corpCash <= 0 ? 'disabled' : ''}>전액 상환</button>
              </div>
            </div>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;font-size:12px;">
            <div class="stat-pill">
              <div style="font-weight:800;margin-bottom:6px;">📊 신용등급 산정 기준 (AAA ~ C)</div>
              <ul style="margin:0;padding-left:18px;color:var(--muted);line-height:1.6;">
                <li><b>평판</b>이 높고 최근 3개월 <b>영업이익 흑자</b>일수록 등급 상승</li>
                <li><b>자사주 상장(IPO)</b> 완료 시 신뢰도 가점 (+10점)</li>
                <li>금융당국 <b>감시 게이지 60% 이상</b>·횡령 적발·현금 적자 시 급락</li>
              </ul>
            </div>
            <div class="stat-pill">
              <div style="font-weight:800;margin-bottom:6px;">⚖️ 요정캐피탈 vs 시중은행 차이</div>
              <ul style="margin:0;padding-left:18px;color:var(--muted);line-height:1.6;">
                <li><b>요정캐피탈:</b> 100억 · 연 10% 복리 · <b>50년 만기 전 상환 불가</b></li>
                <li><b>시중은행:</b> 경기·신용 연동 금리 · <b>언제든 수수료 없이 상환 가능</b></li>
                <li>불황기 저금리에 빌려 확장하고 스태그플레이션에 상환하면 유리합니다!</li>
              </ul>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  if (activeTab === 'cycles') {
    const list = state.cycleHistory ?? [];
    const unlocked = state.unlockedEndings ?? [];
    const endingList: ('happy' | 'bad' | 'prison')[] = ['happy', 'bad', 'prison'];
    return `
      <div class="card">
        <h3>🏆 엔딩 달성 기록</h3>
        <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;">
          ${endingList
            .map((k) => {
              const eDef = data.endings[k];
              const got = unlocked.includes(k);
              const borderCol = got ? (k === 'happy' ? 'var(--success)' : 'var(--danger)') : 'var(--panel-border)';
              return `<div class="stat-pill" style="border:1px solid ${borderCol};opacity:${got ? 1 : 0.72};display:flex;justify-content:space-between;align-items:center;gap:10px;">
                <div>
                  <div style="font-weight:800;font-size:13px;">${got ? '✅' : '🔒'} ${eDef?.title ?? k}</div>
                  <div style="font-size:11px;color:var(--muted);margin-top:4px;">${eDef?.subtitle ?? ''}</div>
                </div>
                <span style="font-size:11px;font-weight:700;color:${got ? borderCol : 'var(--muted)'};white-space:nowrap;">${got ? '달성' : '미달성'}</span>
              </div>`;
            })
            .join('')}
        </div>
      </div>
      <div class="card">
        <h3>🔁 회차 기록 (총 ${list.length}회차 완료)</h3>
        ${
          list.length === 0
            ? `<p style="color:var(--muted);font-size:13px;">아직 완료된 회차가 없습니다. 현재 ${state.cycle}회차 진행 중입니다.</p>`
            : `<table class="fin-table">
                <tr><th>회차</th><th class="num">생존 기간</th><th class="num">최고 자산</th><th class="num">최종 부채</th><th>결과</th></tr>
                ${list
                  .map(
                    (c) => `<tr>
                      <td>${c.cycle}회차</td>
                      <td class="num">${c.monthsSurvived}개월</td>
                      <td class="num">${formatKRW(c.maxAssets)}</td>
                      <td class="num" style="color:var(--danger)">${formatKRW(c.finalDebt)}</td>
                      <td>${c.endingReason}</td>
                    </tr>`
                  )
                  .join('')}
              </table>`
        }
      </div>
      <div class="card">
        <h3>📰 지난 회사 종합 리포트 (${(state.companyReports ?? []).length}건)</h3>
        ${
          (state.companyReports ?? []).length === 0
            ? `<p style="color:var(--muted);font-size:13px;">15개월마다 발행되는 회사 종합 리포트가 여기에 저장됩니다.</p>`
            : `<div style="display:flex;flex-direction:column;gap:8px;">
                ${(state.companyReports ?? [])
                  .map(
                    (rep) => `<div class="stat-pill" style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
                      <div>
                        <div style="font-size:13px;font-weight:700;">[${rep.cycle}회차 · ${rep.month}개월차] ${rep.headline}</div>
                        <div style="font-size:11px;color:var(--muted);">15개월 영업손익 ${formatKRW(rep.periodProfit)} · 이익률 ${rep.operatingMarginPct}% · 품질 ${rep.avgQuality} · 브랜드 ${rep.avgBrand}</div>
                      </div>
                      <button class="btn-open-past-report" data-repid="${rep.id}" style="font-size:11px;padding:4px 10px;flex-shrink:0;">다시 보기</button>
                    </div>`
                  )
                  .join('')}
              </div>`
        }
      </div>
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:${devMode ? '12px' : '0'};">
          <h3 style="margin:0;">🛠️ 개발자 모드</h3>
          <label style="font-size:12px;color:var(--muted);cursor:pointer;display:flex;align-items:center;gap:6px;">
            <input type="checkbox" id="chk-dev-mode" ${devMode ? 'checked' : ''} /> 개발자 도구 활성화
          </label>
        </div>
        ${
          devMode
            ? `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px;margin-bottom:10px;">
                 <button id="btn-embezzle" class="danger">💸 법인자금 1,000만 원 횡령 (테스트)</button>
                 <button id="btn-run-sim" class="primary">🧪 50년 밸런스 시뮬레이션</button>
                 <button id="btn-preview-ending">🎬 해피엔딩 연출 미리보기</button>
                 <button id="btn-preview-bad-ending" class="danger">💀 노역선 배드엔딩 미리보기</button>
                 <button id="btn-preview-prison-ending" class="danger">⚖️ 무기징역 엔딩 미리보기</button>
               </div>
               <div style="display:flex;gap:16px;flex-wrap:wrap;">
                 <label style="font-size:12px;color:var(--muted);cursor:pointer;"><input type="checkbox" id="chk-tut-debug" ${tutDebug ? 'checked' : ''} /> 🐛 튜토리얼 디버그</label>
                 <label style="font-size:12px;color:var(--muted);cursor:pointer;"><input type="checkbox" id="chk-footprint" ${showFootprint ? 'checked' : ''} /> 📐 풋프린트 표시</label>
               </div>`
            : ''
        }
      </div>
    `;
  }

  if (activeTab === 'exploits') {
    const surv = state.surveillance;
    const survColor = surv >= 70 ? 'var(--danger)' : surv >= 40 ? 'var(--warn)' : 'var(--success)';
    const survFace = surv >= 70 ? '/images/characters/티어_화남.png' : surv >= 40 ? '/images/characters/티어.png' : '/images/characters/티어_기쁨.png';
    const survStatus = surv >= 70 ? '🚨 적발 위험 매우 높음' : surv >= 40 ? '⚠️ 금융당국 주시 중' : '🟢 감시 안정권';

    return `
      <div id="exploits-panel" class="card ${exploitEffectBanner?.caught ? 'exploit-siren' : ''}" style="border-left:5px solid ${survColor};">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap;margin-bottom:10px;">
          <div style="display:flex;align-items:center;gap:12px;">
            <img src="${encodeURI(survFace)}" alt="요정 감시관" style="width:56px;height:56px;border-radius:12px;object-fit:cover;border:2px solid ${survColor};background:var(--soft-bg);" />
            <div>
              <div style="font-size:15px;font-weight:800;">🕶️ 금융당국 감시 게이지: <span style="color:${survColor};">${surv}%</span></div>
              <div style="font-size:12px;color:var(--muted);">${survStatus} · 가상 경제 메카닉 (적발 시 과징금·평판 하락)</div>
            </div>
          </div>
          <span style="font-size:12px;font-weight:700;padding:4px 10px;border-radius:999px;background:var(--soft-bg);color:${survColor};">${survStatus}</span>
        </div>
        <div class="bar-track" style="height:14px;margin-bottom:12px;">
          <div class="bar-fill" style="width:${surv}%;background:${survColor};transition:width 0.35s ease;"></div>
        </div>

        <div class="stat-pill" style="margin-bottom:12px;padding:12px 16px;display:flex;align-items:center;justify-content:center;gap:18px;flex-wrap:wrap;background:${
          surv >= 70
            ? 'linear-gradient(135deg, rgba(254,242,242,0.94) 0%, rgba(254,226,226,0.85) 100%)'
            : 'linear-gradient(135deg, rgba(248,250,252,0.92) 0%, rgba(239,246,255,0.85) 100%)'
        };border:1px solid ${surv >= 70 ? 'rgba(240,68,82,0.45)' : 'var(--panel-border)'};">
          <div style="display:flex;flex-direction:column;align-items:center;gap:6px;max-width:380px;width:100%;">
            <div style="display:flex;align-items:flex-end;justify-content:space-between;gap:10px;width:100%;">
              <div style="position:relative;flex:${surv >= 70 ? '1' : '1.5'};background:#ffffff;color:#0f172a;border:1.5px solid #94a3b8;border-radius:14px;padding:7px 11px;font-size:11.5px;font-weight:700;line-height:1.4;box-shadow:0 3px 8px rgba(15,23,42,0.08);">
                <span style="color:#6366f1;font-weight:800;">티어</span>: ${
                  surv >= 70 ? '음....전 모르죠??' : '여기서는 클릭 한번에 큰 돈을 벌 수 있어요 대박이죠?'
                }
                <span style="position:absolute;left:28%;bottom:-6px;width:10px;height:10px;background:#ffffff;border-right:1.5px solid #94a3b8;border-bottom:1.5px solid #94a3b8;transform:rotate(45deg);"></span>
              </div>
              <div style="position:relative;flex:${surv >= 70 ? '1.35' : '0.85'};background:#ffffff;color:#0f172a;border:1.5px solid ${surv >= 70 ? '#ef4444' : '#f59e0b'};border-radius:14px;padding:7px 11px;font-size:12px;font-weight:900;text-align:center;line-height:1.35;box-shadow:0 3px 8px rgba(15,23,42,0.08);">
                <span style="color:${surv >= 70 ? '#dc2626' : '#d97706'};">루세트</span>: ${
                  surv >= 70 ? '티어 진짜 괜찮은거 맞아....?' : '진짜?????'
                }
                <span style="position:absolute;left:55%;bottom:-6px;width:10px;height:10px;background:#ffffff;border-right:1.5px solid ${surv >= 70 ? '#ef4444' : '#f59e0b'};border-bottom:1.5px solid ${surv >= 70 ? '#ef4444' : '#f59e0b'};transform:rotate(45deg);"></span>
              </div>
            </div>
            <img src="${encodeURI(surv >= 70 ? '/images/characters/전략_루세트티어_위험.png' : '/images/characters/전략_루세트티어.png')}" alt="티어와 루세트" style="height:${surv >= 70 ? '142px' : '126px'};width:auto;max-width:100%;object-fit:contain;filter:drop-shadow(0 4px 8px rgba(15,23,42,0.12));" />
          </div>
        </div>

        ${
          exploitEffectBanner
            ? `<div class="stat-pill" style="margin-bottom:12px;border:1px solid ${exploitEffectBanner.caught ? 'var(--danger)' : exploitEffectBanner.isLegal ? 'var(--success)' : 'var(--warn)'};font-size:13px;">
                ${exploitEffectBanner.caught ? '🚨 <b>사이렌 경보!</b> ' : exploitEffectBanner.isLegal ? '✨ ' : '🧚 <b>티어의 속삭임:</b> '}
                ${exploitEffectBanner.msg}
              </div>`
            : ''
        }

        <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;">
          ${data.exploits
            .map((exp) => {
              const readyAt = state.exploitCooldowns[exp.id] ?? 0;
              const onCooldown = state.month < readyAt;
              const catchPct = Math.round(calcExploitCatchProb(state, exp) * 100);
              const isLegal = exp.category === 'legal';
              const riskColor = isLegal ? 'var(--success)' : catchPct >= 50 ? 'var(--danger)' : catchPct >= 25 ? 'var(--warn)' : 'var(--success)';
              const iconHtml = exp.image
                ? `<img src="${encodeURI(exp.image)}" style="width:80px;height:80px;border-radius:12px;object-fit:contain;background:var(--panel);border:1px solid var(--panel-border);flex-shrink:0;padding:4px;" onerror="this.style.display='none'" />`
                : `<div style="width:80px;height:80px;border-radius:12px;background:var(--panel);display:flex;align-items:center;justify-content:center;font-size:32px;flex-shrink:0;">${exp.icon ?? '🕶️'}</div>`;

              return `
                <div class="stat-pill" style="display:flex;flex-direction:column;justify-content:space-between;gap:12px;padding:16px;border:1px solid ${isLegal ? 'var(--success)' : 'var(--panel-border)'};">
                  <div style="display:flex;gap:14px;align-items:flex-start;">
                    ${iconHtml}
                    <div style="min-width:0;flex:1;">
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
                        <div style="font-weight:800;font-size:15px;color:${isLegal ? 'var(--success)' : 'var(--text)'};">${exp.name}</div>
                        ${isLegal ? `<span style="font-size:11px;font-weight:800;padding:3px 9px;border-radius:999px;background:rgba(16,185,129,0.16);color:var(--success);white-space:nowrap;flex-shrink:0;">안전한 선택</span>` : ''}
                      </div>
                      <div style="font-size:12px;color:var(--muted);line-height:1.5;margin-bottom:10px;">${exp.description}</div>
                      <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:5px;">
                        <span>예상 수익: <b style="color:${exp.baseProfit >= 0 ? 'var(--success)' : 'var(--muted)'};">${formatKRW(exp.baseProfit)}</b></span>
                        <span>${isLegal ? '<b style="color:var(--success)">위험도 0%</b>' : `적발 위험: <b style="color:${riskColor}">${catchPct}%</b>`}</span>
                      </div>
                      <div class="bar-track" style="height:7px;">
                        <div class="bar-fill" style="width:${isLegal ? 4 : catchPct}%;background:${riskColor};"></div>
                      </div>
                    </div>
                  </div>
                  <button class="btn-exploit ${isLegal ? 'primary' : 'danger'}" data-exp="${exp.id}" ${onCooldown ? 'disabled' : ''} style="padding:10px;font-size:13px;">
                    ${onCooldown ? `쿨다운 (${readyAt - state.month}개월)` : '실행하기'}
                  </button>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>
    `;
  }

  if (activeTab === 'business') {
    const bizTabsHtml = `
      <div class="tabs" style="margin-bottom:12px;">
        <button class="biz-sub ${bizSubTab === 'my_biz' ? 'active' : ''}" data-bsub="my_biz">🏭 내 사업</button>
        <button class="biz-sub ${bizSubTab === 'market' ? 'active' : ''}" data-bsub="market">📊 시장 분석</button>
        <button class="biz-sub ${bizSubTab === 'competitors' ? 'active' : ''}" data-bsub="competitors">🏢 경쟁사 AI</button>
        <button class="biz-sub ${bizSubTab === 'planning' ? 'active' : ''}" data-bsub="planning">🧪 제품 기획</button>
      </div>
    `;

    if (bizSubTab === 'planning') {
      const ind = data.industries.find((i) => i.id === selectedIndustryId) ?? data.industries[0];
      const biz = state.businesses.find((b) => b.industryId === ind.id);
      const indComps = (state.competitors ?? []).filter((c) => c.industryId === ind.id);
      const avgQual = indComps.length > 0 ? Math.round(indComps.reduce((s, c) => s + c.quality, 0) / indComps.length) : 50;
      const avgBrand = indComps.length > 0 ? Math.round(indComps.reduce((s, c) => s + c.brand, 0) / indComps.length) : 40;
      const surveyMonth = state.marketSurveyMonth?.[ind.id];
      const hasInfo = surveyMonth !== undefined && state.month - surveyMonth <= 12;

      const pTxt = data.texts?.planning;
      const pBal = data.balance.planning ?? { rdCost: 400_000_000, rdSuccessProb: 0.5, rdQualityGain: 6, brandAdCost: 300_000_000, brandAdGain: 5 };
      const styleMeta = pTxt?.industryStyles?.[ind.id] ?? { accent: '#3182F6', emoji: '🧪', label: ind.name };
      const accent = styleMeta.accent;
      const rdCost = biz ? calcDynamicRdCost(pBal.rdCost, biz.quality) : pBal.rdCost;
      const brandAdCost = biz ? calcDynamicBrandAdCost(pBal.brandAdCost, biz.brand) : pBal.brandAdCost;
      const qcBrandMaint = biz ? calcQualityBrandMaint(biz) : 0;
      const ceoEffPlan = getCeoConditionEffects(state);
      const effectiveRdProb = Math.max(0.15, Math.min(0.95, pBal.rdSuccessProb + ceoEffPlan.rdProbDelta));
      const canRd = state.corpCash >= rdCost;
      const canBrand = state.corpCash >= brandAdCost;
      const qDiff = biz ? Number((biz.quality - avgQual).toFixed(1)) : 0;
      const bDiff = biz ? Number((biz.brand - avgBrand).toFixed(1)) : 0;
      const diffBadge = (d: number) =>
        d > 0
          ? `<span style="color:var(--danger);font-weight:800;">▲+${d}</span>`
          : d < 0
          ? `<span style="color:var(--accent);font-weight:800;">▼${d}</span>`
          : `<span style="color:var(--muted);">= 0</span>`;

      return `
        ${bizTabsHtml}
        <div id="planning-panel" class="card" style="border-top:4px solid ${accent};">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:14px;">
            <div style="display:flex;align-items:center;gap:10px;">
              <img src="${encodeURI(ind.productIcon)}" style="width:36px;height:36px;object-fit:contain;border-radius:10px;background:var(--soft-bg);padding:4px;" />
              <div>
                <h3 style="margin:0;color:${accent};">${styleMeta.emoji} ${pTxt?.title ?? '제품 기획 · R&D & 브랜드 광고'} (${ind.name})</h3>
                <div style="font-size:11px;color:var(--muted);">내 제품과 경쟁사 평균을 비교해 품질·브랜드 투자를 결정하세요.</div>
              </div>
            </div>
            <div style="display:flex;gap:4px;">
              ${data.industries
                .map((i) => {
                  const st = pTxt?.industryStyles?.[i.id];
                  const isSel = i.id === ind.id;
                  return `<button class="btn-sel-ind" data-ind="${i.id}" style="font-size:11px;padding:5px 10px;${isSel ? `background:${st?.accent ?? 'var(--accent)'};color:#fff;border-color:transparent;` : ''}">${st?.emoji ?? ''} ${i.name}</button>`;
                })
                .join('')}
            </div>
          </div>
          ${
            !biz
              ? `<p style="color:var(--muted);font-size:13px;">먼저 [🏭 내 사업] 탭에서 ${ind.name} 공장을 가동하거나 사업부를 열어 주세요.</p>`
              : `<div style="display:flex;flex-direction:column;gap:14px;">
                  <div class="stat-pill" style="display:flex;flex-direction:column;gap:10px;">
                    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
                      <b style="font-size:13px;">📊 내 회사 vs 경쟁사 평균 (${indComps.length}개사)</b>
                      ${
                        !hasInfo
                          ? `<span title="${pTxt?.lockedTooltip ?? ''}" style="font-size:11px;color:var(--muted);cursor:help;padding:3px 8px;border-radius:999px;background:var(--panel);border:1px solid var(--panel-border);">🔒 ${pTxt?.lockedNotice ?? '상세 데이터 잠김 (추정치)'} ⓘ</span>`
                          : `<span style="font-size:11px;color:var(--success);font-weight:700;">✅ 시장조사 반영됨</span>`
                      }
                    </div>
                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;">
                      <div>
                        <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:4px;">
                          <span>품질 <b style="color:var(--accent);">${biz.quality}</b> vs 평균 <b>${hasInfo ? avgQual : `~${avgQual}`}</b></span>
                          ${diffBadge(qDiff)}
                        </div>
                        <div class="bar-track" style="height:8px;margin-bottom:3px;"><div class="bar-fill" style="width:${Math.min(100, biz.quality)}%;background:#3182F6;"></div></div>
                        <div class="bar-track" style="height:6px;"><div class="bar-fill" style="width:${Math.min(100, avgQual)}%;background:#94A3B8;"></div></div>
                      </div>
                      <div>
                        <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:4px;">
                          <span>브랜드 <b style="color:var(--accent);">${biz.brand}</b> vs 평균 <b>${hasInfo ? avgBrand : `~${avgBrand}`}</b></span>
                          ${diffBadge(bDiff)}
                        </div>
                        <div class="bar-track" style="height:8px;margin-bottom:3px;"><div class="bar-fill" style="width:${Math.min(100, biz.brand)}%;background:#3182F6;"></div></div>
                        <div class="bar-track" style="height:6px;"><div class="bar-fill" style="width:${Math.min(100, avgBrand)}%;background:#94A3B8;"></div></div>
                      </div>
                    </div>
                  </div>

                  <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;">
                    <div class="stat-pill ${planningAnimState === 'rd' ? 'planning-rd-active' : ''}" style="position:relative;display:flex;flex-direction:column;justify-content:space-between;gap:14px;padding:18px;border-left:4px solid ${accent};">
                      <div style="width:100%;height:170px;border-radius:14px;background:var(--panel);border:1px solid var(--panel-border);display:flex;align-items:center;justify-content:center;padding:8px;overflow:hidden;">
                        <img src="${encodeURI(pTxt?.rdIcon ?? '/images/characters/연구원_프로필.png')}" style="width:100%;height:100%;object-fit:contain;" onerror="this.style.display='none'" />
                      </div>
                      <div>
                        <div style="font-weight:800;font-size:16px;margin-bottom:4px;">🧪 ${pTxt?.rdTitle ?? 'R&D 품질 연구'}</div>
                        <div style="font-size:13px;color:var(--muted);">성공 시 <b style="color:var(--success);">품질 +${pBal.rdQualityGain}</b> · 비용 <b>${formatKRW(rdCost)}</b> <span style="font-size:11px;">(품질 상승 시 비용 증가)</span></div>
                      </div>
                      <div>
                        <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:5px;">
                          <span style="color:var(--muted);">연구 성공률 ${ceoEffPlan.rdProbDelta !== 0 ? `<b style="color:${ceoEffPlan.rdProbDelta > 0 ? 'var(--success)' : 'var(--danger)'};">(CEO ${ceoEffPlan.rdProbDelta > 0 ? '+' : ''}${Math.round(ceoEffPlan.rdProbDelta * 100)}%p)</b>` : ''}</span>
                          <b style="color:${accent};">${Math.round(effectiveRdProb * 100)}%</b>
                        </div>
                        <div class="bar-track" style="height:10px;">
                          <div class="bar-fill" style="width:${Math.round(effectiveRdProb * 100)}%;background:${accent};"></div>
                        </div>
                      </div>
                      <button id="btn-rd-launch" class="primary" ${canRd ? '' : 'disabled'} title="${canRd ? 'R&D 품질 연구를 착수합니다.' : pTxt?.insufficientFundsTooltip ?? '자금이 부족합니다.'}" style="padding:12px;font-size:14px;${canRd ? `background:${accent};border-color:${accent};` : ''}">
                        🔬 R&amp;D 연구 착수 (${formatKRW(rdCost)})
                      </button>
                    </div>

                    <div class="stat-pill" style="position:relative;display:flex;flex-direction:column;justify-content:space-between;gap:14px;padding:18px;border-left:4px solid ${accent};">
                      ${planningAnimState === 'brand' ? `<span class="planning-brand-spark">✨💖⭐</span>` : ''}
                      <div style="width:100%;height:170px;border-radius:14px;background:var(--panel);border:1px solid var(--panel-border);display:flex;align-items:center;justify-content:center;padding:8px;overflow:hidden;">
                        <img src="${encodeURI(pTxt?.brandIcon ?? '/images/characters/루세트_광고.png')}" style="width:100%;height:100%;object-fit:contain;" onerror="this.style.display='none'" />
                      </div>
                      <div>
                        <div style="font-weight:800;font-size:16px;margin-bottom:4px;">📣 ${pTxt?.brandTitle ?? '브랜드 광고 캠페인'}</div>
                        <div style="font-size:13px;color:var(--muted);">확정 효과 <b style="color:var(--success);">브랜드 +${pBal.brandAdGain}</b> · 비용 <b>${formatKRW(brandAdCost)}</b> <span style="font-size:11px;">(브랜드 상승 시 비용 증가)</span></div>
                      </div>
                      <div>
                        <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:5px;">
                          <span style="color:var(--muted);">고품질·브랜드 월 유지비</span>
                          <b style="color:${qcBrandMaint > 0 ? 'var(--warn)' : 'var(--muted)'};">${qcBrandMaint > 0 ? `-${formatKRW(qcBrandMaint)}/월` : '0원 (기본 구간)'}</b>
                        </div>
                        <div class="bar-track" style="height:10px;">
                          <div class="bar-fill" style="width:100%;background:var(--success);"></div>
                        </div>
                      </div>
                      <button id="btn-brand-ad" class="primary" ${canBrand ? '' : 'disabled'} title="${canBrand ? '업종별 브랜드 광고 캠페인을 집행합니다.' : pTxt?.insufficientFundsTooltip ?? '자금이 부족합니다.'}" style="padding:12px;font-size:14px;${canBrand ? `background:${accent};border-color:${accent};` : ''}">
                        📣 브랜드 광고 집행 (${formatKRW(brandAdCost)})
                      </button>
                    </div>
                  </div>

                  <div class="stat-pill" style="display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap;padding:14px 16px;border:1.5px solid ${biz.vipLockIn ? '#8B5CF6' : 'var(--panel-border)'};background:${biz.vipLockIn ? 'rgba(139,92,246,0.08)' : 'var(--soft-bg)'};">
                    <div>
                      <div style="font-size:14px;font-weight:800;color:${biz.vipLockIn ? '#7C3AED' : 'var(--text)'};">
                        💎 VIP 충성고객 락인 (${ind.name}) ${biz.vipLockIn ? '<span style="font-size:11px;padding:2px 8px;border-radius:999px;background:#7C3AED;color:#fff;margin-left:6px;">가동 중</span>' : ''}
                      </div>
                      <div style="font-size:12px;color:var(--muted);margin-top:3px;">
                        브랜드 70 이상 해금 · 유지비 월 8,000만 원 · <b>브랜드 상한 100→120</b> · 하락 50% 완화 · <b>적정가(≤1.25배) 경쟁력 +22%</b> (폭리 &gt;1.4배 시 이탈 페널티)
                      </div>
                    </div>
                    <button id="btn-toggle-vip-lockin" class="${biz.vipLockIn ? 'warn' : 'primary'}" ${!biz.vipLockIn && biz.brand < 70 ? 'disabled' : ''} style="padding:9px 16px;font-weight:800;">
                      ${biz.vipLockIn ? '💎 VIP 락인 해제' : biz.brand >= 70 ? '💎 VIP 충성고객 락인 가동' : `🔒 브랜드 70 필요 (현재 ${biz.brand})`}
                    </button>
                  </div>
                </div>`
          }
        </div>
      `;
    }

    if (bizSubTab === 'competitors') {
      const comps = state.competitors ?? [];
      return `
        ${bizTabsHtml}
        <div id="competitors-panel" class="card">
          <h3>🏢 경쟁사 기업 현황 (${comps.length}개사)</h3>
          <div style="display:flex;flex-direction:column;gap:10px;">
            ${comps
              .map((c) => {
                const indName = data.industries.find((i) => i.id === c.industryId)?.name ?? c.industryId;
                const sDiff = Number((c.marketShare - (c.prevMarketShare ?? c.marketShare)).toFixed(1));
                const qDiff = Number((c.quality - (c.prevQuality ?? c.quality)).toFixed(1));
                const bDiff = Number((c.brand - (c.prevBrand ?? c.brand)).toFixed(1));
                const pDiff = Math.round(c.price - (c.prevPrice ?? c.price));
                const arrow = (v: number, isPrice = false) =>
                  v > 0
                    ? `<span style="color:var(--danger);font-size:10px;font-weight:700;">▲${isPrice ? formatUnitKRW(v) : v}</span>`
                    : v < 0
                    ? `<span style="color:var(--accent);font-size:10px;font-weight:700;">▼${isPrice ? formatUnitKRW(Math.abs(v)) : Math.abs(v)}</span>`
                    : '';
                const pIcon = c.personality === '공격적' ? '⚔️' : c.personality === '모방형' ? '🎭' : '🛡️';
                const portrait = c.logo ? encodeURI(c.logo) : '/images/characters/직원_프로필.png';
                const stakePct = getCompetitorStakePct(state, c, data.balance);
                const statusBadge = c.mergedByPlayer
                  ? `<span style="margin-left:4px;font-size:10px;padding:2px 7px;border-radius:999px;background:#7C3AED;color:#fff;">🏆 완전 흡수합병 (시장 퇴출)</span>`
                  : c.bankrupt
                  ? `<span style="margin-left:4px;font-size:10px;padding:2px 7px;border-radius:999px;background:var(--danger);color:#fff;">🔥 파산 상태 (흡수합병 가능)</span>`
                  : c.acquiredByPlayer
                  ? `<span style="margin-left:4px;font-size:10px;padding:2px 7px;border-radius:999px;background:var(--success);color:#fff;">👑 자회사 · 월이익 40% 배당</span>`
                  : stakePct >= 20
                  ? `<span style="margin-left:4px;font-size:10px;padding:2px 7px;border-radius:999px;background:var(--accent);color:#fff;">지분 ${stakePct}% (시너지 +8%)</span>`
                  : stakePct > 0
                  ? `<span style="margin-left:4px;font-size:10px;color:var(--accent);font-weight:700;">지분 ${stakePct}%</span>`
                  : '';
                const cardStyle = c.mergedByPlayer
                  ? 'opacity:0.65;border:1.5px solid #7C3AED;background:rgba(139,92,246,0.06);'
                  : c.bankrupt
                  ? 'border:1.5px solid var(--danger);background:rgba(240,68,82,0.06);'
                  : c.acquiredByPlayer
                  ? 'border:1.5px solid var(--success);background:rgba(16,185,129,0.06);'
                  : '';
                return `<div class="stat-pill" style="display:grid;grid-template-columns:60px 1.35fr 0.95fr 145px;gap:12px;align-items:center;${cardStyle}" title="${c.lastAction}">
                  <img src="${portrait}" style="width:56px;height:56px;border-radius:10px;object-fit:cover;background:var(--panel);" />
                  <div style="font-size:12px;line-height:1.5;">
                    <div style="font-size:14px;font-weight:800;">
                      ${c.mergedByPlayer ? '🏆' : c.bankrupt ? '🔥' : c.acquiredByPlayer ? '👑' : pIcon} ${c.name} <span style="font-size:11px;color:var(--muted);">(${indName})</span>
                      ${
                        c.isStartup
                          ? !c.mergedByPlayer
                            ? '<span style="margin-left:4px;font-size:10px;padding:2px 6px;border-radius:999px;background:#0ea5e9;color:#fff;">🆕 신생 도전자</span>'
                            : ''
                          : c.tier === 'large'
                          ? '<span style="margin-left:4px;font-size:10px;padding:2px 6px;border-radius:999px;background:#1e3a8a;color:#fff;">🏢 대기업</span>'
                          : '<span style="margin-left:4px;font-size:10px;padding:2px 6px;border-radius:999px;background:#0f766e;color:#fff;">🏪 중소기업</span>'
                      }
                      ${statusBadge}
                    </div>
                    <div>보유 현금: <b>${formatKRW(c.cash)}</b> · 가격: <b>${formatUnitKRW(c.price)}</b> ${arrow(pDiff, true)}</div>
                    <div style="color:var(--muted);">연 매출 ${formatKRW(c.annualRevenue ?? 0)} · 연 순이익 <b style="color:var(--success)">${formatKRW(c.annualProfit ?? 0)}</b></div>
                    <div style="display:flex;gap:5px;margin-top:6px;flex-wrap:wrap;">
                      ${
                        c.mergedByPlayer
                          ? `<span style="font-size:11px;color:#7C3AED;font-weight:700;">✨ 점유율·기술력 완전 흡수 완료</span>`
                          : `
                            <button class="btn-comp-stock" data-stock="${c.stockId}" style="font-size:11px;padding:3px 8px;">📈 주식 매수 (${stakePct}%)</button>
                            ${
                              !c.bankrupt && stakePct >= 25
                                ? `<button class="btn-comp-pressure warn" data-cid="${c.id}" style="font-size:11px;padding:3px 8px;" title="지분 25%+: 품질·브랜드 -5, 특별배당 회수, 주가 -12% 하락 (3개월 쿨다운)">✂️ 경영 간섭</button>`
                                : ''
                            }
                            ${
                              !c.acquiredByPlayer && !c.bankrupt && stakePct >= 51
                                ? `<button class="btn-comp-ma primary" data-cid="${c.id}" style="font-size:11px;padding:3px 8px;" title="지분 51%+: 자회사 편입 (매월 순이익 40% 배당)">👑 자회사 편입</button>`
                                : ''
                            }
                            ${
                              !c.bankrupt && stakePct >= 51
                                ? `<button class="btn-comp-bankrupt danger" data-cid="${c.id}" style="font-size:11px;padding:3px 8px;" title="지분 51%+: 현금 70% 회수 + 주가 -55% + 파산 유도 (감시 +12)">🔥 파산 유도</button>`
                                : ''
                            }
                            ${
                              c.bankrupt || stakePct >= 85
                                ? `<button class="btn-comp-merge primary" data-cid="${c.id}" style="font-size:11px;padding:3px 8px;background:#7C3AED;border-color:#7C3AED;" title="100% 보유 시 지분 희석 없이 현금 100% 흡수! 85~99% 보유 시 합병비율(경쟁사주가÷내주가)에 따라 신주 발행 및 우호지분 희석">🏆 완전 흡수합병</button>`
                                : ''
                            }
                          `
                      }
                    </div>
                  </div>
                  <div style="font-size:11px;display:flex;flex-direction:column;gap:4px;">
                    <div>점유율 <b>${c.marketShare}%</b> ${arrow(sDiff)} <div class="bar-track" style="height:5px;"><div class="bar-fill" style="width:${Math.min(100, c.marketShare)}%;background:var(--accent);"></div></div></div>
                    <div>품질 <b>${c.quality}</b> ${arrow(qDiff)} <div class="bar-track" style="height:5px;"><div class="bar-fill" style="width:${c.quality}%;background:var(--success);"></div></div></div>
                    <div>브랜드 <b>${c.brand}</b> ${arrow(bDiff)} <div class="bar-track" style="height:5px;"><div class="bar-fill" style="width:${c.brand}%;background:var(--warn);"></div></div></div>
                  </div>
                  <div style="text-align:right;">
                    <div style="font-size:10px;color:var(--muted);margin-bottom:2px;">영업순이익 추이</div>
                    <canvas class="comp-spark" data-cid="${c.id}" width="130" height="42" style="background:var(--panel);border-radius:6px;"></canvas>
                  </div>
                </div>`;
              })
              .join('')}
          </div>
        </div>
      `;
    }

    if (bizSubTab === 'market') {
      const comps = state.competitors ?? [];
      const indAccentMap: Record<string, string> = {
        apparel: '#E91E63',
        electronics: '#3182F6',
        food: '#10B981',
      };
      const maxDemand = Math.max(1, ...data.industries.map((i) => i.baseMonthlyDemand));

      return `
        ${bizTabsHtml}
        <div id="market-analysis-wrap">
        <div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap;background:linear-gradient(135deg, rgba(49,130,246,0.08), rgba(16,185,129,0.05));">
          <div style="display:flex;align-items:center;gap:14px;">
            <div style="position:relative;width:64px;height:64px;flex-shrink:0;">
              <img src="${encodeURI('/images/characters/루세트_생각.png')}" alt="시장 분석 중인 루세트" style="width:64px;height:64px;border-radius:14px;object-fit:cover;border:2px solid var(--accent);background:var(--panel);" />
              <span class="market-magnifier" style="position:absolute;right:-6px;bottom:-4px;font-size:22px;filter:drop-shadow(0 2px 4px rgba(0,0,0,0.25));">🔍</span>
            </div>
            <div>
              <div style="font-size:15px;font-weight:800;">🏙️ 시장 분석실 — 업종별 수요·경쟁 강도</div>
              <div style="font-size:12px;color:var(--muted);margin-top:2px;">돋보기로 각 업종의 수요와 경쟁사 동향을 살펴보세요.</div>
            </div>
          </div>
          <button id="btn-fairy-intel" style="font-size:12px;">🧚 요정의 첩보 (1,000만 원)</button>
        </div>

        ${
          state.fairyIntel
            ? `<div class="card" style="padding:10px 14px;font-size:12px;border-left:4px solid var(--accent);">
                🧚 <b>요정의 첩보 (${state.month - state.fairyIntel.month}개월 전 · 신뢰도 ${state.fairyIntel.reliability}%):</b> ${state.fairyIntel.text}
              </div>`
            : ''
        }

        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:14px;">
          ${data.industries
            .map((ind) => {
              const accent = indAccentMap[ind.id] ?? '#3182F6';
              const indComps = comps.filter((c) => c.industryId === ind.id);
              const avgPrice = indComps.length > 0 ? Math.round(indComps.reduce((s, c) => s + c.price, 0) / indComps.length) : ind.baseMarketPrice;
              const avgQual = indComps.length > 0 ? Math.round(indComps.reduce((s, c) => s + c.quality, 0) / indComps.length) : 50;
              const avgBrand = indComps.length > 0 ? Math.round(indComps.reduce((s, c) => s + c.brand, 0) / indComps.length) : 50;
              const surveyMonth = state.marketSurveyMonth?.[ind.id];
              const hasStake = indComps.some((c) => (state.holdings.find((h) => h.stockId === c.stockId)?.shares ?? 0) >= 5000);
              const infoUnlocked = hasStake || (surveyMonth !== undefined && state.month - surveyMonth <= 12);
              const demandPct = Math.round((ind.baseMonthlyDemand / maxDemand) * 100);
              const compIntensity = avgQual >= 65 ? { label: '치열', color: 'var(--danger)' } : avgQual >= 52 ? { label: '보통', color: 'var(--warn)' } : { label: '여유', color: 'var(--success)' };
              const isScanning = scanningMarketIndId === ind.id;
              const sparkPts = [0.88, 0.94, 0.91, 0.97, 1.0, 1.04].map((m, idx) => `${idx * 22},${24 - Math.round((m - 0.85) * 90)}`).join(' ');

              return `<div class="card" style="position:relative;overflow:hidden;border-top:4px solid ${accent};margin:0;">
                ${isScanning ? `<div class="market-scan-beam"></div>` : ''}
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">
                  <div style="display:flex;align-items:center;gap:8px;">
                    <img src="${encodeURI(ind.productIcon)}" style="width:36px;height:36px;object-fit:contain;border-radius:8px;background:var(--soft-bg);padding:3px;" />
                    <div>
                      <div style="font-size:14px;font-weight:800;color:${accent};">${ind.name}</div>
                      <div style="font-size:11px;color:var(--muted);">${ind.productName}</div>
                    </div>
                  </div>
                  <span style="font-size:11px;font-weight:700;padding:3px 8px;border-radius:999px;background:var(--soft-bg);color:${compIntensity.color};">경쟁 ${compIntensity.label}</span>
                </div>

                <div style="margin-bottom:10px;">
                  <div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:3px;">
                    <span style="color:var(--muted);">월 수요 규모</span>
                    <b>${ind.baseMonthlyDemand.toLocaleString()}개</b>
                  </div>
                  <div class="bar-track" style="height:7px;">
                    <div class="bar-fill" style="width:${demandPct}%;background:${accent};"></div>
                  </div>
                </div>

                <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;margin-bottom:10px;">
                  <div>평균 가격: <b>${formatUnitKRW(avgPrice)}</b></div>
                  <svg width="110" height="26" viewBox="0 0 110 26" aria-label="수요 추이">
                    <polyline fill="none" stroke="${accent}" stroke-width="2" points="${sparkPts}" />
                  </svg>
                </div>

                <div style="padding:8px 10px;border-radius:10px;background:var(--soft-bg);font-size:12px;display:flex;justify-content:space-between;align-items:center;gap:8px;">
                  ${
                    infoUnlocked
                      ? `<div>
                          <div>평균 품질 <b>${avgQual}</b> · 브랜드 <b>${avgBrand}</b></div>
                          <div style="font-size:11px;margin-top:2px;">월 시장 규모 <b>${formatKRW(ind.baseMonthlyDemand * avgPrice)}</b></div>
                          <div style="font-size:11px;margin-top:1px;">개당 마진 <b>+${formatUnitKRW(Math.max(0, avgPrice - getMaterialPrice(state, ind)))}</b></div>
                          <div style="font-size:11px;color:var(--muted);margin-top:2px;">${hasStake ? '지분 5%+ 보유 공개' : `${state.month - (surveyMonth ?? 0)}개월 전 조사`} ${avgQual < 60 ? '· <b style="color:var(--accent);">💡 빈틈 기회</b>' : ''}</div>
                        </div>`
                      : `<div title="시장조사(3,000만 원)를 진행하거나 해당 업종 경쟁사 지분을 5% 이상 보유하면 상세 품질·브랜드 정보가 공개됩니다." style="color:var(--muted);cursor:help;">
                          🔒 상세 정보 잠김 <span style="font-size:11px;">(ⓘ)</span>
                        </div>`
                  }
                  <button class="btn-market-survey" data-ind="${ind.id}" style="font-size:11px;padding:5px 9px;flex-shrink:0;">🔍 조사 (3,000만)</button>
                </div>
              </div>`;
            })
            .join('')}
        </div>
        </div>
      `;
    }

    const ind = data.industries.find((i) => i.id === selectedIndustryId) ?? data.industries[0];
    let biz = state.businesses.find((b) => b.industryId === ind.id);
    if (!biz) {
      biz = createBusinessUnit(ind);
      state.businesses.push(biz);
    }

    const industrySelector = `
      <div class="card" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;padding:12px 16px;">
        <div style="font-size:14px;font-weight:700;">🏭 통합 본사 &amp; 생산 관리 <span style="font-size:12px;color:var(--muted);font-weight:400;">(공장 클릭 시 생산 품목 선택 · 항구 클릭 시 원자재 매입)</span></div>
        <div style="display:flex;align-items:center;gap:10px;font-size:12px;flex-wrap:wrap;">
          <button id="btn-open-port" style="font-size:12px;padding:5px 10px;">⚓ 항구 · 자동매입${state.procurement?.hired ? ' (가동중)' : ''}</button>
          <button id="btn-toggle-auto-throttle" style="font-size:12px;padding:5px 10px;${biz.autoThrottleProd !== false ? 'border-color:var(--success);color:var(--success);font-weight:700;' : ''}" title="완제품 재고가 월 판매량의 2.5배를 넘으면 자동으로 공장 생산을 줄여 보관료 폭탄을 막습니다">📦 과잉재고 자동감산: ${biz.autoThrottleProd !== false ? 'ON' : 'OFF'}</button>
          <span>대기업 위협도: <b style="color:${state.bigCorpThreat >= 70 ? 'var(--danger)' : 'var(--warn)'}">${state.bigCorpThreat}%</b></span>
          ${
            state.acquiredBigCorp
              ? `<span style="color:var(--success);font-weight:700;">👑 경쟁 대기업 인수 완료</span>`
              : `<button id="btn-ma-bigcorp" class="primary">🏢 대기업 M&A (${formatKRW(BIG_CORP_MA_COST)})</button>`
          }
        </div>
      </div>
    `;

    const activeWithData = data.industries
      .filter((i) => {
        const b = state.businesses.find((x) => x.industryId === i.id);
        return !!b && (b.factories > 0 || b.materialStock > 0 || b.productStock > 0 || b.lastMonthRevenue > 0);
      })
      .sort((a, b) => {
        const ba = state.businesses.find((x) => x.industryId === a.id);
        const bb = state.businesses.find((x) => x.industryId === b.id);
        // 1순위: 원자재 보유량 내림차순
        const matDiff = (bb?.materialStock ?? 0) - (ba?.materialStock ?? 0);
        if (matDiff !== 0) return matDiff;
        // 2순위: 원자재가 동률(예: 생산으로 모두 0개)이면 가장 최근에 생산했던 업종 우선
        const lastProdMonthDiff = (bb?.lastProducedMonth ?? -1) - (ba?.lastProducedMonth ?? -1);
        if (lastProdMonthDiff !== 0) return lastProdMonthDiff;
        const prodDiff = (bb?.lastMonthProduced ?? 0) - (ba?.lastMonthProduced ?? 0);
        if (prodDiff !== 0) return prodDiff;
        return (bb?.factories ?? 0) - (ba?.factories ?? 0);
      });
    const activeIndustries = activeWithData.length > 0 ? activeWithData : [ind];

    const flowDur = state.speed >= 4 ? '0.5s' : state.speed >= 2 ? '0.9s' : state.speed >= 1 ? '1.4s' : '2.4s';
    const invBottleneck = biz.productStock > Math.max(500, biz.lastMonthSold * 2);
    const prodBottleneck = biz.factories > 0 && biz.lastMonthProduced === 0;
    const bizNet = biz.lastMonthRevenue - biz.lastMonthCogs - biz.lastMonthOpex;

    const indMeta: Record<string, { emoji: string; color: string; bg: string }> = {
      apparel: { emoji: '🧥', color: '#8B5CF6', bg: 'rgba(139,92,246,0.08)' },
      electronics: { emoji: '📱', color: '#2563EB', bg: 'rgba(37,99,235,0.08)' },
      food: { emoji: '🍽️', color: '#EA580C', bg: 'rgba(234,88,12,0.08)' },
    };
    const primaryGridBiz = state.businesses.find((x) => !x.secondary) ?? state.businesses[0] ?? biz;
    const unifiedGrid = primaryGridBiz.grid ?? [];

    return `
      ${bizTabsHtml}
      ${renderMonthAtAGlance()}
      ${industrySelector}
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
          <h3 style="margin:0;">📊 3업종 통합 현황 (패션·전자·식품 한눈에 보기)</h3>
          <span style="font-size:11px;color:var(--muted);">카드를 클릭하면 해당 업종 상세 조작·부지 필터로 전환됩니다</span>
        </div>
        <div class="tri-ind-grid" style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-bottom:12px;">
          ${data.industries
            .map((indItem) => {
              const meta = indMeta[indItem.id] ?? { emoji: '🏭', color: '#3182F6', bg: 'rgba(49,130,246,0.08)' };
              const uBiz = state.businesses.find((x) => x.industryId === indItem.id);
              const fCount = unifiedGrid.filter((g) => g.type === 'factory' && (g.recipeId ?? 'apparel') === indItem.id).length;
              const mat = uBiz?.materialStock ?? 0;
              const prod = uBiz?.lastMonthProduced ?? 0;
              const stock = uBiz?.productStock ?? 0;
              const sold = uBiz?.lastMonthSold ?? 0;
              const share = uBiz?.marketShare ?? 0;
              const net = uBiz ? uBiz.lastMonthRevenue - uBiz.lastMonthCogs - uBiz.lastMonthOpex : 0;
              const isCur = indItem.id === ind.id;
              return `
                <div class="btn-tri-ind" data-ind="${indItem.id}" style="cursor:pointer;padding:11px 12px;border-radius:12px;border:2px solid ${
                  isCur ? meta.color : 'var(--panel-border)'
                };background:${isCur ? meta.bg : 'var(--soft-bg)'};transition:border-color 0.15s ease;">
                  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                    <span style="font-weight:800;font-size:13px;color:${meta.color};">${meta.emoji} ${indItem.name}</span>
                    <span style="font-size:11px;font-weight:700;padding:2px 7px;border-radius:999px;background:${
                      fCount > 0 ? meta.color : 'var(--panel-border)'
                    };color:${fCount > 0 ? '#fff' : 'var(--muted)'};">공장 ${fCount}동</span>
                  </div>
                  <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px 8px;font-size:11px;color:var(--muted);margin-bottom:6px;">
                    <div>원자재: <b style="color:var(--text);">${mat.toLocaleString()}</b></div>
                    <div>생산: <b style="color:var(--text);">${prod.toLocaleString()}</b></div>
                    <div>재고: <b style="color:var(--text);">${stock.toLocaleString()}</b></div>
                    <div>판매: <b style="color:var(--text);">${sold.toLocaleString()}</b></div>
                  </div>
                  <div style="display:flex;justify-content:space-between;align-items:center;padding-top:6px;border-top:1px dashed var(--panel-border);font-size:11.5px;">
                    <span style="color:var(--muted);">점유율 <b>${share}%</b></span>
                    <span style="font-weight:800;color:${net >= 0 ? 'var(--success)' : 'var(--danger)'};">${net >= 0 ? '+' : ''}${formatKRW(net)}</span>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:6px;">
          <div style="font-size:12px;font-weight:700;color:var(--muted);">💸 선택 업종 흐름 상세 (${ind.name})</div>
        </div>
        <div class="flow-diagram" style="--flow-dur:${flowDur};">
          <div class="flow-node"><b>원자재</b><div style="color:var(--muted);">재고 ${biz.materialStock.toLocaleString()}개</div></div>
          <div class="flow-arrow">→<span class="flow-coin">📦</span></div>
          <div class="flow-node ${prodBottleneck ? 'bottleneck-yellow' : ''}" title="${prodBottleneck ? '생산이 멈췄습니다! 직원이나 자금을 확인하세요' : ''}">
            <b>공장 생산</b><div>${biz.lastMonthProduced.toLocaleString()}개</div>
          </div>
          <div class="flow-arrow">→<span class="flow-coin">📦</span></div>
          <div class="flow-node ${invBottleneck ? 'bottleneck-red' : ''}" title="${invBottleneck ? '팔리지 않아요! 재고가 쌓이고 있습니다' : ''}">
            <b>재고</b><div>${biz.productStock.toLocaleString()}개</div>
          </div>
          <div class="flow-arrow">→<span class="flow-coin">🪙</span></div>
          <div class="flow-node"><b>매장 판매</b><div>${biz.lastMonthSold.toLocaleString()}개</div></div>
          <div class="flow-arrow">→<span class="flow-coin">💰</span></div>
          <div class="flow-node"><b>매출</b><div style="color:var(--success);font-weight:700;">${formatKRW(biz.lastMonthRevenue)}</div></div>
          <div class="flow-arrow">→<span class="flow-coin">💸</span></div>
          <div class="flow-node"><b>비용</b><div style="color:var(--danger);">-${formatKRW(biz.lastMonthCogs + biz.lastMonthOpex)}</div></div>
          <div class="flow-arrow">→</div>
          <div class="flow-node"><b>순이익</b><div style="font-weight:700;color:${bizNet >= 0 ? 'var(--success)' : 'var(--danger)'};">${bizNet >= 0 ? '+' : ''}${formatKRW(bizNet)}</div></div>
        </div>
      </div>

      <div id="grid-placement-card" class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:8px;">
          <h3 style="margin:0;">🗺️ 12×8 부지 배치 ${movingBuildingId ? '<span style="color:var(--warn)">(이동할 빈 타일 클릭)</span>' : ''}</h3>
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
            <div style="display:flex;gap:4px;align-items:center;">
              <button class="btn-grid-filter ${gridIndustryFilter === 'all' ? 'primary' : ''}" data-filter="all" style="font-size:11px;padding:3px 8px;">전체</button>
              <button class="btn-grid-filter ${gridIndustryFilter === 'apparel' ? 'primary' : ''}" data-filter="apparel" style="font-size:11px;padding:3px 8px;${gridIndustryFilter === 'apparel' ? 'background:#8B5CF6;border-color:#8B5CF6;' : ''}">🧥 의류</button>
              <button class="btn-grid-filter ${gridIndustryFilter === 'electronics' ? 'primary' : ''}" data-filter="electronics" style="font-size:11px;padding:3px 8px;${gridIndustryFilter === 'electronics' ? 'background:#2563EB;border-color:#2563EB;' : ''}">📱 전자</button>
              <button class="btn-grid-filter ${gridIndustryFilter === 'food' ? 'primary' : ''}" data-filter="food" style="font-size:11px;padding:3px 8px;${gridIndustryFilter === 'food' ? 'background:#EA580C;border-color:#EA580C;' : ''}">🍽️ 식품</button>
            </div>
            <span style="font-size:11px;color:var(--success);font-weight:700;">🚚 ${calcGridLogisticsBonus(unifiedGrid, data.map).label}</span>
            <button id="btn-iso-fullscreen" style="font-size:11px;padding:4px 10px;">⛶ 전체화면</button>
          </div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;align-items:center;">
          <button class="btn-pal ${selectedBuildingType === 'select' ? 'active' : ''}" data-btype="select" style="font-size:12px;">
            🔍 선택 / 부지매입·벌목 (5,000만)
          </button>
          ${data.buildings
            .map(
              (b) => `<button class="btn-pal ${selectedBuildingType === b.type ? 'active' : ''}" data-btype="${b.type}" style="font-size:12px;">
                ${b.icon} ${b.name} (${formatKRW(b.cost)})
              </button>`
            )
            .join('')}
          ${lastPlacedUndo && lastPlacedUndo.month === state.month ? `<button id="btn-grid-undo" class="warn" style="font-size:12px;margin-left:auto;">↩️ 방금 배치 되돌리기 (100% 환불)</button>` : ''}
        </div>
        <div style="display:flex;flex-direction:column;gap:14px;">
          <canvas id="iso-grid-canvas" style="width:100%;height:540px;border-radius:14px;cursor:pointer;display:block;"></canvas>
          <div class="stat-pill" style="font-size:12px;">
            ${(() => {
              const selB = unifiedGrid.find((g) => g.id === selectedGridBuildingId);
              const selDef = selB ? data.buildings.find((d) => d.type === selB.type) : null;
              if (!selB || !selDef) {
                return `<div style="color:var(--muted);">빈 타일을 클릭하면 선택한 건물을 배치하고, 건물을 클릭하면 상세 정보를 볼 수 있습니다.</div>`;
              }
              const upCost = Math.round(selDef.cost * 0.7 * selB.level);
              return `
                <div style="font-weight:700;font-size:14px;margin-bottom:4px;">${selDef.icon} ${selDef.name} (Lv.${selB.level})</div>
                <div style="color:${selB.connected ? 'var(--success)' : 'var(--danger)'};font-weight:700;margin-bottom:6px;">
                  ${selB.connected ? '● 정상 연결됨' : '⚠️ 미연결! 본사와 인접하게 배치하세요'}
                </div>
                <div style="color:var(--muted);margin-bottom:8px;">${selDef.desc}<br/>월 유지비: ${formatKRW(selDef.monthlyMaint * selB.level)}</div>
                ${
                  selB.type === 'factory'
                    ? `<div id="factory-recipe-box" style="margin-bottom:10px;padding:10px;background:var(--panel);border:1px solid var(--panel-border);border-radius:10px;">
                        <div style="font-weight:700;margin-bottom:8px;">📘 제조업 가이드 — 생산 품목 선택</div>
                        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;">
                          ${data.industries
                            .map((indItem) => {
                              const activeRec = (selB.recipeId ?? 'apparel') === indItem.id;
                              return `<button class="btn-factory-recipe ${activeRec ? 'active' : ''}" data-rec="${indItem.id}" style="display:flex;flex-direction:column;align-items:center;gap:4px;padding:8px;border:1px solid ${activeRec ? 'var(--accent)' : 'var(--panel-border)'};">
                                <div style="display:flex;align-items:center;gap:4px;">
                                  <img src="${encodeURI(indItem.materialIcon)}" style="width:28px;height:28px;object-fit:contain;" />
                                  <span>→</span>
                                  <img src="${encodeURI(indItem.productIcon)}" style="width:28px;height:28px;object-fit:contain;" />
                                </div>
                                <span style="font-size:11px;font-weight:700;">${indItem.productName}</span>
                                <span style="font-size:10px;color:var(--muted);">${indItem.materialName}</span>
                              </button>`;
                            })
                            .join('')}
                        </div>
                      </div>`
                    : ''
                }
                <div style="display:flex;gap:6px;align-items:center;margin-bottom:6px;">
                  <button id="btn-grid-upgrade" class="primary" style="flex:1;" ${selB.level >= 5 ? 'disabled' : ''}>
                    ${selB.level >= 5 ? '최대 레벨 (Lv.5)' : `⬆️ 증축 Lv.${selB.level + 1} (${formatKRW(upCost)})`}
                  </button>
                  <span title="${(() => {
                    const effects: Record<string, string> = {
                      hq: '레벨업 시 본사 연결 보너스 및 기업 신뢰도 상승',
                      factory: '레벨당 생산량 +100% 증가 (Lv.2: 2배, Lv.5: 5배)',
                      warehouse: '레벨당 물류·보관 효율 +5% 추가',
                      store: '레벨당 월 최대 판매 수용량 +100% 증가',
                      rd_lab: '레벨당 품질 연구 속도 및 신제품 성공률 상승',
                    };
                    return effects[selB.type] ?? '레벨당 건물 효율 +100% 상승';
                  })()}" style="cursor:help;padding:6px 10px;border-radius:8px;background:var(--soft-bg);border:1px solid var(--panel-border);font-weight:700;">?</span>
                </div>
                <div style="display:flex;gap:6px;">
                  <button id="btn-grid-move" style="flex:1;font-size:11px;">🚚 이동 (${formatKRW(Math.round(selDef.cost * 0.1))})</button>
                  <button id="btn-grid-demolish" class="danger" style="flex:1;font-size:11px;">🗑️ 철거 (+${formatKRW(Math.round(selDef.cost * selB.level * 0.5))})</button>
                </div>
              `;
            })()}
          </div>
        </div>
      </div>

      ${activeIndustries
        .map((cInd) => {
          const cBiz = state.businesses.find((x) => x.industryId === cInd.id) ?? createBusinessUnit(cInd);
          const est = estimateBusinessMonth(state, cBiz, cInd, data.balance.difficultyPresets?.[state.difficulty ?? 'normal']?.opexMul ?? 1.0, data.balance);
          const fStaff = cBiz.factoryStaff ?? cBiz.employees;
          const sStaff = cBiz.storeStaff ?? 0;
          const rStaff = cBiz.researchers ?? 0;
          const reqF = Math.max(0, cBiz.factories * 20);
          const reqS = Math.max(0, cBiz.stores * 10);
          const reqR = Math.max(0, cBiz.rdLabs * 10);
          const staffRows: { role: StaffRole; label: string; img: string; count: number; req: number; hireCost: number; salary: number }[] = [
            { role: 'factory', label: '공장직원', img: '/images/characters/공장장_프로필.png', count: fStaff, req: reqF, hireCost: getStaffHireCost('factory'), salary: cBiz.salaryPerEmployee },
            { role: 'store', label: '매장직원', img: '/images/characters/직원_프로필.png', count: sStaff, req: reqS, hireCost: getStaffHireCost('store'), salary: cBiz.salaryPerEmployee },
            { role: 'researcher', label: '연구원', img: '/images/characters/연구원_프로필.png', count: rStaff, req: reqR, hireCost: getStaffHireCost('researcher'), salary: Math.round(cBiz.salaryPerEmployee * 1.5) },
          ];
          return `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <h3 style="margin:0;display:flex;align-items:center;gap:7px;">
            <img src="${encodeURI(cInd.productIcon)}" alt="${cInd.productName}" style="width:22px;height:22px;object-fit:contain;" />
            <span>${cInd.name} (${cInd.productName}) 사업부 (시장 점유율 ${cBiz.marketShare}% · 경쟁사 합계 ${(100 - cBiz.marketShare).toFixed(1)}%)</span>
          </h3>
          <div style="display:flex;align-items:center;gap:8px;font-size:11px;color:var(--muted);">
            <span>12개월 매출 추이</span>
            <canvas class="biz-sparkline" data-ind="${cInd.id}" width="120" height="32" style="background:var(--soft-bg);border-radius:6px;"></canvas>
          </div>
        </div>
        <div class="biz-kpi-grid" style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:14px;">
          <div class="stat-pill"><div class="stat-label">전월 생산 / 판매</div><div class="stat-value">${cBiz.lastMonthProduced.toLocaleString()} / ${cBiz.lastMonthSold.toLocaleString()}개</div></div>
          <div class="stat-pill"><div class="stat-label">완제품 재고</div><div class="stat-value">${cBiz.productStock.toLocaleString()}개 ${cBiz.productStock > Math.max(500, cBiz.lastMonthSold * 2) ? '<span style="color:var(--danger);font-size:11px;">⚠️ 보관비 과다</span>' : ''}</div></div>
          <div class="stat-pill"><div class="stat-label">품질 / 브랜드</div><div class="stat-value">${cBiz.quality} / ${cBiz.brand}</div></div>
          <div class="stat-pill"><div class="stat-label">전월 매출</div><div class="stat-value cash">${formatKRW(cBiz.lastMonthRevenue)}</div></div>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px;font-size:12px;">
          <span class="stat-pill" style="padding:6px 10px;">🧵 ${cInd.materialName} 재고 <b>${cBiz.materialStock.toLocaleString()}개</b>${cBiz.materialShortage ? ' <b style="color:var(--danger)">⚠️ 부족 — 항구(⚓)에서 매입</b>' : ''}</span>
          <span class="stat-pill" style="padding:6px 10px;">
            ⚔️ 경쟁사 대비 품질 <b style="color:${(cBiz.qualityGap ?? 0) >= 0 ? 'var(--success)' : 'var(--danger)'}">${(cBiz.qualityGap ?? 0) >= 0 ? '+' : ''}${cBiz.qualityGap ?? 0}</b> ·
            브랜드 <b style="color:${(cBiz.brandGap ?? 0) >= 0 ? 'var(--success)' : 'var(--danger)'}">${(cBiz.brandGap ?? 0) >= 0 ? '+' : ''}${cBiz.brandGap ?? 0}</b> →
            판매율 <b style="color:${(cBiz.demandGapPct ?? 0) >= 0 ? 'var(--success)' : 'var(--danger)'}">${(cBiz.demandGapPct ?? 0) >= 0 ? '+' : ''}${cBiz.demandGapPct ?? 0}%</b>
            ${(cBiz.demandGapPct ?? 0) < 0 ? '<span style="color:var(--warn);">(R&D·마케팅으로 따라잡으세요)</span>' : ''}
          </span>
        </div>

        <div style="display:grid;grid-template-columns:1.15fr 0.85fr;gap:14px;">
          <div class="stat-pill">
            <div class="stat-label" style="margin-bottom:8px;">
              👥 직원 관리 (총 <b>${fStaff + sStaff + rStaff}명</b> · 사기 ${cBiz.employeeMorale}%)
            </div>
            <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:10px;">
              ${staffRows
                .map(
                  (sr) => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 8px;border-radius:8px;background:var(--panel-bg);border:1px solid var(--panel-border);">
                    <div style="display:flex;align-items:center;gap:8px;">
                      <img src="${encodeURI(sr.img)}" style="width:32px;height:32px;border-radius:50%;object-fit:cover;border:1px solid var(--panel-border);" />
                      <div>
                        <div style="font-size:12px;font-weight:700;">${sr.label} <b>${sr.count}</b>/${sr.req}명</div>
                        <div style="font-size:10px;color:var(--muted);">채용 ${formatKRW(sr.hireCost)}/명 · 월급 ${formatKRW(sr.salary)}</div>
                      </div>
                    </div>
                    <div style="display:flex;gap:4px;">
                      <button class="btn-hire-role primary" data-ind="${cInd.id}" data-role="${sr.role}" data-count="5" style="font-size:11px;padding:4px 8px;">+5명 (${formatKRW(sr.hireCost * 5)})</button>
                      <button class="btn-hire-role danger" data-ind="${cInd.id}" data-role="${sr.role}" data-count="-5" style="font-size:11px;padding:4px 8px;">-5명</button>
                    </div>
                  </div>`
                )
                .join('')}
            </div>
            ${(() => {
              const salEff = getSalaryEffect(cBiz.salaryPerEmployee);
              const effPct = calcStaffEfficiencyPct(cBiz);
              const salColor = salEff.tone === 'good' ? 'var(--success)' : salEff.tone === 'danger' ? 'var(--danger)' : 'var(--muted)';
              return `<div style="display:flex;flex-direction:column;gap:4px;">
                <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;font-size:12px;">
                  <span>기본 월급: <b>${formatKRW(cBiz.salaryPerEmployee)}</b></span>
                  <button class="btn-sal-up" data-ind="${cInd.id}" style="font-size:11px;padding:3px 8px;">월급 +50만</button>
                  <button class="btn-sal-down" data-ind="${cInd.id}" style="font-size:11px;padding:3px 8px;">월급 -50만</button>
                  <span style="font-size:11px;font-weight:700;color:${salColor};">${salEff.label}</span>
                </div>
                <div style="font-size:11px;color:var(--muted);">
                  직원 사기 <b>${cBiz.employeeMorale}%</b> · 숙련도 <b>${cBiz.employeeSkill}%</b> → 공장 생산효율 <b style="color:var(--accent);">${effPct}%</b>
                </div>
              </div>`;
            })()}
          </div>
          <div class="stat-pill" style="display:flex;flex-direction:column;gap:8px;">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
              <div class="stat-label" style="margin:0;font-weight:800;">🏷️ 가격 · 마케팅 · R&amp;D 전략 (실시간 효과 미리보기)</div>
              <div style="display:flex;gap:4px;">
                <button class="btn-price-preset" data-ind="${cInd.id}" data-price="${Math.max(getPriceFloor(state, cBiz, cInd), Math.round((est.compAvgPrice * 0.9) / 1000) * 1000)}" style="font-size:10px;padding:2px 6px;">저가 -10%</button>
                <button class="btn-price-preset" data-ind="${cInd.id}" data-price="${Math.max(getPriceFloor(state, cBiz, cInd), Math.round(est.compAvgPrice / 1000) * 1000)}" style="font-size:10px;padding:2px 6px;">시장평균</button>
                <button class="btn-price-preset" data-ind="${cInd.id}" data-price="${Math.min(Math.round(cInd.baseMarketPrice * 1.8), Math.round((est.compAvgPrice * 1.15) / 1000) * 1000)}" style="font-size:10px;padding:2px 6px;">프리미엄 +15%</button>
              </div>
            </div>
            <div style="font-size:12px;">
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:4px;">
                <span>판매가: <b>${formatUnitKRW(cBiz.sellingPrice)}</b> <span style="font-size:11px;color:${est.priceDiffPct > 5 ? 'var(--danger)' : est.priceDiffPct < -5 ? 'var(--success)' : 'var(--muted)'};">(경쟁사 평균 대비 ${est.priceDiffPct > 0 ? `+${est.priceDiffPct}%` : `${est.priceDiffPct}%`})</span></span>
                <span style="font-size:11px;">개당 마진 <b style="color:var(--success);">+${formatUnitKRW(est.unitMargin)}</b> · 예상 점유율 <b style="color:var(--accent);">${est.estSharePct}%</b></span>
              </div>
              <input class="rng-price" data-ind="${cInd.id}" type="range" min="${Math.max(Math.round(cInd.baseMarketPrice * 0.5), getPriceFloor(state, cBiz, cInd))}" max="${Math.round(cInd.baseMarketPrice * 1.8)}" step="1000" value="${cBiz.sellingPrice}" style="width:100%;" />
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:4px;font-size:10px;margin-top:2px;">
                <span style="color:var(--muted);">최소 ${formatUnitKRW(getPriceFloor(state, cBiz, cInd))} · 경쟁사 평균 ${formatUnitKRW(est.compAvgPrice)}</span>
                <span style="font-weight:700;color:${
                  est.priceTier === 'budget'
                    ? 'var(--success)'
                    : est.priceTier === 'premium_ok'
                    ? 'var(--accent)'
                    : est.priceTier === 'premium_weak'
                    ? 'var(--danger)'
                    : 'var(--muted)'
                };">${
                  est.priceTier === 'budget'
                    ? '💸 저가 가성비 전략 (낮은 브랜드 보완)'
                    : est.priceTier === 'premium_ok'
                    ? '👑 프리미엄 전략 성공 (브랜드·품질 뒷받침)'
                    : est.priceTier === 'premium_weak'
                    ? '⚠️ 프리미엄 과평가 (브랜드·품질 부족 → 점유율 급감!)'
                    : '⚖️ 표준 가격대 (품질·브랜드 균형 경쟁)'
                }</span>
              </div>
            </div>
            <div style="font-size:12px;">
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:4px;">
                <span>월 마케팅: <b>${formatKRW(cBiz.marketingBudgetMonthly)}</b></span>
                ${
                  cBiz.stores === 0
                    ? `<span style="font-size:11px;color:var(--muted);">⚠️ 매장 건설 시 적용</span>`
                    : est.monthlyMktGain > 0
                    ? `<span style="font-size:11px;color:var(--warn);font-weight:700;">📣 매달 브랜드 +${est.monthlyMktGain} 상승</span>`
                    : `<span style="font-size:11px;color:var(--danger);font-weight:700;">📉 0원 방치 시 브랜드 -0.8/월 하락</span>`
                }
              </div>
              <input class="rng-mkt" data-ind="${cInd.id}" type="range" min="0" max="100000000" step="5000000" value="${cBiz.marketingBudgetMonthly}" style="width:100%;" />
            </div>
            <div style="font-size:12px;">
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:4px;">
                <span>월 R&amp;D 예산: <b>${formatKRW(cBiz.rdBudgetMonthly)}</b></span>
                ${
                  cBiz.rdLabs === 0
                    ? `<span style="font-size:11px;color:var(--muted);">⚠️ 연구소 건설 시 적용</span>`
                    : est.monthlyRdGain > 0
                    ? `<span style="font-size:11px;color:var(--success);font-weight:700;">🔬 매달 품질 +${est.monthlyRdGain} 상승</span>`
                    : `<span style="font-size:11px;color:var(--danger);font-weight:700;">📉 0원 방치 시 품질 -0.6/월 하락</span>`
                }
              </div>
              <input class="rng-rd" data-ind="${cInd.id}" type="range" min="0" max="100000000" step="5000000" value="${cBiz.rdBudgetMonthly}" style="width:100%;" />
            </div>
            <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;padding-top:4px;border-top:1px solid var(--panel-border);font-size:11px;text-align:center;">
              <div><span style="color:var(--muted);">예상 판매</span><br/><b>${est.estSales.toLocaleString()}개</b></div>
              <div><span style="color:var(--muted);">예상 매출</span><br/><b>${formatKRW(est.estRevenue)}</b></div>
              <div><span style="color:var(--muted);">예상 순이익</span><br/><b style="color:${est.estProfit >= 0 ? 'var(--success)' : 'var(--danger)'}">${formatKRW(est.estProfit)}</b></div>
            </div>
            ${est.prodLimited ? `<div style="font-size:11px;color:var(--warn);">⚠️ 생산량/원자재가 부족해 판매가 ${est.estSales.toLocaleString()}개에서 막혀요!</div>` : ''}
          </div>
        </div>
      </div>`;
        })
        .join('')}
    `;
  }

  // 주식 시장 탭
  const selStock = state.stocks.find((s) => s.id === selectedStockId) ?? state.stocks[0];
  const selHolding = state.holdings.find((h) => h.stockId === selStock?.id);
  const totalPortfolioVal = getStockPortfolioValue(state);
  const totalCostBasis = state.holdings.reduce((sum, h) => sum + h.avgPrice * h.shares, 0);
  const totalPnl = totalPortfolioVal - totalCostBasis;

  const filteredStocks = state.stocks.filter((s) => {
    const isOwned = state.holdings.some((h) => h.stockId === s.id);
    const diff = s.price - s.prevPrice;
    if (stockFilter === 'owned') return isOwned;
    if (stockFilter === 'up') return diff > 0;
    if (stockFilter === 'down') return diff < 0;
    if (stockFilter === 'mine') return s.id === state.ipo.stockId;
    return true;
  });

  if (stockSortKey !== 'none') {
    const valOf = (s: typeof state.stocks[number]): number => {
      if (stockSortKey === 'price') return s.price;
      if (stockSortKey === 'change') return s.prevPrice > 0 ? (s.price - s.prevPrice) / s.prevPrice : 0;
      const h = state.holdings.find((x) => x.stockId === s.id);
      return h ? h.shares * s.price : -1;
    };
    filteredStocks.sort((a, b) => {
      if (stockSortKey === 'holding') {
        const aOwned = state.holdings.some((x) => x.stockId === a.id) ? 1 : 0;
        const bOwned = state.holdings.some((x) => x.stockId === b.id) ? 1 : 0;
        if (aOwned !== bOwned) return stockSortDir === 'desc' ? bOwned - aOwned : aOwned - bOwned;
      }
      const d = valOf(a) - valOf(b);
      if (d !== 0) return stockSortDir === 'desc' ? -d : d;
      return a.id.localeCompare(b.id);
    });
  }

  const selDiff = selStock ? selStock.price - selStock.prevPrice : 0;
  const selDiffPct = selStock && selStock.prevPrice > 0 ? (selDiff / selStock.prevPrice) * 100 : 0;
  const estBuyCost = selStock ? Math.round(selStock.price * tradeQty * (1 + data.balance.stockCommissionRate)) : 0;
  const fairyNewsIcon = selDiff >= 0 ? '/images/characters/티어_호재뉴스.png' : '/images/characters/티어_악재뉴스.png';
  const sectorColorMap: Record<string, string> = {
    '패션/유통': '#E91E63',
    '건설/중공업': '#FF9800',
    '금융': '#3182F6',
    '식품/외식': '#4CAF50',
    '중공업': '#607D8B',
    'IT/반도체': '#7C4DFF',
    '물류': '#00BCD4',
    '미디어': '#FF5722',
    '에너지': '#009688',
    '제약/바이오': '#9C27B0',
    '식품': '#8BC34A',
    '가구/유통': '#795548',
    '자사주': '#191F28',
  };

  const renderStockLogo = (s: { name: string; sector: string; logo?: string } | undefined, size: number): string => {
    if (!s) return '';
    if (s.logo) {
      return `<img src="${encodeURI(s.logo)}" style="width:${size}px;height:${size}px;border-radius:50%;object-fit:cover;flex-shrink:0;background:var(--soft-bg);" />`;
    }
    const bg = sectorColorMap[s.sector] ?? '#3182F6';
    const initial = s.name.slice(0, 1);
    return `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${bg};color:#fff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:${Math.round(size * 0.45)}px;flex-shrink:0;">${initial}</div>`;
  };

  const fairyNewsText =
    selStock?.id === state.ipo.stockId
      ? `자사주 현재가: 사업부 실적, 평판(${state.player.reputation}%), 우호지분(${state.ipo.friendlySharePct}%)이 반영된 가격이에요!`
      : selDiff >= 0
      ? `[호재] "${selStock?.name}" 매수세 유입! (개미 관심도 ${selStock?.antHype ?? 0}%)`
      : `[악재] "${selStock?.name}" 단기 차익 실현 매물 출회 중!`;

  return `
    <div class="card" style="padding:14px 20px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">
      <div style="font-size:14px;">
        총 평가액 <b>${formatKRW(totalPortfolioVal)}</b> ·
        총 평가손익 <b style="color:${totalPnl >= 0 ? 'var(--danger)' : 'var(--accent)'}">${totalPnl >= 0 ? '+' : ''}${formatKRW(totalPnl)}</b> ·
        법인 현금 <b style="color:var(--success)">${formatKRW(state.corpCash)}</b>
        ${state.marginLoan > 0 ? `· 담보대출 <b style="color:var(--danger)">${formatKRW(state.marginLoan)}</b>` : ''}
      </div>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        <button id="btn-margin-borrow" style="font-size:12px;">🏦 담보대출 +1억</button>
        ${state.marginLoan > 0 ? `<button id="btn-margin-repay" style="font-size:12px;">💸 상환 1억</button>` : ''}
        ${
          state.ipo.isListed
            ? `<span style="font-size:12px;color:${state.ipo.hostileSharePct >= 35 ? 'var(--danger)' : 'var(--success)'};font-weight:700;">✅ 자사주 상장됨 (우호 ${state.ipo.friendlySharePct}% / 적대 ${state.ipo.hostileSharePct}%)</span>
               ${state.ipo.hostileSharePct > 0 ? `<button id="btn-ipo-defend" style="font-size:11px;padding:4px 8px;" ${state.corpCash < 500_000_000 ? 'disabled title="법인 현금 5억 원 이상 필요"' : 'title="자사주 매입으로 적대적 지분을 8% 낮춥니다 (5억 원)"'}>🛡️ 방어 매입 (5억)</button>` : ''}`
            : `<button id="btn-ipo" class="primary">🔔 자사주 상장(IPO)</button>`
        }
      </div>
    </div>

    <div class="stock-split-grid" style="display:grid;grid-template-columns:380px 1fr;gap:16px;">
      <div>
        <div class="card" style="padding:16px;">
          <h3 style="margin-bottom:10px;">💼 내 보유 종목</h3>
          ${
            state.holdings.length === 0
              ? `<div style="font-size:13px;color:var(--muted);">보유 종목 없음</div>`
              : `<div style="display:flex;flex-direction:column;gap:8px;max-height:190px;overflow-y:auto;">
                  ${state.holdings
                    .map((h) => {
                      const st = state.stocks.find((s) => s.id === h.stockId);
                      if (!st) return '';
                      const val = st.price * h.shares;
                      const pnl = (st.price - h.avgPrice) * h.shares;
                      const pct = h.avgPrice > 0 ? ((st.price - h.avgPrice) / h.avgPrice) * 100 : 0;
                      const weight = totalPortfolioVal > 0 ? ((val / totalPortfolioVal) * 100).toFixed(1) : '0';
                      const isSel = st.id === selStock?.id;
                      const up = pnl >= 0;
                      const badgeBg = up ? 'rgba(240,68,82,0.14)' : 'rgba(49,130,246,0.14)';
                      const badgeColor = up ? 'var(--danger)' : 'var(--accent)';
                      return `<button type="button" class="btn-holding-pick" data-stock="${st.id}" style="width:100%;text-align:left;font-size:12px;padding:9px 10px;border-radius:10px;background:${isSel ? 'var(--soft-blue)' : 'var(--soft-bg)'};border:1.5px solid ${isSel ? 'var(--accent)' : 'var(--panel-border)'};cursor:pointer;">
                        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:3px;">
                          <b style="font-size:13px;">${st.name}</b>
                          <span style="font-size:11.5px;font-weight:800;padding:2px 7px;border-radius:999px;background:${badgeBg};color:${badgeColor};">${up ? '▲' : '▼'} ${up ? '+' : ''}${pct.toFixed(1)}%</span>
                        </div>
                        <div style="font-size:11px;color:var(--muted);">${h.shares.toLocaleString()}주 · 평단 <b>${h.avgPrice.toLocaleString()}</b> → <b>${st.price.toLocaleString()}원</b> · 비중 ${weight}%</div>
                        <div style="font-weight:800;color:${badgeColor};margin-top:2px;">평가손익 ${up ? '+' : ''}${formatKRW(pnl)}</div>
                      </button>`;
                    })
                    .join('')}
                </div>`
          }
        </div>

        <div class="card" style="padding:16px;">
          <div style="display:flex;gap:4px;margin-bottom:10px;flex-wrap:wrap;">
            <button class="stk-flt ${stockFilter === 'all' ? 'active' : ''}" data-flt="all">전체</button>
            <button class="stk-flt ${stockFilter === 'owned' ? 'active' : ''}" data-flt="owned">보유</button>
            <button class="stk-flt ${stockFilter === 'up' ? 'active' : ''}" data-flt="up">상승</button>
            <button class="stk-flt ${stockFilter === 'down' ? 'active' : ''}" data-flt="down">하락</button>
            <button class="stk-flt ${stockFilter === 'mine' ? 'active' : ''}" data-flt="mine">내 회사</button>
          </div>
          <div class="stock-list-hdr" style="display:grid;grid-template-columns:28px 1fr 82px 62px 68px;gap:6px;padding:4px 8px;font-size:11px;color:var(--muted);border-bottom:1px solid var(--panel-border);align-items:center;">
            <span>#</span><span>종목명</span>
            <button class="stk-sort" data-sort="price" style="background:none;border:none;padding:0;font-size:11px;color:${stockSortKey === 'price' ? 'var(--accent)' : 'var(--muted)'};font-weight:${stockSortKey === 'price' ? '800' : '600'};text-align:right;cursor:pointer;">현재가${stockSortKey === 'price' ? (stockSortDir === 'desc' ? ' ▼' : ' ▲') : ''}</button>
            <button class="stk-sort" data-sort="change" style="background:none;border:none;padding:0;font-size:11px;color:${stockSortKey === 'change' ? 'var(--accent)' : 'var(--muted)'};font-weight:${stockSortKey === 'change' ? '800' : '600'};text-align:right;cursor:pointer;">등락${stockSortKey === 'change' ? (stockSortDir === 'desc' ? ' ▼' : ' ▲') : ''}</button>
            <button class="stk-sort" data-sort="holding" style="background:none;border:none;padding:0;font-size:11px;color:${stockSortKey === 'holding' ? 'var(--accent)' : 'var(--muted)'};font-weight:${stockSortKey === 'holding' ? '800' : '600'};text-align:right;cursor:pointer;">보유${stockSortKey === 'holding' ? (stockSortDir === 'desc' ? ' ▼' : ' ▲') : ''}</button>
          </div>
          <div id="stock-list-scroll" style="max-height:300px;overflow-y:auto;display:flex;flex-direction:column;gap:2px;margin-top:4px;">
            ${filteredStocks
              .map((s, idx) => {
                const diffPct = s.prevPrice > 0 ? ((s.price - s.prevPrice) / s.prevPrice) * 100 : 0;
                const color = diffPct >= 0 ? 'var(--danger)' : 'var(--accent)';
                const holding = state.holdings.find((h) => h.stockId === s.id);
                const holdingPct = holding && holding.avgPrice > 0 ? ((s.price - holding.avgPrice) / holding.avgPrice) * 100 : 0;
                const linkedComp = (state.competitors ?? []).find((c) => c.stockId === s.id);
                const compStake = linkedComp ? getCompetitorStakePct(state, linkedComp, data.balance) : 0;
                return `
                  <button class="stock-row-btn ${s.id === selStock?.id ? 'active' : ''}" data-stock="${s.id}">
                    <span style="font-size:12px;color:var(--muted);">${idx + 1}</span>
                    <div style="display:flex;align-items:center;gap:8px;min-width:0;">
                      ${renderStockLogo(s, 28)}
                      <div style="min-width:0;">
                        <div style="font-size:13px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${s.name}</div>
                        <div style="font-size:11px;color:var(--muted);">${s.sector}${linkedComp ? (linkedComp.acquiredByPlayer ? ' · <b style="color:var(--success)">👑 자회사</b>' : ` · <span style="color:var(--accent)">${linkedComp.isStartup ? '🆕 신생 경쟁사' : '경쟁사'} ${compStake}%</span>`) : ''}</div>
                      </div>
                    </div>
                    <span style="font-size:13px;font-weight:700;text-align:right;">${s.price.toLocaleString()}</span>
                    <span style="font-size:12px;font-weight:700;color:${color};text-align:right;">${diffPct >= 0 ? '+' : ''}${diffPct.toFixed(1)}%</span>
                    <span style="font-size:11px;text-align:right;white-space:nowrap;">${holding ? `<span style="color:${holdingPct >= 0 ? 'var(--danger)' : 'var(--accent)'};font-weight:800;">${holdingPct >= 0 ? '+' : ''}${holdingPct.toFixed(1)}%</span>` : '-'}</span>
                  </button>
                `;
              })
              .join('')}
          </div>
        </div>
      </div>

      <div class="card" style="display:flex;flex-direction:column;justify-content:space-between;">
        <div>
          <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:12px;">
            <div style="display:flex;align-items:center;gap:12px;">
              ${renderStockLogo(selStock, 44)}
              <div>
                <div style="font-size:12px;color:var(--muted);">${selStock?.sector ?? ''}</div>
                <div style="font-size:20px;font-weight:800;">${selStock?.name ?? ''}</div>
                <div style="display:flex;align-items:baseline;gap:8px;margin-top:2px;">
                  <span style="font-size:26px;font-weight:800;">${selStock?.price.toLocaleString() ?? 0}원</span>
                  <span style="font-size:14px;font-weight:700;color:${selDiff >= 0 ? 'var(--danger)' : 'var(--accent)'};">
                    ${selDiff >= 0 ? '▲' : '▼'} ${Math.abs(selDiff).toLocaleString()}원 (${selDiffPct >= 0 ? '+' : ''}${selDiffPct.toFixed(1)}%)
                  </span>
                </div>
              </div>
            </div>
            <div style="display:flex;gap:6px;">
              <button id="btn-chart-candle" class="${chartType === 'candle' ? 'active' : ''}">캔들</button>
              <button id="btn-chart-line" class="${chartType === 'line' ? 'active' : ''}">선</button>
            </div>
          </div>
          ${
            selHolding && selStock
              ? (() => {
                  const hDiff = selStock.price - selHolding.avgPrice;
                  const hPct = selHolding.avgPrice > 0 ? (hDiff / selHolding.avgPrice) * 100 : 0;
                  const hPnl = hDiff * selHolding.shares;
                  const hUp = hDiff >= 0;
                  const hColor = hUp ? 'var(--danger)' : 'var(--accent)';
                  const hBg = hUp ? 'rgba(240,68,82,0.09)' : 'rgba(49,130,246,0.09)';
                  return `<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;padding:9px 12px;border-radius:10px;background:${hBg};border:1px solid ${hColor};margin-bottom:10px;font-size:12.5px;">
                    <div>📌 내 평단가 <b>${selHolding.avgPrice.toLocaleString()}원</b> <span style="color:var(--muted);">(${selHolding.shares.toLocaleString()}주 보유)</span></div>
                    <div style="font-weight:800;color:${hColor};">평단 대비 ${hUp ? '▲' : '▼'} ${hUp ? '+' : ''}${hPct.toFixed(1)}% (${hUp ? '+' : ''}${formatKRW(hPnl)})</div>
                  </div>`;
                })()
              : ''
          }

          <div style="display:flex;gap:6px;margin-bottom:10px;">
            <button class="rng-btn ${chartRange === '1M' ? 'active' : ''}" data-rng="1M">1개월</button>
            <button class="rng-btn ${chartRange === '3M' ? 'active' : ''}" data-rng="3M">3개월</button>
            <button class="rng-btn ${chartRange === '1Y' ? 'active' : ''}" data-rng="1Y">1년</button>
            <button class="rng-btn ${chartRange === 'ALL' ? 'active' : ''}" data-rng="ALL">전체</button>
          </div>

          <canvas id="candle-chart" width="520" height="240" style="width:100%;border-radius:12px;margin-bottom:12px;"></canvas>

          <div class="stat-pill" style="display:flex;align-items:center;gap:14px;margin-bottom:14px;padding:12px 14px;">
            <img src="${encodeURI(fairyNewsIcon)}" style="width:64px;height:64px;border-radius:12px;object-fit:contain;background:var(--panel);flex-shrink:0;" />
            <div style="font-size:13px;line-height:1.5;"><b style="color:var(--accent);">요정 AI 한줄 요약</b><br/>${fairyNewsText}</div>
          </div>
        </div>

        ${
          selStock
            ? (() => {
                const linkedCompS = (state.competitors ?? []).find((c) => c.stockId === selStock.id);
                const maxSharesS =
                  selStock.id === state.ipo.stockId
                    ? data.balance.ipoTotalShares ?? 1_000_000
                    : linkedCompS
                    ? getCompetitorTotalShares(linkedCompS, data.balance)
                    : 2_000_000;
                const curHeldS = selHolding?.shares ?? 0;
                const remSharesS = Math.max(0, maxSharesS - curHeldS);
                return `<div class="stat-pill" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
                <div style="font-size:12px;">
                  보유: <b>${curHeldS.toLocaleString()}주</b> / 발행한도 <b>${maxSharesS.toLocaleString()}주</b> ·
                  수량 <input id="inp-trade-qty" type="number" min="1" max="${maxSharesS}" value="${tradeQty}" style="width:92px;padding:4px 6px;border-radius:6px;border:1px solid var(--panel-border);background:var(--panel);color:var(--text);" /> 주
                  <button id="btn-qty-max" type="button" style="font-size:11px;padding:3px 7px;margin-left:2px;">최대</button>
                  <div style="color:var(--muted);margin-top:2px;">예상 금액(수수료 포함): ${formatKRW(estBuyCost)} · 추가 매수 가능 <b>${remSharesS.toLocaleString()}주</b></div>
                </div>
                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                  <button id="btn-buy-qty" class="primary">매수하기</button>
                  <button id="btn-sell-qty" class="danger">매도하기</button>
                  <button id="btn-sell-all">전량 매도</button>
                </div>
              </div>`;
              })()
            : ''
        }
      </div>
    </div>
  `;
}

function renderTooltipModal(): string {
  if (!activeTooltipKey) return '';
  const tip = data.tooltips[activeTooltipKey];
  if (!tip) return '';
  const monthlyRate = Math.pow(1 + state.annualInterestRate, 1 / 12) - 1;
  const monthlyInterest = formatKRW(Math.round(state.currentDebt * monthlyRate));
  const meaning = tip.meaning.replace('{monthlyInterest}', monthlyInterest);

  return `
    <div style="position:fixed;inset:0;background:rgba(0,0,0,0.65);display:flex;align-items:center;justify-content:center;z-index:120;padding:20px;">
      <div class="vn-box" style="max-width:460px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <div class="vn-speaker" style="margin:0;">ⓘ ${tip.title}</div>
          <button id="btn-close-tip">닫기 ✕</button>
        </div>
        <p style="font-size:14px;font-weight:600;margin-bottom:8px;">${tip.definition}</p>
        <p style="font-size:13px;color:var(--muted);">${meaning}</p>
      </div>
    </div>
  `;
}

function renderHintModal(): string {
  if (!activeHintId) return '';
  const hint = data.hints.find((h) => h.id === activeHintId);
  if (!hint) return '';
  return `
    <div style="position:fixed;inset:0;background:rgba(0,0,0,0.65);display:flex;align-items:center;justify-content:center;z-index:125;padding:20px;">
      <div class="vn-box" style="max-width:520px;border-color:var(--warn);">
        <div style="display:flex;gap:14px;align-items:center;margin-bottom:12px;">
          <img src="/images/characters/티어_기쁨.png" style="width:68px;height:68px;border-radius:12px;object-fit:contain;background:var(--soft-bg);" />
          <div>
            <div class="vn-speaker" style="background:var(--warn);color:#000;margin-bottom:4px;">💡 티어의 힌트: ${hint.title}</div>
            <div style="font-size:11px;color:var(--muted);">최초 1회만 표시됩니다</div>
          </div>
        </div>
        <div class="vn-text" style="font-size:15px;">"${hint.text}"</div>
        <div class="vn-actions">
          <button id="btn-close-hint" class="primary">알겠어!</button>
        </div>
      </div>
    </div>
  `;
}

function finishTutorial(): void {
  if (tutorialSnapshot) {
    state = JSON.parse(tutorialSnapshot) as GameState;
    tutorialSnapshot = null;
  }
  state.tutorialEndedMonth = state.month;
  tutorialStepIdx = null;
  activeStatGuide = null;
  activeTooltipKey = null;
  glossaryOpen = false;
  ipoModalOpen = false;
  localStorage.removeItem('capitalism_ho_tut_step');
  state.logs.unshift({
    month: state.month,
    text: '🧚 티어: "이제 진짜 시작이에요! 준비되면 ▶ 버튼을 눌러요~"',
    type: 'info',
  });
  saveGame(state);
  startComicIdx = 0;
  playGameBgm('/audio/space_bgm.mp3');
  setSpeed(0);
}

function setTutorialStep(idx: number | null): void {
  tutorialStepIdx = idx;
  if (idx === null) {
    localStorage.removeItem('capitalism_ho_tut_step');
    state.tutorialEndedMonth = state.month;
    saveGame(state);
    startComicIdx = 0;
    playGameBgm('/audio/space_bgm.mp3');
  } else {
    if (tutorialSnapshot === null) {
      tutorialSnapshot = JSON.stringify(state);
    }
    state.activeEvent = null;
    state.eventQueue = [];
    localStorage.setItem('capitalism_ho_tut_step', String(idx));
  }
}

function advanceTutorialIf(triggerKey: string): void {
  if (tutorialStepIdx === null) return;
  const step = data.tutorial[tutorialStepIdx];
  if (!step || step.advanceOn !== triggerKey) return;
  if (tutorialStepIdx >= data.tutorial.length - 1) {
    setTutorialStep(null);
    setSpeed(0.5);
  } else {
    setTutorialStep(tutorialStepIdx + 1);
  }
}

function renderTutorialOverlay(): string {
  if (tutorialStepIdx === null) return '';
  const step = data.tutorial[tutorialStepIdx];
  if (!step) return '';
  if (step.id === 'ch3_3' && selectedBuildingType === 'select') {
    selectedBuildingType = 'factory';
  }
  const isLast = tutorialStepIdx >= data.tutorial.length - 1;
  const targetSel = activeStatGuide ? '#btn-close-stat' : step.targetSelector;
  const targetExists = Boolean(document.querySelector(targetSel));
  const showNextBtn = Boolean(step.allowManualNext) || !targetExists;

  return `
    <div id="tut-spotlight-ring" style="position:fixed;z-index:131;pointer-events:none;border-radius:10px;border:3px solid var(--accent);box-shadow:0 0 0 9999px rgba(0,0,0,0.65);transition:all 0.3s ease;display:none;"></div>
    <div id="tut-box-wrap" style="position:fixed;bottom:24px;right:24px;z-index:135;width:min(${step.previewImages?.length ? 440 : 360}px,92vw);pointer-events:auto;">
      <div class="vn-box" style="padding:16px 18px;border:2px solid var(--accent);box-shadow:0 12px 36px rgba(0,0,0,0.45);">
        <div style="display:flex;gap:12px;align-items:flex-start;margin-bottom:10px;">
          <img src="/images/characters/티어.png" style="width:52px;height:52px;border-radius:10px;object-fit:contain;background:var(--soft-bg);flex-shrink:0;" />
          <div style="min-width:0;flex:1;">
            ${step.chapter ? `<div style="font-size:11px;color:var(--accent);font-weight:700;">${step.chapter}</div>` : ''}
            <div class="vn-speaker" style="margin-bottom:4px;font-size:12px;">🎓 ${step.title} (${(tutorialStepIdx ?? 0) + 1}/${data.tutorial.length})</div>
            <div style="font-size:13px;line-height:1.5;white-space:pre-line;">"${step.text}"</div>
            ${
              step.stepBadges?.length
                ? `<div style="display:flex;flex-wrap:wrap;align-items:center;gap:4px;margin-top:8px;">
                    ${step.stepBadges
                      .map(
                        (b, idx) =>
                          `<span style="font-size:10.5px;font-weight:800;padding:3px 7px;border-radius:999px;background:var(--soft-blue);color:var(--accent);">${b}</span>${
                            idx < step.stepBadges!.length - 1 ? '<span style="font-size:11px;color:var(--muted);">→</span>' : ''
                          }`
                      )
                      .join('')}
                  </div>`
                : ''
            }
            ${
              step.previewImages?.length
                ? `<div style="display:grid;grid-template-columns:repeat(${Math.min(2, step.previewImages.length)},1fr);gap:8px;margin-top:10px;">
                    ${step.previewImages
                      .map(
                        (p) => `<div style="background:var(--soft-bg);border:1px solid var(--panel-border);border-radius:10px;padding:6px;text-align:center;">
                          <img src="${encodeURI(p.src)}" alt="${p.caption}" style="width:100%;height:${p.silhouette ? '86px' : '78px'};object-fit:${p.silhouette ? 'contain' : 'cover'};border-radius:6px;${p.silhouette ? 'filter:brightness(0) contrast(1.2);opacity:0.86;' : ''}" />
                          <div style="font-size:10.5px;font-weight:700;color:var(--muted);margin-top:4px;">${p.caption}</div>
                        </div>`
                      )
                      .join('')}
                  </div>`
                : ''
            }
            ${step.detail ? `<details style="margin-top:6px;font-size:11px;color:var(--muted);"><summary style="cursor:pointer;">자세히 보기</summary><div style="margin-top:4px;">${step.detail}</div></details>` : ''}
            ${!showNextBtn && step.hintIfIdle ? `<div style="font-size:11px;color:var(--accent);margin-top:4px;font-weight:700;">👆 ${step.hintIfIdle}</div>` : ''}
          </div>
        </div>
        <div class="vn-actions">
          <button id="btn-tut-skip" style="font-size:12px;padding:6px 10px;">튜토리얼 종료</button>
          ${showNextBtn ? `<button id="btn-tut-next" class="primary" style="font-size:12px;padding:6px 12px;">${isLast ? '튜토리얼 완료!' : '다음 ▶'}</button>` : ''}
        </div>
      </div>
    </div>
  `;
}

function renderTutorialFinishModal(): string {
  if (!tutorialFinishChoiceOpen) return '';
  return `
    <div style="position:fixed;inset:0;background:rgba(0,0,0,0.65);display:flex;align-items:center;justify-content:center;z-index:145;padding:20px;">
      <div class="vn-box" style="max-width:480px;">
        <div class="vn-speaker" style="margin-bottom:8px;">🎓 튜토리얼 완료! 시작 방식을 선택하세요</div>
        <div style="font-size:14px;margin-bottom:14px;line-height:1.6;">
          연습 중에 지은 건물과 주식을 어떻게 할까요?
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;">
          <button id="btn-tut-restore" class="primary" style="padding:10px;">A) 진짜 시작 (튜토리얼 전 상태로 복원 · 100억 원)</button>
          <button id="btn-tut-keep" style="padding:10px;">B) 이어가기 (지은 건물·주식 유지 + 보너스 +1억 원)</button>
        </div>
      </div>
    </div>
  `;
}

function renderGlossaryModal(): string {
  if (!glossaryOpen) return '';
  const cats = ['전체', ...Array.from(new Set(data.glossary.map((g) => g.category)))];
  const filtered = data.glossary.filter((g) => {
    const matchCat = glossaryCategory === '전체' || g.category === glossaryCategory;
    const q = glossarySearch.trim().toLowerCase();
    const matchQ = !q || g.term.toLowerCase().includes(q) || g.desc.toLowerCase().includes(q);
    return matchCat && matchQ;
  });

  return `
    <div style="position:fixed;inset:0;background:rgba(0,0,0,0.65);display:flex;align-items:center;justify-content:center;z-index:135;padding:20px;">
      <div class="vn-box" style="max-width:720px;max-height:85vh;display:flex;flex-direction:column;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <div class="vn-speaker" style="margin:0;">📖 도움말 사전 (단축키: ?)</div>
          <button id="btn-close-glossary">닫기 ✕</button>
        </div>
        <div style="display:flex;gap:8px;margin-bottom:10px;flex-wrap:wrap;align-items:center;">
          ${cats.map((c) => `<button class="glo-cat ${glossaryCategory === c ? 'active' : ''}" data-cat="${c}">${c}</button>`).join('')}
          <input id="inp-glo-search" type="text" placeholder="용어 검색..." value="${glossarySearch}" style="margin-left:auto;padding:6px 10px;border-radius:8px;border:1px solid var(--panel-border);background:var(--soft-bg);color:var(--text);" />
        </div>
        <div style="overflow-y:auto;display:flex;flex-direction:column;gap:10px;padding-right:4px;">
          ${filtered
            .map(
              (g) => `<div class="stat-pill">
                <div style="font-weight:700;font-size:14px;color:var(--accent);">[${g.category}] ${g.term}</div>
                <div style="font-size:13px;margin:4px 0;">${g.desc}</div>
                <div style="font-size:12px;color:var(--muted);">💡 예시: ${g.example}</div>
              </div>`
            )
            .join('')}
        </div>
      </div>
    </div>
  `;
}

function renderIPOModal(): string {
  if (!ipoModalOpen) return '';
  const val = calculateIPOValuation(state, data.balance);
  return `
    <div style="position:fixed;inset:0;background:rgba(0,0,0,0.65);display:flex;align-items:center;justify-content:center;z-index:135;padding:20px;">
      <div class="vn-box" style="max-width:500px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <div class="vn-speaker" style="margin:0;">🔔 자사주 상장 (IPO) 공모가 산정</div>
          <button id="btn-close-ipo">닫기 ✕</button>
        </div>
        <table class="fin-table" style="margin-bottom:14px;">
          <tr><td>기준 기업가치 (순자산 / PER / 하한 중 최대)</td><td class="num"><b>${formatKRW(val.baseValuation)}</b></td></tr>
          <tr><td>총 발행 주식 수</td><td class="num">${val.totalShares.toLocaleString()}주</td></tr>
          <tr><td>공모 할인율</td><td class="num">${Math.round(val.discountRate * 100)}%</td></tr>
          <tr><td>산정 공모가</td><td class="num" style="color:var(--accent)"><b>${val.offerPrice.toLocaleString()}원</b></td></tr>
          <tr><td>희석 지분율</td><td class="num">${val.dilutionPct}%</td></tr>
          <tr><td>예상 공모 조달 금액</td><td class="num" style="color:var(--success)"><b>+${formatKRW(val.proceeds)}</b></td></tr>
        </table>
        <div class="vn-actions">
          <button id="btn-cancel-ipo">취소</button>
          <button id="btn-confirm-ipo" class="primary">상장 확정하기</button>
        </div>
      </div>
    </div>
  `;
}

function renderSimModal(): string {
  if (!simResults) return '';
  return `
    <div style="position:fixed;inset:0;background:rgba(0,0,0,0.65);display:flex;align-items:center;justify-content:center;z-index:140;padding:20px;">
      <div class="vn-box" style="max-width:660px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <div class="vn-speaker" style="margin:0;">🧪 50년 자동 밸런스 시뮬레이션 (봇별 20회)</div>
          <button id="btn-close-sim">닫기 ✕</button>
        </div>
        <table class="fin-table">
          <tr><th>전략 봇</th><th class="num">엔딩 성공률</th><th class="num">평균 최종 자산</th><th class="num">파산 횟수</th><th class="num">평균 파산 시점</th></tr>
          ${simResults
            .map(
              (r) => `<tr>
                <td><b>${r.botName}</b></td>
                <td class="num"><b>${r.winRatePct}%</b></td>
                <td class="num">${formatKRW(r.avgFinalAssets)}</td>
                <td class="num">${r.bankruptCount}/${r.runs}</td>
                <td class="num">${r.avgBankruptMonth > 0 ? `${r.avgBankruptMonth}개월` : '-'}</td>
              </tr>`
            )
            .join('')}
        </table>
      </div>
    </div>
  `;
}

function renderLandConfirmModal(): string {
  if (!pendingLandAction) return '';
  const isForest = pendingLandAction.kind === 'forest';
  return `
    <div style="position:fixed;inset:0;background:rgba(0,0,0,0.65);display:flex;align-items:center;justify-content:center;z-index:139;padding:20px;">
      <div class="vn-box" style="max-width:420px;">
        <div class="vn-speaker" style="margin-bottom:10px;">${isForest ? '🪓 숲 벌목 확인' : '🏗️ 부지 매입 확인'}</div>
        <p style="font-size:14px;margin-bottom:14px;line-height:1.5;">
          (${pendingLandAction.x + 1}, ${pendingLandAction.y + 1}) 타일을 ${isForest ? '벌목' : '매입'}하여 건설 가능한 회색 부지로 만드시겠습니까?<br/>
          비용: <b style="color:var(--danger)">${formatKRW(pendingLandAction.cost)}</b>
        </p>
        <div class="vn-actions">
          <button id="btn-land-cancel">취소</button>
          <button id="btn-land-confirm" class="primary">구매/개간하기</button>
        </div>
      </div>
    </div>
  `;
}

function playCharacterVideo(videoPath: string, accentColor: string, subtitle: string): void {
  if (disableAnimations) {
    showTierToast(subtitle);
    return;
  }
  document.getElementById('rd-video-overlay')?.remove();
  const overlay = document.createElement('div');
  overlay.id = 'rd-video-overlay';
  overlay.style.cssText =
    'position:fixed;inset:0;background:rgba(0,0,0,0.72);display:flex;align-items:center;justify-content:center;z-index:250;padding:20px;cursor:pointer;';
  const src = encodeURI(videoPath);
  overlay.innerHTML = `
    <div style="background:var(--panel);border:2px solid ${accentColor};border-radius:18px;padding:16px;max-width:min(720px,92vw);width:100%;text-align:center;box-shadow:0 18px 48px rgba(0,0,0,0.45);">
      <video id="rd-result-video" src="${src}" autoplay muted playsinline style="width:100%;height:auto;max-height:70vh;border-radius:12px;display:block;object-fit:contain;background:#000;"></video>
      <div style="margin-top:10px;font-size:15px;font-weight:800;color:${accentColor};">${subtitle}</div>
      <div style="margin-top:4px;font-size:11px;color:var(--muted);">영상이 끝나면 자동으로 닫힙니다 (클릭 시 즉시 닫기)</div>
    </div>
  `;
  document.body.appendChild(overlay);
  const cleanup = () => overlay.remove();
  overlay.addEventListener('click', cleanup);
  const vid = overlay.querySelector('#rd-result-video') as HTMLVideoElement | null;
  if (vid) {
    vid.addEventListener('ended', cleanup);
    vid.addEventListener('error', cleanup);
    vid.play().catch(() => {
      setTimeout(cleanup, 2500);
    });
  }
  setTimeout(cleanup, 15000);
}

function playResearcherVideo(success: boolean, subtitle: string): void {
  playCharacterVideo(
    success ? '/images/characters/연구원_스마일.mp4' : '/images/characters/연구원_실패.mp4',
    success ? 'var(--success)' : 'var(--danger)',
    subtitle
  );
}

function playBrandAdVideo(industryId: string, subtitle: string): void {
  const map: Record<string, string> = {
    apparel: '/images/characters/ad_의류.mp4',
    electronics: '/images/characters/ad_전자기기.mp4',
    food: '/images/characters/ad_미식.mp4',
  };
  playCharacterVideo(map[industryId] ?? '/images/characters/ad_의류.mp4', 'var(--accent)', subtitle);
}

function renderStartComicModal(): string {
  if (startComicIdx === null) return '';
  const total = START_COMIC_PANELS.length;
  const idx = Math.max(0, Math.min(startComicIdx, total - 1));
  const isLast = idx >= total - 1;
  const imgSrc = START_COMIC_PANELS[idx];
  return `
    <div id="start-comic-overlay" style="position:fixed;inset:0;background:rgba(9,13,20,0.88);display:flex;align-items:center;justify-content:center;z-index:260;padding:20px;">
      <div class="vn-box" style="max-width:560px;width:100%;text-align:center;border:2px solid var(--accent);padding:16px 18px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <span style="font-size:12px;font-weight:800;color:var(--accent);">(${idx + 1} / ${total})</span>
          <button id="btn-comic-skip" style="font-size:11px;padding:4px 10px;">건너뛰기 ⏭</button>
        </div>
        <div id="comic-img-click" style="cursor:pointer;background:#fff;border-radius:12px;padding:8px;margin-bottom:12px;display:flex;align-items:center;justify-content:center;max-height:68vh;overflow:hidden;">
          <img src="${imgSrc}" alt="캐피탈리즘 호 시작 만화 ${idx + 1}" style="max-width:100%;max-height:65vh;object-fit:contain;display:block;border-radius:8px;" />
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span style="font-size:11px;color:var(--muted);">이미지를 클릭해 다음 컷으로 넘기세요</span>
          <button id="btn-comic-next" class="primary" style="padding:8px 16px;font-size:13px;">${isLast ? '✨ 캐피탈리즘 호!' : '다음 컷 ▶'}</button>
        </div>
      </div>
    </div>
  `;
}

function renderEconomyNewsModal(): string {
  if (!activeEconomyNews) return '';
  const prevCfg = getEconomyConfig(activeEconomyNews.prevPhase, data.balance);
  const nextCfg = getEconomyConfig(activeEconomyNews.nextPhase, data.balance);
  const nextBaseRate = getEffectiveBaseRate(state, data.balance, activeEconomyNews.nextPhase);
  const isGood = activeEconomyNews.nextPhase === 'boom';
  const isBad = activeEconomyNews.nextPhase === 'recession' || activeEconomyNews.nextPhase === 'stagflation';
  const accent = isGood ? 'var(--success)' : isBad ? 'var(--danger)' : 'var(--accent)';
  const tierImg = isGood
    ? '/images/characters/티어_호재뉴스.png'
    : isBad
    ? '/images/characters/티어_악재뉴스.png'
    : '/images/characters/티어.png';
  const pctBadge = (mul: number) => {
    const diff = Math.round((mul - 1) * 100);
    const col = diff > 0 ? 'var(--success)' : diff < 0 ? 'var(--danger)' : 'var(--muted)';
    return `<b style="color:${col};">${diff > 0 ? `+${diff}%` : `${diff}%`}</b>`;
  };
  return `
    <div style="position:fixed;inset:0;background:rgba(15,23,42,0.74);display:flex;align-items:center;justify-content:center;z-index:116;padding:20px;">
      <div class="card" style="width:100%;max-width:600px;padding:0;overflow:hidden;border:2px solid ${accent};box-shadow:0 24px 60px rgba(0,0,0,0.45);">
        <div style="background:${accent};color:#fff;padding:12px 18px;display:flex;justify-content:space-between;align-items:center;">
          <div style="font-size:13px;font-weight:800;letter-spacing:0.4px;">🌐 긴급 거시경제 속보 · ${activeEconomyNews.month}개월차</div>
          <span style="font-size:11px;opacity:0.9;">자동 일시정지됨</span>
        </div>
        <div style="padding:18px;display:flex;flex-direction:column;gap:14px;">
          <div style="display:flex;gap:14px;align-items:center;">
            <img src="${encodeURI(tierImg)}" alt="티어 속보" style="width:74px;height:74px;border-radius:14px;object-fit:contain;background:var(--soft-bg);border:2px solid ${accent};flex-shrink:0;" />
            <div>
              <div style="font-size:12px;color:var(--muted);margin-bottom:2px;">${prevCfg.icon} ${prevCfg.label} → <b>${nextCfg.icon} ${nextCfg.label}</b> 전환</div>
              <div style="font-size:19px;font-weight:900;line-height:1.3;">${nextCfg.icon} 거시 경제가 [${nextCfg.label}]에 진입했습니다!</div>
              <div style="font-size:13px;color:var(--muted);margin-top:4px;">${nextCfg.desc}</div>
            </div>
          </div>

          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;font-size:12px;">
            <div class="stat-pill" style="text-align:center;">
              <div class="stat-label">기준금리 (은행대출)</div>
              <div style="font-size:15px;font-weight:800;color:${accent};">${(nextBaseRate * 100).toFixed(1)}%</div>
            </div>
            <div class="stat-pill" style="text-align:center;">
              <div class="stat-label">원자재 시세</div>
              <div style="font-size:15px;font-weight:800;">${pctBadge(nextCfg.materialCostMul)}</div>
            </div>
            <div class="stat-pill" style="text-align:center;">
              <div class="stat-label">주식 시장 흐름</div>
              <div style="font-size:15px;font-weight:800;color:${nextCfg.stockBias >= 0 ? 'var(--danger)' : 'var(--accent)'};">${nextCfg.stockBias >= 0 ? '강세 우위' : '약세 압력'}</div>
            </div>
          </div>

          <div class="stat-pill" style="font-size:12px;display:flex;justify-content:space-around;flex-wrap:wrap;gap:8px;">
            <span>👗 패션 수요: ${pctBadge(nextCfg.demandMul.apparel ?? 1)}</span>
            <span>📱 전자 수요: ${pctBadge(nextCfg.demandMul.electronics ?? 1)}</span>
            <span>🍽️ 식품 수요: ${pctBadge(nextCfg.demandMul.food ?? 1)}</span>
          </div>

          <div style="display:flex;justify-content:flex-end;gap:8px;">
            <button id="btn-close-econ-pause">확인 (일시정지 유지)</button>
            <button id="btn-close-econ-resume" class="primary">확인 후 재개 ▶</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderEconomyCycleModal(): string {
  if (!economyCycleModalOpen) return '';
  const curPhase = state.economy?.phase ?? 'normal';
  const curCfg = getEconomyConfig(curPhase, data.balance);
  const diffBase = getDifficultyBaseRate(state, data.balance);
  const curRate = getEffectiveBaseRate(state, data.balance);
  const phases: import('./types/game').EconomyPhase[] = ['boom', 'normal', 'recession', 'stagflation'];
  const pctStr = (mul: number) => {
    const d = Math.round((mul - 1) * 100);
    const col = d > 0 ? 'var(--success)' : d < 0 ? 'var(--danger)' : 'var(--muted)';
    return `<b style="color:${col};">${d > 0 ? `+${d}%` : `${d}%`}</b>`;
  };
  return `
    <div style="position:fixed;inset:0;background:rgba(15,23,42,0.72);display:flex;align-items:center;justify-content:center;z-index:115;padding:20px;">
      <div class="card" style="width:100%;max-width:740px;padding:0;overflow:hidden;border:2px solid var(--accent);box-shadow:0 24px 60px rgba(0,0,0,0.45);">
        <div style="background:var(--accent);color:#fff;padding:12px 18px;display:flex;justify-content:space-between;align-items:center;">
          <div style="font-size:15px;font-weight:800;">🌐 거시 경기 사이클 &amp; 기준금리 한눈에 보기</div>
          <button id="btn-close-econ-cycle" style="background:rgba(255,255,255,0.2);color:#fff;border:none;padding:4px 10px;border-radius:6px;cursor:pointer;">닫기 ✕</button>
        </div>
        <div style="padding:18px;display:flex;flex-direction:column;gap:14px;">
          <div class="stat-pill" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;border:1.5px solid var(--accent);background:rgba(49,130,246,0.06);">
            <div>
              <div style="font-size:12px;color:var(--muted);">현재 적용 중인 거시 국면</div>
              <div style="font-size:18px;font-weight:900;">${curCfg.icon} ${curCfg.label} · 기준금리 <span style="color:var(--accent);">${(curRate * 100).toFixed(1)}%</span></div>
              <div style="font-size:12px;color:var(--muted);margin-top:2px;">${curCfg.desc}</div>
            </div>
            <div style="text-align:right;font-size:12px;">
              <div>난이도 기본금리: <b>${(diffBase * 100).toFixed(1)}%</b></div>
              <div>전환까지 남은 예상 기간: <b>약 ${state.economy?.monthsRemaining ?? 24}개월</b></div>
            </div>
          </div>

          <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:10px;">
            ${phases
              .map((ph) => {
                const cfg = getEconomyConfig(ph, data.balance);
                const r = getEffectiveBaseRate(state, data.balance, ph);
                const isCur = ph === curPhase;
                return `<div class="stat-pill" style="padding:12px;${isCur ? 'border:2px solid var(--accent);background:rgba(49,130,246,0.08);' : ''}">
                  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                    <span style="font-size:14px;font-weight:800;">${cfg.icon} ${cfg.label} ${isCur ? '<span style="font-size:10px;padding:2px 6px;border-radius:999px;background:var(--accent);color:#fff;margin-left:4px;">현재</span>' : ''}</span>
                    <span style="font-size:13px;font-weight:800;color:var(--accent);">금리 ${(r * 100).toFixed(1)}%</span>
                  </div>
                  <div style="font-size:11px;color:var(--muted);margin-bottom:8px;">${cfg.desc}</div>
                  <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:4px;font-size:11px;">
                    <div>👗 패션 수요: ${pctStr(cfg.demandMul.apparel ?? 1)}</div>
                    <div>📱 전자 수요: ${pctStr(cfg.demandMul.electronics ?? 1)}</div>
                    <div>🍽️ 식품 수요: ${pctStr(cfg.demandMul.food ?? 1)}</div>
                    <div>⚓ 원자재가: ${pctStr(cfg.materialCostMul)}</div>
                  </div>
                </div>`;
              })
              .join('')}
          </div>
          <div style="font-size:11px;color:var(--muted);text-align:right;">
            ※ 난이도별 기본금리: 쉬움 5.0% · 보통 5.0% · 원작급(극하드) 7.5% (경기 국면에 따라 자동 변동)
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderAuthModal(): string {
  if (!authModalOpen) return '';
  if (authUser) {
    return `
      <div style="position:fixed;inset:0;background:rgba(15,23,42,0.72);display:flex;align-items:center;justify-content:center;z-index:120;padding:20px;">
        <div class="card" style="width:100%;max-width:440px;padding:20px;border:2px solid var(--accent);display:flex;flex-direction:column;gap:14px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <h3 style="margin:0;">🔐 Google 계정 &amp; 클라우드 세이브</h3>
            <button id="btn-close-auth-modal" style="padding:4px 10px;">닫기 ✕</button>
          </div>
          <div class="stat-pill" style="display:flex;align-items:center;gap:12px;">
            ${authUser.photoURL ? `<img src="${authUser.photoURL}" alt="" style="width:48px;height:48px;border-radius:50%;object-fit:cover;border:2px solid var(--accent);" referrerpolicy="no-referrer" />` : `<div style="width:48px;height:48px;border-radius:50%;background:var(--accent);color:#fff;display:flex;align-items:center;justify-content:center;font-size:20px;font-weight:800;">${authUser.displayName.slice(0, 1)}</div>`}
            <div style="min-width:0;">
              <div style="font-size:15px;font-weight:800;">${authUser.displayName}</div>
              <div style="font-size:12px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;">${authUser.email}</div>
              <div style="font-size:11px;color:var(--success);font-weight:700;margin-top:2px;">☁️ 이 계정 전용 클라우드 세이브 자동 동기화 중</div>
            </div>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;">
            <button id="btn-auth-save-now" class="primary">☁️ 지금 클라우드에 즉시 저장</button>
            <button id="btn-auth-switch">🔄 다른 Google 계정으로 전환</button>
            <button id="btn-auth-logout" class="danger">🚪 로그아웃 (게스트 모드로 돌아가기)</button>
          </div>
        </div>
      </div>
    `;
  }

  return `
    <div style="position:fixed;inset:0;background:rgba(15,23,42,0.72);display:flex;align-items:center;justify-content:center;z-index:120;padding:20px;">
      <div class="card" style="width:100%;max-width:520px;padding:20px;border:2px solid #4285f4;display:flex;flex-direction:column;gap:12px;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <h3 style="margin:0;">🔐 Google 로그인 (Firebase 설정 필요)</h3>
          <button id="btn-close-auth-modal" style="padding:4px 10px;">닫기 ✕</button>
        </div>
        <div style="font-size:13px;line-height:1.6;color:var(--muted);">
          아직 <code>public/data/firebase.json</code>에 Firebase 프로젝트 키가 입력되지 않았습니다.<br/>
          아래 3단계로 무료 Firebase 키만 넣으면 <b>계정별 Google 로그인 + 클라우드 세이브</b>가 즉시 작동합니다!
        </div>
        <div class="stat-pill" style="font-size:12px;line-height:1.7;">
          <b>1.</b> <a href="https://console.firebase.google.com" target="_blank" rel="noopener" style="color:#2563eb;font-weight:700;">Firebase 콘솔</a>에서 프로젝트 생성 → 웹 앱(<code>&lt;/&gt;</code>) 추가<br/>
          <b>2.</b> 좌측 메뉴 <b>Authentication → Google 로그인 사용</b> + <b>Firestore Database 생성</b><br/>
          <b>3.</b> 발급된 <code>firebaseConfig</code> 값을 <code>public/data/firebase.json</code>에 붙여넣고 새로고침!
        </div>
        <div style="display:flex;justify-content:flex-end;">
          <button id="btn-close-auth-modal-ok" class="primary">확인</button>
        </div>
      </div>
    </div>
  `;
}

function renderCompanyReportModal(): string {
  if (!activeCompanyReport) return '';
  const r = activeCompanyReport;
  const year = Math.floor((r.month - 1) / 12) + 1;
  const moy = ((r.month - 1) % 12) + 1;
  const paperName = data.reports?.paperName ?? '캐피탈리즘 경제일보';
  const fairyImg = r.isPositive ? '/images/characters/티어_호재뉴스.png' : '/images/characters/티어_악재뉴스.png';
  const dArrow = (v: number, suffix = '') =>
    v > 0
      ? `<span style="color:var(--danger);font-weight:800;">▲+${v}${suffix}</span>`
      : v < 0
      ? `<span style="color:var(--accent);font-weight:800;">▼${v}${suffix}</span>`
      : `<span style="color:var(--muted);">= 0${suffix}</span>`;

  const isExcited = reportReactionSeed >= 0.5;
  const luceteOverlay = r.isPositive
    ? `<div style="position:fixed;right:24px;bottom:14px;display:flex;flex-direction:column;align-items:center;pointer-events:none;z-index:150;" class="drink-anim-1">
        <div style="position:relative;background:#fff;color:#0f172a;border:2.5px solid #0f172a;border-radius:26px;padding:12px 20px;font-size:16px;font-weight:900;box-shadow:0 10px 24px rgba(0,0,0,0.35);margin-bottom:10px;white-space:nowrap;">
          ${isExcited ? '캐피탈리즘 호!' : '이게 내 회사라고...?'}
          <span style="position:absolute;bottom:-10px;right:46px;width:14px;height:14px;background:#fff;border-right:2.5px solid #0f172a;border-bottom:2.5px solid #0f172a;transform:rotate(45deg);"></span>
        </div>
        <img src="${encodeURI(isExcited ? '/images/characters/루세트_신남.png' : '/images/characters/루세트_감동.png')}" alt="루세트" style="height:265px;max-width:260px;object-fit:contain;filter:drop-shadow(0 14px 24px rgba(0,0,0,0.55));" />
      </div>`
    : `<div style="position:fixed;left:24px;bottom:14px;display:flex;flex-direction:column;align-items:center;pointer-events:none;z-index:150;" class="drink-anim-1">
        <div style="position:relative;background:#fff;color:#0f172a;border:2.5px solid #0f172a;border-radius:30px;padding:12px 22px;font-size:16px;font-weight:900;box-shadow:0 10px 24px rgba(0,0,0,0.35);margin-bottom:14px;white-space:nowrap;">
          뭐가 문제지...
          <span style="position:absolute;bottom:-12px;left:54px;width:12px;height:12px;background:#fff;border:2.5px solid #0f172a;border-radius:50%;"></span>
          <span style="position:absolute;bottom:-22px;left:44px;width:8px;height:8px;background:#fff;border:2px solid #0f172a;border-radius:50%;"></span>
        </div>
        <img src="${encodeURI('/images/characters/루세트_깊은생각.png')}" alt="고민하는 루세트" style="height:265px;max-width:240px;object-fit:contain;filter:drop-shadow(0 14px 24px rgba(0,0,0,0.55));" />
      </div>`;

  return `
    <div style="position:fixed;inset:0;background:rgba(0,0,0,0.72);display:flex;align-items:center;justify-content:center;z-index:148;padding:20px;">
      ${luceteOverlay}
      <div class="vn-box" style="max-width:720px;width:100%;max-height:88vh;overflow-y:auto;border:2px solid ${r.isPositive ? 'var(--accent)' : 'var(--danger)'};position:relative;z-index:149;">
        <div style="display:flex;justify-content:space-between;align-items:center;padding-bottom:10px;border-bottom:2px solid var(--text);margin-bottom:12px;">
          <div>
            <div style="font-size:11px;font-weight:800;letter-spacing:1.2px;color:var(--muted);">${paperName} · SPECIAL EDITION</div>
            <div style="font-size:18px;font-weight:900;margin-top:2px;">${r.headline}</div>
          </div>
          <div style="text-align:right;font-size:11px;color:var(--muted);flex-shrink:0;">
            <div>${r.cycle}회차 · ${year}년 ${moy}월</div>
            <div>(${r.month}개월차 정기 결산)</div>
          </div>
        </div>

        <div style="display:flex;align-items:center;gap:12px;margin-bottom:14px;padding:10px 12px;border-radius:12px;background:var(--soft-bg);">
          <img src="${encodeURI(fairyImg)}" style="width:52px;height:52px;object-fit:contain;border-radius:10px;background:var(--panel);" />
          <div style="font-size:13px;line-height:1.5;">${r.summary}</div>
        </div>

        <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:10px;margin-bottom:14px;">
          <div class="stat-pill">
            <div class="stat-label">최근 15개월 영업손익 / 이익률</div>
            <div style="font-size:15px;font-weight:800;color:${r.periodProfit >= 0 ? 'var(--success)' : 'var(--danger)'};">${r.periodProfit >= 0 ? '+' : ''}${formatKRW(r.periodProfit)}</div>
            <div style="font-size:12px;margin-top:2px;">이익률 <b>${r.operatingMarginPct}%</b> (${dArrow(r.marginDeltaPct, '%p')})</div>
          </div>
          <div class="stat-pill">
            <div class="stat-label">경쟁사 대비 순위 / 점유율</div>
            <div style="font-size:14px;font-weight:800;">${r.competitorRank}</div>
            <div style="font-size:12px;margin-top:2px;">점유율 변화: ${dArrow(r.shareDelta, '%p')}</div>
          </div>
          <div class="stat-pill">
            <div class="stat-label">평균 품질 변화</div>
            <div style="font-size:15px;font-weight:800;">${r.avgQuality}점 ${dArrow(r.qualityDelta)}</div>
            <div class="bar-track" style="height:6px;margin-top:4px;"><div class="bar-fill" style="width:${Math.min(100, r.avgQuality)}%;background:var(--success);"></div></div>
          </div>
          <div class="stat-pill">
            <div class="stat-label">평균 브랜드 변화</div>
            <div style="font-size:15px;font-weight:800;">${r.avgBrand}점 ${dArrow(r.brandDelta)}</div>
            <div class="bar-track" style="height:6px;margin-top:4px;"><div class="bar-fill" style="width:${Math.min(100, r.avgBrand)}%;background:var(--accent);"></div></div>
          </div>
        </div>

        <div class="stat-pill" style="font-size:12px;margin-bottom:14px;display:flex;flex-direction:column;gap:4px;">
          <div>🏆 <b>최고 판매 제품:</b> ${r.bestProduct}</div>
          <div>🏭 <b>내부 운영 현황:</b> ${r.internalSummary}</div>
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span style="font-size:11px;color:var(--muted);">📁 이 리포트는 [⑥ 기록] 탭에 자동 저장됩니다.</span>
          <button id="btn-close-report" class="primary">확인 ▶</button>
        </div>
      </div>
    </div>
  `;
}

function renderNewsDigestModal(): string {
  if (!newsDigestOpen) return '';
  const year = Math.floor((state.month - 1) / 12) + 1;
  const moy = ((state.month - 1) % 12) + 1;
  const issueNo = Math.max(1, Math.floor(state.month / 10));

  const changeOf = (s: typeof state.stocks[number]) => (s.prevPrice > 0 ? ((s.price - s.prevPrice) / s.prevPrice) * 100 : 0);
  const sortedByChange = [...state.stocks].sort((a, b) => changeOf(b) - changeOf(a));
  const goodStocks = sortedByChange.filter((s) => changeOf(s) > 0).slice(0, 3);
  const badStocks = [...sortedByChange].reverse().filter((s) => changeOf(s) < 0).slice(0, 3);
  const comps = [...(state.competitors ?? [])].sort((a, b) => b.marketShare - a.marketShare);

  return `
    <div style="position:fixed;inset:0;background:rgba(0,0,0,0.68);display:flex;align-items:center;justify-content:center;z-index:145;padding:20px;">
      <div class="vn-box" style="max-width:740px;width:100%;max-height:86vh;overflow-y:auto;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid var(--panel-border);">
          <div style="display:flex;align-items:center;gap:10px;">
            <img src="${encodeURI('/images/characters/티어_호재뉴스.png')}" style="width:44px;height:44px;border-radius:10px;object-fit:cover;" />
            <div>
              <div class="vn-speaker" style="margin:0;">📰 제 ${issueNo}호 종합 경제 뉴스</div>
              <div style="font-size:12px;color:var(--muted);">${state.cycle}회차 · ${year}년 ${moy}월 (${state.month}개월차) · 자동 일시정지</div>
            </div>
          </div>
          <button id="btn-close-news">닫기 ✕</button>
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:14px;">
          <div class="stat-pill">
            <div style="font-weight:800;font-size:13px;color:var(--danger);margin-bottom:8px;">📈 주식 호재 · 상승 TOP</div>
            ${
              goodStocks.length === 0
                ? `<div style="font-size:12px;color:var(--muted);">이번 달 두드러진 상승 종목이 없습니다.</div>`
                : goodStocks
                    .map((s) => {
                      const pct = changeOf(s);
                      const newsLine = s.antHype >= 75 ? '🔥 개미 군중 관심도 과열 — 추격 매수 유입' : `${s.sector} 업종 호재로 매수세 유입`;
                      return `<div style="padding:6px 0;border-bottom:1px solid var(--panel-border);font-size:12px;">
                        <div style="display:flex;justify-content:space-between;">
                          <b>${s.name}</b>
                          <span style="color:var(--danger);font-weight:700;">${formatUnitKRW(s.price)} (▲${pct.toFixed(1)}%)</span>
                        </div>
                        <div style="font-size:11px;color:var(--muted);margin-top:2px;">${newsLine}</div>
                      </div>`;
                    })
                    .join('')
            }
          </div>

          <div class="stat-pill">
            <div style="font-weight:800;font-size:13px;color:var(--accent);margin-bottom:8px;">📉 주식 악재 · 하락 TOP</div>
            ${
              badStocks.length === 0
                ? `<div style="font-size:12px;color:var(--muted);">이번 달 두드러진 하락 종목이 없습니다.</div>`
                : badStocks
                    .map((s) => {
                      const pct = changeOf(s);
                      const newsLine = s.antHype >= 85 ? '⚠️ 과열 버블 붕괴 경계' : `${s.sector} 업종 약세 및 차익 실현 매물`;
                      return `<div style="padding:6px 0;border-bottom:1px solid var(--panel-border);font-size:12px;">
                        <div style="display:flex;justify-content:space-between;">
                          <b>${s.name}</b>
                          <span style="color:var(--accent);font-weight:700;">${formatUnitKRW(s.price)} (▼${Math.abs(pct).toFixed(1)}%)</span>
                        </div>
                        <div style="font-size:11px;color:var(--muted);margin-top:2px;">${newsLine}</div>
                      </div>`;
                    })
                    .join('')
            }
          </div>
        </div>

        <div class="stat-pill" style="margin-bottom:14px;">
          <div style="font-weight:800;font-size:13px;margin-bottom:8px;">🏢 경쟁사 동향 (품질 · 브랜드 · 시장 점유율)</div>
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${comps
              .map((c) => {
                const indName = data.industries.find((i) => i.id === c.industryId)?.name ?? c.industryId;
                const portrait = c.logo ? encodeURI(c.logo) : encodeURI('/images/characters/직원_프로필.png');
                const sDiff = Number((c.marketShare - (c.prevMarketShare ?? c.marketShare)).toFixed(1));
                const qDiff = Number((c.quality - (c.prevQuality ?? c.quality)).toFixed(1));
                const bDiff = Number((c.brand - (c.prevBrand ?? c.brand)).toFixed(1));
                const pDiff = Math.round(c.price - (c.prevPrice ?? c.price));
                const arrow = (v: number, isPrice = false) =>
                  v > 0
                    ? `<span style="color:var(--danger);font-size:10px;font-weight:700;">▲${isPrice ? formatUnitKRW(v) : v}</span>`
                    : v < 0
                    ? `<span style="color:var(--accent);font-size:10px;font-weight:700;">▼${isPrice ? formatUnitKRW(Math.abs(v)) : Math.abs(v)}</span>`
                    : '';
                return `<div style="display:grid;grid-template-columns:36px 1.15fr 1.1fr;gap:10px;align-items:center;padding:6px 8px;border-radius:8px;background:var(--panel-bg);border:1px solid var(--panel-border);font-size:12px;">
                  <img src="${portrait}" style="width:36px;height:36px;border-radius:8px;object-fit:cover;" />
                  <div>
                    <b>${c.name}</b> <span style="font-size:11px;color:var(--muted);">(${indName})</span>
                    <div style="font-size:11px;color:var(--muted);margin-top:2px;">${c.lastAction}</div>
                  </div>
                  <div style="text-align:right;font-size:11px;">
                    <div>점유율 <b style="color:var(--accent);">${c.marketShare}%</b> ${arrow(sDiff)} · 가격 <b>${formatUnitKRW(c.price)}</b> ${arrow(pDiff, true)}</div>
                    <div style="color:var(--muted);">품질 <b>${c.quality}</b> ${arrow(qDiff)} · 브랜드 <b>${c.brand}</b> ${arrow(bDiff)}</div>
                  </div>
                </div>`;
              })
              .join('')}
          </div>
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
          <div style="font-size:11px;color:var(--muted);line-height:1.45;">
            <div>⏸ 10개월마다 발행되는 정기 종합 뉴스입니다.</div>
            <div>💡 끄기 방법: 좌측 <b>[⚙️ 설정 → 📰 10개월 통합뉴스 끄기]</b> 체크 (또는 우측 버튼)</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button id="btn-disable-news-now" style="font-size:12px;">🔕 앞으로 끄기</button>
            <button id="btn-close-news-pause" class="primary">확인</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderPortModal(): string {
  if (!portModalOpen) return '';
  return `
    <div style="position:fixed;inset:0;background:rgba(0,0,0,0.65);display:flex;align-items:center;justify-content:center;z-index:138;padding:20px;">
      <div class="vn-box" style="max-width:560px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <div class="vn-speaker" style="margin:0;">⚓ 무역 항구 — 원자재 매입</div>
          <button id="btn-close-port">닫기 ✕</button>
        </div>
        ${
          tutorialStepIdx !== null
            ? `<div style="display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:10px;background:var(--soft-blue);border:1.5px solid var(--accent);margin-bottom:10px;">
                <img src="/images/characters/티어.png" style="width:42px;height:42px;object-fit:contain;flex-shrink:0;" />
                <div style="font-size:12px;line-height:1.5;">
                  <b style="color:var(--accent);">🧚 티어:</b> "어떤 원자재를 사는 게 좋을지는 주변 시장을 조사해보는 게 좋겠지? 확인했으면 <b>[닫기 ✕]</b>를 눌러 다음 단계로 넘어가자!"
                </div>
              </div>`
            : ''
        }
        <p style="font-size:13px;color:var(--muted);margin-bottom:12px;">원자재 시세는 매달 변동합니다. 매입한 원자재는 공장에서 제품을 만들 때마다 <b>소모</b>되며, 재고가 없으면 생산이 멈춥니다. 판매가는 평균 매입단가 +15% 아래로 내려가지 않습니다.</p>
        <div style="display:flex;flex-direction:column;gap:8px;">
          ${data.industries
            .map((ind) => {
              const biz = state.businesses.find((b) => b.industryId === ind.id);
              const price = getMaterialPrice(state, ind);
              const diffPct = Math.round(((price - ind.materialUnitCost) / ind.materialUnitCost) * 100);
              const cost1000 = price * 1000;
              const marginPct = Math.round(((ind.baseMarketPrice - price) / price) * 100);
              return `<div class="stat-pill" style="display:flex;justify-content:space-between;align-items:center;">
                <div style="display:flex;align-items:center;gap:10px;">
                  <img src="${encodeURI(ind.materialIcon)}" style="width:36px;height:36px;object-fit:contain;" />
                  <div>
                    <b>${ind.materialName}</b> → ${ind.productName}
                    <div style="font-size:11px;color:var(--muted);">보유 ${biz ? biz.materialStock.toLocaleString() : 0}개 · 시세 ${formatUnitKRW(price)}/개 <span style="color:${diffPct > 0 ? 'var(--danger)' : 'var(--accent)'};">(${diffPct >= 0 ? '▲' : '▼'}${Math.abs(diffPct)}%)</span></div>
                    <div style="font-size:11px;color:var(--success);">기준 판매가 대비 예상 마진 약 ${marginPct}% (개당 +${formatUnitKRW(Math.max(0, ind.baseMarketPrice - price))})</div>
                  </div>
                </div>
                <button class="btn-buy-mat primary" data-ind="${ind.id}">1,000개 매입 (${formatKRW(cost1000)})</button>
              </div>`;
            })
            .join('')}
        </div>

        <div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--panel-border);">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <div>
              <strong style="font-size:14px;">🧑‍💼 구매 담당 직원 (원자재 자동 매입)</strong>
              <div style="font-size:11px;color:var(--muted);">채용 시 매달 설정한 목표 재고량에 맞춰 부족한 원자재를 자동으로 매입합니다.</div>
            </div>
            ${
              state.procurement?.hired
                ? `<button id="btn-fire-procure" class="danger" style="font-size:12px;">해고 (월 500만 절감)</button>`
                : `<button id="btn-hire-procure" class="primary" style="font-size:12px;">채용 (월급 500만 원)</button>`
            }
          </div>
          ${
            state.procurement?.hired
              ? `<div style="display:flex;flex-direction:column;gap:6px;">
                  ${
                    data.industries.every((i) => (state.procurement?.targetStock?.[i.id] ?? 0) === 0)
                      ? `<div style="font-size:11.5px;color:var(--warn);font-weight:700;padding:6px 10px;border-radius:8px;background:rgba(245,158,11,0.12);">⚠️ 목표 재고가 모두 '끔' 상태입니다. 아래에서 '🤖 자동' 또는 목표 수량을 선택하세요!</div>`
                      : ''
                  }
                  ${data.industries
                    .map((ind) => {
                      const curTarget = state.procurement?.targetStock?.[ind.id] ?? 0;
                      return `<div class="stat-pill" style="display:flex;justify-content:space-between;align-items:center;padding:8px 10px;gap:6px;flex-wrap:wrap;">
                        <span style="font-size:12px;"><b>${ind.materialName}</b> (${ind.productName})</span>
                        <div style="display:flex;gap:4px;flex-wrap:wrap;">
                          ${[0, -1, 5000, 10000, 25000]
                            .map(
                              (v) => `<button class="btn-proc-target ${curTarget === v ? 'primary' : ''}" data-ind="${ind.id}" data-target="${v}" style="font-size:11px;padding:3px 7px;" title="${v === -1 ? '공장 월 생산량의 120%에 맞춰 자동으로 알맞은 수량을 매입합니다' : ''}">${v === 0 ? '끔' : v === -1 ? '🤖 자동' : `${v.toLocaleString()}개`}</button>`
                            )
                            .join('')}
                        </div>
                      </div>`;
                    })
                    .join('')}
                </div>`
              : ''
          }
        </div>
      </div>
    </div>
  `;
}

function renderStatGuideModal(): string {
  if (!activeStatGuide) return '';
  const guide = data.stats[activeStatGuide];
  if (!guide) return '';
  const val = state.player[activeStatGuide];

  return `
    <div style="position:fixed;inset:0;background:rgba(0,0,0,0.7);display:flex;align-items:center;justify-content:center;z-index:110;padding:20px;">
      <div class="vn-box" style="max-width:540px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <div class="vn-speaker" style="margin:0;">📊 ${guide.label} 상세 정보 (현재: ${val}%)</div>
          <button id="btn-close-stat">닫기 ✕</button>
        </div>
        <p style="font-size:13px;margin-bottom:10px;">${guide.meaning}</p>
        <div style="font-size:12px;margin-bottom:12px;padding:10px;background:var(--soft-bg);border-radius:8px;">
          <div>🔺 <b>올라가는 원인:</b> ${guide.up}</div>
          <div style="margin-top:4px;">🔻 <b>내리는 방법:</b> ${guide.down}</div>
        </div>
        <table class="fin-table">
          <tr><th>구간</th><th>상태</th><th>게임 영향</th></tr>
          ${guide.tiers
            .map((t) => {
              const isCurr = val >= t.min && val <= t.max;
              return `<tr style="${isCurr ? 'background:rgba(56,189,248,0.18);font-weight:700;' : ''}">
                <td>${t.min}~${t.max}%</td>
                <td>${t.label} ${isCurr ? '◀ 현재' : ''}</td>
                <td>${t.effect}</td>
              </tr>`;
            })
            .join('')}
        </table>
      </div>
    </div>
  `;
}

let antagonistResultPopup: {
  antName: string;
  antPortrait: string;
  choiceLabel: string;
  success: boolean;
  probPct: number;
  text: string;
  changes: { label: string; good: boolean }[];
} | null = null;

let competitorTakeoverPopup: {
  compName: string;
  kind: 'bankrupt' | 'merge';
  image: string;
  msg: string;
} | null = null;

function renderEventModal(): string {
  if (competitorTakeoverPopup) {
    const p = competitorTakeoverPopup;
    const isMerge = p.kind === 'merge';
    const accent = isMerge ? '#7C3AED' : 'var(--danger)';
    return `
      <div style="position:fixed;inset:0;background:rgba(5,10,20,0.82);display:flex;align-items:center;justify-content:center;z-index:120;padding:20px;">
        <div class="vn-box" style="max-width:680px;border:2.5px solid ${accent};box-shadow:0 24px 64px rgba(0,0,0,0.55);">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <div class="vn-speaker" style="background:${accent};font-size:14px;">
              ${isMerge ? `🏆 [독점 속보] ${p.compName} 완전 흡수합병!` : `🔥 [긴급 속보] ${p.compName} 파산!`}
            </div>
            <span style="font-size:11px;color:var(--muted);font-weight:700;">캐피탈리즘 경제일보 · 특보</span>
          </div>
          <div style="border-radius:12px;overflow:hidden;border:2px solid var(--panel-border);background:#0f172a;margin-bottom:14px;">
            <img src="${encodeURI(p.image)}" alt="${p.compName} 파산" style="width:100%;max-height:360px;object-fit:cover;display:block;" />
          </div>
          <div class="vn-text" style="font-size:14.5px;line-height:1.65;margin-bottom:16px;background:var(--soft-bg);padding:12px 14px;border-radius:10px;border-left:4px solid ${accent};">
            ${p.msg}
          </div>
          <div style="display:flex;justify-content:flex-end;">
            <button id="btn-comp-takeover-ok" class="primary" style="padding:10px 24px;font-weight:800;${isMerge ? 'background:#7C3AED;border-color:#7C3AED;' : ''}">확인 ▶</button>
          </div>
        </div>
      </div>
    `;
  }
  if (antagonistResultPopup) {
    const r = antagonistResultPopup;
    const accentColor = r.success ? 'var(--success)' : 'var(--danger)';
    const luceteImg = r.success ? '/images/characters/루세트_행복.png' : '/images/characters/루세트_눈물.png';
    return `
      <div style="position:fixed;inset:0;background:rgba(0,0,0,0.72);display:flex;align-items:center;justify-content:center;z-index:110;padding:20px;">
        <div class="vn-box" style="max-width:560px;border:2.5px solid ${accentColor};">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px;">
            <div style="display:flex;align-items:center;gap:12px;">
              <img src="${encodeURI(luceteImg)}" alt="루세트" style="width:74px;height:74px;object-fit:contain;border-radius:12px;background:var(--soft-bg);padding:4px;border:2px solid ${accentColor};" />
              <div>
                <div class="vn-speaker" style="background:${accentColor};margin-bottom:5px;font-size:14px;">
                  ${r.success ? '✅ 방해꾼 대응 성공!' : '💥 방해꾼 대응 실패!'}
                </div>
                <div style="font-size:12px;color:var(--muted);">상대: <b>${r.antName}</b> · 선택: ${r.choiceLabel} (성공률 ${r.probPct}%)</div>
              </div>
            </div>
            <img src="${encodeURI(r.antPortrait)}" alt="${r.antName}" style="width:54px;height:54px;border-radius:10px;object-fit:contain;background:var(--soft-bg);padding:2px;opacity:${r.success ? '0.45' : '1'};border:1.5px solid var(--border);" />
          </div>
          <div class="vn-text" style="font-size:15px;margin-bottom:14px;background:var(--soft-bg);padding:12px 14px;border-radius:10px;border-left:4px solid ${accentColor};">
            ${r.text}
          </div>
          ${
            r.changes.length > 0
              ? `<div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:16px;">
                  ${r.changes
                    .map(
                      (c) =>
                        `<span style="font-size:12px;font-weight:700;padding:5px 10px;border-radius:999px;background:${
                          c.good ? 'rgba(0,180,147,0.14)' : 'rgba(240,68,82,0.14)'
                        };color:${c.good ? 'var(--success)' : 'var(--danger)'};border:1px solid ${
                          c.good ? 'rgba(0,180,147,0.35)' : 'rgba(240,68,82,0.35)'
                        };">${c.label}</span>`
                    )
                    .join('')}
                </div>`
              : ''
          }
          <div style="display:flex;justify-content:flex-end;">
            <button id="btn-ant-result-ok" class="${r.success ? 'primary' : 'danger'}" style="padding:9px 22px;font-weight:800;">확인 ▶</button>
          </div>
        </div>
      </div>
    `;
  }
  if (!state.activeEvent) return '';
  const { kind, refId } = state.activeEvent;

  if (kind === 'antagonist') {
    const ant = data.antagonists.find((a) => a.id === refId);
    if (!ant) return '';
    const timeScale = getAntagonistTimeScale(state);
    return `
      <div style="position:fixed;inset:0;background:rgba(0,0,0,0.75);display:flex;align-items:center;justify-content:center;z-index:100;padding:20px;">
        <div class="vn-box" style="max-width:640px;">
          <div style="display:flex;gap:16px;align-items:center;margin-bottom:14px;">
            <img src="${encodeURI(ant.portrait)}" style="width:96px;height:96px;border-radius:10px;object-fit:contain;background:var(--soft-bg);padding:4px;border:2px solid var(--danger);" />
            <div>
              <div class="vn-speaker" style="background:var(--danger);margin-bottom:4px;">⚠️ 방해꾼 등장: ${ant.name}</div>
              <div style="font-size:12px;color:var(--muted);">${ant.title}${timeScale > 1 ? ` · 규모 스케일 ×${timeScale}` : ''}</div>
            </div>
          </div>
          <div class="vn-text" style="font-size:15px;">"${ant.dialogue}"</div>
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${ant.responses
              .map((r, idx) => {
                const prob = Math.round(getScaledAntagonistProb(state, data, r) * 100);
                const actualCost = getScaledAntagonistCost(state, r);
                const costBadge = actualCost > 0 ? `<span style="font-size:11px;color:var(--danger);margin-left:6px;">(실제 비용 ${formatKRW(actualCost)})</span>` : '';
                return `<button class="evt-ant-btn" data-idx="${idx}" style="text-align:left;padding:10px 14px;">
                  <b>${r.label}</b>${costBadge} <span style="color:var(--accent);float:right;">성공률 ${prob}%</span>
                </button>`;
              })
              .join('')}
          </div>
        </div>
      </div>
    `;
  }

  if (kind === 'npc') {
    const npc = data.npcs.find((n) => n.id === refId);
    if (!npc) return '';
    return `
      <div style="position:fixed;inset:0;background:rgba(0,0,0,0.75);display:flex;align-items:center;justify-content:center;z-index:100;padding:20px;">
        <div class="vn-box" style="max-width:640px;border-color:var(--success);">
          <div style="display:flex;gap:16px;align-items:center;margin-bottom:14px;">
            <img src="${encodeURI(npc.portrait)}" style="width:96px;height:96px;border-radius:10px;object-fit:cover;border:2px solid var(--success);" />
            <div>
              <div class="vn-speaker" style="background:var(--success);margin-bottom:4px;">🤝 조력자 등장: ${npc.name}</div>
              <div style="font-size:12px;color:var(--muted);">${npc.title}</div>
            </div>
          </div>
          <div class="vn-text" style="font-size:15px;">"${npc.dialogue}"</div>
          <div style="font-size:12px;color:var(--warn);margin-bottom:14px;padding:10px;background:var(--soft-bg);border-radius:8px;">${npc.contractText}</div>
          <div style="display:flex;gap:10px;justify-content:flex-end;">
            <button id="evt-npc-no">거절한다</button>
            <button id="evt-npc-yes" class="primary">영입한다 (-${formatKRW(npc.hireCost)})</button>
          </div>
        </div>
      </div>
    `;
  }

  const evt = data.events.find((e) => e.id === refId);
  if (!evt) return '';
  return `
    <div style="position:fixed;inset:0;background:rgba(0,0,0,0.75);display:flex;align-items:center;justify-content:center;z-index:100;padding:20px;">
      <div class="vn-box" style="max-width:580px;border-color:var(--warn);">
        <div style="display:flex;gap:16px;align-items:center;margin-bottom:14px;">
          <img src="${encodeURI(evt.portrait)}" style="width:88px;height:88px;border-radius:10px;object-fit:cover;" />
          <div class="vn-speaker" style="background:var(--warn);color:#000;">📰 시장 속보: ${evt.title}</div>
        </div>
        <div class="vn-text" style="font-size:15px;">${evt.text}</div>
        <div style="display:flex;justify-content:flex-end;">
          <button id="evt-mkt-ok" class="primary">확인</button>
        </div>
      </div>
    </div>
  `;
}

function renderPlaying(): void {
  const prevStockScroll = document.getElementById('stock-list-scroll')?.scrollTop ?? 0;
  const year = Math.floor(state.month / 12) + 1;
  const monthOfYear = (state.month % 12) + 1;
  const bannerCfg = data.theme.debtBanner;
  const debtFontSize = Math.min(
    bannerCfg.maxFontSizePx,
    bannerCfg.baseFontSizePx + (state.cycle - 1) * bannerCfg.perCycleFontIncreasePx
  );
  const tierGreeting =
    data.story.cycleGreetings[String(state.cycle)] ?? data.story.cycleGreetings['1'] ?? '';

  const lastRec = state.history[state.history.length - 1];
  const lastProfit = lastRec?.operatingProfit ?? 0;
  const luceteFace =
    state.corpCash < 500_000_000
      ? '/images/characters/루세트_눈물.png'
      : lastProfit > 100_000_000
      ? '/images/characters/루세트_감동.png'
      : lastProfit > 0
      ? '/images/characters/루세트_행복.png'
      : '/images/characters/루세트_고민.png';
  const tierFace =
    lastProfit > 100_000_000
      ? '/images/characters/티어_맨붕.png'
      : lastProfit > 0
      ? '/images/characters/티어_슬픔.png'
      : '/images/characters/티어_기쁨.png';

  document.body.classList.toggle('paused-anim', state.speed === 0);

  app.innerHTML = `
    <div class="app-shell">
      <header class="hud-top">
        ${
          tutorialStepIdx !== null
            ? `<div style="width:100%;background:var(--soft-blue);color:var(--accent);padding:6px 12px;border-radius:8px;font-size:12px;font-weight:700;text-align:center;">
                🎓 튜토리얼 모드 (연습 중 · 종료 시 실제 자금으로 복원돼요)
              </div>`
            : ''
        }
        <div class="hud-group">
          <div class="stat-pill">
            <div class="stat-label">회차 / 경과 시간</div>
            <div class="stat-value">${state.cycle}회차 · ${year}년 ${monthOfYear}월 (${state.month}/${state.maxMonths}개월)</div>
          </div>
          ${(() => {
            const ph = state.economy?.phase ?? 'normal';
            const econ = getEconomyConfig(ph, data.balance);
            const effRate = getEffectiveBaseRate(state, data.balance);
            const ecColor = ph === 'boom' ? '#16a34a' : ph === 'normal' ? '#2563eb' : '#dc2626';
            const ecBg = ph === 'boom' ? 'rgba(22,163,74,0.12)' : ph === 'normal' ? 'rgba(37,99,235,0.12)' : 'rgba(220,38,38,0.13)';
            return `<button id="btn-economy-info" title="클릭하여 거시 경기 사이클 한눈에 보기" style="text-align:left;padding:6px 12px;border-radius:10px;border:2px solid ${ecColor};background:${ecBg};cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,0.08);">
              <div style="font-size:10px;font-weight:800;color:${ecColor};letter-spacing:0.2px;">거시 경기 / 기준금리 ▾</div>
              <div style="font-size:14px;font-weight:900;color:${ecColor};">${econ.icon} ${econ.label} · ${(effRate * 100).toFixed(1)}%</div>
            </button>`;
          })()}
          <div class="hud-group" style="gap:4px;" title="턴제 진행: 원하는 개월 수만큼 시간을 진행합니다 (중요 이벤트 발생 시 자동 정지)">
            <button id="turn-1" class="primary" style="padding:6px 11px;font-weight:800;">▶ +1개월</button>
            <button id="turn-2" style="padding:6px 10px;font-weight:700;">+2개월</button>
            <button id="turn-5" style="padding:6px 10px;font-weight:700;">+5개월</button>
            <button id="turn-10" style="padding:6px 10px;font-weight:700;">+10개월</button>
          </div>
          ${(() => {
            const cashCol = state.corpCash < 0 ? 'var(--danger)' : state.corpCash < 1_000_000_000 ? 'var(--warn)' : 'var(--success)';
            const deltaHtml =
              lastCashDelta && lastCashDelta.month === state.month && lastCashDelta.amount !== 0
                ? `<span style="margin-left:6px;font-size:11px;font-weight:800;color:${lastCashDelta.amount > 0 ? 'var(--success)' : 'var(--danger)'};">${lastCashDelta.amount > 0 ? `▲ +${formatKRW(lastCashDelta.amount)}` : `▼ ${formatKRW(lastCashDelta.amount)}`}</span>`
                : '';
            return `<div class="stat-pill ${state.corpCash < 0 ? 'danger-pulse' : ''}" style="padding:5px 12px;border:1.5px solid ${cashCol};background:var(--panel);">
              <div class="stat-label" style="font-size:10px;">💰 보유 법인 자금</div>
              <div class="stat-value" style="font-size:14px;color:${cashCol};white-space:nowrap;">${formatKRW(state.corpCash)}${deltaHtml}</div>
            </div>`;
          })()}
        </div>

        <div class="hud-group" style="gap:6px;">
          ${
            authUser
              ? `<button id="btn-google-account" style="display:inline-flex;align-items:center;gap:5px;padding:4px 9px;font-size:12px;border:1.5px solid var(--accent);font-weight:700;" title="${authUser.email} (클라우드 자동 저장 중 · 클릭하여 계정 관리)">
                  ${authUser.photoURL ? `<img src="${authUser.photoURL}" alt="" style="width:18px;height:18px;border-radius:50%;object-fit:cover;" referrerpolicy="no-referrer" />` : '👤'}
                  <span style="max-width:84px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${authUser.displayName}</span>
                </button>`
              : `<button id="btn-google-login" ${authBusy ? 'disabled' : ''} style="display:inline-flex;align-items:center;gap:5px;padding:5px 9px;font-size:12px;border:1.5px solid #4285f4;color:#2563eb;font-weight:700;" title="구글 계정으로 로그인해 계정별 클라우드 세이브를 사용합니다">
                  🔐 ${authBusy ? '로그인 중...' : 'Google 로그인'}
                </button>`
          }
          <div style="display:inline-flex;align-items:center;gap:4px;padding:3px 7px;border-radius:8px;border:1px solid var(--panel-border);background:var(--panel);" title="배경음악 음소거 및 볼륨 조절">
            <button id="btn-bgm-toggle" style="border:none;background:none;padding:2px 3px;font-size:14px;cursor:pointer;" title="배경음악 켜기/끄기">${!bgmMuted && bgmAudio && !bgmAudio.paused ? '🔊' : '🔇'}</button>
            <input id="rng-bgm-vol" type="range" min="0" max="100" step="5" value="${Math.round(bgmVolume * 100)}" style="width:60px;cursor:pointer;" />
            <span id="bgm-vol-pct" style="font-size:10px;color:var(--muted);min-width:26px;text-align:right;">${Math.round(bgmVolume * 100)}%</span>
          </div>
          <button id="btn-glossary" style="padding:5px 9px;font-size:12px;" title="단축키: ?">❓ 도움말</button>
          <button id="btn-manual-reset" class="warn" style="padding:5px 9px;font-size:12px;">🔄 환생</button>
          <button id="btn-reset" class="danger" style="padding:5px 9px;font-size:12px;">초기화</button>
        </div>
      </header>

      <main class="main-grid">
        <aside>
          <div class="card ${getCeoConditionEffects(state).isBurnout ? 'danger-pulse' : ''}" style="${getCeoConditionEffects(state).isBurnout ? 'border:2px solid var(--danger);' : ''}">
            <h3>👤 대표이사: 루세트 ${getCeoConditionEffects(state).isBurnout ? '<span style="font-size:11px;color:var(--danger);font-weight:900;">🔥 번아웃!</span>' : ''}</h3>
            <div class="char-row">
              <img src="${encodeURI(luceteFace)}" alt="루세트" class="char-thumb" />
              <div style="font-size:12px;color:var(--muted);">
                구호: "캐피탈리즘 호!"<br/>
                (수치 클릭 시 상세 설명)
              </div>
            </div>
            <div class="bar-wrap stat-click" data-stat="mood" style="cursor:pointer;" title="클릭하여 상세 보기">
              <div class="bar-label"><span>기분 ⓘ</span><span>${state.player.mood}%</span></div>
              <div class="bar-track"><div class="bar-fill" style="width:${state.player.mood}%;background:var(--success);"></div></div>
            </div>
            <div class="bar-wrap stat-click" data-stat="stress" style="cursor:pointer;" title="클릭하여 상세 보기">
              <div class="bar-label"><span>스트레스 ⓘ</span><span style="${state.player.stress >= 90 ? 'color:var(--danger);font-weight:900;' : ''}">${state.player.stress}%</span></div>
              <div class="bar-track"><div class="bar-fill" style="width:${state.player.stress}%;background:var(--danger);"></div></div>
            </div>
            <div class="bar-wrap stat-click" data-stat="reputation" style="cursor:pointer;" title="클릭하여 상세 보기">
              <div class="bar-label"><span>평판 ⓘ</span><span>${state.player.reputation}%</span></div>
              <div class="bar-track"><div class="bar-fill" style="width:${state.player.reputation}%;background:var(--accent);"></div></div>
            </div>
            ${(() => {
              const eff = getCeoConditionEffects(state);
              if (eff.badges.length === 0) return '';
              return `<div style="display:flex;flex-direction:column;gap:4px;margin:8px 0;">
                ${eff.badges
                  .map(
                    (b) =>
                      `<div style="font-size:10.5px;font-weight:700;padding:4px 8px;border-radius:7px;background:${
                        b.tone === 'good'
                          ? 'rgba(0,180,147,0.12)'
                          : b.tone === 'warn'
                          ? 'rgba(245,158,11,0.14)'
                          : 'rgba(240,68,82,0.15)'
                      };color:${
                        b.tone === 'good' ? 'var(--success)' : b.tone === 'warn' ? 'var(--warn)' : 'var(--danger)'
                      };">${b.text}</div>`
                  )
                  .join('')}
              </div>`;
            })()}
            ${(() => {
              const dCfg = data.balance.drinkAction;
              const dIcon = dCfg?.icon ?? '🍺';
              const dLabel = dCfg?.label ?? '술 마시기';
              const dCost = dCfg?.cost ?? 10_000_000;
              const dStress = dCfg?.stressReduce ?? 15;
              const dMood = dCfg?.moodGain ?? 10;
              const dCd = dCfg?.cooldownMonths ?? 1;
              const onDrinkCd = state.player.lastDrinkMonth !== undefined && state.month - state.player.lastDrinkMonth < dCd;
              const isHangover = state.month <= (state.player.hangoverUntilMonth ?? -1);
              const tipText = `효과: 스트레스 -${dStress}, 기분 +${dMood} (비용 ${formatKRW(dCost)}) | 부작용: 연속 음주·과음 시 다음 달 생산 효율 -${Math.round((dCfg?.hangoverEfficiencyPenalty ?? 0.1) * 100)}% (숙취), 쿨다운 ${dCd}개월`;
              return `<button id="btn-rest" ${onDrinkCd ? 'disabled' : ''} title="${tipText}" style="width:100%;margin-top:6px;font-size:12px;">${dIcon} ${onDrinkCd ? '이번 달 음주 완료' : `${dLabel} (-${dStress} 스트레스 · ${formatKRW(dCost)})`}</button>${isHangover ? `<div style="font-size:11px;color:var(--warn);margin-top:4px;text-align:center;">😵 숙취 중 (생산 효율 -10%)</div>` : ''}`;
            })()}
          </div>

          <div class="card">
            <h3>🧚 요정캐피탈: 티어</h3>
            <div class="char-row">
              <img src="${encodeURI(tierFace)}" alt="티어" class="char-thumb" />
              <div style="font-size:12px;line-height:1.5;">"${tierGreeting}"</div>
            </div>
          </div>

          <div class="card">
            <h3>🤝 영입한 조력자 (NPC)</h3>
            ${
              state.hiredNpcs.length === 0
                ? `<div style="font-size:12px;color:var(--muted);">아직 영입한 조력자가 없습니다.</div>`
                : state.hiredNpcs
                    .map((id) => {
                      const npc = data.npcs.find((n) => n.id === id);
                      if (!npc) return '';
                      const tags: string[] = [];
                      if (npc.buffs.materialCostDiscount) tags.push(`원자재 -${Math.round(npc.buffs.materialCostDiscount * 100)}%`);
                      if (npc.buffs.productionBonus) tags.push(`생산 +${Math.round(npc.buffs.productionBonus * 100)}%`);
                      if (npc.buffs.feeDiscount) tags.push(`수수료 -${Math.round(npc.buffs.feeDiscount * 100)}%`);
                      if (npc.buffs.surveillanceGainReduction) tags.push(`감시증가 -${Math.round(npc.buffs.surveillanceGainReduction * 100)}%`);
                      if (npc.buffs.catchProbReduction) tags.push(`적발률 -${Math.round(npc.buffs.catchProbReduction * 100)}%p`);
                      if (npc.buffs.antagonistBonus > 0) tags.push(`대응 +${Math.round(npc.buffs.antagonistBonus * 100)}%`);
                      if (tags.length === 0 && npc.buffs.moraleBonus > 0) tags.push(`사기 +${npc.buffs.moraleBonus}%`);
                      return `<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;font-size:12px;">
                        <img src="${encodeURI(npc.portrait)}" style="width:32px;height:32px;border-radius:6px;object-fit:cover;flex-shrink:0;" />
                        <div><b>${npc.name}</b> <span style="color:var(--success);font-size:11px;">(${tags.join(' · ')})</span></div>
                      </div>`;
                    })
                    .join('')
            }
          </div>

          <div class="card" style="padding:12px 16px;display:flex;flex-direction:column;gap:8px;">
            <div style="font-size:12px;font-weight:700;color:var(--muted);">⚙️ 설정</div>
            <label style="font-size:12px;color:var(--muted);cursor:pointer;">
              <input type="checkbox" id="chk-dark-theme" ${darkTheme ? 'checked' : ''} /> 🌙 다크 테마
            </label>
            <label style="font-size:12px;color:var(--muted);cursor:pointer;">
              <input type="checkbox" id="chk-no-anim" ${disableAnimations ? 'checked' : ''} /> ⏸ 애니메이션 끄기
            </label>
            <label style="font-size:12px;color:var(--muted);cursor:pointer;">
              <input type="checkbox" id="chk-no-news" ${disableNewsDigest ? 'checked' : ''} /> 📰 10개월 통합뉴스 끄기
            </label>
            <label style="font-size:12px;color:var(--muted);">
              티어 해설:
              <select id="sel-tip-freq" style="margin-left:4px;padding:2px 6px;border-radius:6px;border:1px solid var(--panel-border);background:var(--panel);color:var(--text);">
                <option value="high" ${tipFrequency === 'high' ? 'selected' : ''}>많이</option>
                <option value="normal" ${tipFrequency === 'normal' ? 'selected' : ''}>보통</option>
                <option value="low" ${tipFrequency === 'low' ? 'selected' : ''}>적게</option>
                <option value="off" ${tipFrequency === 'off' ? 'selected' : ''}>끄기</option>
              </select>
            </label>
            <button id="btn-replay-tut" style="font-size:12px;padding:6px 10px;">🎓 튜토리얼 다시 보기</button>
            <button id="btn-reset-hints" style="font-size:12px;padding:6px 10px;">💡 힌트 초기화</button>
          </div>
        </aside>

        <section>
          <div class="tabs">
            <button data-tab="dashboard" class="${activeTab === 'dashboard' ? 'active' : ''}">① 대시보드</button>
            <button data-tab="business" class="${activeTab === 'business' ? 'active' : ''}">② 사업</button>
            <button data-tab="stock" class="${activeTab === 'stock' ? 'active' : ''}">③ 주식</button>
            <button data-tab="bank" class="${activeTab === 'bank' ? 'active' : ''}">④ 은행</button>
            <button data-tab="exploits" class="${activeTab === 'exploits' ? 'active' : ''}">⑤ 전략/허점</button>
            <button data-tab="cycles" class="${activeTab === 'cycles' ? 'active' : ''}">⑥ 기록</button>
          </div>
          ${renderTabContent()}
        </section>
      </main>

      <footer class="debt-banner-bottom">
        <div>
          <span style="font-size:13px;color:var(--muted);">⚠️ 현재 갚아야 할 빚 (${state.cycle}회차 · 연 ${(state.annualInterestRate * 100).toFixed(0)}% 복리)</span>
        </div>
        <div class="debt-banner-amount" style="font-size:${debtFontSize}px;">
          ${formatKRW(state.currentDebt)}
        </div>
      </footer>
    </div>
    ${renderStatGuideModal()}
    ${renderLandConfirmModal()}
    ${renderPortModal()}
    ${renderNewsDigestModal()}
    ${renderCompanyReportModal()}
    ${renderEconomyNewsModal()}
    ${renderEconomyCycleModal()}
    ${renderAuthModal()}
    ${
      drinkCutscene
        ? `<div id="drink-cutscene-overlay" style="position:fixed;inset:0;background:rgba(15,23,42,0.58);display:flex;flex-direction:column;align-items:center;justify-content:center;z-index:135;cursor:pointer;gap:12px;">
            <img src="${encodeURI(drinkCutscene.stage === 1 ? '/images/characters/루세트_술1.png' : '/images/characters/루세트_술2.png')}" alt="술 마시는 루세트" class="${drinkCutscene.stage === 1 ? 'drink-anim-1' : 'drink-anim-2'}" style="height:290px;max-width:85vw;object-fit:contain;filter:drop-shadow(0 16px 32px rgba(0,0,0,0.5));" />
            <div style="background:var(--panel);color:var(--text);padding:10px 20px;border-radius:999px;font-size:14px;font-weight:800;border:2px solid ${drinkCutscene.overdrank ? 'var(--warn)' : 'var(--accent)'};box-shadow:0 12px 28px rgba(0,0,0,0.35);">
              ${drinkCutscene.text}
            </div>
          </div>`
        : ''
    }
    ${renderStartComicModal()}
    ${renderSimModal()}
    ${renderIPOModal()}
    ${renderTooltipModal()}
    ${renderHintModal()}
    ${renderGlossaryModal()}
    ${renderTutorialOverlay()}
    ${
      tierToast
        ? `<div style="position:fixed;bottom:84px;right:24px;z-index:140;max-width:340px;display:flex;gap:10px;align-items:flex-end;pointer-events:none;">
            <img src="/images/characters/티어_기쁨.png" style="width:64px;height:64px;object-fit:contain;" />
            <div class="vn-box" style="padding:10px 14px;font-size:13px;border:2px solid var(--accent);">🧚 "${tierToast}"</div>
          </div>`
        : ''
    }
    ${renderTutorialFinishModal()}
    ${renderEventModal()}
  `;

  const stockListEl = document.getElementById('stock-list-scroll');
  if (stockListEl && prevStockScroll > 0) {
    stockListEl.scrollTop = prevStockScroll;
  }

  document.getElementById('chk-tut-debug')?.addEventListener('change', (e) => {
    tutDebug = (e.target as HTMLInputElement).checked;
    render();
  });
  document.getElementById('chk-footprint')?.addEventListener('change', (e) => {
    showFootprint = (e.target as HTMLInputElement).checked;
    render();
  });

  document.getElementById('btn-run-sim')?.addEventListener('click', () => {
    simResults = runBalanceSimulation(data, 20);
    render();
  });
  document.getElementById('btn-preview-ending')?.addEventListener('click', () => {
    setSpeed(0);
    endingCutIdx = 0;
    previewEndingMode = 'happy';
    renderEnded();
  });
  document.getElementById('btn-preview-bad-ending')?.addEventListener('click', () => {
    setSpeed(0);
    endingCutIdx = 0;
    previewEndingMode = 'bad';
    renderEnded();
  });
  document.getElementById('btn-preview-prison-ending')?.addEventListener('click', () => {
    setSpeed(0);
    endingCutIdx = 0;
    prisonArrestBannerDone = false;
    lastPrisonFine = 500_000_000;
    previewEndingMode = 'prison';
    renderEnded();
  });
  document.getElementById('btn-close-sim')?.addEventListener('click', () => {
    simResults = null;
    render();
  });

  document.getElementById('btn-rest')?.addEventListener('click', () => {
    const dCfg = data.balance.drinkAction;
    const cost = dCfg?.cost ?? 10_000_000;
    const stressRed = dCfg?.stressReduce ?? 15;
    const moodGain = dCfg?.moodGain ?? 10;
    const cd = dCfg?.cooldownMonths ?? 1;
    const overProb = dCfg?.overdrinkProb ?? 0.2;
    if (state.player.lastDrinkMonth !== undefined && state.month - state.player.lastDrinkMonth < cd) return;
    if (state.corpCash >= cost) {
      const consecutive = state.player.lastDrinkMonth !== undefined && state.month - state.player.lastDrinkMonth <= 2;
      const overdrank = Math.random() < overProb;
      state.corpCash -= cost;
      state.player.stress = Math.max(0, state.player.stress - stressRed);
      state.player.mood = Math.min(100, state.player.mood + moodGain);
      state.player.lastDrinkMonth = state.month;
      if (consecutive || overdrank) {
        state.player.hangoverUntilMonth = state.month + 1;
        state.logs.unshift({ month: state.month, text: `🍺 루세트: "크으~ 한 잔 더!" (과음으로 다음 달 숙취: 효율 -10%)`, type: 'warn' });
        showTierToast('건배~ 어머 얼굴이 새빨개졌네? 다음 달 숙취 조심해~');
        triggerDrinkCutscene(true, stressRed);
      } else {
        state.logs.unshift({ month: state.month, text: `🍺 루세트가 시원하게 한 잔 마셔 스트레스를 풀었습니다! (스트레스 -${stressRed})`, type: 'info' });
        showTierToast('짠~ 오늘 하루도 수고했어 루세트!');
        triggerDrinkCutscene(false, stressRed);
      }
      advanceTutorialIf('rest_used');
      saveGame(state);
      render();
    }
  });
  document.getElementById('drink-cutscene-overlay')?.addEventListener('click', () => {
    drinkCutsceneTimers.forEach((id) => window.clearTimeout(id));
    drinkCutsceneTimers = [];
    drinkCutscene = null;
    render();
  });

  document.getElementById('btn-bgm-toggle')?.addEventListener('click', () => {
    toggleGameBgm();
    render();
  });
  document.getElementById('rng-bgm-vol')?.addEventListener('input', (e) => {
    const pct = Number((e.target as HTMLInputElement).value);
    setBgmVolume(pct / 100);
  });
  document.getElementById('btn-glossary')?.addEventListener('click', () => {
    glossaryOpen = !glossaryOpen;
    render();
  });
  document.getElementById('btn-close-glossary')?.addEventListener('click', () => {
    glossaryOpen = false;
    render();
  });
  document.querySelectorAll<HTMLButtonElement>('.glo-cat').forEach((btn) => {
    btn.addEventListener('click', () => {
      glossaryCategory = btn.dataset.cat ?? '전체';
      render();
    });
  });
  document.getElementById('inp-glo-search')?.addEventListener('input', (e) => {
    glossarySearch = (e.target as HTMLInputElement).value;
    render();
  });

  document.querySelectorAll<HTMLElement>('.tip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTooltipKey = btn.dataset.tip ?? null;
      render();
    });
  });
  document.getElementById('btn-close-tip')?.addEventListener('click', () => {
    activeTooltipKey = null;
    render();
  });
  document.getElementById('btn-close-hint')?.addEventListener('click', () => {
    activeHintId = null;
    render();
  });

  document.getElementById('btn-tut-skip')?.addEventListener('click', () => {
    finishTutorial();
  });
  document.getElementById('btn-tut-next')?.addEventListener('click', () => {
    if (tutorialStepIdx !== null) {
      if (tutorialStepIdx >= data.tutorial.length - 1) {
        finishTutorial();
      } else {
        setTutorialStep(tutorialStepIdx + 1);
        render();
      }
    }
  });

  document.getElementById('sel-tip-freq')?.addEventListener('change', (e) => {
    tipFrequency = (e.target as HTMLSelectElement).value as 'high' | 'normal' | 'low' | 'off';
    render();
  });
  document.getElementById('btn-replay-tut')?.addEventListener('click', () => {
    setSpeed(0);
    activeTab = 'dashboard';
    bizSubTab = 'my_biz';
    tutorialStepIdx = 0;
    playGameBgm('/audio/space_bgm.mp3');
    render();
  });
  document.getElementById('btn-reset-hints')?.addEventListener('click', () => {
    resetSeenHints();
    state.logs.unshift({ month: state.month, text: '💡 상황별 힌트 기록을 초기화했습니다.', type: 'info' });
    render();
  });

  document.getElementById('turn-1')?.addEventListener('click', () => {
    advanceTutorialIf('turn_1');
    advanceTurns(1);
  });
  document.getElementById('turn-2')?.addEventListener('click', () => advanceTurns(2));
  document.getElementById('turn-5')?.addEventListener('click', () => {
    advanceTutorialIf('turn_5');
    advanceTurns(5);
  });
  document.getElementById('turn-10')?.addEventListener('click', () => advanceTurns(10));

  document.getElementById('btn-manual-reset')?.addEventListener('click', () => {
    setSpeed(0);
    state.phase = 'bankrupt';
    render();
  });

  document.getElementById('btn-reset')?.addEventListener('click', () => {
    setSpeed(0);
    clearSave();
    state = createInitialGameState(data.balance, 1, 0, data.stocks, 'normal', 1.0, data.competitors);
    render();
  });

  document.getElementById('chk-dark-theme')?.addEventListener('change', (e) => {
    darkTheme = (e.target as HTMLInputElement).checked;
    document.body.classList.toggle('dark-theme', darkTheme);
    render();
  });

  document.getElementById('chk-no-anim')?.addEventListener('change', (e) => {
    disableAnimations = (e.target as HTMLInputElement).checked;
    document.body.classList.toggle('no-anim', disableAnimations);
    render();
  });
  document.getElementById('chk-no-news')?.addEventListener('change', (e) => {
    disableNewsDigest = (e.target as HTMLInputElement).checked;
    localStorage.setItem('cap_no_news_digest', disableNewsDigest ? '1' : '0');
    render();
  });

  document.getElementById('chk-dev-mode')?.addEventListener('change', (e) => {
    devMode = (e.target as HTMLInputElement).checked;
    render();
  });

  document.getElementById('btn-embezzle')?.addEventListener('click', () => {
    embezzleCorpFunds(state, 10_000_000, data.balance);
    saveGame(state);
    render();
  });

  document.querySelectorAll<HTMLElement>('.stat-click').forEach((el) => {
    el.addEventListener('click', () => {
      activeStatGuide = el.dataset.stat as 'stress' | 'reputation' | 'mood';
      advanceTutorialIf('stat_opened');
      render();
    });
  });

  document.getElementById('btn-land-cancel')?.addEventListener('click', () => {
    pendingLandAction = null;
    render();
  });
  document.getElementById('btn-land-confirm')?.addEventListener('click', () => {
    let gridBizCur = state.businesses.find((b) => !b.secondary) ?? state.businesses[0];
    if (!gridBizCur) {
      const indCur = data.industries.find((i) => i.id === selectedIndustryId) ?? data.industries[0];
      gridBizCur = createBusinessUnit(indCur);
      state.businesses.push(gridBizCur);
    }
    if (pendingLandAction && gridBizCur) {
      if (pendingLandAction.kind === 'forest') {
        clearForestTile(state, gridBizCur, pendingLandAction.x, pendingLandAction.y, pendingLandAction.cost);
      } else {
        buyLandTile(state, gridBizCur, pendingLandAction.x, pendingLandAction.y, pendingLandAction.cost);
      }
      pendingLandAction = null;
      saveGame(state);
      render();
    }
  });

  document.getElementById('btn-open-port')?.addEventListener('click', () => {
    portModalOpen = true;
    render();
  });
  document.getElementById('btn-close-port')?.addEventListener('click', () => {
    portModalOpen = false;
    render();
  });
  const closeNewsAndCheckPending = (resumeAfter: boolean) => {
    newsDigestOpen = false;
    if (pendingCompanyReport) {
      activeCompanyReport = pendingCompanyReport;
      pendingCompanyReport = null;
      render();
      return;
    }
    if (pendingEconomyNews) {
      activeEconomyNews = pendingEconomyNews;
      pendingEconomyNews = null;
      render();
      return;
    }
    if (resumeAfter) setSpeed(1);
    else render();
  };
  document.getElementById('btn-close-news')?.addEventListener('click', () => closeNewsAndCheckPending(false));
  document.getElementById('btn-close-news-pause')?.addEventListener('click', () => closeNewsAndCheckPending(false));
  document.getElementById('btn-close-news-resume')?.addEventListener('click', () => closeNewsAndCheckPending(true));
  document.getElementById('btn-disable-news-now')?.addEventListener('click', () => {
    disableNewsDigest = true;
    localStorage.setItem('cap_no_news_digest', '1');
    showTierToast('🔕 10개월 통합뉴스 자동 팝업을 껐어! 좌측 [⚙️ 설정]에서 언제든 다시 켤 수 있어.');
    closeNewsAndCheckPending(false);
  });
  document.getElementById('btn-close-report')?.addEventListener('click', () => {
    activeCompanyReport = null;
    if (pendingEconomyNews) {
      activeEconomyNews = pendingEconomyNews;
      pendingEconomyNews = null;
      render();
      return;
    }
    setSpeed(prevSpeedBeforeReport);
  });
  document.getElementById('btn-close-econ-pause')?.addEventListener('click', () => {
    activeEconomyNews = null;
    render();
  });
  document.getElementById('btn-close-econ-resume')?.addEventListener('click', () => {
    activeEconomyNews = null;
    setSpeed(prevSpeedBeforeReport > 0 ? prevSpeedBeforeReport : 1);
  });
  const advanceStartComic = () => {
    if (startComicIdx === null) return;
    if (startComicIdx >= START_COMIC_PANELS.length - 1) {
      startComicIdx = null;
      playGameBgm();
      render();
    } else {
      startComicIdx += 1;
      render();
    }
  };
  document.getElementById('btn-comic-next')?.addEventListener('click', advanceStartComic);
  document.getElementById('comic-img-click')?.addEventListener('click', advanceStartComic);
  document.getElementById('btn-comic-skip')?.addEventListener('click', () => {
    startComicIdx = null;
    playGameBgm();
    render();
  });
  document.querySelectorAll<HTMLButtonElement>('.btn-open-past-report').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rep = (state.companyReports ?? []).find((x) => x.id === btn.dataset.repid);
      if (rep) {
        prevSpeedBeforeReport = state.speed;
        activeCompanyReport = rep;
        setSpeed(0);
      }
    });
  });
  document.getElementById('btn-hire-procure')?.addEventListener('click', () => {
    if (!state.procurement) state.procurement = { hired: true, monthlySalary: 5000000, targetStock: {} };
    else state.procurement.hired = true;
    // 채용 시 모두 '끔' 상태면 공장 가동 중인 업종(없으면 선택 업종)에 자동으로 '🤖 자동(-1)' 설정
    const anyOn = data.industries.some((i) => (state.procurement?.targetStock?.[i.id] ?? 0) !== 0);
    if (!anyOn) {
      const activeFactoryInds = state.businesses.filter((b) => b.factories > 0).map((b) => b.industryId);
      const targets = activeFactoryInds.length > 0 ? activeFactoryInds : [selectedIndustryId];
      targets.forEach((id) => {
        state.procurement!.targetStock[id] = -1;
      });
    }
    saveGame(state);
    render();
  });
  document.getElementById('btn-fire-procure')?.addEventListener('click', () => {
    if (state.procurement) state.procurement.hired = false;
    saveGame(state);
    render();
  });
  document.querySelectorAll<HTMLButtonElement>('.btn-proc-target').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!state.procurement) state.procurement = { hired: true, monthlySalary: 5000000, targetStock: {} };
      const indId = btn.dataset.ind;
      const target = Number(btn.dataset.target ?? 0);
      if (indId) state.procurement.targetStock[indId] = target;
      saveGame(state);
      render();
    });
  });
  document.querySelectorAll<HTMLButtonElement>('.btn-buy-mat').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ind = data.industries.find((i) => i.id === btn.dataset.ind);
      if (!ind) return;
      const hadAnyMaterial = state.businesses.some((b) => b.materialStock > 0 || b.lastMonthRevenue > 0);
      const primary = state.businesses.find((b) => !b.secondary) ?? state.businesses[0];

      // 첫 원자재 매입 시: 아직 다른 업종에 원자재/매출이 없다면 기본 사업부를 해당 업종으로 자동 전환
      if (!hadAnyMaterial && primary && primary.industryId !== ind.id) {
        state.businesses = state.businesses.filter((b) => b === primary || b.industryId !== ind.id);
        primary.industryId = ind.id;
        primary.sellingPrice = ind.baseMarketPrice;
        if (primary.grid) {
          for (const g of primary.grid) {
            if (g.type === 'factory' && !g.recipeId) {
              g.recipeId = ind.id as 'apparel' | 'electronics' | 'food';
            }
          }
        }
        selectedIndustryId = ind.id;
      }

      let biz = state.businesses.find((b) => b.industryId === ind.id);
      if (!biz) {
        biz = createBusinessUnit(ind);
        biz.secondary = state.businesses.length > 0;
        state.businesses.push(biz);
      }
      const res = buyMaterial(state, biz, ind, 1000);
      if (!res.ok) {
        state.logs.unshift({ month: state.month, text: `⚠️ ${res.msg}`, type: 'warn' });
      } else {
        selectedIndustryId = ind.id;
        syncRecipeBusinesses(state, data.industries);
      }
      saveGame(state);
      render();
    });
  });

  document.getElementById('btn-close-stat')?.addEventListener('click', () => {
    activeStatGuide = null;
    advanceTutorialIf('stat_closed');
    render();
  });

  document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.tab as ActiveTab;
      if (activeTab === 'business') {
        if (tutorialStepIdx !== null) bizSubTab = 'my_biz';
        advanceTutorialIf('tab_business');
      }
      if (activeTab === 'stock') advanceTutorialIf('tab_stock');
      if (activeTab === 'exploits') advanceTutorialIf('tab_exploits');
      render();
    });
  });

  document.getElementById('btn-toggle-fin')?.addEventListener('click', () => {
    finExpanded = !finExpanded;
    render();
  });

  document.querySelectorAll<HTMLButtonElement>('[data-fin]').forEach((btn) => {
    btn.addEventListener('click', () => {
      finSubTab = btn.dataset.fin as FinSubTab;
      render();
    });
  });

  document.getElementById('chk-log-scale')?.addEventListener('change', (e) => {
    useLogScale = (e.target as HTMLInputElement).checked;
    render();
  });

  // 사업부 이벤트 바인딩
  document.querySelectorAll<HTMLButtonElement>('.biz-sub').forEach((btn) => {
    btn.addEventListener('click', () => {
      bizSubTab = (btn.dataset.bsub as BizSubTab) ?? 'my_biz';
      advanceTutorialIf(`bsub_${bizSubTab}`);
      render();
    });
  });

  document.querySelectorAll<HTMLButtonElement>('.btn-market-survey').forEach((btn) => {
    btn.addEventListener('click', () => {
      const indId = btn.dataset.ind;
      if (indId && state.corpCash >= 30_000_000) {
        state.corpCash -= 30_000_000;
        if (!state.marketSurveyMonth) state.marketSurveyMonth = {};
        state.marketSurveyMonth[indId] = state.month;
        scanningMarketIndId = indId;
        saveGame(state);
        render();
        window.setTimeout(() => {
          scanningMarketIndId = null;
          render();
        }, 700);
      }
    });
  });

  document.getElementById('btn-fairy-intel')?.addEventListener('click', () => {
    if (state.corpCash >= 10_000_000) {
      state.corpCash -= 10_000_000;
      const comps = state.competitors ?? [];
      const pick = comps[Math.floor(Math.random() * comps.length)];
      const rel = Math.floor(55 + Math.random() * 30);
      state.fairyIntel = {
        month: state.month,
        reliability: rel,
        text: pick ? `${pick.name}이(가) 곧 가격이나 품질 조정을 준비 중이라는 소문이 있어요~` : '시장이 조용하네요~',
      };
      saveGame(state);
      render();
    }
  });

  document.getElementById('btn-rd-launch')?.addEventListener('click', () => {
    const ind = data.industries.find((i) => i.id === selectedIndustryId) ?? data.industries[0];
    let biz = state.businesses.find((b) => b.industryId === ind.id);
    if (!biz) {
      biz = createBusinessUnit(ind);
      biz.secondary = state.businesses.length > 0;
      state.businesses.push(biz);
    }
    const pBal = data.balance.planning ?? { rdCost: 400_000_000, rdSuccessProb: 0.5, rdQualityGain: 6, brandAdCost: 300_000_000, brandAdGain: 5 };
    const actualRdCost = calcDynamicRdCost(pBal.rdCost, biz.quality);
    if (state.corpCash < actualRdCost) {
      const msg = `⚠️ 법인 자금이 부족해 R&D 연구를 시작할 수 없습니다. (필요: ${formatKRW(actualRdCost)})`;
      state.logs.unshift({ month: state.month, text: msg, type: 'warn' });
      showTierToast(msg);
      render();
      return;
    }
    state.corpCash -= actualRdCost;
    planningAnimState = 'rd';
    window.setTimeout(() => {
      planningAnimState = 'none';
    }, 1200);
    const ceoEffRd = getCeoConditionEffects(state);
    const actualRdProb = Math.max(0.15, Math.min(0.95, pBal.rdSuccessProb + ceoEffRd.rdProbDelta));
    if (Math.random() < actualRdProb) {
      biz.quality = Math.min(100, Number((biz.quality + pBal.rdQualityGain).toFixed(1)));
      state.logs.unshift({ month: state.month, text: `🔬 [${ind.name}] R&D 품질 연구 성공! (품질 +${pBal.rdQualityGain}, -${formatKRW(actualRdCost)})`, type: 'good' });
      const imitator = (state.competitors ?? []).find((c) => c.industryId === ind.id && c.personality === '모방형' && !c.mergedByPlayer && !c.bankrupt);
      if (imitator) {
        imitator.quality = Math.min(100, imitator.quality + 3);
        imitator.lastAction = '플레이어의 신기술을 모방한 제품을 출시했습니다!';
      }
      saveGame(state);
      render();
      playResearcherVideo(true, `🎉 [${ind.name}] R&D 연구 대성공! (품질 +${pBal.rdQualityGain})`);
    } else {
      state.logs.unshift({ month: state.month, text: `💥 [${ind.name}] R&D 품질 연구가 실패했습니다. (-${formatKRW(actualRdCost)})`, type: 'warn' });
      saveGame(state);
      render();
      playResearcherVideo(false, `💥 [${ind.name}] R&D 연구 실패... (-${formatKRW(actualRdCost)})`);
    }
  });

  document.getElementById('btn-brand-ad')?.addEventListener('click', () => {
    const ind = data.industries.find((i) => i.id === selectedIndustryId) ?? data.industries[0];
    let biz = state.businesses.find((b) => b.industryId === ind.id);
    if (!biz) {
      biz = createBusinessUnit(ind);
      biz.secondary = state.businesses.length > 0;
      state.businesses.push(biz);
    }
    const pBal = data.balance.planning ?? { rdCost: 400_000_000, rdSuccessProb: 0.5, rdQualityGain: 6, brandAdCost: 300_000_000, brandAdGain: 5 };
    const actualBrandCost = calcDynamicBrandAdCost(pBal.brandAdCost, biz.brand);
    if (state.corpCash < actualBrandCost) {
      const msg = `⚠️ 법인 자금이 부족해 브랜드 광고를 집행할 수 없습니다. (필요: ${formatKRW(actualBrandCost)})`;
      state.logs.unshift({ month: state.month, text: msg, type: 'warn' });
      showTierToast(msg);
      render();
      return;
    }
    state.corpCash -= actualBrandCost;
    const bCap = biz.vipLockIn ? 120 : 100;
    biz.brand = Math.min(bCap, Number((biz.brand + pBal.brandAdGain).toFixed(1)));
    biz.lastBrandAdMonth = state.month;
    planningAnimState = 'brand';
    window.setTimeout(() => {
      planningAnimState = 'none';
    }, 1200);
    state.logs.unshift({ month: state.month, text: `📣 [${ind.name}] 브랜드 광고 캠페인 집행 완료! (브랜드 +${pBal.brandAdGain}, -${formatKRW(actualBrandCost)})`, type: 'good' });
    saveGame(state);
    render();
    playBrandAdVideo(ind.id, `📣 [${ind.name}] 브랜드 광고 캠페인 온에어! (브랜드 +${pBal.brandAdGain})`);
  });

  document.querySelectorAll<HTMLButtonElement>('.btn-sel-ind').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedIndustryId = btn.dataset.ind ?? 'apparel';
      render();
    });
  });

  document.getElementById('btn-ma-bigcorp')?.addEventListener('click', () => {
    acquireBigCorp(state);
    saveGame(state);
    render();
  });

  const ind = data.industries.find((i) => i.id === selectedIndustryId) ?? data.industries[0];
  const biz = state.businesses.find((b) => b.industryId === ind.id);
  const gridBiz = state.businesses.find((x) => !x.secondary) ?? state.businesses[0] ?? biz;

  document.querySelectorAll<HTMLElement>('.btn-tri-ind').forEach((card) => {
    card.addEventListener('click', () => {
      const targetInd = card.dataset.ind as 'apparel' | 'electronics' | 'food' | undefined;
      if (!targetInd) return;
      selectedIndustryId = targetInd;
      gridIndustryFilter = gridIndustryFilter === targetInd ? 'all' : targetInd;
      render();
    });
  });

  document.querySelectorAll<HTMLButtonElement>('.btn-grid-filter').forEach((btn) => {
    btn.addEventListener('click', () => {
      const f = btn.dataset.filter as 'all' | 'apparel' | 'electronics' | 'food' | undefined;
      if (f) {
        gridIndustryFilter = f;
        if (f !== 'all') selectedIndustryId = f;
        render();
      }
    });
  });

  document.getElementById('btn-start-biz')?.addEventListener('click', () => {
    state.businesses.push(createBusinessUnit(ind));
    state.logs.unshift({ month: state.month, text: `🎉 [${ind.name}] 사업부를 설립했습니다!`, type: 'good' });
    advanceTutorialIf('has_business');
    saveGame(state);
    render();
  });

  if (isoShipRafId !== null) {
    cancelAnimationFrame(isoShipRafId);
    isoShipRafId = null;
  }

  if (gridBiz) {
    const isoCanvas = document.getElementById('iso-grid-canvas') as HTMLCanvasElement | null;
    if (isoCanvas) {
      const selDefGhost = data.buildings.find((d) => d.type === selectedBuildingType);
      const canAfford = selDefGhost ? state.corpCash >= selDefGhost.cost : false;
      const drawIso = () => {
        isoOrigin = renderIsoGridCanvas(
          isoCanvas,
          gridBiz.grid ?? [],
          data.buildings,
          selectedGridBuildingId,
          isoHoverTile,
          selectedBuildingType,
          canAfford,
          showFootprint,
          drawIso,
          data.map,
          gridBiz.clearedForests,
          gridBiz.purchasedLand,
          gridIndustryFilter
        );
      };
      drawIso();
      if (!disableAnimations) {
        const tickShips = () => {
          if (!document.body.contains(isoCanvas)) {
            isoShipRafId = null;
            return;
          }
          if (!document.hidden && !disableAnimations) {
            drawIso();
          }
          isoShipRafId = requestAnimationFrame(tickShips);
        };
        isoShipRafId = requestAnimationFrame(tickShips);
      }
      isoCanvas.addEventListener('mousemove', (e) => {
        const rect = isoCanvas.getBoundingClientRect();
        const cols = data.map?.[0]?.length || 12;
        const rows = data.map?.length || 8;
        const t = screenToTile(e.clientX - rect.left, e.clientY - rect.top, isoOrigin.originX, isoOrigin.originY, cols, rows);
        if (t?.gx !== isoHoverTile?.gx || t?.gy !== isoHoverTile?.gy) {
          isoHoverTile = t;
          drawIso();
        }
      });
      isoCanvas.addEventListener('mouseleave', () => {
        isoHoverTile = null;
        drawIso();
      });
      isoCanvas.addEventListener('click', (e) => {
        const rect = isoCanvas.getBoundingClientRect();
        const cols = data.map?.[0]?.length || 12;
        const rows = data.map?.length || 8;
        const t = screenToTile(e.clientX - rect.left, e.clientY - rect.top, isoOrigin.originX, isoOrigin.originY, cols, rows);
        if (!t) return;
        const terrain = getEffectiveTileType(data.map, gridBiz.clearedForests, t.gx, t.gy);
        if (terrain === 'port') {
          portModalOpen = true;
          render();
          return;
        }
        const existing = (gridBiz.grid ?? []).find((g) => g.x === t.gx && g.y === t.gy);
        if (existing) {
          selectedGridBuildingId = existing.id;
          render();
          return;
        }
        if (movingBuildingId) {
          const mvB = (gridBiz.grid ?? []).find((g) => g.id === movingBuildingId);
          const mvDef = mvB ? data.buildings.find((d) => d.type === mvB.type) : null;
          if (mvB && mvDef) {
            moveBuildingOnGrid(state, gridBiz, mvDef, mvB.id, t.gx, t.gy, data.balance.moveCostRatio ?? 0.1);
            movingBuildingId = null;
            saveGame(state);
            render();
          }
          return;
        }
        if (selectedBuildingType === 'select') {
          const cost = data.balance.forestClearCost ?? 50_000_000;
          if (terrain === 'forest') {
            pendingLandAction = { x: t.gx, y: t.gy, kind: 'forest', cost };
            render();
          } else if (terrain === 'land' && !gridBiz.purchasedLand?.includes(`${t.gx},${t.gy}`) && t.gx !== 5 && t.gy !== 3) {
            pendingLandAction = { x: t.gx, y: t.gy, kind: 'land', cost };
            render();
          }
          return;
        }
        const def = data.buildings.find((d) => d.type === selectedBuildingType);
        if (def) {
          const res = placeBuildingOnGrid(state, gridBiz, def, t.gx, t.gy, data.map);
          if (res.ok) {
            if (def.type === 'factory') {
              const placedF = (gridBiz.grid ?? []).find((g) => g.id === res.msg);
              const targetRec = gridIndustryFilter !== 'all' ? gridIndustryFilter : selectedIndustryId;
              if (placedF && targetRec) {
                placedF.recipeId = targetRec;
              }
            }
            syncRecipeBusinesses(state, data.industries);
            lastPlacedUndo = { indId: gridBiz.industryId, buildingId: res.msg, month: state.month, cost: def.cost };
            selectedGridBuildingId = res.msg;
            advanceTutorialIf('grid_placed');
          }
          saveGame(state);
          render();
        }
      });
    }

    document.getElementById('btn-iso-fullscreen')?.addEventListener('click', () => {
      document.getElementById('iso-grid-canvas')?.requestFullscreen?.();
    });

    document.querySelectorAll<HTMLButtonElement>('.btn-pal').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedBuildingType = btn.dataset.btype as typeof selectedBuildingType;
        render();
      });
    });
    document.querySelectorAll<HTMLButtonElement>('.grid-tile').forEach((btn) => {
      btn.addEventListener('click', () => {
        const bid = btn.dataset.bid;
        if (bid) {
          selectedGridBuildingId = bid;
          render();
          return;
        }
        const x = Number(btn.dataset.gx);
        const y = Number(btn.dataset.gy);
        if (movingBuildingId) {
          const mvB = (gridBiz.grid ?? []).find((g) => g.id === movingBuildingId);
          const mvDef = mvB ? data.buildings.find((d) => d.type === mvB.type) : null;
          if (mvB && mvDef) {
            moveBuildingOnGrid(state, gridBiz, mvDef, mvB.id, x, y, data.balance.moveCostRatio ?? 0.1);
            movingBuildingId = null;
            saveGame(state);
            render();
          }
          return;
        }
        const def = data.buildings.find((d) => d.type === selectedBuildingType);
        if (def) {
          const res = placeBuildingOnGrid(state, gridBiz, def, x, y);
          if (res.ok) {
            lastPlacedUndo = { indId: gridBiz.industryId, buildingId: res.msg, month: state.month, cost: def.cost };
            selectedGridBuildingId = res.msg;
            advanceTutorialIf('grid_placed');
          }
          saveGame(state);
          render();
        }
      });
    });
    document.getElementById('btn-grid-undo')?.addEventListener('click', () => {
      if (lastPlacedUndo && lastPlacedUndo.month === state.month && lastPlacedUndo.indId === gridBiz.industryId) {
        const b = (gridBiz.grid ?? []).find((g) => g.id === lastPlacedUndo!.buildingId);
        const def = b ? data.buildings.find((d) => d.type === b.type) : null;
        if (b && def) {
          demolishBuildingOnGrid(state, gridBiz, def, b.id, 1.0); // 100% 환불
          lastPlacedUndo = null;
          saveGame(state);
          render();
        }
      }
    });
    document.getElementById('btn-grid-move')?.addEventListener('click', () => {
      movingBuildingId = selectedGridBuildingId;
      render();
    });
    document.getElementById('btn-grid-demolish')?.addEventListener('click', () => {
      const selB = (gridBiz.grid ?? []).find((g) => g.id === selectedGridBuildingId);
      const def = selB ? data.buildings.find((d) => d.type === selB.type) : null;
      if (selB && def) {
        demolishBuildingOnGrid(state, gridBiz, def, selB.id, data.balance.demolishRefundRatio ?? 0.5);
        selectedGridBuildingId = null;
        saveGame(state);
        render();
      }
    });
    document.querySelectorAll<HTMLButtonElement>('.btn-factory-recipe').forEach((btn) => {
      btn.addEventListener('click', () => {
        const selB = (gridBiz.grid ?? []).find((g) => g.id === selectedGridBuildingId);
        if (selB) {
          selB.recipeId = btn.dataset.rec ?? 'apparel';
          syncRecipeBusinesses(state, data.industries);
          saveGame(state);
          render();
        }
      });
    });

    document.getElementById('btn-grid-upgrade')?.addEventListener('click', () => {
      const selB = (gridBiz.grid ?? []).find((g) => g.id === selectedGridBuildingId);
      const def = selB ? data.buildings.find((d) => d.type === selB.type) : null;
      if (selB && def) {
        upgradeBuildingOnGrid(state, gridBiz, def, selB.id);
        syncRecipeBusinesses(state, data.industries);
        saveGame(state);
        render();
      }
    });

    document.querySelectorAll<HTMLButtonElement>('.btn-hire-role').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tBiz = state.businesses.find((x) => x.industryId === btn.dataset.ind);
        const role = (btn.dataset.role as StaffRole) ?? 'factory';
        const cnt = Number(btn.dataset.count ?? 0);
        if (tBiz && cnt !== 0) {
          hireEmployees(state, tBiz, cnt, role);
          if (cnt > 0) advanceTutorialIf('hired_staff');
          saveGame(state);
          render();
        }
      });
    });
    document.querySelectorAll<HTMLButtonElement>('.btn-sal-up').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tBiz = state.businesses.find((x) => x.industryId === btn.dataset.ind);
        if (tBiz) {
          tBiz.salaryPerEmployee += 500_000;
          saveGame(state);
          render();
        }
      });
    });
    document.querySelectorAll<HTMLButtonElement>('.btn-sal-down').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tBiz = state.businesses.find((x) => x.industryId === btn.dataset.ind);
        if (tBiz) {
          tBiz.salaryPerEmployee = Math.max(1_500_000, tBiz.salaryPerEmployee - 500_000);
          saveGame(state);
          render();
        }
      });
    });
    document.querySelectorAll<HTMLButtonElement>('.btn-flow-ind').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.ind) selectedIndustryId = btn.dataset.ind;
        render();
      });
    });
    document.querySelectorAll<HTMLButtonElement>('.btn-price-preset').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tBiz = state.businesses.find((x) => x.industryId === btn.dataset.ind);
        const price = Number(btn.dataset.price ?? 0);
        if (tBiz && price > 0) {
          tBiz.sellingPrice = price;
          advanceTutorialIf('slider_changed');
          saveGame(state);
          render();
        }
      });
    });
    document.querySelectorAll<HTMLInputElement>('.rng-price').forEach((inp) => {
      inp.addEventListener('change', (e) => {
        const tBiz = state.businesses.find((x) => x.industryId === inp.dataset.ind);
        if (tBiz) {
          tBiz.sellingPrice = Number((e.target as HTMLInputElement).value);
          advanceTutorialIf('slider_changed');
          saveGame(state);
          render();
        }
      });
    });
    document.querySelectorAll<HTMLInputElement>('.rng-mkt').forEach((inp) => {
      inp.addEventListener('change', (e) => {
        const val = Number((e.target as HTMLInputElement).value);
        const primary = state.businesses.find((x) => !x.secondary) ?? state.businesses[0];
        if (primary) primary.marketingBudgetMonthly = val;
        const tBiz = state.businesses.find((x) => x.industryId === inp.dataset.ind);
        if (tBiz) tBiz.marketingBudgetMonthly = val;
        saveGame(state);
        render();
      });
    });
    document.querySelectorAll<HTMLInputElement>('.rng-rd').forEach((inp) => {
      inp.addEventListener('change', (e) => {
        const val = Number((e.target as HTMLInputElement).value);
        const primary = state.businesses.find((x) => !x.secondary) ?? state.businesses[0];
        if (primary) primary.rdBudgetMonthly = val;
        const tBiz = state.businesses.find((x) => x.industryId === inp.dataset.ind);
        if (tBiz) tBiz.rdBudgetMonthly = val;
        saveGame(state);
        render();
      });
    });
  }

  const canvas = document.getElementById('debt-chart') as HTMLCanvasElement | null;
  if (canvas) {
    renderDebtChart(canvas, state.history, state.maturityTargetDebt, useLogScale);
  }

  const wfCanvas = document.getElementById('waterfall-chart') as HTMLCanvasElement | null;
  if (wfCanvas) {
    renderWaterfallChart(wfCanvas, state.history[state.history.length - 1]);
  }

  document.querySelectorAll<HTMLCanvasElement>('.biz-sparkline').forEach((cv) => {
    const tBiz = state.businesses.find((x) => x.industryId === cv.dataset.ind);
    if (tBiz) renderSparkline(cv, tBiz.revenueHistory ?? []);
  });

  document.querySelectorAll<HTMLCanvasElement>('.comp-spark').forEach((cv) => {
    const comp = (state.competitors ?? []).find((c) => c.id === cv.dataset.cid);
    if (comp) renderSparkline(cv, comp.profitHistory ?? []);
  });

  // 주식 시장 이벤트 바인딩
  document.querySelectorAll<HTMLButtonElement>('.stk-sort').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.sort as 'price' | 'change' | 'holding';
      if (stockSortKey !== key) {
        stockSortKey = key;
        stockSortDir = 'desc';
      } else if (stockSortDir === 'desc') {
        stockSortDir = 'asc';
      } else {
        stockSortKey = 'none';
      }
      render();
    });
  });
  document.querySelectorAll<HTMLButtonElement>('.stk-flt').forEach((btn) => {
    btn.addEventListener('click', () => {
      stockFilter = (btn.dataset.flt as StockFilter) ?? 'all';
      render();
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-stock]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedStockId = btn.dataset.stock ?? 'STK01';
      render();
    });
  });

  document.getElementById('btn-margin-borrow')?.addEventListener('click', () => {
    borrowMarginLoan(state, 100_000_000);
    saveGame(state);
    render();
  });
  document.getElementById('btn-margin-repay')?.addEventListener('click', () => {
    repayMarginLoan(state, 100_000_000);
    saveGame(state);
    render();
  });

  document.getElementById('btn-ipo')?.addEventListener('click', () => {
    ipoModalOpen = true;
    render();
  });
  document.getElementById('btn-close-ipo')?.addEventListener('click', () => {
    ipoModalOpen = false;
    render();
  });
  document.getElementById('btn-cancel-ipo')?.addEventListener('click', () => {
    ipoModalOpen = false;
    render();
  });
  document.getElementById('btn-confirm-ipo')?.addEventListener('click', () => {
    launchPlayerIPO(state, data.balance);
    ipoModalOpen = false;
    saveGame(state);
    render();
  });
  document.getElementById('btn-ipo-defend')?.addEventListener('click', () => {
    const res = defendHostileTakeover(state);
    if (!res.ok) alert(res.msg);
    saveGame(state);
    render();
  });

  document.getElementById('btn-economy-info')?.addEventListener('click', () => {
    economyCycleModalOpen = true;
    render();
  });
  document.getElementById('btn-close-econ-cycle')?.addEventListener('click', () => {
    economyCycleModalOpen = false;
    render();
  });

  // Google 로그인 & 계정 관리
  document.getElementById('btn-google-login')?.addEventListener('click', () => {
    void handleGoogleLoginClick();
  });
  document.getElementById('btn-google-account')?.addEventListener('click', () => {
    authModalOpen = true;
    render();
  });
  document.getElementById('btn-close-auth-modal')?.addEventListener('click', () => {
    authModalOpen = false;
    render();
  });
  document.getElementById('btn-close-auth-modal-ok')?.addEventListener('click', () => {
    authModalOpen = false;
    render();
  });
  document.getElementById('btn-auth-save-now')?.addEventListener('click', () => {
    saveGame(state, true);
    alert('☁️ 현재 진행 상황이 클라우드에 저장되었습니다!');
  });
  document.getElementById('btn-auth-switch')?.addEventListener('click', async () => {
    saveGame(state, true);
    authModalOpen = false;
    await handleGoogleLoginClick();
  });
  document.getElementById('btn-auth-logout')?.addEventListener('click', async () => {
    saveGame(state, true);
    authModalOpen = false;
    await signOutGoogle();
  });

  // 시중은행 대출 & 상환
  document.getElementById('btn-bank-borrow-5')?.addEventListener('click', () => {
    const res = borrowBankLoan(state, 500_000_000, data.balance);
    if (!res.ok) alert(res.msg);
    saveGame(state);
    render();
  });
  document.getElementById('btn-bank-borrow-10')?.addEventListener('click', () => {
    const res = borrowBankLoan(state, 1_000_000_000, data.balance);
    if (!res.ok) alert(res.msg);
    saveGame(state);
    render();
  });
  document.getElementById('btn-bank-borrow-20')?.addEventListener('click', () => {
    const res = borrowBankLoan(state, 2_000_000_000, data.balance);
    if (!res.ok) alert(res.msg);
    saveGame(state);
    render();
  });
  document.getElementById('btn-bank-borrow-50')?.addEventListener('click', () => {
    const res = borrowBankLoan(state, 5_000_000_000, data.balance);
    if (!res.ok) alert(res.msg);
    saveGame(state);
    render();
  });
  document.getElementById('btn-bank-repay-5')?.addEventListener('click', () => {
    const res = repayBankLoan(state, 500_000_000);
    if (!res.ok) alert(res.msg);
    saveGame(state);
    render();
  });
  document.getElementById('btn-bank-repay-20')?.addEventListener('click', () => {
    const res = repayBankLoan(state, 2_000_000_000);
    if (!res.ok) alert(res.msg);
    saveGame(state);
    render();
  });
  document.getElementById('btn-bank-repay-all')?.addEventListener('click', () => {
    const res = repayBankLoan(state, state.bankLoan ?? 0);
    if (!res.ok) alert(res.msg);
    saveGame(state);
    render();
  });

  document.getElementById('btn-toggle-vip-lockin')?.addEventListener('click', () => {
    const ind = data.industries.find((i) => i.id === selectedIndustryId) ?? data.industries[0];
    const biz = state.businesses.find((b) => b.industryId === ind.id);
    if (!biz) return;
    if (!biz.vipLockIn && biz.brand < 70) return;
    biz.vipLockIn = !biz.vipLockIn;
    state.logs.unshift({
      month: state.month,
      text: biz.vipLockIn
        ? `💎 [${ind.name}] VIP 충성고객 락인을 가동했습니다! (브랜드 상한 120 · 적정가 경쟁력 +22% · 월 8,000만 원)`
        : `💎 [${ind.name}] VIP 충성고객 락인을 해제했습니다.`,
      type: biz.vipLockIn ? 'good' : 'info',
    });
    saveGame(state);
    render();
  });

  document.getElementById('btn-toggle-auto-throttle')?.addEventListener('click', () => {
    const ind = data.industries.find((i) => i.id === selectedIndustryId) ?? data.industries[0];
    const biz = state.businesses.find((b) => b.industryId === ind.id);
    if (!biz) return;
    biz.autoThrottleProd = biz.autoThrottleProd === false ? true : false;
    saveGame(state);
    render();
  });

  // 경쟁사 3단계 경영권 행사 (간섭 / 자회사 / 파산 유도 / 완전 흡수합병)
  document.querySelectorAll<HTMLButtonElement>('.btn-comp-pressure').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cid = btn.dataset.cid;
      if (!cid) return;
      const res = pressureCompetitor(state, cid, data.balance);
      showTierToast(res.msg);
      if (state.surveillance >= 100) {
        state.phase = 'prison';
        endingCutIdx = 0;
        prisonArrestBannerDone = false;
      }
      saveGame(state);
      render();
    });
  });
  document.querySelectorAll<HTMLButtonElement>('.btn-comp-ma').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cid = btn.dataset.cid;
      if (!cid) return;
      const res = acquireCompetitor(state, cid, data.balance);
      showTierToast(res.msg);
      saveGame(state);
      render();
    });
  });
  document.querySelectorAll<HTMLButtonElement>('.btn-comp-bankrupt').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cid = btn.dataset.cid;
      if (!cid) return;
      const res = bankruptCompetitor(state, cid, data.balance);
      const compSeed = data.competitors.find((c) => c.id === cid);
      const compState = (state.competitors ?? []).find((c) => c.id === cid);
      const takeoverImg = compState?.bankruptImage ?? compSeed?.bankruptImage;
      if (res.ok && takeoverImg) {
        competitorTakeoverPopup = {
          compName: compState?.name ?? compSeed?.name ?? cid,
          kind: 'bankrupt',
          image: takeoverImg,
          msg: res.msg,
        };
      } else {
        showTierToast(res.msg);
      }
      if (state.surveillance >= 100) {
        state.phase = 'prison';
        endingCutIdx = 0;
        prisonArrestBannerDone = false;
      }
      saveGame(state);
      render();
    });
  });
  document.querySelectorAll<HTMLButtonElement>('.btn-comp-merge').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cid = btn.dataset.cid;
      if (!cid) return;
      const res = mergeCompetitor(state, cid, data.balance);
      const compSeed = data.competitors.find((c) => c.id === cid);
      const compState = (state.competitors ?? []).find((c) => c.id === cid);
      const mergeImg =
        compState?.bankruptImage ??
        compSeed?.bankruptImage ??
        (compState?.isStartup ? `/images/bankrupt/${compState.id}_bankrupt.jpg` : undefined);
      if (res.ok && mergeImg) {
        competitorTakeoverPopup = {
          compName: compState?.name ?? compSeed?.name ?? cid,
          kind: 'merge',
          image: mergeImg,
          msg: res.msg,
        };
      } else {
        showTierToast(res.msg);
      }
      saveGame(state);
      render();
    });
  });
  document.querySelectorAll<HTMLButtonElement>('.btn-comp-stock').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sid = btn.dataset.stock;
      if (sid) {
        selectedStockId = sid;
        activeTab = 'stock';
        render();
      }
    });
  });

  document.getElementById('btn-chart-candle')?.addEventListener('click', () => {
    chartType = 'candle';
    render();
  });
  document.getElementById('btn-chart-line')?.addEventListener('click', () => {
    chartType = 'line';
    render();
  });
  document.querySelectorAll<HTMLButtonElement>('.rng-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      chartRange = (btn.dataset.rng as '1M' | '3M' | '1Y' | 'ALL') ?? 'ALL';
      render();
    });
  });

  document.getElementById('inp-trade-qty')?.addEventListener('change', (e) => {
    tradeQty = Math.max(1, Number((e.target as HTMLInputElement).value) || 1);
    render();
  });
  document.getElementById('btn-qty-max')?.addEventListener('click', () => {
    const st = state.stocks.find((s) => s.id === selectedStockId);
    if (!st) return;
    const linkedCompS = (state.competitors ?? []).find((c) => c.stockId === st.id);
    const maxSharesS =
      st.id === state.ipo.stockId
        ? data.balance.ipoTotalShares ?? 1_000_000
        : linkedCompS
        ? getCompetitorTotalShares(linkedCompS, data.balance)
        : 2_000_000;
    const curHeldS = state.holdings.find((h) => h.stockId === st.id)?.shares ?? 0;
    const remSharesS = Math.max(0, maxSharesS - curHeldS);
    const commMul = state.hiredNpcs?.includes('npc_stock_broker') ? 0.5 : 1.0;
    const unitCost = st.price * (1 + data.balance.stockCommissionRate * commMul);
    const affordable = Math.floor(Math.max(0, state.corpCash) / Math.max(1, unitCost));
    tradeQty = Math.max(1, Math.min(remSharesS, affordable));
    render();
  });
  document.getElementById('btn-buy-qty')?.addEventListener('click', () => {
    const res = buyStock(state, selectedStockId, tradeQty, data.balance);
    if (res.ok) {
      advanceTutorialIf('stock_bought');
    } else {
      showTierToast(`⚠️ ${res.msg}`);
    }
    saveGame(state);
    render();
  });
  document.getElementById('btn-sell-qty')?.addEventListener('click', () => {
    const res = sellStock(state, selectedStockId, tradeQty, data.balance);
    if (res.ok) {
      advanceTutorialIf('stock_sold');
    } else {
      showTierToast(`⚠️ ${res.msg}`);
    }
    saveGame(state);
    render();
  });
  document.getElementById('btn-sell-all')?.addEventListener('click', () => {
    const h = state.holdings.find((x) => x.stockId === selectedStockId);
    if (h) sellStock(state, selectedStockId, h.shares, data.balance);
    saveGame(state);
    render();
  });

  const candleCanvas = document.getElementById('candle-chart') as HTMLCanvasElement | null;
  if (candleCanvas) {
    const sel = state.stocks.find((s) => s.id === selectedStockId) ?? state.stocks[0];
    if (sel) {
      const sliceCount = chartRange === '1M' ? 4 : chartRange === '3M' ? 8 : chartRange === '1Y' ? 12 : sel.candles.length;
      renderCandleChart(candleCanvas, sel.candles.slice(-sliceCount), sel.name, chartType);
    }
  }

  document.querySelectorAll<HTMLButtonElement>('.btn-exploit').forEach((btn) => {
    btn.addEventListener('click', () => {
      const exp = data.exploits.find((e) => e.id === btn.dataset.exp);
      if (exp) {
        const res = executeExploit(state, exp);
        if (res.arrested || state.surveillance >= 100) {
          if (timerId !== null) {
            window.clearInterval(timerId);
            timerId = null;
          }
          state.speed = 0;
          state.phase = 'prison';
          endingCutIdx = 0;
          prisonArrestBannerDone = false;
          lastPrisonFine = res.fine ?? 0;
          exploitEffectBanner = null;
          saveGame(state);
          render();
          return;
        }
        exploitEffectBanner = { msg: res.msg, caught: !!res.caught, isLegal: exp.category === 'legal' };
        if (res.caught) {
          showTierToast(`🚨 [적발 실패!] ${res.msg}`);
        } else if (exp.category === 'legal') {
          showTierToast(`✅ [안전 전략 완료] ${res.msg}`);
        } else {
          showTierToast(`✅ [실행 성공!] ${res.msg}`);
        }
        saveGame(state);
        render();
      }
    });
  });

  document.getElementById('btn-tut-restore')?.addEventListener('click', () => {
    if (tutorialSnapshot) {
      state = JSON.parse(tutorialSnapshot) as GameState;
      tutorialSnapshot = null;
    }
    state.tutorialEndedMonth = state.month;
    tutorialFinishChoiceOpen = false;
    saveGame(state);
    setSpeed(0.5);
  });
  document.getElementById('btn-tut-keep')?.addEventListener('click', () => {
    tutorialSnapshot = null;
    state.corpCash += 100_000_000;
    state.logs.unshift({ month: state.month, text: '🎓 튜토리얼 완료 보상 +1억 원이 지급되었습니다!', type: 'good' });
    tutorialFinishChoiceOpen = false;
    saveGame(state);
    setSpeed(0.5);
  });

  if (tutRafId !== null) {
    cancelAnimationFrame(tutRafId);
    tutRafId = null;
  }
  if (tutorialStepIdx !== null) {
    const tutStep = data.tutorial[tutorialStepIdx];
    const sel = activeStatGuide ? '#btn-close-stat' : tutStep?.targetSelector;
    const tEl = sel ? (document.querySelector(sel) as HTMLElement | null) : null;
    if (tEl) tEl.scrollIntoView({ block: 'center', behavior: 'smooth' });

    let prevKey = '';
    const trackLoop = () => {
      if (tutorialStepIdx === null) return;
      const targetEl = sel ? (document.querySelector(sel) as HTMLElement | null) : null;
      const ringEl = document.getElementById('tut-spotlight-ring');
      const boxEl = document.getElementById('tut-box-wrap');
      if (targetEl && ringEl) {
        const r = targetEl.getBoundingClientRect();
        const key = `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)}`;
        if (key !== prevKey && r.width > 0 && r.height > 0) {
          prevKey = key;
          const pad = 8;
          ringEl.style.display = 'block';
          ringEl.style.left = `${r.left - pad}px`;
          ringEl.style.top = `${r.top - pad}px`;
          ringEl.style.width = `${r.width + pad * 2}px`;
          ringEl.style.height = `${r.height + pad * 2}px`;
          if (boxEl) {
            const spaceBelow = window.innerHeight - r.bottom;
            const spaceAbove = r.top;
            boxEl.style.left = `${Math.max(16, Math.min(window.innerWidth - 380, r.left))}px`;
            boxEl.style.right = 'auto';
            if (spaceBelow >= 210) {
              boxEl.style.top = `${r.bottom + 16}px`;
              boxEl.style.bottom = 'auto';
            } else if (spaceAbove >= 210) {
              boxEl.style.bottom = `${window.innerHeight - r.top + 16}px`;
              boxEl.style.top = 'auto';
            } else {
              boxEl.style.bottom = '20px';
              boxEl.style.top = 'auto';
            }
          }
        }
      }
      tutRafId = requestAnimationFrame(trackLoop);
    };
    tutRafId = requestAnimationFrame(trackLoop);
  }

  if (competitorTakeoverPopup) {
    document.getElementById('btn-comp-takeover-ok')?.addEventListener('click', () => {
      competitorTakeoverPopup = null;
      render();
    });
  }

  if (antagonistResultPopup) {
    document.getElementById('btn-ant-result-ok')?.addEventListener('click', () => {
      antagonistResultPopup = null;
      render();
    });
  }

  if (state.activeEvent) {
    const { kind, refId } = state.activeEvent;
    if (kind === 'antagonist') {
      const ant = data.antagonists.find((a) => a.id === refId);
      document.querySelectorAll<HTMLButtonElement>('.evt-ant-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.idx);
          if (ant && ant.responses[idx]) {
            const resp = ant.responses[idx];
            const res = resolveAntagonistChoice(state, data, resp);
            antagonistResultPopup = {
              antName: ant.name,
              antPortrait: ant.portrait,
              choiceLabel: resp.label,
              success: res.success,
              probPct: res.probPct,
              text: res.text,
              changes: res.changes,
            };
            saveGame(state);
            render();
          }
        });
      });
    } else if (kind === 'npc') {
      const npc = data.npcs.find((n) => n.id === refId);
      document.getElementById('evt-npc-yes')?.addEventListener('click', () => {
        if (npc) resolveNpcChoice(state, npc, true);
        saveGame(state);
        render();
      });
      document.getElementById('evt-npc-no')?.addEventListener('click', () => {
        if (npc) resolveNpcChoice(state, npc, false);
        saveGame(state);
        render();
      });
    } else if (kind === 'market') {
      const evt = data.events.find((e) => e.id === refId);
      document.getElementById('evt-mkt-ok')?.addEventListener('click', () => {
        if (evt) resolveMarketEvent(state, evt);
        saveGame(state);
        render();
      });
    }
  }
}

let reincarnationCutIdx = 0;
let reincarnationSplashImg = '/images/comic/reset_splash_1.jpg';

function renderBankrupt(): void {
  playGameBgm('/audio/reincarnation_bgm.mp3');
  app.innerHTML = `
    <div class="vn-overlay">
      <div class="vn-stage">
        <img src="/images/characters/루세트_눈물.png" alt="루세트" class="vn-portrait" />
        <img src="/images/characters/티어_기쁨.png" alt="티어" class="vn-portrait" />
      </div>
      <div class="vn-box" style="border-color:var(--danger);max-width:680px;">
        <div class="vn-speaker" style="background:var(--danger);">🌉 생명의 다리 — 재기 안내 (${state.cycle}회차)</div>
        <div class="vn-text" style="line-height:1.7;">
          티어: "사업을 다시 시작하려면 요정캐피탈이 매수한 <b>'생명의 다리'</b>에서 뛰어내려야 해요.<br/>
          '생명의 다리' 아래는 망자들의 강 <b>'한강'</b>으로 불리죠. 한강에는 삶을 잃어버린 망자들의 영혼이 만들어낸 특수한 포탈 <b>'한강의 기적'</b>이 있어요.<br/>
          그곳이 바로 당신이 재기할 수 있는 장소입니다. <b>'한강의 기적'</b>에서 다시 꿈을 펼치세요!"
          <div style="margin-top:10px;padding:8px 12px;border-radius:8px;background:var(--soft-bg);font-size:12px;">
            이전 회차 부채 <b>${formatKRW(state.currentDebt)}</b> + 새 대출 <b>${formatKRW(data.balance.initialLoan)}</b> = 다음 회차 시작 부채 <b style="color:var(--danger);">${formatKRW(state.currentDebt + data.balance.initialLoan)}</b> (100% 이월 · 진행 ${state.month}개월 유지)
          </div>
        </div>
        <div class="vn-actions">
          <button id="btn-choice-reset" class="primary">🌉 '생명의 다리'로 향하기 (환생 · 다음 회차 시작)</button>
        </div>
      </div>
    </div>
  `;

  document.getElementById('btn-choice-reset')?.addEventListener('click', () => {
    reincarnationCutIdx = 0;
    reincarnationSplashImg = Math.random() < 0.5 ? '/images/comic/reset_splash_1.jpg' : '/images/comic/reset_splash_2.jpg';
    state.phase = 'penalty';
    render();
  });
}

function renderPenalty(): void {
  playGameBgm('/audio/reincarnation_bgm.mp3');
  const isFirstCut = reincarnationCutIdx === 0;
  const imgSrc = isFirstCut ? '/images/comic/reset_bridge.jpg' : reincarnationSplashImg;
  const speaker = isFirstCut ? '🌉 생명의 다리 · 한강' : '✨ 한강의 기적 (재기의 포탈)';
  const caption = isFirstCut
    ? "요정캐피탈이 매수한 '생명의 다리'… 망자들의 강 '한강' 아래, 재기의 포탈 '한강의 기적'이 열려 있다."
    : '"다리에서 뛰어내리는 사람은 두 가지 이유로 나뉜다. 지금의 끔찍한 삶을 끝내기 위해서, 아니면 인생을 다시 시작하고 싶어서. — 당신은 어느 쪽인가?"';
  app.innerHTML = `
    <div class="vn-overlay" style="justify-content:center;gap:14px;">
      <div style="background:#fff;padding:12px;border-radius:16px;box-shadow:0 20px 50px rgba(0,0,0,0.55);max-width:620px;width:92%;text-align:center;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;padding:0 4px;">
          <span style="font-size:12px;font-weight:800;color:#2563eb;">🌉 한강의 기적 (${reincarnationCutIdx + 1}/2)</span>
          <span style="font-size:11px;color:#64748b;">그림 클릭 또는 버튼으로 진행</span>
        </div>
        <img id="reincarnation-comic-img" src="${imgSrc}" alt="한강의 기적" style="width:100%;max-height:56vh;object-fit:contain;border-radius:10px;cursor:pointer;background:#f8fafc;" />
      </div>
      <div class="vn-box" style="border-color:var(--accent);max-width:620px;width:92%;">
        <div class="vn-speaker" style="background:var(--accent);">${speaker}</div>
        <div class="vn-text" style="font-size:15px;line-height:1.65;">${caption}</div>
        <div class="vn-actions">
          ${
            isFirstCut
              ? `<button id="btn-reincarnation-next" class="primary">포탈로 뛰어들기 ▶</button>`
              : `<button id="btn-next-cycle" class="primary">✨ '한강의 기적'에서 다시 시작 (${state.cycle + 1}회차) ▶</button>`
          }
        </div>
      </div>
    </div>
  `;

  const goNextCut = () => {
    if (isFirstCut) {
      reincarnationCutIdx = 1;
      render();
    } else {
      reincarnationCutIdx = 0;
      state = executeCycleReset(state, data);
      saveGame(state);
      render();
    }
  };
  document.getElementById('reincarnation-comic-img')?.addEventListener('click', goNextCut);
  document.getElementById('btn-reincarnation-next')?.addEventListener('click', goNextCut);
  document.getElementById('btn-next-cycle')?.addEventListener('click', goNextCut);
}

function renderLaborShip(): void {
  renderEnded();
}

let endingCutIdx = 0;
let previewEndingMode: 'none' | 'happy' | 'bad' | 'prison' = 'none';
let prisonArrestBannerDone = false;
let lastPrisonFine = 0;
let endingTypeTimer: number | null = null;
let prisonAutoTimer: number | null = null;
let endingKeyHandler: ((e: KeyboardEvent) => void) | null = null;

function clearEndingTimers(): void {
  if (endingTypeTimer !== null) {
    window.clearInterval(endingTypeTimer);
    endingTypeTimer = null;
  }
  if (prisonAutoTimer !== null) {
    window.clearTimeout(prisonAutoTimer);
    prisonAutoTimer = null;
  }
  if (endingKeyHandler) {
    window.removeEventListener('keydown', endingKeyHandler);
    endingKeyHandler = null;
  }
}

function renderPrisonMangaEnding(endDef: NonNullable<GameDataBundle['endings'][string]>): void {
  clearEndingTimers();
  playGameBgm('/audio/prison_bgm.mp3');
  const panels = endDef.mangaPanels ?? [];
  if (panels.length === 0) {
    endingCutIdx = 999;
    renderEnded();
    return;
  }

  // 모든 컷 이미지 사전 로드 (끊김 없는 자연스러운 만화 전환)
  panels.forEach((p) => {
    const img = new Image();
    img.src = encodeURI(p.image);
  });

  // 0단계: 감시 100% 경찰 발각 경고 화면 (루세트_횡령경찰 + "경찰에게 발각되었습니다")
  if (!prisonArrestBannerDone) {
    const fineNotice =
      lastPrisonFine > 0
        ? `<div style="margin-top:8px;font-size:13px;color:#fca5a5;font-weight:700;">💸 과징금 ${formatKRW(lastPrisonFine)}이 누적 부채(빚)에 합산되었습니다.</div>`
        : '';
    app.innerHTML = `
      <div class="prison-theater" style="padding-bottom:24px;">
        <div class="vn-box danger-pulse" style="max-width:560px;text-align:center;border:3px solid #ef4444;background:rgba(15,23,42,0.96);color:#f8fafc;box-shadow:0 0 40px rgba(239,68,68,0.45), 0 0 80px rgba(59,130,246,0.28);">
          <div style="font-size:13px;font-weight:800;letter-spacing:0.18em;color:#f87171;margin-bottom:10px;">🚨 SURVEILLANCE 100% · EMERGENCY ARREST 🚨</div>
          <div style="background:#ffffff;border-radius:14px;padding:12px;margin:0 auto 14px;max-width:380px;">
            <img src="${encodeURI('/images/characters/루세트_횡령경찰.png')}" alt="경찰에게 발각된 루세트" style="width:100%;max-height:240px;object-fit:contain;display:block;margin:0 auto;" />
          </div>
          <div style="font-size:24px;font-weight:900;color:#ffffff;letter-spacing:0.04em;">경찰에게 발각되었습니다</div>
          <div style="font-size:13px;color:#cbd5e1;margin-top:6px;">금융당국 감시 게이지가 100%에 도달하여 긴급 체포되었습니다.</div>
          ${fineNotice}
          <div class="vn-actions" style="justify-content:center;margin-top:18px;">
            <button id="btn-prison-start-manga" class="danger" style="padding:10px 26px;font-size:14px;font-weight:800;">법정으로 이송 ▶</button>
          </div>
        </div>
      </div>
    `;
    const proceed = () => {
      prisonArrestBannerDone = true;
      endingCutIdx = 0;
      renderPrisonMangaEnding(endDef);
    };
    document.getElementById('btn-prison-start-manga')?.addEventListener('click', proceed);
    endingKeyHandler = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'Enter' || e.code === 'ArrowRight') {
        e.preventDefault();
        proceed();
      }
    };
    window.addEventListener('keydown', endingKeyHandler);
    return;
  }

  const narrationText =
    endDef.scrollingNarration ??
    '루세트는 자기가 무슨짓을 했는 지 몰랐습니다  뭐가 잘못된 건지도 몰랐겠죠.  그저 증권계좌에 찍힌 돈만 봤으니까요';

  app.innerHTML = `
    <div class="prison-theater" id="prison-theater">
      <div style="position:fixed;top:16px;left:20px;display:flex;align-items:center;gap:6px;z-index:2520;">
        <span id="prison-page-badge" style="font-size:12px;color:#cbd5e1;padding:6px 12px;background:rgba(15,23,42,0.78);border:1px solid rgba(255,255,255,0.14);border-radius:999px;">1 / ${panels.length}</span>
      </div>
      <div style="position:fixed;top:16px;right:20px;display:flex;gap:8px;z-index:2520;">
        <button id="btn-skip-prison" style="background:rgba(15,23,42,0.82);color:#fff;border:1px solid rgba(255,255,255,0.25);">결산으로 건너뛰기 ⏭</button>
      </div>
      <div class="prison-stage" id="prison-stage" title="클릭 또는 Space 키로 다음 컷"></div>
      <div style="margin-top:14px;font-size:12px;color:rgba(203,213,225,0.72);letter-spacing:0.04em;" id="prison-hint-text">
        자동으로 이어집니다 · 클릭 또는 Space로 다음 장면
      </div>
      <div class="prison-narration-bar">
        <div class="prison-narration-crawl">${narrationText}</div>
      </div>
    </div>
  `;

  const stageEl = document.getElementById('prison-stage');
  const badgeEl = document.getElementById('prison-page-badge');
  const hintEl = document.getElementById('prison-hint-text');

  const showPanel = (idx: number) => {
    if (prisonAutoTimer !== null) {
      window.clearTimeout(prisonAutoTimer);
      prisonAutoTimer = null;
    }
    if (idx >= panels.length) {
      endingCutIdx = panels.length;
      clearEndingTimers();
      renderEnded();
      return;
    }
    endingCutIdx = idx;
    const panel = panels[idx];
    if (badgeEl) badgeEl.textContent = `${idx + 1} / ${panels.length}`;
    if (hintEl) {
      hintEl.textContent =
        idx === panels.length - 1
          ? '클릭 또는 Space를 눌러 무기징역 엔딩 결산 보기 ▶'
          : '자동으로 이어집니다 · 클릭 또는 Space로 다음 장면';
    }
    if (stageEl) {
      const layer = document.createElement('div');
      layer.className = 'prison-panel-layer';
      layer.innerHTML = `
        <img src="${encodeURI(panel.image)}" alt="엔딩 컷 ${idx + 1}" class="prison-panel-img" />
        ${panel.rightMiniCharacter ? `<img src="${encodeURI(panel.rightMiniCharacter)}" alt="티어" class="prison-mini-tier" />` : ''}
        ${panel.hallAnnouncement ? `<div class="prison-hall-echo">${panel.hallAnnouncement}</div>` : ''}
        ${panel.finalCaption ? `<div class="prison-final-caption">${panel.finalCaption}</div>` : ''}
      `;
      stageEl.appendChild(layer);
      // 이전 레이어는 부드러운 크로스페이드 완료 후 정리
      const oldLayers = Array.from(stageEl.querySelectorAll('.prison-panel-layer')).slice(0, -1);
      if (oldLayers.length > 0) {
        window.setTimeout(() => {
          oldLayers.forEach((el) => el.remove());
        }, disableAnimations ? 0 : 760);
      }
    }
    const dur = panel.durationMs ?? 3400;
    prisonAutoTimer = window.setTimeout(() => {
      showPanel(idx + 1);
    }, dur);
  };

  const advancePanel = () => {
    showPanel(endingCutIdx + 1);
  };

  document.getElementById('prison-stage')?.addEventListener('click', advancePanel);
  document.getElementById('btn-skip-prison')?.addEventListener('click', (e) => {
    e.stopPropagation();
    endingCutIdx = panels.length;
    clearEndingTimers();
    renderEnded();
  });
  endingKeyHandler = (e: KeyboardEvent) => {
    if (e.code === 'Space' || e.code === 'ArrowRight' || e.code === 'Enter') {
      e.preventDefault();
      advancePanel();
    }
  };
  window.addEventListener('keydown', endingKeyHandler);

  showPanel(endingCutIdx);
}

function renderEnded(): void {
  clearEndingTimers();
  const isPreview = previewEndingMode !== 'none' && state.phase !== 'labor_ship' && state.phase !== 'prison';
  const endKey: 'happy' | 'bad' | 'prison' =
    state.phase === 'prison'
      ? 'prison'
      : state.phase === 'labor_ship'
      ? 'bad'
      : previewEndingMode !== 'none'
      ? previewEndingMode
      : determineEndingKey(state, data.balance);
  const victory = endKey === 'happy';
  const isPrison = endKey === 'prison';
  const totalAssets = previewEndingMode === 'happy' ? Math.max(state.maturityTargetDebt, getTotalCorpAssets(state)) : getTotalCorpAssets(state);
  const endDef = data.endings[endKey] ?? data.endings.happy;

  if (!isPreview) {
    if (!Array.isArray(state.unlockedEndings)) state.unlockedEndings = [];
    if (!state.unlockedEndings.includes(endKey)) {
      state.unlockedEndings.push(endKey);
      saveGame(state);
    }
  }

  if (isPrison && endDef?.mangaPanels && endingCutIdx < endDef.mangaPanels.length) {
    renderPrisonMangaEnding(endDef);
    return;
  }

  playGameBgm(isPrison ? '/audio/prison_bgm.mp3' : victory ? '/audio/happy_ending_bgm.mp3' : '/audio/bad_ending_bgm.mp3');

  const cuts = endDef?.cuts ?? [];
  if (endingCutIdx < cuts.length) {
    const cut = cuts[endingCutIdx];
    const bgStyle = cut.background
      ? `background: linear-gradient(rgba(9,13,20,0.42), rgba(9,13,20,0.78)), url('${encodeURI(cut.background)}') center/cover no-repeat;`
      : '';
    const effectCls = cut.effect ? `vn-effect-${cut.effect}` : '';
    const isSoloCut = (victory && (cut.effect === 'light_return' || endingCutIdx >= 3)) || (!victory && cut.speaker === '내레이션');
    const luceteImg = cut.speaker === '루세트' || cut.speaker === '내레이션'
      ? encodeURI(cut.portrait || (victory ? '/images/characters/루세트_감동.png' : '/images/characters/루세트_눈물.png'))
      : victory
      ? '/images/characters/루세트.png'
      : '/images/characters/루세트_눈물.png';
    const rightSpeaker = cut.speaker === '메루루' ? '메루루' : '티어';
    const rightImg =
      (cut.speaker === '티어' || cut.speaker === '메루루') && cut.portrait
        ? encodeURI(cut.portrait)
        : victory
        ? '/images/characters/티어_기쁨.png'
        : '/images/characters/메루루_프로필.png';

    app.innerHTML = `
      <div class="vn-overlay ${effectCls}" style="${bgStyle}">
        <div style="position:absolute;top:18px;right:22px;display:flex;gap:8px;z-index:5;">
          <span style="font-size:12px;color:#cbd5e1;padding:6px 10px;background:rgba(15,23,42,0.7);border-radius:999px;">${endingCutIdx + 1} / ${cuts.length}</span>
          <button id="btn-skip-ending" style="background:rgba(15,23,42,0.82);color:#fff;border:1px solid rgba(255,255,255,0.25);">결산으로 건너뛰기 ⏭</button>
        </div>
        <div class="vn-stage">
          <img src="${luceteImg}" alt="루세트" class="vn-portrait ${cut.speaker === '루세트' || cut.speaker === '내레이션' ? '' : 'dimmed'}" />
          ${isSoloCut ? '' : `<img src="${rightImg}" alt="${rightSpeaker}" class="vn-portrait ${cut.speaker === '티어' || cut.speaker === '메루루' ? '' : 'dimmed'}" />`}
        </div>
        <div class="vn-box" id="vn-ending-box" style="cursor:pointer;border-color:${victory ? 'var(--success)' : 'var(--danger)'};">
          <div class="vn-speaker" style="background:${victory ? 'var(--success)' : 'var(--danger)'};">${cut.speaker}</div>
          <div class="vn-text" id="vn-ending-text">${disableAnimations ? cut.text : ''}</div>
          <div style="font-size:11px;color:var(--muted);margin-bottom:8px;">클릭 또는 Space 키로 다음 장면</div>
          <div class="vn-actions">
            <button id="btn-end-next-cut" class="primary">${endingCutIdx === cuts.length - 1 ? '결산 보기 ▶' : '다음 ▶'}</button>
          </div>
        </div>
      </div>
    `;

    let typingDone = disableAnimations;
    const textEl = document.getElementById('vn-ending-text');
    const finishTyping = () => {
      if (endingTypeTimer !== null) {
        window.clearInterval(endingTypeTimer);
        endingTypeTimer = null;
      }
      typingDone = true;
      if (textEl) textEl.textContent = cut.text;
    };
    if (!disableAnimations && textEl) {
      let idx = 0;
      endingTypeTimer = window.setInterval(() => {
        idx += 1;
        textEl.textContent = cut.text.slice(0, idx);
        if (idx >= cut.text.length) finishTyping();
      }, 22);
    }

    const advanceCut = () => {
      if (!typingDone) {
        finishTyping();
        return;
      }
      endingCutIdx += 1;
      renderEnded();
    };

    document.getElementById('btn-skip-ending')?.addEventListener('click', (e) => {
      e.stopPropagation();
      finishTyping();
      endingCutIdx = cuts.length;
      renderEnded();
    });
    document.getElementById('btn-end-next-cut')?.addEventListener('click', (e) => {
      e.stopPropagation();
      advanceCut();
    });
    document.getElementById('vn-ending-box')?.addEventListener('click', advanceCut);
    endingKeyHandler = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        advanceCut();
      }
    };
    window.addEventListener('keydown', endingKeyHandler);
    return;
  }

  const bizVal = getBusinessValuation(state);
  const stockVal = state.holdings.reduce((sum, h) => {
    const st = state.stocks.find((s) => s.id === h.stockId);
    if (!st) return sum;
    return sum + (h.stockId === state.ipo.stockId ? Math.round(st.price * h.shares * 0.7) : st.price * h.shares);
  }, 0);
  const denom = Math.max(1, totalAssets);
  const bizPct = Math.round((bizVal / denom) * 100);
  const stockPct = Math.round((stockVal / denom) * 100);
  const cashPct = Math.max(0, 100 - bizPct - stockPct);
  const unpaidDebt = Math.max(1, state.currentDebt - Math.max(0, totalAssets));
  const laborHours = Math.ceil(unpaidDebt / 5000);
  const laborYears = Math.round(laborHours / (24 * 365));
  const settlementBg = victory
    ? '/images/backgrounds/일반 사무실.png'
    : isPrison
    ? '/images/endings/prison_6.png'
    : '/images/backgrounds/아틀리에호_노역.jpg';
  const settlementThumb = victory
    ? '/images/characters/루세트_감동.png'
    : isPrison
    ? '/images/endings/prison_9.png'
    : '/images/characters/루세트_눈물.png';

  app.innerHTML = `
    <div class="vn-overlay" style="justify-content:center;background:linear-gradient(rgba(15,23,42,0.58), rgba(15,23,42,0.9)), url('${encodeURI(settlementBg)}') center/cover no-repeat;">
      <div class="vn-box" style="max-width:660px;border-color:${victory ? 'var(--success)' : 'var(--danger)'};">
        <div style="display:flex;align-items:center;gap:14px;margin-bottom:12px;">
          <img src="${settlementThumb}" style="width:72px;height:72px;object-fit:contain;border-radius:14px;background:${isPrison ? '#fff' : 'var(--soft-bg)'};padding:4px;" />
          <div>
            <div class="vn-speaker" style="background:${victory ? 'var(--success)' : 'var(--danger)'};margin-bottom:4px;">${endDef?.title ?? '엔딩'}</div>
            <div style="font-size:13px;color:var(--muted);">${endDef?.subtitle ?? ''}</div>
          </div>
        </div>
        <div class="vn-text" style="margin-bottom:14px;font-size:14px;">
          ${endDef?.tierDialogue ?? ''}
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:14px;">
          <div class="stat-pill"><div class="stat-label">최종 총자산</div><div class="stat-value cash">${formatKRW(totalAssets)}</div></div>
          <div class="stat-pill"><div class="stat-label">${isPrison ? '당시 누적 부채' : '만기 상환 부채'}</div><div class="stat-value" style="color:${victory ? 'var(--success)' : 'var(--danger)'};">${formatKRW(state.currentDebt)}</div></div>
          ${
            victory
              ? `<div class="stat-pill"><div class="stat-label">자산 구성 비중</div><div style="font-size:12px;">사업 <b>${bizPct}%</b> · 주식 <b>${stockPct}%</b> · 현금 <b>${cashPct}%</b></div></div>`
              : isPrison
              ? `<div class="stat-pill" style="border:1px solid var(--danger);"><div class="stat-label">⚖️ 최종 선고</div><div style="font-size:12px;color:var(--danger);font-weight:800;">무기징역 (감시 게이지 ${Math.round(state.surveillance)}%)</div></div>`
              : `<div class="stat-pill" style="border:1px solid var(--danger);"><div class="stat-label">🚢 시급 5,000원 예상 노역</div><div style="font-size:12px;color:var(--danger);font-weight:800;">약 ${laborYears.toLocaleString()}년 (${laborHours.toLocaleString()}시간)</div></div>`
          }
          <div class="stat-pill"><div class="stat-label">플레이 통계</div><div style="font-size:12px;">${state.cycle}회차 · ${state.month}개월 · 최고 ${formatKRW(state.maxAssetsThisCycle)}</div></div>
        </div>
        <div style="font-size:13px;color:${victory ? 'var(--accent)' : 'var(--warn)'};margin-bottom:14px;">${victory ? '✨' : isPrison ? '⚖️' : '⚓'} ${endDef?.bonusText ?? ''}</div>
        <div class="vn-actions">
          ${
            isPreview
              ? `<button id="btn-end-close-preview" class="primary">게임으로 돌아가기</button>`
              : victory
              ? `<button id="btn-end-main">메인으로</button>
                 <button id="btn-end-reset" class="primary">새 게임 시작</button>`
              : `<button id="btn-end-main">메인으로</button>
                 <button id="btn-end-reset">새 게임 시작</button>
                 <button id="btn-end-bankrupt-reset" class="primary">🔄 환생하기 (다음 회차)</button>`
          }
        </div>
      </div>
    </div>
  `;

  document.getElementById('btn-end-close-preview')?.addEventListener('click', () => {
    clearEndingTimers();
    previewEndingMode = 'none';
    endingCutIdx = 0;
    playGameBgm();
    render();
  });
  document.getElementById('btn-end-reset')?.addEventListener('click', () => {
    clearEndingTimers();
    previewEndingMode = 'none';
    endingCutIdx = 0;
    clearSave();
    state = createInitialGameState(data.balance, 1, 0, data.stocks, 'normal', 1.0, data.competitors);
    playGameBgm();
    render();
  });
  document.getElementById('btn-end-main')?.addEventListener('click', () => {
    clearEndingTimers();
    previewEndingMode = 'none';
    endingCutIdx = 0;
    playGameBgm();
    renderTitleScreen();
  });
  document.getElementById('btn-end-bankrupt-reset')?.addEventListener('click', () => {
    clearEndingTimers();
    previewEndingMode = 'none';
    endingCutIdx = 0;
    state = executeCycleReset(state, data, isPrison ? '감시 100% 무기징역 환생' : '만기 상환 실패 환생');
    saveGame(state);
    playGameBgm();
    render();
  });
}

function renderTitleScreen(): void {
  const saved = loadGame();
  app.innerHTML = `
    <div class="vn-overlay" style="justify-content:center;align-items:center;background:radial-gradient(circle at top, #f8fafc 0%, #e2e8f0 100%);padding:16px;">
      <div class="title-hero-frame" style="position:relative;width:min(1080px, 96vw);aspect-ratio:16/9;max-height:90vh;border-radius:22px;overflow:hidden;box-shadow:0 28px 70px rgba(15,23,42,0.28);border:2px solid rgba(15,23,42,0.1);background:#fff url('/images/backgrounds/title_bg.jpg') center/cover no-repeat;">
        <!-- 포스터 바로 아래 중앙 빈 공간: 루세티아 스타일 브론즈-골드 명판 버튼 -->
        <div class="title-btn-dock" style="position:absolute;left:50%;top:61.5%;transform:translateX(-50%);width:min(380px, 38%);display:flex;flex-direction:column;gap:12px;">
          <button id="btn-title-new" class="title-plaque-btn">
            <span class="title-plaque-text" style="font-size:20px;">새 게임 시작</span>
          </button>
          ${
            saved
              ? `<button id="btn-title-continue" class="title-plaque-btn">
                  <span class="title-plaque-text" style="font-size:17px;">이어하기 (${saved.cycle}회차 ${Math.floor(saved.month / 12) + 1}년 ${(saved.month % 12) + 1}월)</span>
                </button>`
              : ''
          }
        </div>

        <!-- 하단 갈색 책상 영역 안: 타이틀 문구(좌) & 클릭 가능한 Google 로그인/계정(우) -->
        <div style="position:absolute;left:0;right:0;bottom:0;height:11%;display:flex;align-items:center;justify-content:space-between;padding:0 28px;color:#fef3c7;">
          <div style="display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;">
            <span style="font-size:19px;font-weight:900;color:#fde047;letter-spacing:-0.3px;">💸 캐피탈리즘 호!</span>
            <span style="font-size:13px;font-weight:600;color:#f8fafc;opacity:0.92;">경영 · 주식 · 거시경제 시뮬레이션</span>
          </div>
          <button id="btn-title-google" style="display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border-radius:999px;background:rgba(255,255,255,0.16);border:1px solid rgba(255,255,255,0.34);color:#fff;font-size:12px;font-weight:700;cursor:pointer;">
            ${
              authUser
                ? `${authUser.photoURL ? `<img src="${authUser.photoURL}" alt="" style="width:18px;height:18px;border-radius:50%;object-fit:cover;" referrerpolicy="no-referrer" />` : '✅'}<span>${authUser.displayName} 로그인됨</span>`
                : '🔐 Google 로그인'
            }
          </button>
        </div>
      </div>
    </div>
    ${renderAuthModal()}
  `;

  document.getElementById('btn-title-continue')?.addEventListener('click', () => {
    if (saved) {
      state = saved;
      if (state.stocks.length === 0 || state.stocks.length > data.stocks.length + 1) {
        state.stocks = createInitialStocks(data.stocks);
      }
      if (!Array.isArray(state.competitors) || state.competitors.length === 0) {
        state.competitors = createInitialCompetitors(data.competitors);
      }
      showTitleScreen = false;
      render();
    }
  });
  document.getElementById('btn-title-new')?.addEventListener('click', () => {
    clearSave();
    localStorage.removeItem('capitalism_ho_tut_step');
    state = createInitialGameState(data.balance, 1, 0, data.stocks, 'normal', 1.0, data.competitors);
    showTitleScreen = false;
    render();
  });
  document.getElementById('btn-title-google')?.addEventListener('click', () => {
    if (authUser) {
      authModalOpen = true;
      render();
    } else {
      void handleGoogleLoginClick();
    }
  });
  document.getElementById('btn-close-auth-modal')?.addEventListener('click', () => {
    authModalOpen = false;
    render();
  });
  document.getElementById('btn-close-auth-modal-ok')?.addEventListener('click', () => {
    authModalOpen = false;
    render();
  });
  document.getElementById('btn-auth-switch')?.addEventListener('click', async () => {
    authModalOpen = false;
    await handleGoogleLoginClick();
  });
  document.getElementById('btn-auth-logout')?.addEventListener('click', async () => {
    authModalOpen = false;
    await signOutGoogle();
  });
}

function render(): void {
  if (showTitleScreen) {
    renderTitleScreen();
    return;
  }
  if (state.phase === 'playing') {
    checkContextualHints();
  }
  if (state.phase === 'opening') {
    renderOpening();
  } else if (state.phase === 'bankrupt') {
    renderBankrupt();
  } else if (state.phase === 'penalty') {
    renderPenalty();
  } else if (state.phase === 'labor_ship' || state.phase === 'prison') {
    renderLaborShip();
  } else if (state.phase === 'ended') {
    renderEnded();
  } else {
    renderPlaying();
  }
}

function syncStockMetadata(s: GameState): void {
  for (const st of s.stocks) {
    const seed = data.stocks.find((x) => x.id === st.id);
    if (seed) {
      st.name = seed.name;
      st.sector = seed.sector;
      if (seed.logo) st.logo = seed.logo;
    }
  }
  for (const c of s.competitors ?? []) {
    const cSeed = data.competitors.find((x) => x.id === c.id);
    if (cSeed) {
      c.name = cSeed.name;
      if (cSeed.logo) c.logo = cSeed.logo;
      if (cSeed.tier) c.tier = cSeed.tier;
      if (cSeed.totalShares) c.totalShares = cSeed.totalShares;
    }
  }
}

async function loadStateForAccount(user: AuthUserInfo | null): Promise<void> {
  if (timerId !== null) {
    window.clearInterval(timerId);
    timerId = null;
  }
  authUser = user;
  let loaded: GameState | null = null;
  if (user) {
    loaded = (await loadCloudGame(user.uid)) ?? loadLocalGame(user.uid);
  } else {
    loaded = loadLocalGame(null);
  }
  state = loaded ?? createInitialGameState(data.balance, 1, 0, data.stocks, 'normal', 1.0, data.competitors);
  state.speed = 0;
  if (state.stocks.length === 0 || state.stocks.length > data.stocks.length + 1) {
    state.stocks = createInitialStocks(data.stocks);
  }
  syncStockMetadata(state);
  if (!Array.isArray(state.competitors) || state.competitors.length === 0) {
    state.competitors = createInitialCompetitors(data.competitors);
  }
  render();
}

async function bootstrap(): Promise<void> {
  data = await loadAllGameData();
  applyUITheme(data.theme);
  state = loadGame() ?? createInitialGameState(data.balance, 1, 0, data.stocks, 'normal', 1.0, data.competitors);
  if (state.stocks.length === 0 || state.stocks.length > data.stocks.length + 1) {
    state.stocks = createInitialStocks(data.stocks);
  }
  syncStockMetadata(state);
  if (!Array.isArray(state.competitors) || state.competitors.length === 0) {
    state.competitors = createInitialCompetitors(data.competitors);
  }
  window.addEventListener('beforeunload', () => {
    if (authUser) saveGame(state, true);
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === '?' && state.phase === 'playing') {
      glossaryOpen = !glossaryOpen;
      render();
    }
  });
  window.addEventListener('pointerdown', (e) => {
    const target = e.target as HTMLElement | null;
    const btn = target?.closest('button') as HTMLButtonElement | null;
    if (btn && !btn.disabled && !disableAnimations) {
      btn.classList.remove('btn-tap-feedback');
      void btn.offsetWidth;
      btn.classList.add('btn-tap-feedback');
    }
    if (target?.closest('#btn-bgm-toggle')) return;
    if ((state.phase === 'playing' || state.phase === 'opening') && !bgmMuted && (!bgmAudio || bgmAudio.paused)) {
      playGameBgm();
    }
  });
  await initFirebaseAuth(async (user) => {
    await loadStateForAccount(user);
  });
  render();
}

bootstrap().catch((err) => {
  app.innerHTML = `<div style="padding:32px;color:#ef4444;">초기화 오류: ${String(err)}</div>`;
});
