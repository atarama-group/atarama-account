// Guía de integración del correo centralizado — generador DOCX (skill docx).
// Receta de portada: R2 (Double-Rule Frame) · paleta CM-2 (Blue Orange, tech).
// Arquitectura: 3 secciones (portada sin nº → índice en romanos → cuerpo en
// arábigos desde 1). Perfil formal latino: Times New Roman, cuerpo negro,
// texto alineado a la izquierda (regla de documentos no CJK), interlineado 1.3.
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
  Header, Footer, PageNumber, NumberFormat, AlignmentType, HeadingLevel,
  WidthType, BorderStyle, ShadingType, TableOfContents, SectionType,
  TableLayoutType,
} = require("docx");
const fs = require("fs");

// ── Paleta CM-2 (design-system.md) ──────────────────────────────────────────
const P = {
  bg: "FEFEFE", primary: "1284BA", accent: "FF862F",
  cover: { titleColor: "1284BA", subtitleColor: "606060", metaColor: "707070", footerColor: "A0A0A0" },
  table: { headerBg: "1284BA", headerText: "FFFFFF", accentLine: "1284BA", innerLine: "D8E4EC", surface: "EDF4F9" },
};

const NB = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const noBorders = { top: NB, bottom: NB, left: NB, right: NB };
const allNoBorders = { top: NB, bottom: NB, left: NB, right: NB, insideHorizontal: NB, insideVertical: NB };

// ── calcTitleLayout con anchura latina (estimateTextWidth) ──────────────────
// El cálculo por defecto del skill asume CJK (pt×20); para texto latino usa
// pt×11 por carácter. breakAfter incluye el espacio → cortes en palabras.
function estimateTextWidth(text, pt) {
  let w = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0);
    const isCJK = (code >= 0x4e00 && code <= 0x9fff) || (code >= 0x3000 && code <= 0x303f);
    w += isCJK ? pt * 20 : pt * 11;
  }
  return w;
}
function splitTitleLines(title, maxWidthTwips, pt) {
  if (estimateTextWidth(title, pt) <= maxWidthTwips) return [title];
  const words = title.split(" ");
  const lines = [];
  let cur = "";
  for (const word of words) {
    const cand = cur ? cur + " " + word : word;
    if (estimateTextWidth(cand, pt) <= maxWidthTwips || !cur) cur = cand;
    else { lines.push(cur); cur = word; }
  }
  if (cur) lines.push(cur);
  // sin líneas huérfanas de 1-2 caracteres
  if (lines.length > 1 && lines[lines.length - 1].length <= 2) {
    const last = lines.pop();
    lines[lines.length - 1] += " " + last;
  }
  return lines;
}
function calcTitleLayout(title, maxWidthTwips, preferredPt = 40, minPt = 24) {
  let titlePt = preferredPt, lines;
  while (titlePt >= minPt) {
    lines = splitTitleLines(title, maxWidthTwips, titlePt);
    if (lines.length <= 3) break;
    titlePt -= 2;
  }
  if (!lines || lines.length > 3) { lines = splitTitleLines(title, maxWidthTwips, minPt); titlePt = minPt; }
  return { titlePt, titleLines: lines };
}

