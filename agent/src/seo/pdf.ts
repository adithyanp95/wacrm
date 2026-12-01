// SEO Researcher: a phone-sized PDF for the business owner. Big type,
// one idea per section, no jargon. English only (pdfkit's built-in
// Helvetica covers Latin text; other scripts in names are dropped).

import PDFDocument from 'pdfkit';
import type { ReportText, Research } from './findings.js';
import type { Listing } from './research.js';

const W = 360;
const H = 640;
const M = 22;
const INK = '#1f2328';
const MUTED = '#5f6b76';
const BRAND = '#0b6e4f';
const GOOD = '#1a7f37';
const OK = '#bf8700';
const BAD = '#cf222e';
const PALE = '#f3f5f7';

/** Text Helvetica can draw: smart quotes and dashes simplified, other scripts dropped. */
export function pdfText(s: string | null | undefined): string {
  return (s ?? '')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/★/g, '*')
    .replace(/…/g, '...')
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

export function positionColour(p: number | null): string {
  if (p === null) return BAD;
  if (p <= 3) return GOOD;
  if (p <= 10) return OK;
  return BAD;
}

export interface PdfOptions {
  brand: string;
  /** e.g. "WhatsApp +91 …" — shown in the footer. */
  contact?: string | null;
  now?: Date;
}

