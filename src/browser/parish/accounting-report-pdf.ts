import type { PDFFont, PDFPage } from '../vendor/pdf-lib/pdf-lib-1.17.1.esm.min.js';
export interface AccountingPdfReport {
  parish: string;
  title: string;
  subtitle?: string;
  period: string;
  basis: string;
  currency: string;
  columns: { label: string; money?: boolean; width?: number }[];
  rows: { kind: string; cells: (string | number | null)[] }[];
  notes: string[];
}
import { PDFDocument, StandardFonts, rgb } from '../vendor/pdf-lib/pdf-lib-1.17.1.esm.min.js';
import fontkit from '../vendor/pdf-lib/fontkit-1.1.1.es.min.js';

const navy = rgb(0.06, 0.14, 0.21),
  muted = rgb(0.36, 0.41, 0.46);
const rule = rgb(0.78, 0.81, 0.83),
  wash = rgb(0.94, 0.96, 0.95);
const gold = rgb(0.66, 0.52, 0.25);
const clean = (value: unknown) =>
  String(value ?? '')
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/[\x00-\x08\x0b-\x1f]/g, '');
const money = (value: unknown) => {
  const amount = Number(value || 0);
  if (!amount) return '-';
  const text = (Math.abs(amount) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return amount < 0 ? `(${text})` : text;
};

async function fontBytes(name: string) {
  const response = await fetch(`/vendor/accounting-fonts/NotoSans-${name}.ttf`);
  if (!response.ok) throw new Error('The report font could not load. Please try the PDF download again.');
  return response.arrayBuffer();
}

export async function createAccountingReportPdf(
  report: AccountingPdfReport,
  fonts: [ArrayBuffer | Uint8Array, ArrayBuffer | Uint8Array] | null = null
) {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const [regularBytes, boldBytes] = fonts || (await Promise.all([fontBytes('Regular'), fontBytes('Bold')]));
  const regular = await pdf.embedFont(regularBytes, { subset: true });
  const bold = await pdf.embedFont(boldBytes, { subset: true });
  pdf.setTitle(`${report.parish} - ${report.title}`);
  pdf.setAuthor(report.parish);
  pdf.setCreator('AGAPAY Accounting');
  pdf.setSubject(report.period);
  const landscape = report.columns.length > 4;
  const width = landscape ? 792 : 612,
    height = landscape ? 612 : 792;
  const margin = 40,
    usable = width - margin * 2,
    bottom = 55,
    size = 9;
  const numeric = report.columns.filter((col) => col.money).length;
  const widths = report.columns.map(
    (col, index) => col.width || (col.money ? (landscape ? 91 : 99) : index === 0 ? 0 : 86)
  );
  const fixed = widths.reduce((a, b) => a + b, 0);
  widths[0] = usable - fixed;
  if (widths[0] < 100 && numeric) {
    const extra = (100 - widths[0]) / numeric;
    report.columns.forEach((col, i) => {
      if (col.money) widths[i] -= extra;
    });
    widths[0] = 100;
  }
  const offsets = widths.map((_, i) => margin + widths.slice(0, i).reduce((a, b) => a + b, 0));
  let page!: PDFPage,
    y!: number,
    activeSection = '';
  function wrap(value: unknown, font: PDFFont, fontSize: number, maxWidth: number) {
    const lines = [];
    for (const paragraph of clean(value).split('\n')) {
      let line = '';
      for (const word of paragraph.split(/\s+/)) {
        if (!word) continue;
        const candidate = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
          line = candidate;
          continue;
        }
        if (line) lines.push(line);
        line = '';
        for (const char of word) {
          if (line && font.widthOfTextAtSize(line + char, fontSize) > maxWidth) {
            lines.push(line);
            line = '';
          }
          line += char;
        }
      }
      lines.push(line);
    }
    return lines.length ? lines : [''];
  }
  function text(value: unknown, x: number, top: number, font = regular, fontSize = size, color = navy) {
    page.drawText(clean(value), { x, y: top - fontSize, font, size: fontSize, color });
  }
  function line(at: number, thickness = 0.5, color = rule) {
    page.drawLine({ start: { x: margin, y: at }, end: { x: width - margin, y: at }, thickness, color });
  }
  function tableHeader() {
    const labels = report.columns.map((col, i) => wrap(col.label, bold, 8, widths[i] - 14));
    const h = Math.max(...labels.map((entry) => entry.length)) * 11 + 14;
    page.drawRectangle({ x: margin, y: y - h, width: usable, height: h, color: wash });
    labels.forEach((labels, i) =>
      labels.forEach((label, n) =>
        text(
          label,
          report.columns[i].money ? offsets[i] + widths[i] - 7 - bold.widthOfTextAtSize(label, 8) : offsets[i] + 7,
          y - 7 - n * 11,
          bold,
          8
        )
      )
    );
    y -= h;
    line(y);
  }
  function newPage(withTable = true, continuation = '') {
    page = pdf.addPage([width, height]);
    y = height - margin;
    page.drawRectangle({ x: margin, y: y - 3, width: 44, height: 3, color: gold });
    text(
      'AGAPAY  |  PARISH FINANCES',
      width - margin - regular.widthOfTextAtSize('AGAPAY  |  PARISH FINANCES', 7),
      y,
      regular,
      7,
      muted
    );
    y -= 15;
    for (const label of wrap(report.parish, bold, 11, usable)) {
      text(label, margin, y, bold, 11);
      y -= 15;
    }
    for (const label of wrap(report.title, bold, 19, usable)) {
      text(label, margin, y, bold, 19);
      y -= 24;
    }
    if (report.subtitle)
      for (const label of wrap(report.subtitle, regular, 9, usable)) {
        text(label, margin, y, regular, 9, muted);
        y -= 13;
      }
    for (const label of wrap(report.period, regular, 10, usable)) {
      text(label, margin, y, regular, 10);
      y -= 14;
    }
    text(`${report.basis}  |  ${report.currency}  |  Negative amounts in parentheses`, margin, y, regular, 8, muted);
    y -= 25;
    if (withTable) tableHeader();
    if (withTable && continuation) {
      const labels = wrap(`${continuation} (continued)`, bold, 9, usable - 14);
      const h = labels.length * 13 + 14;
      page.drawRectangle({ x: margin, y: y - h, width: usable, height: h, color: wash });
      labels.forEach((label, i) => text(label, margin + 7, y - 7 - i * 13, bold));
      y -= h;
    }
  }
  newPage();
  for (let index = 0; index < report.rows.length; index++) {
    const item = report.rows[index],
      heading = item.kind === 'section';
    const font = item.kind === 'detail' ? regular : bold;
    const values = heading
      ? [wrap(item.cells[0], bold, size, usable - 14)]
      : report.columns.map((col, i) =>
          col.money ? [money(item.cells[i])] : wrap(item.cells[i], font, size, widths[i] - 14)
        );
    let count = Math.max(...values.map((value) => value.length)),
      offset = 0;
    const reserve = heading ? 60 : 0;
    if (y - Math.min(count * 13 + 14 + reserve, 160) < bottom) newPage(true, heading ? '' : activeSection);
    if (heading) activeSection = item.cells[0] as string;
    while (count > 0) {
      const fit = Math.max(1, Math.floor((y - bottom - 14) / 13));
      const take = Math.min(count, fit),
        h = take * 13 + 14;
      if (!heading && ['subtotal', 'grand'].includes(item.kind))
        page.drawRectangle({ x: margin, y: y - h, width: usable, height: h, color: wash });
      if (heading) page.drawRectangle({ x: margin, y: y - h, width: usable, height: h, color: wash });
      if (['subtotal', 'grand'].includes(item.kind)) line(y, item.kind === 'grand' ? 1 : 0.6, navy);
      values.forEach((labels, i) =>
        labels.slice(offset, offset + take).forEach((label, n) => {
          const numeric = !heading && report.columns[i].money;
          const fontSize = numeric
            ? Math.min(size, (size * (widths[i] - 14)) / Math.max(1, font.widthOfTextAtSize(label, size)))
            : size;
          const x = numeric ? offsets[i] + widths[i] - 7 - font.widthOfTextAtSize(label, fontSize) : offsets[i] + 7;
          text(label, x, y - 7 - n * 13, font, fontSize);
        })
      );
      y -= h;
      if (item.kind === 'grand') {
        line(y + 1, 0.8, navy);
        line(y - 2, 0.4, navy);
        y -= 5;
      }
      count -= take;
      offset += take;
      if (count) newPage(true, activeSection);
    }
  }
  if (report.notes.length) {
    y -= 20;
    if (y < bottom + 45) newPage(false);
    text('REPORT NOTES', margin, y, bold, 8, muted);
    y -= 16;
    for (const note of report.notes) {
      for (const label of wrap(note, regular, 8, usable)) {
        if (y < bottom + 12) newPage(false);
        text(label, margin, y, regular, 8, muted);
        y -= 12;
      }
      y -= 7;
    }
  }
  const pages = pdf.getPages();
  pages.forEach((item, i) => {
    page = item;
    line(38);
    text('AGAPAY Accounting', margin, 29, regular, 8, muted);
    const label = `Page ${i + 1} of ${pages.length}`;
    text(label, width - margin - regular.widthOfTextAtSize(label, 8), 29, regular, 8, muted);
  });
  return pdf.save();
}

