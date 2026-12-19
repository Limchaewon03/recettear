import { BuildingDefData } from '../types/data';
import { GridBuilding } from '../types/game';
import { canPlaceBuildingAt, getEffectiveTileType } from './grid';

const TILE_W = 86;
const TILE_H = 43;

interface CachedSprite {
  img: HTMLImageElement;
  bbox: { x: number; y: number; w: number; h: number };
}

const spriteCache = new Map<string, CachedSprite>();

function computeOpaqueBBox(img: HTMLImageElement): { x: number; y: number; w: number; h: number } {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const off = document.createElement('canvas');
  off.width = w;
  off.height = h;
  const octx = off.getContext('2d');
  if (!octx) return { x: 0, y: 0, w, h };

  octx.drawImage(img, 0, 0);
  const data = octx.getImageData(0, 0, w, h).data;
  let minX = w, minY = h, maxX = -1, maxY = -1;

  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const alpha = data[(py * w + px) * 4 + 3];
      if (alpha > 16) {
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
    }
  }

  if (maxX < minX || maxY < minY) return { x: 0, y: 0, w, h };
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

function getSprite(src: string, onLoad: () => void): CachedSprite | null {
  if (!src) return null;
  let entry = spriteCache.get(src);
  if (!entry) {
    const img = new Image();
    const record: CachedSprite = { img, bbox: { x: 0, y: 0, w: 1, h: 1 } };
    img.onload = () => {
      record.bbox = computeOpaqueBBox(img);
      onLoad();
    };
    img.onerror = () => console.warn('건물 이미지 로드 실패:', src);
    img.src = encodeURI(src);
    spriteCache.set(src, record);
    entry = record;
  }
  return entry.img.complete && entry.img.naturalWidth > 0 ? entry : null;
}

export function tileToScreen(x: number, y: number, originX: number, originY: number): { sx: number; sy: number } {
  return {
    sx: originX + (x - y) * (TILE_W / 2),
    sy: originY + (x + y) * (TILE_H / 2),
  };
}

export function screenToTile(
  mx: number,
  my: number,
  originX: number,
  originY: number,
  cols = 12,
  rows = 8
): { gx: number; gy: number } | null {
  const dx = mx - originX;
  const dy = my - originY;
  const gx = Math.floor((dx / (TILE_W / 2) + dy / (TILE_H / 2)) / 2);
  const gy = Math.floor((dy / (TILE_H / 2) - dx / (TILE_W / 2)) / 2);
  if (gx >= 0 && gx < cols && gy >= 0 && gy < rows) {
    return { gx, gy };
  }
  return null;
}

