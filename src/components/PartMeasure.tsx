import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type MouseEvent } from "react";
import { equivalentLengths, lengthReading, parseLength, photoDistance, type LengthReading, type PhotoSize, type Point } from "../lib/partMeasure";
import { downloadMeasuredPhoto } from "../lib/downloadMeasuredPhoto";

const button = "min-h-12 rounded-xl border border-[var(--ds-border-em)] px-3 py-2 text-center text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-200 disabled:opacity-50";
const field = "mt-1 block h-12 w-full min-w-0 rounded-xl border border-[var(--ds-border-em)] bg-[var(--ds-bg)] px-3 text-base text-white focus-visible:outline-2 focus-visible:outline-cyan-200";
const hints = ["Tap the start of the reference.", "Tap the end of the reference.", "Tap the start of the part.", "Tap the end of the part.", "Check both lines against the photo."];
type Props = { src?: string; onUse?: (value: LengthReading) => void; blocked?: string };

function ScaleExample() {
  return <figure className="rounded-xl border border-[var(--ds-border)] bg-[var(--ds-bg)] p-3">
    <svg viewBox="0 0 300 116" aria-hidden="true" className="mx-auto block w-full max-w-xs">
      <rect x="75" y="8" width="150" height="46" rx="15" fill="#61768a" stroke="#acc1d3" strokeWidth="2" />
      <g fill="#101f32" stroke="#c6d8e4" strokeWidth="2">
        <circle cx="100" cy="31" r="11" /><circle cx="200" cy="31" r="11" />
        <rect x="131" y="24" width="38" height="14" rx="7" />
      </g>
      <path d="M75 31H225" stroke="#fcd34d" strokeWidth="3" />
      <g fill="#0b1520" stroke="#fcd34d" strokeWidth="3"><circle cx="75" cy="31" r="5" /><circle cx="225" cy="31" r="5" /></g>
      <rect x="9" y="65" width="282" height="50" rx="5" fill="#263a4c" />
      {Array.from({ length: 51 }, (_, i) => <path key={i} d={`M${25 + i * 5} 66v${i % 5 === 0 ? 16 : 7}`} stroke="#adc2d4" strokeWidth="1.5" />)}
      <path d="M25 66H275" stroke="#67e8f9" strokeWidth="3" strokeDasharray="7 3" />
      <g fill="#0b1520" stroke="#67e8f9" strokeWidth="3"><circle cx="25" cy="66" r="5" /><circle cx="275" cy="66" r="5" /></g>
      <g fill="#d8f8ff" fontSize="18" fontWeight="600"><text x="20" y="106">0</text><text x="281" y="106" textAnchor="end">100 mm</text></g>
    </svg>
    <figcaption className="mt-2">For example, tap <span className="text-cyan-200">0 and 100 mm</span> on the ruler, then <span className="text-amber-200">both ends of the part</span>.</figcaption>
  </figure>;
}

export function PartMeasure({ src, ...props }: Props) {
  const [fileUrl, setFileUrl] = useState("");
  const [error, setError] = useState("");
  const [manual, setManual] = useState(src === "");
  // Never put image bytes or signed URLs in a React key. A changed original needs a fresh scale.
  const [original, setOriginal] = useState({ src, version: 0 });
  if (original.src !== src) setOriginal({ src, version: original.version + 1 });
  useEffect(() => () => { if (fileUrl) URL.revokeObjectURL(fileUrl); }, [fileUrl]);

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!/^image\/(jpeg|png|webp|heic|heif|avif)$/i.test(file.type) || !file.size || file.size > 25 * 1024 * 1024) {
      setFileUrl("");
      setError("Choose a still photo up to 25 MB. Try a JPEG or PNG.");
      return;
    }
    setError("");
    setFileUrl(URL.createObjectURL(file));
  }

  const photo = src ?? fileUrl;
  return <div className="min-w-0 space-y-4 text-sm leading-relaxed text-[var(--ds-fg-2)]">
    <div role="group" aria-label="Measurement method" className="grid grid-cols-2 gap-1 rounded-2xl bg-[var(--ds-bg)] p-1">
      {["Photo ruler", "iPhone Measure"].map((label, index) => <button key={label} type="button" aria-pressed={manual === Boolean(index)}
        onClick={() => setManual(Boolean(index))} className={`${button} border-transparent px-1 text-slate-300 aria-pressed:bg-cyan-100 aria-pressed:text-slate-950`}>{label}</button>)}
    </div>
    {manual ? <p>Open Measure on your iPhone. Mark both ends of the part, then enter the reading here in a single unit. Use decimals for fractions.</p>
      : src === "" ? <p>The original photo is unavailable. Choose another saved photo or enter an iPhone reading.</p> : <>
        <p>{src ? "Use two marks a known distance apart, at the same height as the part. Skip the photo ruler if there’s no reliable scale." : "Lay a ruler beside the part at the same height. Take a photo straight down so both lengths are visible."}</p>
        {src === undefined && <div className="grid grid-cols-2 gap-2">
          {["Take photo", "Choose photo"].map((label, index) => <label key={label} className={`${button} relative grid place-items-center focus-within:outline-2 focus-within:outline-cyan-200`}>
            {label}<input type="file" accept="image/*" capture={index === 0 ? "environment" : undefined}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0" onChange={choose} />
          </label>)}
        </div>}
        {error && <p role="alert" className="text-amber-200">{error}</p>}
        {!photo && <ScaleExample />}
      </>}
    {(manual || photo) && <Ruler key={manual ? "manual" : fileUrl || original.version} src={manual ? undefined : photo} {...props} />}
    <p className="text-[var(--ds-fg-3)]">Estimates only. Check critical dimensions with a physical gauge before ordering or installing a part.</p>
  </div>;
}

