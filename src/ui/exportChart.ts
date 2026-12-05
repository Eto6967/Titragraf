// A diagram képként mentése: a képernyőn látott diagram egy külön, a képernyőn kívüli uPlot-példányon újra kirajzolódik
// a megadott méretben és beállításokkal (szín, szöveg, jelmagyarázat, tengelytartomány ...), majd cím és jelmagyarázat kerül mellé.

import uPlot from 'uplot';
import type { ChartSpec } from './chart.ts';
import { DEFAULT_EQ_PREFIX, drawEqLabel, eqLabelOrigin, eqText, measureEqLabel, paintOverlays } from './chart.ts';
import type { LabelSwatch } from './chart.ts';
import { short } from './dom.ts';

export type Background = 'white' | 'transparent' | 'dark';
export type EqPlace = 'top' | 'dot' | 'out'; // az ekvivalenciapont felirata: a vonal tetején / a jelölő kör mellett / automatikusan a görbétől távol, vonallal kihúzva
export type LegendPos = 'none' | 'tr' | 'tl' | 'br' | 'bl' | 'below';

export interface ExportOptions {
  width: number; // a kép szélessége, képpont
  height: number;
  fontSize: number; // a tengelyfeliratok és címkék betűmérete, px
  lineWidth: number; // a görbék vonalvastagsága, px
  background: Background;
  title: string;
  showTitle: boolean;
  xLabel: string;
  yLabel: string;
  legend: LegendPos;
  grid: boolean;
  fill: boolean; // halvány kitöltés a görbe alatt (egyetlen görbénél)
  points: boolean;
  dashes: boolean; // a görbék eltérő vonalstílusa (fekete-fehér nyomtatáshoz)
  eqLines: boolean;
  eqLabels: boolean;
  eqDots: boolean;
  fitLines: boolean;
  eqPrefix: string;
  eqDecimals: number;
  eqPlace: EqPlace;
  legendOffset: [number, number]; // a húzással odébb tett jelmagyarázat: eltolás a rajzterület szélességének/magasságának törtrészében
  eqOffsets: Record<number, [number, number]>; // a húzással odébb tett feliratok: a vonal sorszáma → eltolás a rajzterület szélességének/magasságának törtrészében
  xMin: number | null; // null = automatikus
  xMax: number | null;
  yMin: number | null;
  yMax: number | null;
  series: { label: string; color: string }[]; // a spec.series sorrendjében
}

export const MIN_SIDE = 300;
export const MAX_SIDE = 6000;

const DASHES: number[][] = [[], [10, 5], [2, 4], [10, 4, 2, 4], [4, 4]];

/** Az i. görbe szaggatási mintája (üres = folytonos); a görbén és a jelmagyarázatban is ez látszik. */
function dashFor(o: ExportOptions, i: number): number[] {
  return o.dashes ? DASHES[i % DASHES.length].map((d) => d * Math.max(1, o.lineWidth / 2.5)) : [];
}

function palette(bg: Background) {
  return bg === 'dark'
    ? { paper: '#19212a', ink: '#dce6ee', soft: '#93a6b6', grid: '#2c3945', line: '#4b5d6c' }
    : { paper: '#ffffff', ink: '#1d2a36', soft: '#54677a', grid: '#e3e8ed', line: '#b3bfca' };
}

/** „#2563a8” → „rgba(37,99,168,0.2)”. */
function rgba(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export function defaultExportOptions(spec: ChartSpec, title: string): ExportOptions {
  return {
    width: 1200,
    height: 750,
    fontSize: 14,
    lineWidth: 2.5,
    background: 'white',
    title,
    showTitle: title !== '',
    xLabel: spec.xLabel,
    yLabel: spec.yLabel,
    legend: spec.series.length > 1 ? 'tr' : 'none',
    grid: true,
    fill: spec.fill,
    points: spec.showPoints,
    dashes: false,
    eqLines: true,
    eqLabels: true,
    eqDots: true,
    fitLines: true,
    eqPrefix: DEFAULT_EQ_PREFIX,
    eqDecimals: 3,
    eqPlace: 'top',
    legendOffset: [0, 0],
    eqOffsets: {},
    xMin: null,
    xMax: null,
    yMin: null,
    yMax: null,
    series: spec.series.map((s) => ({ label: s.label, color: s.color })),
  };
}

const frame = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => r()));

