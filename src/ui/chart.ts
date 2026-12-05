// A grafikon. uPlot: kb. 50 KB, canvas-alapú, ezer pontnál is simán fut régi gépen.

import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import { fmt, short } from './dom.ts';
import { liftColor } from '../core/color.ts';

export interface SeriesSpec {
  label: string;
  color: string;
  x: number[];
  y: number[];
}

export interface VLine {
  x: number;
  color: string;
  n: number; // a görbe sorszáma a diagramon (1-től): F1, F2, F3 …
  total: number; // hány görbe van a diagramon
  row: number; // egymás alá rendezett feliratokhoz
  y?: number; // ha ismert, a görbe ezen pontjára kör kerül
  series: number; // melyik görbéhez (spec.series sorszám) tartozik: a mentett képen a szín és a vonalstílus ebből jön
}

export interface LineSeg {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  series: number; // melyik görbéhez tartozik
}

export interface ChartSpec {
  series: SeriesSpec[];
  xLabel: string; // a vízszintes tengely felirata (név és mértékegység)
  xName: string; // a jelmagyarázat és a kurzor értéke ezt használja
  xUnit: string;
  yLabel: string;
  vlines: VLine[];
  segs: LineSeg[];
  showPoints: boolean;
  fill: boolean; // halvány kitöltés a görbe alatt (egyetlen görbénél)
}

