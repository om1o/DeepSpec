import type { LengthReading, Point } from "./partMeasure";

// Export only the local photo the user chose. Never edit the source or write the overlay to scan evidence.
export function downloadMeasuredPhoto(image: HTMLImageElement, points: Point[], reference: number, result: LengthReading) {
  const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.round(image.naturalWidth * scale), height = Math.round(image.naturalHeight * scale);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(800, width);
  canvas.height = height + 136;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas unavailable");
  const left = (canvas.width - width) / 2;
  context.fillStyle = "#0b1520";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, left, 0, width, height);
  context.font = "bold 30px sans-serif";
  for (const index of [0, 2]) {
    const a = points[index], b = points[index + 1];
    const color = index === 0 ? "#67e8f9" : "#fcd34d";
    context.beginPath();
    context.moveTo(left + a.x * width, a.y * height);
    context.lineTo(left + b.x * width, b.y * height);
    for (const p of [a, b]) {
      context.moveTo(left + p.x * width + 9, p.y * height);
      context.arc(left + p.x * width, p.y * height, 9, 0, Math.PI * 2);
    }
    context.lineWidth = 8;
    context.strokeStyle = "#020617";
    context.stroke();
    context.lineWidth = 4;
    context.strokeStyle = color;
    context.stroke();
    context.fillStyle = color;
    const text = index === 0 ? "Reference  " + reference : "Photo estimate  ≈ " + result.reading;
    context.fillText(text + " " + result.unit, 28, height + (index === 0 ? 39 : 81));
  }
  context.font = "22px sans-serif";
  context.fillStyle = "#e2e8f0";
  context.fillText("DeepSpec  ·  Check the part with a physical gauge before ordering.", 28, height + 116, canvas.width - 56);
  const link = document.createElement("a");
  link.download = "DeepSpec-measurement.jpg";
  link.href = canvas.toDataURL("image/jpeg", 0.92);
  if (!link.href.startsWith("data:image/")) throw new Error("Image unavailable");
  link.click();
}
