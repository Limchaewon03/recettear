export type GameSpeed = 0 | 0.5 | 1 | 2 | 4;
export type DifficultyId = 'easy' | 'normal' | 'original';
export type EconomyPhase = 'boom' | 'normal' | 'recession' | 'stagflation';
export type CreditRating = 'AAA' | 'AA' | 'A' | 'BBB' | 'BB' | 'C';

export interface EconomyState {
  phase: EconomyPhase;
  monthsRemaining: number;
  baseRate: number;
}

export interface MonthlyFinancialRecord {
  month: number; // 1..600
  year: number;
  monthOfYear: number;
  revenue: number; // 매출
  cogs: number; // 매출원가
  operatingExpense: number; // 판관비 (급여, 임대료, 마케팅, R&D 등)
  operatingProfit: number; // 영업이익
  interestAccrued: number; // 당월 발생 이자 (미지급 누적)
  netIncome: number; // 당기순이익
  corpCash: number; // 법인 현금
  personalCash: number; // 개인 현금
  totalDebt: number; // 누적 부채 (원금 + 누적 이자)
  totalAssets: number; // 총자산
}

export interface PlayerStatus {
  mood: number; // 기분 (0~100)
  stress: number; // 스트레스 (0~100)
  reputation: number; // 평판 (0~100)
  embezzlementCount: number; // 횡령 적발 횟수
  lastDrinkMonth?: number; // 마지막 술 마시기 월
  hangoverUntilMonth?: number; // 숙취 효율 감소 종료 월
}

export interface GridBuilding {
  id: string;
  type: 'hq' | 'material_hub' | 'factory' | 'warehouse' | 'store' | 'rd_lab';
  x: number; // 0..7
  y: number; // 0..5
  level: number; // 1..5
  connected: boolean;
  recipeId?: string; // 공장 생산 품목 ('apparel' | 'electronics' | 'food')
}

export interface BusinessUnitState {
  industryId: string;
  factories: number; // 공장 수
  stores: number; // 매장(백화점) 수
  rdLabs: number; // 연구소 수
  employees: number; // 총 고용 직원 수 (공장+매장+연구)
  factoryStaff?: number; // 공장직원
  storeStaff?: number; // 매장직원
  researchers?: number; // 연구원
  salaryPerEmployee: number; // 1인당 월급 (기본 300만 원, 연구원 1.5배)
  employeeSkill: number; // 직원 평균 능력치 (0~100)
  employeeMorale: number; // 직원 사기 (0~100)
  materialStock: number; // 원자재 재고
  productStock: number; // 완제품 재고
  sellingPrice: number; // 판매 단가
  quality: number; // 제품 품질 (0~100)
  brand: number; // 브랜드 인지도 (0~100)
  rdBudgetMonthly: number; // 월 R&D 투자비
  marketingBudgetMonthly: number; // 월 마케팅비
  lastMonthProduced: number; // 전월 생산량
  lastMonthSold: number; // 전월 판매량
  lastMonthRevenue: number; // 전월 매출
  lastMonthCogs: number; // 전월 매출원가
  lastMonthOpex: number; // 전월 판관비
  marketShare: number; // 시장 점유율 (%)
  revenueHistory?: number[]; // 최근 12개월 매출
  grid?: GridBuilding[]; // 8x6 격자 배치 건물
  clearedForests?: string[]; // 벌목된 숲 좌표 ("x,y")
  secondary?: boolean; // 공장 생산 품목에 따라 자동 생성되는 보조 사업부 (공용 시설 비용은 본 사업부가 부담)
  materialAvgCost?: number; // 보유 원자재 평균 매입단가
  materialShortage?: boolean; // 원자재 부족으로 생산이 줄었는지
  qualityGap?: number; // 경쟁사 평균 대비 품질 격차
  brandGap?: number; // 경쟁사 평균 대비 브랜드 격차
  demandGapPct?: number; // 품질·브랜드 격차로 인한 수요 증감(%)
  purchasedLand?: string[]; // 매입 완료된 회색 건설 가능 부지 ("x,y")
  qualityStrategy?: 'rd' | 'material' | 'qc';
  brandStrategy?: 'ad' | 'sponsor' | 'cs';
  priceStrategy?: 'low' | 'mid' | 'premium';
  lastBrandAdMonth?: number; // 마지막 브랜드 광고 캠페인 집행 월
  vipLockIn?: boolean; // 💎 VIP 충성고객 락인 (브랜드 상한 120, 하락 50% 완화, 최소 점유율 방어)
  autoThrottleProd?: boolean; // 📦 재고 과잉 시 자동 감산 (물류·보관료 폭발 방지)
  lastProducedMonth?: number; // 마지막으로 실제 생산이 일어난 월 (사업부 자동 정렬 기준)
}