// ── Receta R2 (Double-Rule Frame) — código del skill, adaptado al español ───
function buildCoverR2(config) {
  const C = config.palette;
  const padL = 1400, padR = 1400;
  const { titlePt, titleLines } = calcTitleLayout(config.title, 11906 - padL - padR, 40, 24);
  const titleSize = titlePt * 2;
  const thickBorder = { style: BorderStyle.SINGLE, size: 18, color: C.accent, space: 20 };

  const children = [];
  // 1. Regla superior gruesa
  children.push(new Paragraph({
    indent: { left: padL - 400, right: padR - 400 }, spacing: { before: 1200, after: 200 },
    border: { top: thickBorder }, children: [],
  }));
  // 2. Blanco generoso
  children.push(new Paragraph({ spacing: { before: 1800 } }));
  // 3. Etiqueta espaciada
  if (config.englishLabel) {
    children.push(new Paragraph({
      alignment: AlignmentType.CENTER, spacing: { after: 500 },
      children: [new TextRun({ text: config.englishLabel.split("").join("  "),
        size: 18, color: C.accent, font: { ascii: "Calibri" }, characterSpacing: 40 })],
    }));
  }
  // 4. Título (centrado, tamaño dinámico)
  for (let i = 0; i < titleLines.length; i++) {
    children.push(new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: i < titleLines.length - 1 ? 80 : 300, line: Math.ceil(titlePt * 23), lineRule: "atLeast" },
      children: [new TextRun({ text: titleLines[i], size: titleSize, bold: true,
        color: C.cover.titleColor, font: { eastAsia: "SimHei", ascii: "Arial" } })],
    }));
  }
  // 5. Subtítulo
  if (config.subtitle) {
    children.push(new Paragraph({
      alignment: AlignmentType.CENTER, spacing: { after: 400 },
      children: [new TextRun({ text: config.subtitle, size: 24, color: C.cover.subtitleColor,
        font: { eastAsia: "Microsoft YaHei", ascii: "Arial" } })],
    }));
  }
  // 6. Blanco
  children.push(new Paragraph({ spacing: { before: 1200 } }));
  // 7. Meta — 18pt
  for (const line of (config.metaLines || [])) {
    children.push(new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 100, line: Math.ceil(18 * 23), lineRule: "atLeast" },
      children: [new TextRun({ text: line, size: 36, color: C.cover.metaColor,
        font: { eastAsia: "Microsoft YaHei", ascii: "Arial" } })],
    }));
  }
  // 8. Blanco
  children.push(new Paragraph({ spacing: { before: 2000 } }));
  // 9. Pie + regla inferior gruesa
  children.push(new Paragraph({
    alignment: AlignmentType.CENTER,
    indent: { left: padL - 400, right: padR - 400 }, spacing: { before: 200 },
    border: { bottom: thickBorder },
    children: [new TextRun({ text: config.footerRight || "", size: 18, color: C.cover.footerColor, font: { ascii: "Arial" } })],
  }));

  return [new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
    borders: allNoBorders,
    rows: [new TableRow({
      height: { value: 16838, rule: "exact" },
      children: [new TableCell({
        shading: { type: ShadingType.CLEAR, fill: C.bg }, borders: noBorders,
        children,
      })],
    })],
  })];
}