export async function renderReportPdf(r: Research, text: ReportText, opts: PdfOptions): Promise<Buffer> {
  const doc = new PDFDocument({ size: [W, H], margins: { top: M, bottom: M, left: M, right: M }, info: { Title: pdfText(`${r.business.name ?? 'Business'} on Google`), Author: opts.brand } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const inner = W - 2 * M;
  const space = (h: number) => {
    if (doc.y + h > H - M) doc.addPage();
  };
  const heading = (t: string) => {
    space(60);
    doc.moveDown(0.8).font('Helvetica-Bold').fontSize(15).fillColor(BRAND).text(pdfText(t), M, doc.y, { width: inner });
    doc.moveDown(0.3).fillColor(INK);
  };
  const body = (t: string, size = 12, colour = INK) =>
    doc.font('Helvetica').fontSize(size).fillColor(colour).text(pdfText(t), M, doc.y, { width: inner, lineGap: 2 });

  const b = r.business;
  const date = (opts.now ?? new Date()).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });

  // Cover: brand, business, headline.
  doc.rect(0, 0, W, 6).fill(BRAND);
  doc.font('Helvetica-Bold').fontSize(10).fillColor(BRAND).text(pdfText(opts.brand).toUpperCase(), M, M, { characterSpacing: 1 });
  doc.moveDown(0.6).font('Helvetica-Bold').fontSize(22).fillColor(INK).text(pdfText(b.name ?? 'Your business'), { width: inner });
  body(`How you look on Google - ${date}`, 11, MUTED);
  doc.moveDown(0.6);
  const hy = doc.y;
  doc.font('Helvetica-Bold').fontSize(15);
  const hh = doc.heightOfString(pdfText(text.headline), { width: inner - 24 }) + 22;
  doc.roundedRect(M, hy, inner, hh, 8).fill(PALE);
  doc.fillColor(INK).text(pdfText(text.headline), M + 12, hy + 11, { width: inner - 24 });
  doc.y = hy + hh;

  // Profile card.
  heading('Your Google profile');
  const facts: [string, string, boolean][] = [
    ['Rating', b.rating !== null ? `${b.rating} / 5` : 'No rating yet', b.rating !== null && b.rating >= 4.3],
    ['Reviews', String(b.reviews ?? 0), (b.reviews ?? 0) >= 50],
    ['Photos', b.photos >= 10 ? '10 or more' : String(b.photos), b.photos >= 10],
    ['Website', b.website ? 'Yes' : 'Missing', !!b.website],
    ['Opening hours', b.hoursSet ? 'Yes' : 'Missing', b.hoursSet],
  ];
  for (const [label, value, good] of facts) {
    space(26);
    const y = doc.y;
    doc.font('Helvetica').fontSize(12).fillColor(MUTED).text(label, M, y, { width: inner / 2 });
    doc.font('Helvetica-Bold').fillColor(good ? GOOD : BAD).text(pdfText(value), M + inner / 2, y, { width: inner / 2, align: 'right' });
    doc.y = y + 22;
    doc.moveTo(M, doc.y - 5).lineTo(W - M, doc.y - 5).lineWidth(0.5).strokeColor('#e3e6e8').stroke();
  }

  // Where they show.
  if (r.keyword) {
    heading('When people near you search');
    if (r.depth === 'deep' && r.keywords.length) {
      body(`Each square is a spot about ${r.grid.spacingKm} km apart. The middle square is your shop. The number is where you show in Google Maps from that spot.`, 10.5, MUTED);
      for (const g of r.keywords) {
        const size = r.grid.size;
        const cell = Math.min(54, (inner - 20) / size);
        space(cell * size + 50);
        doc.moveDown(0.5).font('Helvetica-Bold').fontSize(12.5).fillColor(INK).text(pdfText(`"${g.keyword}"`), M, doc.y);
        const top = doc.y + 6;
        const left = M + (inner - cell * size) / 2;
        for (const c of g.cells) {
          const x = left + c.col * cell;
          const y = top + c.row * cell;
          doc.roundedRect(x + 2, y + 2, cell - 4, cell - 4, 6).fill(positionColour(c.position));
          const label = c.position === null ? '20+' : String(c.position);
          doc.font('Helvetica-Bold').fontSize(16).fillColor('#ffffff').text(label, x, y + cell / 2 - 8, { width: cell, align: 'center' });
          if (c.row === (size - 1) / 2 && c.col === (size - 1) / 2) {
            doc.roundedRect(x + 2, y + 2, cell - 4, cell - 4, 6).lineWidth(2.5).strokeColor(INK).stroke();
          }
        }
        doc.y = top + cell * size + 4;
        const s = g.summary;
        body(`In the first 3 at ${s.inTop3} of ${s.total} spots.`, 11, MUTED);
      }
      space(20);
      doc.moveDown(0.4).font('Helvetica').fontSize(10);
      const ly = doc.y;
      ([[GOOD, '1-3'], [OK, '4-10'], [BAD, '11 or lower']] as const).forEach(([col, lab], i) => {
        const x = M + i * 100;
        doc.roundedRect(x, ly, 12, 12, 3).fill(col);
        doc.fillColor(MUTED).text(lab, x + 16, ly + 1);
      });
      doc.y = ly + 18;
    } else {
      body(
        r.position === null
          ? `Searching "${r.keyword}" at your shop, you are not in the first ${r.resultsCount} places on Google Maps.`
          : `Searching "${r.keyword}" at your shop, you show number ${r.position} on Google Maps.`,
        13,
      );
    }
  }

  // Who shows first.
  const rivals: Listing[] = r.depth === 'deep' && r.competitors.length ? r.competitors : r.top3;
  if (rivals.length) {
    heading(r.depth === 'deep' ? 'Who shows up before you most often' : 'Who shows up first');
    const rows: { name: string; rating: string; reviews: string; you: boolean }[] = [
      ...rivals.map((l) => ({ name: l.name ?? 'Unnamed place', rating: l.rating !== null ? String(l.rating) : '-', reviews: l.reviews !== null ? String(l.reviews) : '-', you: !!b.cid && l.cid === b.cid })),
    ];
    if (!rows.some((x) => x.you)) rows.push({ name: `${b.name ?? 'You'} (you)`, rating: b.rating !== null ? String(b.rating) : '-', reviews: String(b.reviews ?? 0), you: true });
    space(20);
    const hy2 = doc.y;
    doc.font('Helvetica-Bold').fontSize(10).fillColor(MUTED);
    doc.text('Business', M, hy2, { width: inner - 110 });
    doc.text('Rating', M + inner - 110, hy2, { width: 50, align: 'right' });
    doc.text('Reviews', M + inner - 60, hy2, { width: 60, align: 'right' });
    doc.y = hy2 + 16;
    for (const row of rows) {
      doc.font(row.you ? 'Helvetica-Bold' : 'Helvetica').fontSize(11.5);
      const nh = doc.heightOfString(pdfText(row.name) || 'Unnamed place', { width: inner - 120 });
      space(nh + 10);
      const y = doc.y;
      if (row.you) doc.rect(M - 4, y - 3, inner + 8, nh + 8).fill(PALE);
      doc.fillColor(INK).font(row.you ? 'Helvetica-Bold' : 'Helvetica').fontSize(11.5);
      doc.text(pdfText(row.name) || 'Unnamed place', M, y, { width: inner - 120 });
      doc.text(row.rating, M + inner - 110, y, { width: 50, align: 'right' });
      doc.text(row.reviews, M + inner - 60, y, { width: 60, align: 'right' });
      doc.y = y + nh + 8;
    }
  }

  // Website.
  if (r.depth === 'deep' && r.website) {
    const w = r.website;
    heading('Your website');
    const yes = (v: boolean | null) => (v === null ? 'Not sure' : v ? 'Yes' : 'No');
    const checks: [string, string, boolean | null][] = w.reachable
      ? [
          ['Opens', 'Yes', true],
          ['Secure (https)', yes(w.https), w.https],
          ['Made for phones', yes(w.mobileViewport), w.mobileViewport],
          ['Phone number on home page', yes(w.phoneOnPage), w.phoneOnPage],
          ...(w.mobileSpeed !== null ? ([['Speed on phones', `${w.mobileSpeed} / 100`, w.mobileSpeed >= 50]] as [string, string, boolean][]) : []),
        ]
      : [['Opens', 'No', false]];
    for (const [label, value, good] of checks) {
      space(24);
      const y = doc.y;
      doc.font('Helvetica').fontSize(12).fillColor(MUTED).text(label, M, y, { width: inner * 0.65 });
      doc.font('Helvetica-Bold').fillColor(good === null ? MUTED : good ? GOOD : BAD).text(value, M + inner * 0.65, y, { width: inner * 0.35, align: 'right' });
      doc.y = y + 20;
    }
  }

  // Findings and next steps.
  if (text.findings.length) {
    heading('What we found');
    for (const f of text.findings) {
      space(40);
      body(`-  ${f}`);
      doc.moveDown(0.35);
    }
  }
  if (text.nextSteps.length) {
    heading(`${text.nextSteps.length} things that would help`);
    text.nextSteps.forEach((s, i) => {
      space(40);
      const y = doc.y;
      doc.circle(M + 9, y + 8, 9).fill(BRAND);
      doc.font('Helvetica-Bold').fontSize(11).fillColor('#ffffff').text(String(i + 1), M, y + 2.5, { width: 18, align: 'center' });
      doc.font('Helvetica').fontSize(12).fillColor(INK).text(pdfText(s), M + 26, y, { width: inner - 26, lineGap: 2 });
      doc.moveDown(0.5);
    });
  }

  // Footer.
  space(48);
  doc.moveDown(0.6).moveTo(M, doc.y).lineTo(W - M, doc.y).lineWidth(0.5).strokeColor('#d0d7de').stroke();
  doc.moveDown(0.4);
  body(`Checked on Google Maps on ${date}, from your shop's location. Positions change with where and when people search.`, 9.5, MUTED);
  doc.moveDown(0.4);
  body(`Prepared by ${opts.brand}${opts.contact ? ` - ${opts.contact}` : ''}`, 11, BRAND);

  doc.end();
  return done;
}
