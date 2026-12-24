import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
type Result = {
  id: string;
  name: string;
  number: string;
  council: string;
  specialty: string;
  status: string;
  expiry: string;
  standing: string;
  sample: boolean;
  receipt: string;
  time: string;
};
export async function receiptPDF(r: Result) {
  const doc = await PDFDocument.create();
  doc.setTitle("MedVerify | Credential lookup receipt");
  doc.setAuthor("MedVerify");
  const p = doc.addPage([595, 842]);
  const plain = await doc.embedFont(StandardFonts.Helvetica),
    bold = await doc.embedFont(StandardFonts.HelveticaBold),
    serif = await doc.embedFont(StandardFonts.TimesRoman);
  const ink = rgb(0.035, 0.22, 0.21),
    green = rgb(0, 0.4, 0.36),
    slate = rgb(0.27, 0.36, 0.38),
    paper = rgb(1, 1, 1),
    peach = rgb(1, 0.86, 0.73),
    line = rgb(0.83, 0.88, 0.87);
  function box(x: number, y: number, w: number, h: number, color = ink) {
    p.drawRectangle({ x, y: 842 - y - h, width: w, height: h, color });
  }
  function text(
    value: string,
    x: number,
    y: number,
    size = 11,
    font = plain,
    color = ink,
    max = 510,
  ) {
    const str = value.replace(/[\r\n\t]/g, " ").trim() || "Unavailable";
    const width = font.widthOfTextAtSize(str, size);
    p.drawText(str, {
      x,
      y: 842 - y,
      font,
      size: Math.min(size, (size * max) / width),
      color,
    });
  }
  async function field(value: string, y: number) {
    const str = value.replace(/\s+/g, " ").trim() || "Unavailable";
    if (/^[ -~]+$/.test(str) && plain.widthOfTextAtSize(str, 11) < 335) {
      text(str, 208, y, 11, plain, ink, 335);
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = 1340;
    canvas.height = 112;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#093835";
    ctx.font = "42px Arial";
    if (ctx.measureText(str).width < 1340) ctx.fillText(str, 0, 64);
    else {
      const parts = Array.from(str),
        cut = Math.ceil(parts.length / 2);
      ctx.fillText(parts.slice(0, cut).join(""), 0, 40, 1340);
      ctx.fillText(parts.slice(cut).join(""), 0, 90, 1340);
    }
    p.drawImage(await doc.embedPng(canvas.toDataURL()), {
      x: 208,
      y: 842 - y - 12,
      width: 335,
      height: 28,
    });
  }
  box(0, 0, 595, 100);
  box(0, 100, 595, 4, peach);
  const mark = [
    [45, 64, 45, 42],
    [45, 42, 57, 57],
    [57, 57, 64, 47],
    [58, 60, 66, 68],
    [66, 68, 82, 39],
  ];
  mark.forEach(([x, y, x2, y2], i) =>
    p.drawLine({
      start: { x, y: 842 - y },
      end: { x: x2, y: 842 - y2 },
      thickness: 4,
      color: i < 3 ? paper : peach,
    }),
  );
  text("MedVerify", 95, 62, 23, bold, paper);
  text("PRACTITIONER SERVICES", 405, 49, 10, bold, peach);
  text("Independent portal  /  India", 405, 66, 10, plain, paper);
  text("Credential lookup receipt", 42, 159, 31, serif);
  text(
    r.sample
      ? "FICTIONAL SAMPLE   /   FOR DEMONSTRATION ONLY"
      : "EVALUATION RECORD   /   PORTAL USE ONLY",
    43,
    183,
    10,
    bold,
    green,
  );
  box(42, 207, 511, 68, rgb(0.94, 0.97, 0.96));
  box(42, 207, 4, 68, green);
  text("PORTAL RESULT", 59, 231, 9, bold, slate);
  text(
    r.status,
    59,
    256,
    17,
    bold,
    r.status === "Verified" ? green : rgb(0.56, 0.24, 0.08),
    180,
  );
  text("CHECKED AT (UTC)", 310, 231, 9, bold, slate);
  text(r.time.slice(0, 19).replace("T", " "), 310, 255, 13, bold);
  text("Practitioner details", 42, 315, 16, bold);
  const fields = [
    ["Practitioner", r.name],
    ["Registration number", r.number],
    ["Issuing authority", r.council],
    ["Specialty / qualification", r.specialty],
    ["Expiry / renewal", r.expiry],
    ["Standing", r.standing],
    ["Credential reference", r.id],
  ];
  for (const [i, [label, value]] of fields.entries()) {
    const y = 334 + i * 40;
    box(42, y, 511, 0.75, line);
    text(label, 43, y + 25, 10, bold, slate);
    await field(value, y + 25);
  }
  box(42, 614, 511, 0.75, line);
  text("Receipt ID", 43, 641, 10, bold, slate);
  text(r.receipt, 208, 641, 11, bold);
  box(42, 670, 511, 89, rgb(1, 0.95, 0.9));
  text("Scope of this receipt", 57, 695, 12, bold);
  text(
    "This receipt records a MedVerify lookup only. No live medical council or disciplinary",
    57,
    717,
    10,
    plain,
    slate,
  );
  text(
    "register was queried. It does not prove identity, certify licensure or authorise clinical care.",
    57,
    733,
    10,
    plain,
    slate,
  );
  box(42, 788, 511, 0.75, line);
  text("MedVerify India    /    Credential services", 43, 809, 9, bold, slate);
  text("Page 1 of 1", 499, 809, 9, plain, slate);
  return new Blob([new Uint8Array(await doc.save())], {
    type: "application/pdf",
  });
}