function Ruler({ src, onUse, blocked }: Props) {
  const image = useRef<HTMLImageElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<PhotoSize>();
  const [enlarged, setEnlarged] = useState(false);
  const [canEnlarge, setCanEnlarge] = useState<boolean>();
  const [points, setPoints] = useState<Point[]>([]);
  const [cursor, setCursor] = useState<Point>();
  const [length, setLength] = useState("");
  const [unit, setUnit] = useState("mm");
  const [error, setError] = useState("");
  const result = src ? size && lengthReading(length, unit, { points, size }) : lengthReading(length, unit);
  const invalid = Boolean(length && !parseLength(length));

  useEffect(() => {
    const photo = image.current, container = panel.current;
    if (!size || !photo || !container || enlarged || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      setCanEnlarge(photo.clientWidth + 8 < Math.min(size.width, container.clientWidth));
    });
    observer.observe(photo);
    observer.observe(container);
    return () => observer.disconnect();
  }, [size, enlarged]);

  function place(event: MouseEvent<HTMLButtonElement>) {
    if (!size || !image.current || points.length === 4) return;
    const rect = image.current.getBoundingClientRect();
    const point = event.detail === 0 ? cursor ?? { x: 0.5, y: 0.5 } :
      { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height };
    if (!(point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1)) return;
    if (points.length % 2 && !photoDistance(points[points.length - 1], point, size)) {
      setError("Place the ends farther apart or take a closer photo.");
      return;
    }
    setPoints([...points, point]);
    setCursor(undefined);
    setError("");
  }

  function move(event: KeyboardEvent<HTMLButtonElement>) {
    const dx = Number(event.key === "ArrowRight") - Number(event.key === "ArrowLeft");
    const dy = Number(event.key === "ArrowDown") - Number(event.key === "ArrowUp");
    if ((!dx && !dy) || points.length === 4) return;
    event.preventDefault();
    const step = event.shiftKey ? 0.1 : 0.01;
    const clamp = (value: number) => Math.max(0, Math.min(1, value));
    setCursor({ x: clamp((cursor?.x ?? 0.5) + dx * step), y: clamp((cursor?.y ?? 0.5) + dy * step) });
  }

  function undo(count: number) {
    setPoints(points.slice(0, count));
    setCursor(undefined);
    setError("");
  }

  return <div ref={panel} className="min-w-0 space-y-3">
    <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] items-end gap-2">
      <label className="font-semibold">{src ? "Reference length" : "iPhone reading"}
        <input className={field} type="text" inputMode="decimal" autoComplete="off" placeholder={src ? "e.g. 100" : "e.g. 62.5"}
          value={length} aria-invalid={invalid} onChange={event => setLength(event.target.value)} />
      </label>
      <label className="font-semibold">Length unit
        <span className="relative block">
          <select className={`${field} appearance-none [color-scheme:dark]`} aria-label="Length unit" value={unit} onChange={event => setUnit(event.target.value)}>
            <option>mm</option><option>cm</option><option>in</option>
          </select>
          <svg aria-hidden="true" viewBox="0 0 16 16" className="pointer-events-none absolute right-3 top-4 size-4">
            <path d="m3 6 5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" />
          </svg>
        </span>
      </label>
    </div>
    {invalid && <p role="alert" className="text-amber-200">Enter a positive decimal number without units.</p>}
    {src && <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p aria-live="polite" className="font-semibold">
          <span className={points.length < 2 ? "text-cyan-200" : "text-amber-200"}>{points.length}/4</span>
          {" · "}{points.length === 4 && !length ? "Enter the reference length above." : hints[points.length]}
        </p>
        {size && (enlarged || (canEnlarge ?? size.height > size.width)) && <button type="button" className={button} onClick={() => setEnlarged(!enlarged)}>
          {enlarged ? "Fit photo" : "Enlarge photo"}
        </button>}
      </div>
      <button type="button" aria-label="Mark endpoints on the photo" aria-description="Use the arrow keys to move the crosshair and Enter to place a point."
        className="relative mx-auto block w-fit max-w-full cursor-crosshair select-none overflow-hidden rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-200"
        onClick={place} onKeyDown={move} disabled={!size || points.length === 4}>
        <img ref={image} className={`block h-auto w-auto max-w-full ${enlarged ? "max-h-[135dvh]" : "max-h-[55dvh]"}`} alt="Original photo for measuring" src={src} draggable={false}
          onLoad={({ currentTarget }) => setSize({ width: currentTarget.naturalWidth, height: currentTarget.naturalHeight })}
          onError={() => { setSize(undefined); setError("Couldn’t open this photo. Try a JPEG or PNG, or enter an iPhone reading."); }} />
        <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
          {[0, 2].map(index => {
            const a = points[index], b = points[index + 1];
            if (!a || !b) return null;
            const ends = { x1: a.x * 100 + "%", y1: a.y * 100 + "%", x2: b.x * 100 + "%", y2: b.y * 100 + "%" };
            return <g key={index}>
              <line {...ends} stroke="#020617" strokeWidth="5" />
              <line {...ends} stroke={index ? "#fcd34d" : "#67e8f9"} strokeWidth="3" strokeDasharray={index ? undefined : "7 3"} />
            </g>;
          })}
          {points.map((point, index) => <g key={index}>
            <circle cx={point.x * 100 + "%"} cy={point.y * 100 + "%"} r="7" fill="none" stroke="#020617" strokeWidth="5" />
            <circle cx={point.x * 100 + "%"} cy={point.y * 100 + "%"} r="7" fill="none" stroke={index < 2 ? "#67e8f9" : "#fcd34d"} strokeWidth="3" />
          </g>)}
          {cursor && <circle cx={cursor.x * 100 + "%"} cy={cursor.y * 100 + "%"} r="5" fill="white" stroke="#020617" strokeWidth="2" />}
        </svg>
      </button>
      {size && <div className="flex flex-wrap justify-between gap-2">
        <button type="button" className={button} disabled={!points.length} onClick={() => undo(points.length - 1)}>Undo point</button>
        <button type="button" className={button} disabled={!points.length} onClick={() => undo(points.length > 2 ? 2 : 0)}>{points.length > 2 ? "New length" : "Start over"}</button>
      </div>}
      {error && <p role="alert" className="text-amber-200">{error}</p>}
    </>}
    {result && <div className="space-y-3 rounded-xl border border-amber-300/30 bg-amber-200/5 p-3">
      <div>
        <p className="text-sm font-semibold text-amber-100">{src ? "Photo estimate" : "iPhone estimate"}</p>
        <output aria-label="Estimated length" className="block break-words text-3xl font-semibold tabular-nums text-amber-200">≈ {result.reading} {result.unit}</output>
        <p className="mt-1 tabular-nums">{equivalentLengths(result)}</p>
      </div>
      {!onUse && src?.startsWith("blob:") && <button type="button" className={button} onClick={() => {
        if (!image.current) return;
        try { downloadMeasuredPhoto(image.current, points, parseLength(length)!, result); }
        catch { setError("Couldn’t save a copy. Take a screenshot to keep the marked photo."); }
      }}>Save marked photo</button>}
      {onUse && <>
        <button type="button" disabled={Boolean(blocked)} className={`${button} w-full bg-cyan-100 text-slate-950`} onClick={() => onUse(result)}>Use in service record</button>
        {blocked && <p>{blocked}</p>}
      </>}
    </div>}
  </div>;
}
