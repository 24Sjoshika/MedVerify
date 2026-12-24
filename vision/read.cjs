const { createWorker } = require("tesseract.js");
const eng = require("@tesseract.js-data/eng");
async function main() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  let input = Buffer.concat(chunks);
  let pages=1;
  if (input.subarray(0, 5).toString() === "%PDF-") {
    const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const task = pdf.getDocument({
      data: new Uint8Array(input),
      isEvalSupported: false,
      maxImageSize: 12000000,
      useSystemFonts: false,
      verbosity: 0,
    });
    const doc=await task.promise;
    pages=doc.numPages;
    const n=Number(process.argv[2]||1);
    const page=await doc.getPage(n);
    const v = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({
      scale: Math.min(3, 2000 / Math.max(v.width, v.height)),
    });
    const canvas = require("@napi-rs/canvas").createCanvas(
      Math.ceil(viewport.width),
      Math.ceil(viewport.height),
    );
    await page.render({
      canvas,
      canvasContext: canvas.getContext("2d"),
      viewport,
    }).promise;
    input = canvas.toBuffer("image/png");
    await task.destroy();
  }
  const image = await require("sharp")(input, { limitInputPixels: 20000000 })
    .rotate()
    .resize({
      width: 2000,
      height: 2000,
      fit: "inside",
      withoutEnlargement: true,
    })
    .flatten({ background: "white" })
    .png()
    .toBuffer();
  if(process.argv[3]==="portrait"){
    const data=await require("sharp")(image).resize(960,960,{fit:"inside",withoutEnlargement:true}).jpeg({quality:94}).toBuffer();
    process.stdout.write(data);
    return;
  }
  const worker = await createWorker("eng", 1, {
    ...eng,
    cacheMethod: "none",
    logger: () => {},
  });
  if(process.argv[3]==="id")await worker.setParameters({tessedit_pageseg_mode:"11"});
  const { data } = await worker.recognize(image);
  await worker.terminate();
  process.stdout.write(
    JSON.stringify({
      pages, text: data.text.slice(0, 20000),
      confidence: data.confidence,
    }),
  );
}
main().catch(() => process.exit(1));
