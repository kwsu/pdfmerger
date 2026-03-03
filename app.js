import * as pdfjsLib from "https://unpkg.com/pdfjs-dist@4.5.136/build/pdf.min.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc = "https://unpkg.com/pdfjs-dist@4.5.136/build/pdf.worker.min.mjs";

const { PDFDocument } = window.PDFLib;
const { jsPDF } = window.jspdf;

const fileInput = document.getElementById("fileInput");
const dropzone = document.getElementById("dropzone");
const fileList = document.getElementById("fileList");
const processBtn = document.getElementById("processBtn");
const compression = document.getElementById("compression");
const statusEl = document.getElementById("status");

let files = [];

const qualityMap = {
  low: { quality: 0.85, scale: 1.4 },
  medium: { quality: 0.65, scale: 1.2 },
  high: { quality: 0.45, scale: 1.0 }
};

fileInput.addEventListener("change", (e) => {
  setFiles(Array.from(e.target.files || []));
});

["dragenter", "dragover"].forEach((evt) => {
  dropzone.addEventListener(evt, (e) => {
    e.preventDefault();
    e.stopPropagation();
    dropzone.classList.add("dragover");
  });
});

["dragleave", "drop"].forEach((evt) => {
  dropzone.addEventListener(evt, (e) => {
    e.preventDefault();
    e.stopPropagation();
    dropzone.classList.remove("dragover");
  });
});

dropzone.addEventListener("drop", (e) => {
  const dropped = Array.from(e.dataTransfer?.files || []).filter((f) => f.type === "application/pdf");
  setFiles(dropped);
});

processBtn.addEventListener("click", async () => {
  if (!files.length) return;
  processBtn.disabled = true;

  try {
    status("正在處理，請稍候...");
    const mode = compression.value;
    const outputBytes = mode === "none" ? await mergeLossless(files) : await mergeWithCompression(files, mode);
    downloadBlob(new Blob([outputBytes], { type: "application/pdf" }), "merged-compressed.pdf");
    status("完成！檔案已下載。", false);
  } catch (error) {
    console.error(error);
    status(`處理失敗：${error.message || error}`, true);
  } finally {
    processBtn.disabled = false;
  }
});

function setFiles(newFiles) {
  files = newFiles;
  fileList.innerHTML = "";
  if (!files.length) {
    status("尚未選擇檔案。");
    processBtn.disabled = true;
    return;
  }

  files.forEach((file) => {
    const li = document.createElement("li");
    li.textContent = `${file.name} (${Math.round(file.size / 1024)} KB)`;
    fileList.appendChild(li);
  });

  status(`已選擇 ${files.length} 個檔案。`);
  processBtn.disabled = false;
}

async function mergeLossless(pdfFiles) {
  const outputPdf = await PDFDocument.create();
  let processedPages = 0;

  for (let i = 0; i < pdfFiles.length; i++) {
    status(`正在合併第 ${i + 1}/${pdfFiles.length} 份 PDF...`);
    const bytes = await pdfFiles[i].arrayBuffer();
    const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const pages = await outputPdf.copyPages(src, src.getPageIndices());
    pages.forEach((page) => outputPdf.addPage(page));
    processedPages += pages.length;
  }

  status(`合併完成，共 ${processedPages} 頁，正在輸出檔案...`);
  return outputPdf.save({ useObjectStreams: true, addDefaultPage: false });
}

async function mergeWithCompression(pdfFiles, level) {
  const config = qualityMap[level] || qualityMap.medium;
  let doc;
  let totalPages = 0;
  let processed = 0;

  for (const file of pdfFiles) {
    const bytes = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: bytes }).promise;
    totalPages += pdf.numPages;
    pdf.destroy();
  }

  for (let fileIndex = 0; fileIndex < pdfFiles.length; fileIndex++) {
    const file = pdfFiles[fileIndex];
    const bytes = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: bytes }).promise;

    for (let pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
      const page = await pdf.getPage(pageNo);
      const viewport = page.getViewport({ scale: config.scale });
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d", { alpha: false });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);

      await page.render({ canvasContext: ctx, viewport }).promise;
      const imgData = canvas.toDataURL("image/jpeg", config.quality);

      const widthPt = (viewport.width * 72) / 96;
      const heightPt = (viewport.height * 72) / 96;

      if (!doc) {
        doc = new jsPDF({ unit: "pt", format: [widthPt, heightPt], compress: true });
      } else {
        doc.addPage([widthPt, heightPt], widthPt > heightPt ? "l" : "p");
      }

      doc.addImage(imgData, "JPEG", 0, 0, widthPt, heightPt, undefined, "FAST");
      canvas.width = 0;
      canvas.height = 0;

      processed++;
      status(`壓縮中：${processed}/${totalPages} 頁`);
    }

    pdf.destroy();
  }

  if (!doc) throw new Error("沒有可處理的頁面");

  status("壓縮完成，正在輸出檔案...");
  return doc.output("arraybuffer");
}

function status(message, isError = false) {
  statusEl.textContent = message;
  statusEl.style.color = isError ? "#ef4444" : "";
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