/** Jelmagyarázat-elemek sorokba tördelése a megadott szélességben. */
function legendRows(c: CanvasRenderingContext2D, labels: string[], maxW: number, swatch: number, gap: number): number[][] {
  const rows: number[][] = [[]];
  let w = 0;
  labels.forEach((l, i) => {
    const iw = swatch + 8 + c.measureText(l).width;
    const row = rows[rows.length - 1];
    if (row.length > 0 && w + gap + iw > maxW) {
      rows.push([i]);
      w = iw;
    } else {
      row.push(i);
      w += (row.length > 1 ? gap : 0) + iw;
    }
  });
  return rows;
}

/** Egy ekvivalenciapont-felirat alapértelmezett helye a kész képen (a kép képpontjában). */
export interface EqLabelBox {
  i: number; // a spec.vlines sorszáma
  text: string;
  color: string;
  swatch: LabelSwatch;
  vx: number; // a függőleges vonal helye a képen
  dot?: { x: number; y: number; r: number }; // a görbén lévő pont (ha ismert); r = a jelölő kör sugara, 0, ha nincs kör
  w: number;
  h: number;
  x: number;
  y: number;
}

/** A kirajzolt diagram a feliratok nélkül, + amit a feliratok odarajzolásához tudni kell. */
export interface ChartRender {
  base: HTMLCanvasElement;
  plot: { x: number; y: number; w: number; h: number }; // a rajzterület a képen: a feliratok ezen belül mozoghatnak
  labels: EqLabelBox[];
  legend: { x: number; y: number; w: number; h: number; paint(c: CanvasRenderingContext2D, x: number, y: number): void } | null; // a diagramon belüli (nem „alatta” lévő) jelmagyarázat alapértelmezett helye
  font: string;
  fontSize: number;
  paper: string;
}