export interface StockCandle {
  month: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface StockState {
  id: string;
  name: string;
  sector: string;
  price: number;
  prevPrice: number;
  volatility: number;
  antHype: number; // 개미 군중 관심도 (0~100)
  logo?: string;
  candles: StockCandle[];
}

export interface StockHolding {
  stockId: string;
  shares: number;
  avgPrice: number;
}

export interface PlayerIPOState {
  isListed: boolean;
  friendlySharePct: number; // 우호 지분 (%)
  hostileSharePct: number; // 적대 지분 (%)
  stockId: string;
  totalShares?: number; // 합병 신주 발행 등으로 변동되는 총 발행주식수
}

export interface ActiveModalEvent {
  kind: 'antagonist' | 'npc' | 'market';
  refId: string;
}

export interface CycleRecord {
  cycle: number;
  maxAssets: number;
  finalDebt: number;
  monthsSurvived: number;
  endingReason: string;
}

export interface CompetitorState {
  id: string;
  name: string;
  industryId: string;
  personality: '공격적' | '보수적' | '모방형';
  price: number;
  quality: number;
  brand: number;
  prevPrice?: number;
  prevQuality?: number;
  prevBrand?: number;
  prevMarketShare?: number;
  cash: number;
  annualRevenue?: number;
  annualProfit?: number;
  profitHistory?: number[];
  marketShare: number;
  stockId: string;
  logo?: string;
  bankruptImage?: string;
  tier?: 'large' | 'mid'; // 대기업 vs 중소기업 규모 구분
  totalShares?: number; // 종목별 총 발행주식수 (대기업 45~60만주, 중소기업 15~20만주)
  pressureCount?: number; // 경영 간섭 누적 횟수 (파산 유도 선행 조건)
  isStartup?: boolean; // 독점 시 등장하는 신생 도전자 기업 여부
  lastAction: string;
  acquiredByPlayer?: boolean;
  bankrupt?: boolean; // 파산 유도 상태 (시장 점유율 0%, 즉시 흡수합병 가능)
  mergedByPlayer?: boolean; // 완전 흡수합병 완료 (시장 퇴출 및 상장폐지)
  lastPressureMonth?: number; // 주요 주주 경영 간섭 마지막 실행 월
}

export interface CompanyReportRecord {
  id: string;
  month: number;
  cycle: number;
  headline: string;
  summary: string;
  isPositive: boolean;
  periodProfit: number;
  operatingMarginPct: number;
  marginDeltaPct: number;
  avgQuality: number;
  qualityDelta: number;
  avgBrand: number;
  brandDelta: number;
  avgShare: number;
  shareDelta: number;
  bestProduct: string;
  internalSummary: string;
  competitorRank: string;
}

export interface GameState {
  phase: 'opening' | 'playing' | 'bankrupt' | 'penalty' | 'labor_ship' | 'prison' | 'ended';
  openingStep: number;
  month: number; // 0..600 (0 = 계약 직후, 600 = 50년 만기)
  maxMonths: number; // 600
  speed: GameSpeed;
  cycle: number; // 회차 (파산 리셋 시 증가)
  difficulty: DifficultyId;
  carryRatio: number;
  maxAssetsThisCycle: number;
  cycleHistory: CycleRecord[];
  loanPrincipal: number; // 대출 원금 (기본 100억)
  annualInterestRate: number; // 연이율 0.10 (10%)
  currentDebt: number; // 현재 누적 부채
  maturityTargetDebt: number; // 만기 시 상환 목표액 (원금 * 1.1^50)
  corpCash: number; // 법인 자금
  negativeCashMonths?: number; // 연속 현금 마이너스 개월수 (3개월 시 부도 파산)
  personalCash: number; // 개인 자금
  player: PlayerStatus;
  businesses: BusinessUnitState[];
  competitors?: CompetitorState[];
  monopolyMonths?: Record<string, number>; // 업종별 독점 유지 개월 수 (신생 도전자 출범 트리거)
  lastStartupSpawned?: { id: string; name: string; industryId: string; sector: string; logo: string; month: number } | null;
  stocks: StockState[];
  holdings: StockHolding[];
  marginLoan: number; // 주식 담보대출 잔액
  bankLoan?: number; // 시중은행 대출 잔액
  creditRating?: CreditRating; // 회사 신용등급
  economy?: EconomyState; // 거시 경기 사이클
  ipo: PlayerIPOState;
  hiredNpcs: string[];
  surveillance: number; // 금융당국 감시 게이지 (0~100)
  bigCorpThreat: number; // 대기업 위협도 (0~100)
  acquiredBigCorp: boolean; // 대기업 M&A 완료 여부
  exploitCooldowns: Record<string, number>; // exploitId -> 사용 가능 월
  exploitUseCounts?: Record<string, number>; // 반복 사용 횟수
  unlockedEndings?: string[]; // 달성한 엔딩 도감
  tutorialEndedMonth?: number; // 튜토리얼 종료 시점 (면제 기간 계산용)
  marketSurveyMonth?: Record<string, number>; // 업종별 마지막 시장조사 월
  materialPrices?: Record<string, number>; // 항구 원자재 시세 (업종별)
  procurement?: { hired: boolean; monthlySalary: number; targetStock: Record<string, number> }; // 원자재 자동 구매 담당 직원
  companyReports?: CompanyReportRecord[]; // 15개월 회사 종합 리포트 기록
  lastReportSnapshot?: { month: number; marginPct: number; quality: number; brand: number; share: number };
  fairyIntel?: { month: number; text: string; reliability: number };
  lastAntagonistMonth: number;
  lastNpcMonth: number;
  antagonistCooldowns: Record<string, number>;
  eventQueue: ActiveModalEvent[];
  watchlist: string[];
  activeEvent: ActiveModalEvent | null;
  history: MonthlyFinancialRecord[];
  logs: { month: number; text: string; type: 'info' | 'warn' | 'danger' | 'good'; count?: number }[];
}