// ── Constructores de cuerpo (perfil latino) ─────────────────────────────────
function h1(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 360, after: 160, line: 312 },
    children: [new TextRun({ text, bold: true, size: 32, color: P.primary,
      font: { ascii: "Times New Roman", eastAsia: "Times New Roman" } })],
  });
}
function h2(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 240, after: 120, line: 312 },
    children: [new TextRun({ text, bold: true, size: 28, color: P.primary,
      font: { ascii: "Times New Roman", eastAsia: "Times New Roman" } })],
  });
}
// Párrafo con soporte de tramos: string o {t, b(old), code}
function para(runs, opts = {}) {
  const items = (Array.isArray(runs) ? runs : [runs]).map((r) => {
    if (typeof r === "string") r = { t: r };
    if (r.code) {
      return new TextRun({ text: r.t, size: 22, color: "0B5A7E",
        font: { ascii: "Courier New", eastAsia: "Courier New" } });
    }
    return new TextRun({ text: r.t, bold: !!r.b, size: 24, color: "000000",
      font: { ascii: "Times New Roman", eastAsia: "Times New Roman" } });
  });
  return new Paragraph({
    alignment: AlignmentType.LEFT,
    spacing: { line: 312, after: opts.after ?? 120 },
    keepNext: !!opts.keepNext,
    children: items,
  });
}
// Bloque de código monoespaciado con fondo de superficie
function codeBlock(lines) {
  return lines.map((ln, i) => new Paragraph({
    alignment: AlignmentType.LEFT,
    shading: { type: ShadingType.CLEAR, fill: P.table.surface },
    spacing: { line: 264, lineRule: "atLeast", before: i === 0 ? 80 : 0, after: i === lines.length - 1 ? 80 : 0 },
    indent: { left: 240, right: 240 },
    children: [new TextRun({ text: ln.length ? ln : " ", size: 18,
      font: { ascii: "Courier New", eastAsia: "Courier New" }, color: "1F2A36" })],
  }));
}
// Tabla Horizontal-Only con los tokens de CM-2
function dataTable(title, headers, widths, rows) {
  const headerRow = new TableRow({
    tableHeader: true, cantSplit: true,
    children: headers.map((text, i) => new TableCell({
      width: { size: widths[i], type: WidthType.PERCENTAGE },
      shading: { type: ShadingType.CLEAR, fill: P.table.headerBg },
      margins: { top: 60, bottom: 60, left: 120, right: 120 },
      children: [new Paragraph({ spacing: { line: 276 }, children: [new TextRun({ text, bold: true, size: 21,
        color: P.table.headerText, font: { ascii: "Times New Roman", eastAsia: "Times New Roman" } })] })],
    })),
  });
  const dataRows = rows.map((cells) => new TableRow({
    cantSplit: true,
    children: cells.map((cell, i) => {
      const runs = Array.isArray(cell) ? cell : [{ t: cell }];
      return new TableCell({
        width: { size: widths[i], type: WidthType.PERCENTAGE },
        margins: { top: 60, bottom: 60, left: 120, right: 120 },
        children: [new Paragraph({
          spacing: { line: 276 },
          children: runs.map((r) => new TextRun({
            text: r.t, bold: !!r.b, size: r.code ? 19 : 21,
            color: "000000",
            font: r.code ? { ascii: "Courier New", eastAsia: "Courier New" }
                         : { ascii: "Times New Roman", eastAsia: "Times New Roman" },
          })),
        })],
      });
    }),
  }));
  return [
    new Paragraph({
      keepNext: true, spacing: { before: 120, after: 80, line: 312 },
      children: [new TextRun({ text: title, bold: true, size: 21, color: "404040",
        font: { ascii: "Times New Roman", eastAsia: "Times New Roman" } })],
    }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: {
        top: { style: BorderStyle.SINGLE, size: 2, color: P.table.accentLine },
        bottom: { style: BorderStyle.SINGLE, size: 2, color: P.table.accentLine },
        left: NB, right: NB,
        insideHorizontal: { style: BorderStyle.SINGLE, size: 1, color: P.table.innerLine },
        insideVertical: NB,
      },
      rows: [headerRow, ...dataRows],
    }),
    new Paragraph({ spacing: { after: 80 }, children: [] }),
  ];
}
// Pie de página (nº de página) con texto distintivo para el parche ROMAN/arabic
function pageFooter(withBrand) {
  const kids = [new Paragraph({
    alignment: AlignmentType.CENTER,
    children: [new TextRun({ children: [PageNumber.CURRENT], size: 18, color: "808080",
      font: { ascii: "Times New Roman" } })],
  })];
  if (withBrand) {
    kids.push(new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: "Atarama Group · Documento interno", size: 16, color: "A0A0A0",
        font: { ascii: "Times New Roman" } })],
    }));
  }
  return new Footer({ children: kids });
}

const pgSize = { width: 11906, height: 16838 };
const pgMargin = { top: 1440, bottom: 1440, left: 1701, right: 1417 };

module.exports = {
  Document, Packer, Paragraph, TextRun, TableOfContents, SectionType, NumberFormat,
  AlignmentType, Header, buildCoverR2, h1, h2, para, codeBlock, dataTable, pageFooter,
  pgSize, pgMargin, P, fs,
};