export async function createAccountingReportPacketPdf(reports: AccountingPdfReport[]) {
  if (!reports.length || reports.length > 7) throw new Error('Choose one through seven council reports.');
  const document = await PDFDocument.create();
  for (const report of reports) {
    const source = await PDFDocument.load(await createAccountingReportPdf(report));
    for (const page of await document.copyPages(source, source.getPageIndices())) document.addPage(page);
  }
  return document.save();
}

export async function createCongregationFinancePdf(report: CongregationFinanceReport) {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const [regularBytes, boldBytes] = await Promise.all([fontBytes('Regular'), fontBytes('Bold')]);
  const regular = await pdf.embedFont(regularBytes, { subset: true });
  const bold = await pdf.embedFont(boldBytes, { subset: true });
  const titleFont = await pdf.embedFont(StandardFonts.TimesRomanBold);
  const title = 'Congregation Finance Summary';
  pdf.setTitle(`${report.parish} - ${title} - ${report.label}`);
  pdf.setAuthor(report.parish);
  pdf.setSubject(report.label);
  const page = pdf.addPage([612, 792]);
  const ink = rgb(0.06, 0.17, 0.23);
  const ocean = rgb(0.14, 0.32, 0.35);
  const cream = rgb(0.98, 0.96, 0.91);
  const mint = rgb(0.93, 0.96, 0.95);
  const brass = rgb(0.77, 0.61, 0.3);
  const soft = rgb(0.82, 0.86, 0.85);
  const mutedText = rgb(0.27, 0.35, 0.4);
  const green = rgb(0.14, 0.4, 0.34);
  const left = 38;
  const width = 536;
  const right = left + width;
  const half = (width - 12) / 2;
  const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  const amount = (cents: number | null) => (cents === null ? 'Unavailable' : dollars.format(cents / 100));
  const rect = (x: number, top: number, w: number, h: number, color: ReturnType<typeof rgb>) =>
    page.drawRectangle({ x, y: 792 - top - h, width: w, height: h, color });
  const put = (value: string, x: number, top: number, size: number, font = regular, color = ink) =>
    page.drawText(clean(value).replace(/\s+/g, ' ').trim(), { x, y: 792 - top - size, size, font, color });
  function fit(value: string, space: number, size: number, font: PDFFont) {
    const text = clean(value).replace(/\s+/g, ' ').trim();
    if (font.widthOfTextAtSize(text, size) <= space) return text;
    const letters = Array.from(text);
    let count = letters.length;
    while (count > 0 && font.widthOfTextAtSize(letters.slice(0, count).join('') + '…', size) > space) count--;
    return letters.slice(0, count).join('') + '…';
  }
  const putRight = (value: string, x: number, top: number, size: number, font = regular, color = ink) =>
    put(value, x - font.widthOfTextAtSize(value, size), top, size, font, color);
  const ruleAt = (top: number, color = soft) => rect(left, top, width, 0.7, color);

  rect(left, 37, width, 110, ink);
  rect(right - 10, 37, 10, 110, ocean);
  rect(left + 20, 55, 34, 2.5, brass);
  put(fit(report.parish, width - 42, 11, bold), left + 20, 64, 11, bold, cream);
  put(title, left + 20, 80, 27, titleFont, rgb(1, 1, 1));
  put(report.label, left + 22, 122, 12, bold, cream);

  [
    { label: 'Giving received', value: report.giving, surface: cream },
    { label: 'Spending', value: report.spending, surface: mint },
  ].forEach(({ label, value, surface }, i) => {
    const x = left + i * (half + 12);
    rect(x, 163, half, 81, surface);
    put(label, x + 15, 177, 12, bold, mutedText);
    const text = amount(value);
    const size = Math.min(33, (33 * (half - 30)) / Math.max(1, titleFont.widthOfTextAtSize(text, 33)));
    put(text, x + 15, 199, size, titleFont);
  });

  put('Budget progress', left, 265, 22, titleFont);
  if (report.budget) {
    put(`Fiscal year to date through ${report.label}`, left, 293, 10, regular, mutedText);
    report.budget.forEach(({ label, actual, planned }, i) => {
      const x = left + i * (half + 12);
      const track = half - 28;
      const scale = Math.max(1, planned, actual);
      rect(x, 316, half, 73, mint);
      put(label, x + 14, 325, 11, bold);
      const comparison =
        amount(actual) + ' actual  /  ' + (planned > 0 ? amount(planned) + ' planned' : 'No planned amount');
      put(fit(comparison, track, 10, regular), x + 14, 343, 10);
      rect(x + 14, 370, track, 6, soft);
      if (actual > 0) rect(x + 14, 370, (track * actual) / scale, 6, green);
      if (planned > 0) rect(x + 13.4 + (track * planned) / scale, 367, 1.2, 12, ink);
    });
    rect(left, 401, 12, 4, green);
    put('Actual', left + 17, 396, 9, regular, mutedText);
    rect(left + 66, 398, 1.2, 10, ink);
    put('Approved budget to date', left + 72, 396, 9, regular, mutedText);
  } else {
    rect(left, 306, width, 70, cream);
    put(fit(report.budgetNote, width - 24, 11, regular), left + 12, 328, 11, regular, mutedText);
  }

  ruleAt(424);
  put('Restricted fund balances', left, 440, 22, titleFont);
  putRight(`${amount(report.restrictedTotal)} total`, right, 445, 13, bold);
  put('These funds are set aside for designated purposes.', left, 469, 10, regular, mutedText);

  if (!report.funds.length) {
    put('No restricted fund balances at month end.', left, 493, 11);
  } else {
    report.funds.forEach((fund, index) => {
      const top = 489 + index * 21;
      if (index % 2 === 0) rect(left, top, width, 21, mint);
      const value = amount(fund.balance);
      const reserved = bold.widthOfTextAtSize(value, 10) + 26;
      put(fit(fund.name, width - reserved - 13, 10, regular), left + 9, top + 4, 10);
      putRight(value, right - 9, top + 4, 10, bold);
    });
  }
  ruleAt(720, brass);
  put(
    'Giving reflects monetary contributions posted to giving accounts. Spending reflects posted expenses.',
    left,
    733,
    8,
    regular,
    mutedText
  );
  put('Amounts are rounded to the nearest dollar.', left, 746, 8, regular, mutedText);
  return pdf.save();
}