/** Egy felirat vagy a jelmagyarázat végleges helye (húzáshoz és a találat vizsgálatához). Az i = LEGEND_ID a jelmagyarázat. */
export interface PlacedLabel {
  i: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export const LEGEND_ID = -1;

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

function parseHex(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * A feliratokat a görbétől távol, szabad helyre teszi (a jelölő kör körül keres): a már kirajzolt alapkép képpontjait nézi,
 * így azt is látja, ahol a görbe, az illesztett egyenes vagy egy másik vonal fut. A feliratot ezután vonal köti a ponthoz.
 */
function placeOut(c: CanvasRenderingContext2D, boxes: EqLabelBox[], plot: ChartRender['plot'], avoid: { x: number; y: number; w: number; h: number }[], pal: { paper: string; grid: string }, fs: number): void {
  const paper = parseHex(pal.paper);
  const grid = parseHex(pal.grid);
  const ink = (x: number, y: number, w: number, h: number): number => {
    const d = c.getImageData(Math.floor(x), Math.floor(y), Math.ceil(w), Math.ceil(h)).data;
    let n = 0;
    for (let p = 0; p < d.length; p += 4) {
      if (d[p + 3] < 40) continue; // átlátszó háttér
      const dp = Math.abs(d[p] - paper[0]) + Math.abs(d[p + 1] - paper[1]) + Math.abs(d[p + 2] - paper[2]);
      const dg = Math.abs(d[p] - grid[0]) + Math.abs(d[p + 1] - grid[1]) + Math.abs(d[p + 2] - grid[2]);
      if (dp > 90 && dg > 60) n++; // se nem háttér, se nem rács: görbe, vonal, szöveg
    }
    return n;
  };
  const hits = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): boolean =>
    a.x < b.x + b.w + 3 && b.x < a.x + a.w + 3 && a.y < b.y + b.h + 3 && b.y < a.y + a.h + 3;
  const unit = fs / 14;
  const dirs: [number, number][] = [[1, 0], [1, 1], [1, -1], [0, 1], [0, -1], [-1, 0], [-1, 1], [-1, -1]];
  const placed: { x: number; y: number; w: number; h: number }[] = [...avoid];
  for (const b of boxes) {
    if (!b.dot) continue; // nincs pont, amihez kihúzhatnánk: marad az alapértelmezett hely
    let best: { x: number; y: number; score: number } | null = null;
    for (const base of [16, 36, 64, 100, 150, 220]) {
      const d = b.dot.r + base * unit;
      for (const [dx, dy] of dirs) {
        const x = dx > 0 ? b.dot.x + d : dx < 0 ? b.dot.x - d - b.w : b.dot.x - b.w / 2;
        const y = dy > 0 ? b.dot.y + d : dy < 0 ? b.dot.y - d - b.h : b.dot.y - b.h / 2;
        if (x < plot.x || y < plot.y || x + b.w > plot.x + plot.w || y + b.h > plot.y + plot.h) continue; // csak a rajzterületen belül
        const box = { x, y, w: b.w, h: b.h };
        const score = ink(x, y, b.w, b.h) + (placed.some((q) => hits(box, q)) ? 5000 : 0) + d * 0.3 + (dx < 0 ? 4 : 0);
        if (!best || score < best.score) best = { x, y, score };
      }
    }
    if (best) {
      b.x = best.x;
      b.y = best.y;
    }
    placed.push({ x: b.x, y: b.y, w: b.w, h: b.h });
  }
}

/** Ha két felirat fedi egymást (a jelölő körök közel vannak), a lejjebb lévőt addig toljuk le, amíg elválnak. */
function spreadLabels(boxes: EqLabelBox[]): void {
  const placed: EqLabelBox[] = [];
  for (const b of [...boxes].sort((a, c) => a.y - c.y || a.i - c.i)) {
    for (let guard = 0; guard < boxes.length + 1; guard++) {
      const hit = placed.find((q) => b.x < q.x + q.w + 2 && q.x < b.x + b.w + 2 && b.y < q.y + q.h + 2 && q.y < b.y + b.h + 2);
      if (!hit) break;
      b.y = hit.y + hit.h + 2;
    }
    placed.push(b);
  }
}

/** A diagram kirajzolása; az ekvivalenciapont-feliratok nélkül, azokat a composeChart teszi rá (így húzás közben nem kell újrarajzolni az egészet). */
export async function renderChart(specIn: ChartSpec, o: ExportOptions): Promise<ChartRender> {
  // az oldalt átállított görbeszín az ekvivalenciapont jelöléseire (vonal, kör, felirat, illesztett egyenes) is érvényes
  const colorOf = (i: number, fallback: string): string => o.series[i]?.color ?? fallback;
  const spec: ChartSpec = {
    ...specIn,
    vlines: specIn.vlines.map((l) => ({ ...l, color: colorOf(l.series, l.color) })),
    segs: specIn.segs.map((g) => ({ ...g, color: colorOf(g.series, g.color) })),
  };
  const W = Math.round(Math.min(MAX_SIDE, Math.max(MIN_SIDE, o.width)));
  const H = Math.round(Math.min(MAX_SIDE, Math.max(MIN_SIDE, o.height)));
  const pal = palette(o.background);
  const font = getComputedStyle(document.body).fontFamily;
  const fs = o.fontSize;
  const labels = o.series.map((s, i) => s.label || spec.series[i]?.label || '');

  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  const c = out.getContext('2d', { willReadFrequently: o.eqPlace === 'out' }); // az automatikus elhelyezés képpontokat olvas vissza
  if (!c) throw new Error('A vászon nem hozható létre.');

  // elrendezés: fent a cím, lent (ha kell) a jelmagyarázat, középen a diagram
  const titleFs = Math.round(fs * 1.4);
  const titleH = o.showTitle && o.title.trim() ? Math.round(titleFs * 1.5 + 12) : 0;
  c.font = `${fs}px ${font}`;
  // szaggatott görbéknél hosszabb a jelmagyarázat mintája, hogy a vonalstílus jól látszódjon
  const sw = o.dashes && spec.series.length > 1 ? Math.round(36 * Math.max(1, o.lineWidth / 2.5)) : 22;
  const rows = o.legend === 'below' ? legendRows(c, labels, W - 40, sw, 22) : [];
  const rowH = Math.round(fs * 1.6);
  const belowH = rows.length > 0 ? rows.length * rowH + 14 : 0;
  const plotW = W;
  const plotH = Math.max(120, H - titleH - belowH);

  // a diagram vászna egy, a képernyőn kívüli elemen
  const host = document.createElement('div');
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${plotW}px;height:${plotH}px;pointer-events:none`;
  document.body.append(host);
  let u: uPlot | null = null;
  let plot = { x: 0, y: titleH, w: plotW, h: plotH };
  let legendBox: ChartRender['legend'] = null;
  const eqBoxes: EqLabelBox[] = [];
  try {
    const axis = (label: string, size: number): uPlot.Axis => ({
      label: label || undefined,
      labelSize: label ? Math.round(fs * 1.6) : 0,
      labelFont: `600 ${fs + 0.5}px ${font}`,
      font: `${fs}px ${font}`,
      stroke: pal.soft,
      size,
      gap: 6,
      grid: { show: o.grid, stroke: pal.grid, width: 1 },
      border: { show: true, stroke: pal.line, width: 1 },
      ticks: { show: true, stroke: pal.line, width: 1, size: 5 },
      values: (_u: uPlot, vals: number[]) => vals.map((v) => (v == null ? '' : short(v))),
    });

    const range = (min: number | null, max: number | null, pad: boolean): uPlot.Scale.Range | undefined => {
      if (min === null && max === null) return undefined; // automatikus
      return (_u: uPlot, dmin: number, dmax: number): uPlot.Range.MinMax => {
        const auto: [number, number] = pad ? (uPlot.rangeNum(dmin, dmax, 0.1, true) as [number, number]) : [dmin, dmax];
        const lo = min ?? auto[0];
        const hi = max ?? auto[1];
        return hi > lo ? [lo, hi] : [lo, lo + 1];
      };
    };

    const opts: uPlot.Options = {
      width: plotW,
      height: plotH,
      padding: [Math.round(fs), Math.round(fs * 1.4), 0, 0],
      scales: { x: { time: false, range: range(o.xMin, o.xMax, false) }, y: { range: range(o.yMin, o.yMax, true) } },
      axes: [axis(o.xLabel, Math.round(fs * 2.2 + (o.xLabel ? fs * 1.6 : 0))), axis(o.yLabel, Math.round(fs * 4.2 + (o.yLabel ? fs * 1.6 : 0)))],
      legend: { show: false },
      cursor: { show: false },
      select: { show: false, left: 0, top: 0, width: 0, height: 0 },
      series: [
        {},
        ...spec.series.map(
          (s, i): uPlot.Series => {
            const color = o.series[i]?.color ?? s.color;
            return {
              label: labels[i],
              stroke: color,
              width: o.lineWidth,
              dash: o.dashes ? dashFor(o, i) : undefined,
              spanGaps: true,
              fill:
                o.fill && spec.series.length === 1
                  ? (pu: uPlot) => {
                      const { top, height } = pu.bbox;
                      if (!Number.isFinite(top) || !Number.isFinite(height) || height <= 0) return rgba(color, 0.1);
                      const g = pu.ctx.createLinearGradient(0, top, 0, top + height);
                      g.addColorStop(0, rgba(color, 0.22));
                      g.addColorStop(1, rgba(color, 0.02));
                      return g;
                    }
                  : undefined,
              points: { show: o.points, size: 5 + o.lineWidth * 1.2, width: 2, fill: pal.paper, stroke: color },
            };
          },
        ),
      ],
      hooks: {
        draw: [
          (pu: uPlot) =>
            paintOverlays(pu, spec, {
              font,
              fontSize: fs,
              paper: pal.paper,
              scale: o.lineWidth / 2.5,
              lines: o.eqLines,
              labels: false, // a feliratokat a composeChart rajzolja, hogy mozgathatók legyenek
              dots: o.eqDots,
              fit: o.fitLines,
              label: (l) => eqText(o.eqPrefix, l, spec.xUnit, o.eqDecimals),
            }),
        ],
      },
    };
    const data = uPlot.join(spec.series.map((s) => [s.x, s.y] as unknown as uPlot.AlignedData));
    u = new uPlot(opts, data, host);
    await frame(); // az uPlot a rajzolást késleltetve végzi
    await frame();

    // háttér, cím, diagram
    if (o.background !== 'transparent') {
      c.fillStyle = pal.paper;
      c.fillRect(0, 0, W, H);
    }
    if (titleH > 0) {
      c.fillStyle = pal.ink;
      c.font = `700 ${titleFs}px ${font}`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(o.title.trim(), W / 2, titleH / 2 + 2, W - 24);
    }
    c.drawImage(u.ctx.canvas, 0, titleH, plotW, plotH);

    // a rajzterület a képen (a vászon képpontjából a kép képpontjába)
    const k = plotW / (u.ctx.canvas.width || plotW);
    const bb = u.bbox;
    plot = { x: bb.left * k, y: bb.top * k + titleH, w: bb.width * k, h: bb.height * k };

    // jelmagyarázat
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.font = `${fs}px ${font}`;
    const swatch = (x: number, y: number, i: number): void => {
      c.save();
      c.strokeStyle = o.series[i]?.color ?? spec.series[i].color;
      c.lineWidth = o.lineWidth;
      c.setLineDash(dashFor(o, i)); // ugyanaz a minta, mint a görbén
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + sw, y);
      c.stroke();
      c.restore();
    };
    if (o.legend === 'below') {
      rows.forEach((row, ri) => {
        const widths = row.map((i) => sw + 8 + c.measureText(labels[i]).width);
        const total = widths.reduce((a, b) => a + b, 0) + 22 * (row.length - 1);
        let x = (W - total) / 2;
        const y = titleH + plotH + 8 + ri * rowH + rowH / 2;
        row.forEach((i, k) => {
          swatch(x, y, i);
          c.fillStyle = pal.ink;
          c.fillText(labels[i], x + sw + 8, y);
          x += widths[k] + 22;
        });
      });
    } else if (o.legend !== 'none' && spec.series.length > 0) {
      const lineH = Math.round(fs * 1.55);
      const widest = Math.max(...labels.map((l) => c.measureText(l).width));
      const boxW = widest + sw + 30;
      const boxH = spec.series.length * lineH + 12;
      const bx = o.legend.endsWith('r') ? plot.x + plot.w - boxW - 10 : plot.x + 10;
      const by = o.legend.startsWith('t') ? plot.y + 10 : plot.y + plot.h - boxH - 10;
      // a doboz nem az alapképre kerül, hanem a composeChart rajzolja, hogy húzni lehessen
      const paint = (cc: CanvasRenderingContext2D, x0: number, y0: number): void => {
        cc.save();
        cc.textAlign = 'left';
        cc.textBaseline = 'middle';
        cc.font = `${fs}px ${font}`;
        cc.globalAlpha = 0.92;
        cc.fillStyle = pal.paper;
        cc.fillRect(x0, y0, boxW, boxH);
        cc.globalAlpha = 1;
        cc.strokeStyle = pal.line;
        cc.lineWidth = 1;
        cc.strokeRect(x0 + 0.5, y0 + 0.5, boxW, boxH);
        spec.series.forEach((_s, i) => {
          const y = y0 + 6 + i * lineH + lineH / 2;
          cc.save();
          cc.strokeStyle = o.series[i]?.color ?? spec.series[i].color;
          cc.lineWidth = o.lineWidth;
          cc.setLineDash(dashFor(o, i)); // ugyanaz a minta, mint a görbén
          cc.beginPath();
          cc.moveTo(x0 + 10, y);
          cc.lineTo(x0 + 10 + sw, y);
          cc.stroke();
          cc.restore();
          cc.fillStyle = pal.ink;
          cc.fillText(labels[i], x0 + 10 + sw + 8, y);
        });
        cc.restore();
      };
      legendBox = { x: bx, y: by, w: boxW, h: boxH, paint };
    }

    // az ekvivalenciapont-feliratok alapértelmezett helye (a kép képpontjában)
    const sx = u.scales.x;
    const style = { font, fontSize: fs, paper: pal.paper };
    const area = { left: plot.x, top: plot.y, width: plot.w, height: plot.h };
    const swW = Math.round((o.dashes && spec.series.length > 1 ? 36 : 22) * Math.max(1, o.lineWidth / 2.5));
    const dotR = 3 + fs / 6;
    spec.vlines.forEach((l, i) => {
      if ((sx.min != null && l.x < sx.min) || (sx.max != null && l.x > sx.max)) return; // a látható tartományon kívül nincs felirat
      const text = eqText(o.eqPrefix, l, spec.xUnit, o.eqDecimals);
      const swatch: LabelSwatch = { w: swW, dash: dashFor(o, l.series), lw: o.lineWidth };
      const { w, h } = measureEqLabel(c, text, style, 1, swatch);
      const px = Math.round(u!.valToPos(l.x, 'x', true)) * k;
      const dot = l.y !== undefined && Number.isFinite(l.y) ? { x: px, y: u!.valToPos(l.y, 'y', true) * k + titleH, r: o.eqDots ? dotR : 0 } : undefined;
      let p = eqLabelOrigin(px, l.row, w, h, area, 1); // alapértelmezés: a vonal tetején, egymás alatt
      if (o.eqPlace !== 'top' && dot) {
        // a görbén lévő jelölő kör mellett, jobbra; ha nem fér ki, balra
        const right = px + dotR + 6 + w <= area.left + area.width;
        p = { x: right ? px + dotR + 6 : px - dotR - 6 - w, y: dot.y - h / 2 };
      }
      eqBoxes.push({ i, text, color: l.color, swatch, vx: px, dot, w, h, x: p.x, y: p.y });
    });
    if (o.eqPlace === 'dot') spreadLabels(eqBoxes); // az egymást takaró feliratok szétkerülnek
    if (o.eqPlace === 'out') {
      const avoid: { x: number; y: number; w: number; h: number }[] = [];
      if (legendBox) {
        const [dx, dy] = o.legendOffset;
        avoid.push({
          x: clamp(legendBox.x + dx * plot.w, plot.x, plot.x + plot.w - legendBox.w),
          y: clamp(legendBox.y + dy * plot.h, plot.y, plot.y + plot.h - legendBox.h),
          w: legendBox.w,
          h: legendBox.h,
        });
      }
      placeOut(c, eqBoxes, plot, avoid, pal, fs);
    }
  } finally {
    u?.destroy();
    host.remove();
  }
  return { base: out, plot, labels: eqBoxes, legend: legendBox, font, fontSize: fs, paper: pal.paper };
}

/** Ráteszi a jelmagyarázatot és a feliratokat az alapképre (az o.legendOffset és o.eqOffsets szerinti helyen), és visszaadja a végleges helyüket. A target megadásakor abba rajzol. */
export function composeChart(r: ChartRender, o: ExportOptions, target?: HTMLCanvasElement): { canvas: HTMLCanvasElement; boxes: PlacedLabel[] } {
  const canvas = target ?? document.createElement('canvas');
  if (canvas.width !== r.base.width) canvas.width = r.base.width;
  if (canvas.height !== r.base.height) canvas.height = r.base.height;
  const c = canvas.getContext('2d');
  if (!c) throw new Error('A vászon nem hozható létre.');
  c.clearRect(0, 0, canvas.width, canvas.height);
  c.drawImage(r.base, 0, 0);
  const boxes: PlacedLabel[] = [];
  if (r.legend) {
    const [dx, dy] = o.legendOffset;
    const x = clamp(r.legend.x + dx * r.plot.w, r.plot.x, r.plot.x + r.plot.w - r.legend.w);
    const y = clamp(r.legend.y + dy * r.plot.h, r.plot.y, r.plot.y + r.plot.h - r.legend.h);
    r.legend.paint(c, x, y);
    boxes.push({ i: LEGEND_ID, x, y, w: r.legend.w, h: r.legend.h });
  }
  if (o.eqLabels) {
    const placed = r.labels.map((l) => {
      const [dx, dy] = o.eqOffsets[l.i] ?? [0, 0];
      return { l, x: clamp(l.x + dx * r.plot.w, r.plot.x, r.plot.x + r.plot.w - l.w), y: clamp(l.y + dy * r.plot.h, r.plot.y, r.plot.y + r.plot.h - l.h) };
    });
    // vezetővonal: ha a felirat nem a pont mellett van, vonal köti hozzá (a jelölő körhöz, a „vonal tetején” módban a függőleges vonalhoz)
    c.save();
    c.lineWidth = Math.max(1, o.lineWidth * 0.5);
    c.setLineDash([]);
    for (const { l, x, y } of placed) {
      const toDot = o.eqPlace !== 'top' && l.dot;
      const tx = toDot ? l.dot!.x : l.vx;
      const ty = toDot ? l.dot!.y : clamp(y + l.h / 2, r.plot.y, r.plot.y + r.plot.h);
      const sx = clamp(tx, x, x + l.w);
      const sy = clamp(ty, y, y + l.h);
      const dist = Math.hypot(sx - tx, sy - ty);
      const rad = toDot ? l.dot!.r : 0;
      if (dist - rad <= 8) continue; // a pont mellett van, nem kell vonal
      const ux = (sx - tx) / dist;
      const uy = (sy - ty) / dist;
      c.strokeStyle = l.color;
      c.beginPath();
      c.moveTo(sx, sy);
      c.lineTo(tx + ux * (rad + 1.5), ty + uy * (rad + 1.5));
      c.stroke();
    }
    c.restore();
    for (const { l, x, y } of placed) {
      drawEqLabel(c, l.text, x, y, l.w, l.h, l.color, r, 1, l.swatch);
      boxes.push({ i: l.i, x, y, w: l.w, h: l.h });
    }
  }
  return { canvas, boxes };
}

/** Az i. feliratot a megadott helyre teszi (a rajzterületen belülre vágva), az eltolást az offsets-be írja. */
export function moveLabel(r: ChartRender, offsets: ExportOptions['eqOffsets'], i: number, x: number, y: number): void {
  const l = r.labels.find((b) => b.i === i);
  if (!l || r.plot.w <= 0 || r.plot.h <= 0) return;
  const cx = clamp(x, r.plot.x, r.plot.x + r.plot.w - l.w);
  const cy = clamp(y, r.plot.y, r.plot.y + r.plot.h - l.h);
  offsets[i] = [(cx - l.x) / r.plot.w, (cy - l.y) / r.plot.h];
}

/** A jelmagyarázatot a megadott helyre teszi (a rajzterületen belülre vágva); az új eltolást adja vissza. */
export function moveLegend(r: ChartRender, x: number, y: number): [number, number] | null {
  const l = r.legend;
  if (!l || r.plot.w <= 0 || r.plot.h <= 0) return null;
  const cx = clamp(x, r.plot.x, r.plot.x + r.plot.w - l.w);
  const cy = clamp(y, r.plot.y, r.plot.y + r.plot.h - l.h);
  return [(cx - l.x) / r.plot.w, (cy - l.y) / r.plot.h];
}

export async function renderChartCanvas(spec: ChartSpec, o: ExportOptions): Promise<HTMLCanvasElement> {
  return composeChart(await renderChart(spec, o), o).canvas;
}

export async function canvasToPng(canvas: HTMLCanvasElement): Promise<Uint8Array | null> {
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}