/** „#2563a8” → „rgba(37,99,168,0.2)”. */
function rgba(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/** Az ekvivalenciapont alapértelmezett felirata. A {n} a görbe sorszáma (F1, F2, F3 …); egyetlen görbénél elmarad. */
export const DEFAULT_EQ_PREFIX = 'F{n} = ';

export function eqText(prefix: string, l: Pick<VLine, 'x' | 'n' | 'total'>, xUnit: string, decimals: number): string {
  const p = prefix.replace(/\{n\}/g, l.total > 1 ? String(l.n) : '');
  return `${p}${fmt(l.x, decimals)}${xUnit ? ' ' + xUnit : ''}`;
}

function theme() {
  const s = getComputedStyle(document.documentElement);
  const v = (name: string) => s.getPropertyValue(name).trim();
  return {
    ink: v('--ink'),
    soft: v('--ink-soft'),
    grid: v('--grid'),
    line: v('--line'),
    mark: v('--mark'),
    paper: v('--panel'),
    lift: Number(v('--series-lift')) || 0, // sötét, nagy kontrasztú témánál a görbék színe világosabb
    extra: Number(v('--series-extra')) || 0, // nagy kontrasztú témánál vastagabb vonal
    font: getComputedStyle(document.body).fontFamily,
  };
}

export class Chart {
  private u: uPlot | null = null;
  private spec: ChartSpec | null = null;
  private drawSpec: ChartSpec | null = null; // a témához igazított színekkel
  private host: HTMLElement;
  private lastW = 0;
  private lastH = 0;
  private raf = 0;

  constructor(host: HTMLElement) {
    this.host = host;
    new ResizeObserver(() => {
      cancelAnimationFrame(this.raf);
      this.raf = requestAnimationFrame(() => this.fit());
    }).observe(host);
  }

  update(spec: ChartSpec): void {
    this.destroy();
    this.spec = spec;
    if (spec.series.length === 0) return;

    const t = theme();
    const lc = (c: string) => liftColor(c, t.lift);
    const themed: ChartSpec = {
      ...spec,
      series: spec.series.map((x) => ({ ...x, color: lc(x.color) })),
      vlines: spec.vlines.map((x) => ({ ...x, color: lc(x.color) })),
      segs: spec.segs.map((x) => ({ ...x, color: lc(x.color) })),
    };
    this.drawSpec = themed;
    const axis = (label: string, size: number): uPlot.Axis => ({
      label,
      labelSize: 20,
      labelFont: `600 12.5px ${t.font}`,
      font: `12px ${t.font}`,
      stroke: t.soft,
      size,
      gap: 6,
      grid: { stroke: t.grid, width: 1 },
      border: { show: true, stroke: t.line, width: 1 },
      ticks: { show: true, stroke: t.line, width: 1, size: 5 },
      values: (_u: uPlot, vals: number[]) => vals.map((v) => (v == null ? '' : short(v))),
    });

    const opts: uPlot.Options = {
      width: Math.max(200, this.host.clientWidth),
      height: Math.max(160, this.host.clientHeight - 40),
      padding: [14, 18, 0, 0],
      scales: { x: { time: false } },
      axes: [axis(spec.xLabel, 44), axis(spec.yLabel, 70)],
      series: [
        { label: spec.xName, value: (_u: uPlot, v: number | null) => (v == null ? '' : `${short(v)}${spec.xUnit ? ' ' + spec.xUnit : ''}`) },
        ...themed.series.map(
          (s): uPlot.Series => ({
            label: s.label,
            stroke: s.color,
            width: (spec.series.length > 3 ? 2 : 2.5) + t.extra,
            spanGaps: true,
            fill: spec.fill
              ? (u: uPlot) => {
                  const { top, height } = u.bbox;
                  if (!Number.isFinite(top) || !Number.isFinite(height) || height <= 0) return rgba(s.color, 0.1); // az első kirajzolásnál még nincs méret
                  const g = u.ctx.createLinearGradient(0, top, 0, top + height);
                  g.addColorStop(0, rgba(s.color, 0.22));
                  g.addColorStop(1, rgba(s.color, 0.02));
                  return g;
                }
              : undefined,
            value: (_u: uPlot, v: number | null) => (v == null ? '–' : short(v)),
            points: { show: spec.showPoints, size: 6, width: 2, fill: t.paper, stroke: s.color },
          }),
        ),
      ],
      cursor: {
        drag: { x: true, y: true },
        points: { size: 9, width: 2, fill: (_u: uPlot, i: number) => themed.series[i - 1]?.color ?? t.ink, stroke: t.paper },
      },
      legend: { live: true },
      hooks: { draw: [(u: uPlot) => this.drawOverlays(u)] },
    };

    const data = uPlot.join(spec.series.map((s) => [s.x, s.y] as unknown as uPlot.AlignedData));
    this.u = new uPlot(opts, data, this.host);
    this.lastW = 0;
    this.fit();
  }

  destroy(): void {
    this.u?.destroy();
    this.u = null;
  }

  private fit(): void {
    if (!this.u) return;
    const legend = this.u.root.querySelector<HTMLElement>('.u-legend');
    const w = this.host.clientWidth;
    if (w < 50) return; // rejtett fülön nincs mit átméretezni
    const h = Math.max(140, this.host.clientHeight - (legend ? legend.offsetHeight : 0) - 2);
    if (w === this.lastW && h === this.lastH) return;
    this.lastW = w;
    this.lastH = h;
    this.u.setSize({ width: w, height: h });
  }

  /** Ekvivalenciapont-jelölők és illesztett egyenesek a grafikon fölé. */
  private drawOverlays(u: uPlot): void {
    if (!this.spec) return;
    const t = theme();
    paintOverlays(u, this.drawSpec ?? this.spec, { font: t.font, fontSize: 12, paper: t.paper, scale: 1, lines: true, labels: true, dots: true, fit: true, label: (l) => eqText(DEFAULT_EQ_PREFIX, l, this.spec?.xUnit ?? '', 3) });
  }

  /** A most látható diagram leírása (a mentési párbeszéd ebből dolgozik). */
  getSpec(): ChartSpec | null {
    return this.spec;
  }
}

export interface OverlayStyle {
  font: string; // betűcsalád
  fontSize: number; // CSS px
  paper: string; // a címkék és körök háttere
  scale: number; // vonalvastagság-szorzó
  lines: boolean; // ekvivalenciapont függőleges vonala
  labels: boolean; // „Ve = …” címke
  dots: boolean; // kör a görbén
  fit: boolean; // illesztett egyenesek
  label(l: VLine): string;
}

/** Ekvivalenciapontok és illesztett egyenesek rárajzolása egy uPlot-diagram vásznára (a képernyőn és a mentett képen is ez fut). */
export function paintOverlays(u: uPlot, spec: ChartSpec, o: OverlayStyle): void {
  const { ctx } = u;
  const { left, top, width, height } = u.bbox;
  const dpr = uPlot.pxRatio;

  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, width, height);
  ctx.clip();

  if (o.fit) {
    ctx.lineWidth = 1.5 * o.scale * dpr;
    ctx.setLineDash([5 * dpr, 4 * dpr]);
    for (const s of spec.segs) {
      ctx.strokeStyle = s.color;
      ctx.beginPath();
      ctx.moveTo(u.valToPos(s.x1, 'x', true), u.valToPos(s.y1, 'y', true));
      ctx.lineTo(u.valToPos(s.x2, 'x', true), u.valToPos(s.y2, 'y', true));
      ctx.stroke();
    }
  }

  ctx.setLineDash([]);
  ctx.font = `600 ${o.fontSize * dpr}px ${o.font}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left'; // a tengelyfeliratok után más igazítás maradhat a vásznon
  for (const l of spec.vlines) {
    const x = Math.round(u.valToPos(l.x, 'x', true));
    if (o.lines) {
      ctx.strokeStyle = l.color;
      ctx.lineWidth = 1.5 * o.scale * dpr;
      ctx.setLineDash([2 * dpr, 3 * dpr]);
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, top + height);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (o.dots && l.y !== undefined && Number.isFinite(l.y)) {
      const py = u.valToPos(l.y, 'y', true);
      ctx.fillStyle = l.color;
      ctx.strokeStyle = o.paper;
      ctx.lineWidth = 2 * dpr;
      ctx.beginPath();
      ctx.arc(x, py, (3 + o.fontSize / 6) * dpr, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    if (o.labels) {
      const text = o.label(l);
      const { w, h } = measureEqLabel(ctx, text, o, dpr);
      const p = eqLabelOrigin(x, l.row, w, h, u.bbox, dpr);
      drawEqLabel(ctx, text, p.x, p.y, w, h, l.color, o, dpr);
    }
  }
  ctx.restore();
}

export interface LabelStyle {
  font: string; // betűcsalád
  fontSize: number; // CSS px
  paper: string; // a címke háttere
}

/** A címke elején látszó vonalminta (a görbe színe és szaggatása); nélküle egy tömör színes csík jelzi a színt. */
export interface LabelSwatch {
  w: number; // a minta hossza
  dash: number[]; // üres = folytonos
  lw: number; // vonalvastagság
}

/** Az ekvivalenciapont-címke mérete (a megadott képpont-arány szerint: a vászon képpontjában). */
export function measureEqLabel(ctx: CanvasRenderingContext2D, text: string, s: LabelStyle, dpr: number, sw?: LabelSwatch): { w: number; h: number } {
  ctx.font = `600 ${s.fontSize * dpr}px ${s.font}`;
  const extra = sw ? sw.w + 6 * dpr : 0; // a minta és a szöveg közti rés is
  return { w: ctx.measureText(text).width + 10 * dpr + extra, h: (s.fontSize + 5) * dpr };
}

/** Az alapértelmezett hely: a függőleges vonal mellett, fent, egymás alatt; ne lógjon ki jobbra. */
export function eqLabelOrigin(x: number, row: number, w: number, h: number, box: { left: number; top: number; width: number; height: number }, dpr: number): { x: number; y: number } {
  const tx = x + 6 * dpr + w > box.left + box.width ? x - 6 * dpr - w : x + 6 * dpr;
  const ty = box.top + 6 * dpr + row * (h + 4 * dpr);
  return { x: tx, y: ty };
}

/** Címke: tömör hátterű, színes szélű, hogy a görbe ne vágjon bele. */
export function drawEqLabel(ctx: CanvasRenderingContext2D, text: string, tx: number, ty: number, w: number, h: number, color: string, s: LabelStyle, dpr: number, sw?: LabelSwatch): void {
  ctx.save();
  ctx.setLineDash([]);
  ctx.font = `600 ${s.fontSize * dpr}px ${s.font}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = s.paper;
  ctx.fillRect(tx, ty, w, h);
  ctx.fillStyle = color;
  let textX = tx + 7 * dpr;
  if (sw) {
    // vonalminta: ugyanaz a szín és szaggatás, mint a görbén, hogy fekete-fehér nyomtatásban is azonosítható legyen
    ctx.strokeStyle = color;
    ctx.lineWidth = sw.lw * dpr;
    ctx.setLineDash(sw.dash.map((d) => d * dpr));
    ctx.beginPath();
    ctx.moveTo(tx + 5 * dpr, ty + h / 2);
    ctx.lineTo(tx + 5 * dpr + sw.w, ty + h / 2);
    ctx.stroke();
    ctx.setLineDash([]);
    textX = tx + 5 * dpr + sw.w + 6 * dpr;
  } else {
    ctx.fillRect(tx, ty, 3 * dpr, h);
  }
  ctx.fillText(text, textX, ty + h / 2 + dpr * 0.5);
  ctx.restore();
}