function drawFittedSprite(
  ctx: CanvasRenderingContext2D,
  sprite: CachedSprite,
  tileCenterX: number,
  tileBottomY: number,
  level = 1,
  offsetX = 0,
  offsetY = 0
): { drawX: number; drawY: number; targetW: number; targetH: number } {
  const { img, bbox } = sprite;
  const targetW = TILE_W * (0.9 + (level - 1) * 0.03);
  const ratio = targetW / bbox.w;
  const targetH = bbox.h * ratio;
  const drawX = tileCenterX - targetW / 2 + offsetX;
  const drawY = tileBottomY - targetH + offsetY;
  ctx.drawImage(img, bbox.x, bbox.y, bbox.w, bbox.h, drawX, drawY, targetW, targetH);
  return { drawX, drawY, targetW, targetH };
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

const FACTORY_INDUSTRY_STYLE: Record<string, { emoji: string; fill: string; border: string }> = {
  apparel: { emoji: '🧥', fill: 'rgba(139, 92, 246, 0.94)', border: '#DDD6FE' },
  electronics: { emoji: '📱', fill: 'rgba(37, 99, 235, 0.94)', border: '#BFDBFE' },
  food: { emoji: '🍽️', fill: 'rgba(234, 88, 12, 0.94)', border: '#FED7AA' },
};

export function renderIsoGridCanvas(
  canvas: HTMLCanvasElement,
  grid: GridBuilding[],
  defs: BuildingDefData[],
  selectedBuildingId: string | null,
  hoverTile: { gx: number; gy: number } | null,
  selectedPlaceType: BuildingDefData['type'] | 'select',
  canAfford: boolean,
  showFootprint: boolean,
  onAsyncImageLoad: () => void,
  map?: string[][],
  clearedForests?: string[],
  purchasedLand?: string[],
  industryFilter: string = 'all'
): { originX: number; originY: number } {
  const dpr = window.devicePixelRatio || 1;
  const cssW = canvas.clientWidth || 960;
  const cssH = canvas.clientHeight || 560;
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return { originX: cssW / 2, originY: 70 };

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const isDark = document.body.classList.contains('dark-theme');
  ctx.fillStyle = isDark ? '#141923' : '#EAF4F4';
  ctx.fillRect(0, 0, cssW, cssH);

  const rows = map?.length || 8;
  const cols = map?.[0]?.length || 12;
  const originX = cssW * 0.40;
  const originY = 36;

  // 1. 타일 바닥 그리기 (land / sea / forest / port)
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const { sx, sy } = tileToScreen(x, y, originX, originY);
      const placed = grid.find((g) => g.x === x && g.y === y);
      const terrain = getEffectiveTileType(map, clearedForests, x, y);
      const isRoad = !placed && (terrain === 'road' || (terrain === 'land' && (x === 5 || y === 3)));
      const isOwned = isRoad || Boolean(purchasedLand?.includes(`${x},${y}`));
      const isHover = hoverTile?.gx === x && hoverTile?.gy === y;
      const isSel = placed && placed.id === selectedBuildingId;
      const placeCheck =
        selectedPlaceType === 'select'
          ? { ok: terrain === 'forest' || (terrain === 'land' && !isOwned) }
          : canPlaceBuildingAt(map, clearedForests, selectedPlaceType, x, y, purchasedLand);

      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + TILE_W / 2, sy + TILE_H / 2);
      ctx.lineTo(sx, sy + TILE_H);
      ctx.lineTo(sx - TILE_W / 2, sy + TILE_H / 2);
      ctx.closePath();

      if (placed) {
        ctx.fillStyle = placed.connected ? (isDark ? '#1E3A5F' : '#DBEAFE') : (isDark ? '#4C1D24' : '#FEE2E2');
      } else if (terrain === 'sea') {
        ctx.fillStyle = isDark ? '#0C4A6E' : '#7DD3FC';
      } else if (terrain === 'port') {
        ctx.fillStyle = isDark ? '#1E40AF' : '#93C5FD';
      } else if (terrain === 'city') {
        ctx.fillStyle = isDark ? '#2A3447' : '#E7E5E4'; // 도심 주거지 보도블록 톤
      } else if (terrain === 'forest') {
        ctx.fillStyle = isDark ? '#14532D' : '#86EFAC';
      } else if (isOwned) {
        ctx.fillStyle = isDark ? '#334155' : '#CBD5E1'; // 매입 완료 / 건설 가능 회색 부지
      } else {
        ctx.fillStyle = isDark ? '#163322' : '#DCFCE7';
      }
      ctx.fill();

      ctx.lineWidth = isSel ? 2.5 : isHover ? 2 : 1;
      ctx.strokeStyle = isSel
        ? '#3182F6'
        : isHover
        ? canAfford && !placed && placeCheck.ok
          ? '#00B493'
          : '#F04452'
        : terrain === 'city'
        ? isDark
          ? '#475569'
          : '#A8A29E'
        : isDark
        ? '#2D3748'
        : '#94A3B8';
      ctx.stroke();

      if (terrain === 'sea') {
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.font = '12px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('〰️', sx, sy + TILE_H / 2 + 4);
      } else if (terrain === 'port') {
        ctx.font = '18px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('⚓', sx, sy + TILE_H / 2 + 6);
      } else if (terrain === 'city') {
        // 도시 주거지: 입체감 있는 소형 아파트/빌딩 2동 벡터 렌더링
        const seed = (x * 7 + y * 13) % 4;
        const palettes = [
          { top: '#FDE68A', left: '#F59E0B', right: '#D97706', win: '#FEF9C3' },
          { top: '#E0F2FE', left: '#94A3B8', right: '#64748B', win: '#FEF08A' },
          { top: '#FECDD3', left: '#FB7185', right: '#E11D48', win: '#FFF1F2' },
          { top: '#D1FAE5', left: '#34D399', right: '#059669', win: '#ECFDF5' },
        ];
        const drawIsoBlock = (bx: number, by: number, bw: number, bh: number, pal: (typeof palettes)[number]) => {
          const hw = bw / 2;
          const hh = bw / 4;
          // 왼면
          ctx.fillStyle = pal.left;
          ctx.beginPath();
          ctx.moveTo(bx - hw, by);
          ctx.lineTo(bx, by + hh);
          ctx.lineTo(bx, by + hh - bh);
          ctx.lineTo(bx - hw, by - bh);
          ctx.closePath();
          ctx.fill();
          // 오른면
          ctx.fillStyle = pal.right;
          ctx.beginPath();
          ctx.moveTo(bx, by + hh);
          ctx.lineTo(bx + hw, by);
          ctx.lineTo(bx + hw, by - bh);
          ctx.lineTo(bx, by + hh - bh);
          ctx.closePath();
          ctx.fill();
          // 지붕
          ctx.fillStyle = pal.top;
          ctx.beginPath();
          ctx.moveTo(bx, by - bh - hh);
          ctx.lineTo(bx + hw, by - bh);
          ctx.lineTo(bx, by - bh + hh);
          ctx.lineTo(bx - hw, by - bh);
          ctx.closePath();
          ctx.fill();
          // 창문 (2~3층)
          ctx.fillStyle = pal.win;
          const floors = bh >= 20 ? 3 : 2;
          for (let f = 0; f < floors; f++) {
            const wy = by - 5 - f * 6;
            ctx.fillRect(bx - hw * 0.65, wy, 3, 2.5);
            ctx.fillRect(bx + hw * 0.25, wy, 3, 2.5);
          }
        };
        const p1 = palettes[seed];
        const p2 = palettes[(seed + 2) % 4];
        drawIsoBlock(sx - 9, sy + TILE_H * 0.48, 22, 16 + (seed % 2) * 8, p1);
        drawIsoBlock(sx + 10, sy + TILE_H * 0.64, 20, 13 + ((seed + 1) % 2) * 7, p2);
      } else if (terrain === 'forest') {
        ctx.font = '20px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('🌲', sx, sy + TILE_H / 2 + 6);
      } else if (!placed && !isOwned && terrain === 'land' && (x + y) % 5 === 0) {
        ctx.font = '16px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('🌳', sx, sy + TILE_H / 2 + 5);
      }
    }
  }

  // 1.5 항구 → 공장 → 창고 → 매장 점선 연결선
  const drawFlowLink = (fromType: string, toType: string, color: string) => {
    const froms = grid.filter((g) => g.type === fromType && g.connected);
    const tos = grid.filter((g) => g.type === toType && g.connected);
    if (froms.length === 0 || tos.length === 0) return;
    ctx.save();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    for (const f of froms) {
      for (const t of tos) {
        const p1 = tileToScreen(f.x, f.y, originX, originY);
        const p2 = tileToScreen(t.x, t.y, originX, originY);
        ctx.beginPath();
        ctx.moveTo(p1.sx, p1.sy + TILE_H / 2);
        ctx.lineTo(p2.sx, p2.sy + TILE_H / 2);
        ctx.stroke();
      }
    }
    ctx.restore();
  };
  drawFlowLink('material_hub', 'factory', '#FF9500');
  drawFlowLink('factory', 'warehouse', '#3182F6');
  drawFlowLink('factory', 'store', '#00B493');
  drawFlowLink('warehouse', 'store', '#00B493');

  // 2. 건물 깊이 정렬: (x+y) 오름차순, 같으면 y 오름차순
  const nowSec = performance.now() / 1000;
  const noAnim = typeof document !== 'undefined' && document.body.classList.contains('no-anim');
  const sorted = [...grid].sort((a, b) => a.x + a.y - (b.x + b.y) || a.y - b.y);
  const drawnBuildings: Array<{
    b: GridBuilding;
    sx: number;
    sy: number;
    drawX: number;
    drawY: number;
    targetW: number;
    targetH: number;
    isSel: boolean;
  }> = [];

  for (const b of sorted) {
    const def = defs.find((d) => d.type === b.type);
    if (!def) continue;
    const { sx, sy } = tileToScreen(b.x, b.y, originX, originY);
    const tileBottomY = sy + TILE_H * 0.85;
    const sprite = getSprite(def.asset, onAsyncImageLoad);
    const isSel = b.id === selectedBuildingId;
    const factoryRec = b.type === 'factory' ? (b.recipeId ?? 'apparel') : null;
    const isDimmedByFilter = industryFilter !== 'all' && b.type === 'factory' && factoryRec !== industryFilter;

    let drawX = sx - 24;
    let drawY = tileBottomY - 36;
    let targetW = 48;
    let targetH = 36;

    ctx.save();
    if (isDimmedByFilter && !isSel) {
      ctx.globalAlpha = 0.35;
    }
    if (sprite) {
      if (isSel) {
        // 선택된 건물 외곽에 선명한 황금빛 글로우 테두리 적용
        ctx.shadowColor = 'rgba(245, 158, 11, 0.95)';
        ctx.shadowBlur = 14;
        const rect = drawFittedSprite(ctx, sprite, sx, tileBottomY, b.level, def.offsetX ?? 0, def.offsetY ?? 0);
        drawX = rect.drawX;
        drawY = rect.drawY;
        targetW = rect.targetW;
        targetH = rect.targetH;
        // 한 번 더 선명하게 겹쳐 그려 본체 디테일 유지
        ctx.shadowColor = 'rgba(254, 240, 138, 0.85)';
        ctx.shadowBlur = 5;
        drawFittedSprite(ctx, sprite, sx, tileBottomY, b.level, def.offsetX ?? 0, def.offsetY ?? 0);
      } else {
        if (industryFilter !== 'all' && factoryRec === industryFilter) {
          const indStyle = FACTORY_INDUSTRY_STYLE[factoryRec] ?? FACTORY_INDUSTRY_STYLE.apparel;
          ctx.shadowColor = indStyle.fill;
          ctx.shadowBlur = 10;
        }
        const rect = drawFittedSprite(ctx, sprite, sx, tileBottomY, b.level, def.offsetX ?? 0, def.offsetY ?? 0);
        drawX = rect.drawX;
        drawY = rect.drawY;
        targetW = rect.targetW;
        targetH = rect.targetH;
      }
    } else {
      ctx.fillStyle = isSel ? '#F59E0B' : '#3182F6';
      ctx.fillRect(drawX, drawY, targetW, targetH);
      ctx.font = '20px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(def.icon, sx, tileBottomY - 10);
    }
    ctx.restore();

    if (showFootprint) {
      const boxH = 52;
      ctx.strokeStyle = 'rgba(49, 130, 246, 0.85)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(sx, sy - boxH);
      ctx.lineTo(sx + TILE_W / 2, sy + TILE_H / 2 - boxH);
      ctx.lineTo(sx, sy + TILE_H - boxH);
      ctx.lineTo(sx - TILE_W / 2, sy + TILE_H / 2 - boxH);
      ctx.closePath();
      ctx.stroke();
      ctx.fillStyle = '#3182F6';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`dy: ${def.offsetY ?? 0}px`, sx, sy - boxH - 4);
    }

    drawnBuildings.push({ b, sx, sy, drawX, drawY, targetW, targetH, isSel });
  }

  // 2.2 선택된 건물 강조 테두리 & 상단 선택 마커 (뒷줄 건물도 확실히 구분되도록 최상단 레이어에 표시)
  const selectedItem = drawnBuildings.find((item) => item.isSel);
  if (selectedItem) {
    const { sx, sy, drawY } = selectedItem;
    const pulse = noAnim ? 0 : Math.sin(nowSec * 5) * 0.5 + 0.5;
    ctx.save();

    // 선택된 건물의 타일 마름모 테두리 강조 (앞 건물에 가려져도 위치가 한눈에 보이도록)
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + TILE_W / 2, sy + TILE_H / 2);
    ctx.lineTo(sx, sy + TILE_H);
    ctx.lineTo(sx - TILE_W / 2, sy + TILE_H / 2);
    ctx.closePath();
    ctx.fillStyle = `rgba(250, 204, 21, ${(0.16 + pulse * 0.1).toFixed(3)})`;
    ctx.fill();
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = '#F59E0B';
    ctx.shadowColor = 'rgba(245, 158, 11, 0.85)';
    ctx.shadowBlur = 8;
    ctx.stroke();

    // 안쪽 밝은 흰/노랑 하이라이트 선
    ctx.shadowBlur = 0;
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = '#FEF08A';
    ctx.stroke();

    // 지붕 위 떠다니는 선택 화살표(▼) 마커
    const bobY = noAnim ? 0 : Math.sin(nowSec * 5.2) * 3;
    const markerY = drawY - 8 + bobY;
    ctx.beginPath();
    ctx.moveTo(sx, markerY + 7);
    ctx.lineTo(sx - 6, markerY - 2);
    ctx.lineTo(sx + 6, markerY - 2);
    ctx.closePath();
    ctx.fillStyle = '#F59E0B';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();

    ctx.restore();
  }

  // 2.3 모든 건물 Lv.N 배지를 최상단 별도 패스로 렌더링 (공장은 업종 아이콘·색상으로 한눈에 구분)
  for (const item of drawnBuildings) {
    const { b, sx, sy, isSel } = item;
    const factoryRec = b.type === 'factory' ? (b.recipeId ?? 'apparel') : null;
    const indStyle = factoryRec ? (FACTORY_INDUSTRY_STYLE[factoryRec] ?? FACTORY_INDUSTRY_STYLE.apparel) : null;
    const isDimmedByFilter = industryFilter !== 'all' && b.type === 'factory' && factoryRec !== industryFilter;
    const label = indStyle
      ? `${indStyle.emoji}Lv.${b.level}${b.connected ? '' : '⚠'}`
      : `Lv.${b.level}${b.connected ? '' : '⚠'}`;
    const baseW = indStyle ? (isSel ? 50 : 46) : isSel ? 38 : 34;
    const pillW = b.connected ? baseW : baseW + 10;
    const pillH = isSel ? 17 : 15;
    // 각 타일 고유 중심점(Δx=43px, Δy=21.5px)에 배치해 인접 배지끼리도 겹치지 않음
    const px = sx - pillW / 2;
    const py = sy + TILE_H * 0.44 - pillH / 2;

    ctx.save();
    if (isDimmedByFilter && !isSel) {
      ctx.globalAlpha = 0.32;
    }
    ctx.shadowColor = 'rgba(15, 23, 42, 0.35)';
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 1;

    drawRoundedRectPath(ctx, px, py, pillW, pillH, 5);
    ctx.fillStyle = isSel
      ? '#F59E0B'
      : !b.connected
      ? 'rgba(240, 68, 82, 0.94)'
      : indStyle
      ? indStyle.fill
      : 'rgba(37, 99, 235, 0.92)';
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.lineWidth = isSel ? 1.8 : 1.2;
    ctx.strokeStyle = isSel ? '#FEF08A' : indStyle ? indStyle.border : 'rgba(255, 255, 255, 0.9)';
    ctx.stroke();

    ctx.fillStyle = isSel ? '#1E293B' : '#FFFFFF';
    ctx.font = isSel ? '800 10.5px sans-serif' : '700 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, sx, py + pillH / 2 + 0.5);
    ctx.restore();
  }

  // 2.5 항구(⚓) 왕복 화물선 애니메이션 (10초 정박 → 4초 출항하며 사라짐 → 15초 부재 → 4초 입항)
  const drawCargoShip = (x: number, y: number, facingRight: boolean, bob: number, alpha: number, moving: boolean) => {
    if (alpha <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y + bob);
    if (!facingRight) ctx.scale(-1, 1);

    // 이동 중일 때만 물결 자국 (wake) 표시
    if (moving) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-24, 6);
      ctx.lineTo(-38, 10);
      ctx.moveTo(-22, 9);
      ctx.lineTo(-34, 13);
      ctx.stroke();
    }

    // 선체 (hull)
    ctx.fillStyle = '#1E293B';
    ctx.beginPath();
    ctx.moveTo(-22, 0);
    ctx.lineTo(18, 0);
    ctx.lineTo(25, -6);
    ctx.lineTo(-18, -6);
    ctx.closePath();
    ctx.fill();

    // 선체 하단 빨간 띠
    ctx.fillStyle = '#F04452';
    ctx.beginPath();
    ctx.moveTo(-21, 0);
    ctx.lineTo(17, 0);
    ctx.lineTo(19, -2.5);
    ctx.lineTo(-19, -2.5);
    ctx.closePath();
    ctx.fill();

    // 컨테이너 3개
    ctx.fillStyle = '#3182F6';
    ctx.fillRect(-13, -13, 9, 7);
    ctx.fillStyle = '#FF9500';
    ctx.fillRect(-3, -13, 9, 7);
    ctx.fillStyle = '#00B493';
    ctx.fillRect(7, -12, 7, 6);

    // 조타실 (bridge)
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(-16, -18, 7, 12);
    ctx.fillStyle = '#38BDF8';
    ctx.fillRect(-14, -16, 4, 3);

    ctx.restore();
  };

  const CYCLE_SEC = 33; // 10s 정박 + 4s 출항 + 15s 부재 + 4s 입항
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (getEffectiveTileType(map, clearedForests, x, y) !== 'port') continue;
      const { sx, sy } = tileToScreen(x, y, originX, originY);
      const isTopPort = y < rows / 2;
      const t = noAnim ? 2 : (nowSec + (isTopPort ? 0 : 16.5)) % CYCLE_SEC;

      let dist = 0;
      let alpha = 1;
      let departing = false;
      let moving = false;

      if (t < 10) {
        // 0..10초: 항구 정박
        dist = 0;
        alpha = 1;
        departing = false;
        moving = false;
      } else if (t < 14) {
        // 10..14초: 항구 밖으로 나가며 서서히 사라짐
        const u = (t - 10) / 4;
        dist = 0.5 - 0.5 * Math.cos(u * Math.PI);
        alpha = Math.max(0, 1 - Math.max(0, (u - 0.35) / 0.65));
        departing = true;
        moving = true;
      } else if (t < 29) {
        // 14..29초 (15초간): 사라진 상태
        continue;
      } else {
        // 29..33초: 다시 나타나며 항구로 입항
        const u = (t - 29) / 4;
        dist = 1 - (0.5 - 0.5 * Math.cos(u * Math.PI));
        alpha = Math.min(1, u / 0.65);
        departing = false;
        moving = true;
      }

      const dx = isTopPort ? 140 : -145;
      const dy = isTopPort ? -70 : 72;
      const shipX = sx + (isTopPort ? 22 : -22) + dx * dist;
      const shipY = sy + TILE_H / 2 + (isTopPort ? -10 : 12) + dy * dist;
      const facingRight = isTopPort ? departing : !departing;
      const bob = noAnim ? 0 : Math.sin(nowSec * 2.2 + (isTopPort ? 0 : 2)) * (moving ? 1.8 : 0.8);
      drawCargoShip(shipX, shipY, facingRight, bob, alpha, moving);
    }
  }

  // 3. 호버 시 설치 미리보기 (고스트)
  if (hoverTile && selectedPlaceType !== 'select' && !grid.some((g) => g.x === hoverTile.gx && g.y === hoverTile.gy)) {
    const gDef = defs.find((d) => d.type === selectedPlaceType);
    const placeCheck = canPlaceBuildingAt(map, clearedForests, selectedPlaceType, hoverTile.gx, hoverTile.gy, purchasedLand);
    if (gDef && placeCheck.ok) {
      const { sx, sy } = tileToScreen(hoverTile.gx, hoverTile.gy, originX, originY);
      const sprite = getSprite(gDef.asset, onAsyncImageLoad);
      if (sprite) {
        ctx.globalAlpha = 0.55;
        drawFittedSprite(ctx, sprite, sx, sy + TILE_H * 0.85, 1, gDef.offsetX ?? 0, gDef.offsetY ?? 0);
        ctx.globalAlpha = 1;
      }
    }
  }

  ctx.restore();
  return { originX, originY };
}
