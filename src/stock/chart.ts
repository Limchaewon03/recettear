import { MonthlyFinancialRecord, StockCandle } from '../types/game';
import { formatKRW } from '../core/finance';

function setupHiDPICanvas(canvas: HTMLCanvasElement): { ctx: CanvasRenderingContext2D; w: number; h: number } | null {
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const dpr = Math.max(1, window.devicePixelRatio || 1);
  const cssW = canvas.clientWidth || Number(canvas.getAttribute('width')) || canvas.width;
  const cssH = canvas.clientHeight || Number(canvas.getAttribute('height')) || canvas.height;
  const targetW = Math.round(cssW * dpr);
  const targetH = Math.round(cssH * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return { ctx, w: cssW, h: cssH };
}

export function renderDebtChart(
  canvas: HTMLCanvasElement,
  history: MonthlyFinancialRecord[],
  _targetDebt: number,
  useLogScale = false
): void {
  const setup = setupHiDPICanvas(canvas);
  if (!setup) return;
  const { ctx, w, h } = setup;
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = '#0f141e';
  ctx.fillRect(0, 0, w, h);

  const pad = { top: 28, right: 20, bottom: 26, left: 20 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  ctx.strokeStyle = '#1f293d';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = pad.top + (plotH * i) / 4;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(w - pad.right, y);
    ctx.stroke();
  }

  if (history.length === 0) {
    ctx.fillStyle = '#64748b';
    ctx.font = '13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('시간을 진행하면 부채·자산 추이 그래프가 표시됩니다.', w / 2, h / 2);
    return;
  }

  const transform = (v: number) => (useLogScale ? Math.log10(Math.max(1, v)) : v);

  // 단일 Y축: 부채와 총자산을 같은 축으로 그려 실제 격차와 교차를 직관적으로 표시
  const debtVals = history.map((r) => transform(r.totalDebt));
  const assetVals = history.map((r) => transform(Math.max(1, r.totalAssets)));
  const allVals = [...debtVals, ...assetVals];
  const minV = Math.min(...allVals) * 0.95;
  const maxV = Math.max(...allVals, minV + 1);

  // 부채 곡선 (빨간색)
  ctx.strokeStyle = '#F04452';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  debtVals.forEach((val, idx) => {
    const x = pad.left + (idx / Math.max(1, history.length - 1)) * plotW;
    const y = pad.top + plotH - ((val - minV) / (maxV - minV)) * plotH;
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  // 총자산 곡선 (초록색)
  ctx.strokeStyle = '#00B493';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  assetVals.forEach((val, idx) => {
    const x = pad.left + (idx / Math.max(1, history.length - 1)) * plotW;
    const y = pad.top + plotH - ((val - minV) / (maxV - minV)) * plotH;
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  const last = history[history.length - 1];
  ctx.font = '12px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#F04452';
  ctx.fillText(`● 누적 부채: ${formatKRW(last.totalDebt)}`, pad.left + 6, 17);
  ctx.fillStyle = '#00B493';
  ctx.fillText(`● 총자산: ${formatKRW(last.totalAssets)}`, pad.left + 230, 17);
}

export function renderCandleChart(
  canvas: HTMLCanvasElement,
  candles: StockCandle[],
  stockName: string,
  chartType: 'candle' | 'line' = 'candle'
): void {
  const setup = setupHiDPICanvas(canvas);
  if (!setup) return;
  const { ctx, w, h } = setup;
  ctx.clearRect(0, 0, w, h);

  const isDark = document.body.classList.contains('dark-theme');
  ctx.fillStyle = isDark ? '#191D24' : '#FFFFFF';
  ctx.fillRect(0, 0, w, h);

  if (candles.length === 0) return;

  const pad = { top: 28, right: 56, bottom: 42, left: 12 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  const maxH = Math.max(...candles.map((c) => c.high));
  const minL = Math.min(...candles.map((c) => c.low));
  const range = Math.max(100, maxH - minL);

  const yOf = (val: number) => pad.top + plotH - ((val - minL) / range) * plotH;
  const step = plotW / Math.max(1, candles.length);
  const bodyW = Math.max(4, Math.min(14, step * 0.6));

  // 가격 눈금
  ctx.strokeStyle = isDark ? '#2A303C' : '#F2F4F6';
  ctx.fillStyle = '#6B7684';
  ctx.font = '11px sans-serif';
  ctx.textAlign = 'left';
  for (let i = 0; i <= 3; i++) {
    const val = minL + (range * i) / 3;
    const y = yOf(val);
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(w - pad.right, y);
    ctx.stroke();
    ctx.fillText(Math.round(val).toLocaleString(), w - pad.right + 6, y + 4);
  }

  if (chartType === 'line') {
    ctx.strokeStyle = '#F04452';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    candles.forEach((c, idx) => {
      const cx = pad.left + idx * step + step / 2;
      const cy = yOf(c.close);
      if (idx === 0) ctx.moveTo(cx, cy);
      else ctx.lineTo(cx, cy);
    });
    ctx.stroke();
  } else {
    candles.forEach((c, idx) => {
      const cx = pad.left + idx * step + step / 2;
      const isUp = c.close >= c.open;
      const color = isUp ? '#F04452' : '#3182F6';

      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx, yOf(c.high));
      ctx.lineTo(cx, yOf(c.low));
      ctx.stroke();

      const yOpen = yOf(c.open);
      const yClose = yOf(c.close);
      const top = Math.min(yOpen, yClose);
      const barH = Math.max(2, Math.abs(yClose - yOpen));
      ctx.fillStyle = color;
      ctx.fillRect(cx - bodyW / 2, top, bodyW, barH);
    });
  }

  // 하단 거래량 바 (시각적 변동폭 기반)
  candles.forEach((c, idx) => {
    const cx = pad.left + idx * step + step / 2;
    const volH = Math.min(24, Math.max(4, Math.abs(c.high - c.low) / (range * 0.04)));
    ctx.fillStyle = c.close >= c.open ? 'rgba(240,68,82,0.28)' : 'rgba(49,130,246,0.28)';
    ctx.fillRect(cx - bodyW / 2, h - 10 - volH, bodyW, volH);
  });

  ctx.fillStyle = isDark ? '#F2F4F6' : '#191F28';
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'left';
  const last = candles[candles.length - 1];
  ctx.fillText(`${stockName} · ${last.close.toLocaleString()}원`, pad.left, 18);
}

export function renderWaterfallChart(
  canvas: HTMLCanvasElement,
  rec: MonthlyFinancialRecord | undefined
): void {
  const setup = setupHiDPICanvas(canvas);
  if (!setup) return;
  const { ctx, w, h } = setup;
  ctx.clearRect(0, 0, w, h);

  const isDark = document.body.classList.contains('dark-theme');
  ctx.fillStyle = isDark ? '#191D24' : '#FFFFFF';
  ctx.fillRect(0, 0, w, h);

  if (!rec) {
    ctx.fillStyle = '#6B7684';
    ctx.font = '13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('시간을 진행하면 손익 폭포(워터폴) 차트가 표시됩니다.', w / 2, h / 2);
    return;
  }

  const items = [
    { label: '매출', val: rec.revenue, base: 0, color: '#00B493' },
    { label: '원가', val: -rec.cogs, base: rec.revenue, color: '#F04452' },
    { label: '판관비', val: -rec.operatingExpense, base: rec.revenue - rec.cogs, color: '#FF9500' },
    { label: '영업이익', val: rec.operatingProfit, base: 0, color: rec.operatingProfit >= 0 ? '#3182F6' : '#F04452' },
    { label: '이자', val: -rec.interestAccrued, base: rec.operatingProfit, color: '#F04452' },
    { label: '순이익', val: rec.netIncome, base: 0, color: rec.netIncome >= 0 ? '#00B493' : '#F04452' },
  ];

  const allY = items.flatMap((it) => [it.base, it.base + it.val, 0]);
  const maxY = Math.max(1000, ...allY);
  const minY = Math.min(0, ...allY);
  const range = Math.max(1000, maxY - minY);

  const pad = { top: 20, right: 16, bottom: 28, left: 16 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;
  const yOf = (v: number) => pad.top + plotH - ((v - minY) / range) * plotH;

  // 0선
  ctx.strokeStyle = isDark ? '#2A303C' : '#E5E8EB';
  ctx.beginPath();
  ctx.moveTo(pad.left, yOf(0));
  ctx.lineTo(w - pad.right, yOf(0));
  ctx.stroke();

  const step = plotW / items.length;
  const barW = Math.min(44, step * 0.55);

  items.forEach((it, idx) => {
    const cx = pad.left + idx * step + step / 2;
    const y1 = yOf(it.base);
    const y2 = yOf(it.base + it.val);
    const top = Math.min(y1, y2);
    const barH = Math.max(3, Math.abs(y2 - y1));

    ctx.fillStyle = it.color;
    ctx.fillRect(cx - barW / 2, top, barW, barH);

    ctx.fillStyle = isDark ? '#F2F4F6' : '#191F28';
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(it.label, cx, h - 8);
  });
}

export function renderSparkline(canvas: HTMLCanvasElement, values: number[]): void {
  const setup = setupHiDPICanvas(canvas);
  if (!setup) return;
  const { ctx, w, h } = setup;
  ctx.clearRect(0, 0, w, h);
  if (values.length < 2) {
    ctx.fillStyle = '#6B7684';
    ctx.font = '10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('데이터 수집 중', w / 2, h / 2 + 4);
    return;
  }

  const maxV = Math.max(...values, 1);
  const minV = Math.min(...values, 0);
  const range = Math.max(1, maxV - minV);

  ctx.strokeStyle = '#3182F6';
  ctx.lineWidth = 2;
  ctx.beginPath();
  values.forEach((v, idx) => {
    const x = (idx / (values.length - 1)) * (w - 8) + 4;
    const y = h - 4 - ((v - minV) / range) * (h - 8);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
}
