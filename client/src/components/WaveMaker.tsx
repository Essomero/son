/**
 * The "Wave" page: generate waveform visualization videos from audio files.
 * Upload audio, pick a wave style, colors, and size — the server renders a
 * video with actual audio waveform data using Pillow + ffmpeg.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, FileAudio, Loader2, X } from "lucide-react";

import type { WaveStyle } from "../lib/types";
import { WAVE_RENDER_URL, sonFetch } from "../lib/son";
import { fmtSize, parseError, sanitizeStem } from "../lib/audioFile";
import { OptionPicker } from "./OptionPicker";

const WAVE_STYLES: { value: WaveStyle; label: string }[] = [
  { value: "bars", label: "Bars" },
  { value: "line", label: "Line" },
  { value: "filled", label: "Filled" },
  { value: "point", label: "Point" },
  { value: "circular", label: "Circular" },
];

const WAVE_RESOLUTIONS: { value: string; label: string }[] = [
  { value: "1920x1080", label: "Full HD (1920×1080)" },
  { value: "1280x720", label: "HD (1280×720)" },
  { value: "854x480", label: "SD (854×480)" },
  { value: "1080x1920", label: "Vertical HD (1080×1920)" },
];

const WAVE_BITRATES = [64, 96, 128, 192, 256, 320];

interface WaveFile {
  file: File;
  name: string;
}

interface WaveResult {
  name: string;
  path?: string;
  size?: number;
  error?: string;
}

export function WaveMaker() {
  const [files, setFiles] = useState<WaveFile[]>([]);
  const [style, setStyle] = useState<WaveStyle>("bars");
  const [resolution, setResolution] = useState("1920x1080");
  const [fgColor, setFgColor] = useState("#ff6b35");
  const [fgColor2, setFgColor2] = useState("#c035a0");
  const [bgColor, setBgColor] = useState("#000000");
  const [barCount, setBarCount] = useState(180);
  const [bitrate, setBitrate] = useState(192);
  const [dir, setDir] = useState("");
  const [converting, setConverting] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [results, setResults] = useState<WaveResult[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [ffmpegOk, setFfmpegOk] = useState(true);
  const [sensitivity, setSensitivity] = useState(1.0);
  const inputRef = useRef<HTMLInputElement>(null);

  // Load defaults on mount
  useEffect(() => {
    sonFetch("/export/defaults")
      .then((r) => r.json().catch(() => null))
      .then((d) => {
        if (d) {
          setDir(d.dir || "");
          setFfmpegOk(d.ffmpeg);
        }
      })
      .catch(() => {});
  }, []);

  const handleFiles = useCallback((picked: FileList | null) => {
    if (!picked || picked.length === 0) return;
    const mediaExts = /\.(mp3|m4a|wav|flac|ogg|opus|aac|wma|aiff|mp4|mov|avi|mkv|webm)$/i;
    const valid: WaveFile[] = [];
    for (const f of picked) {
      if (mediaExts.test(f.name) || f.type.startsWith("audio/") || f.type.startsWith("video/")) {
        valid.push({ file: f, name: f.name });
      }
    }
    if (valid.length === 0) {
      setError("No supported files found — select audio or video files.");
      return;
    }
    setFiles((prev) => [...prev, ...valid]);
    setError(null);
    setResults([]);
  }, []);

  const removeFile = useCallback((index: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== index));
    setResults([]);
  }, []);

  const pasteFolder = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) setDir(text.trim());
    } catch { /* not critical */ }
  }, []);

  const render = useCallback(async () => {
    if (files.length === 0 || converting) return;
    setConverting(true);
    setError(null);
    setResults([]);
    setProgress({ done: 0, total: files.length });

    const [w, h] = resolution.split("x").map(Number);
    const out: WaveResult[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      try {
        const stem = sanitizeStem(f.name.replace(/\.[^.]+$/, ""));
        const formData = new FormData();
        formData.append("file", f.file);
        formData.append(
          "payload",
          JSON.stringify({
            style,
            fg_color: fgColor,
            fg_color2: fgColor2,
            bg_color: bgColor,
            width: w,
            height: h,
            bar_count: barCount,
            sensitivity,
            bitrate,
            dir: dir.trim() || undefined,
            filename: `${stem} (waveform)`,
          }),
        );

        const res = await sonFetch(WAVE_RENDER_URL, {
          method: "POST",
          body: formData,
        });
        const data = (await res.json().catch(() => null)) as {
          detail?: string;
          path?: string;
          size?: number;
        } | null;
        if (!res.ok) {
          out.push({ name: f.name, error: data?.detail || `Render failed (HTTP ${res.status}).` });
        } else {
          out.push({ name: f.name, path: data?.path ?? "", size: data?.size ?? 0 });
        }
      } catch (e) {
        out.push({ name: f.name, error: e instanceof Error ? e.message : "Render failed." });
      }
      setProgress({ done: i + 1, total: files.length });
    }
    setResults(out);
    setConverting(false);
  }, [files, style, resolution, fgColor, fgColor2, bgColor, barCount, sensitivity, bitrate, dir, converting]);

  return (
    <section className="wavemaker">
      <div className="field">
        <p className="field-hint">
          Pick one or more audio or video files to generate waveform visualization videos.
          The server extracts the audio and renders the waveform using Pillow + ffmpeg.
        </p>
      </div>

      <div className="wavemaker-dropzone">
        <input
          ref={inputRef}
          type="file"
          accept="audio/*,video/*,.mp3,.m4a,.wav,.flac,.ogg,.opus,.aac,.mp4,.mov,.avi,.mkv,.webm"
          multiple
          className="wavemaker-input"
          onChange={(e) => handleFiles(e.target.files)}
          aria-label="Select audio files"
        />
        <div
          className="wavemaker-drop-target"
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); e.currentTarget.classList.add("drag-over"); }}
          onDragLeave={(e) => { e.currentTarget.classList.remove("drag-over"); }}
          onDrop={(e) => {
            e.preventDefault();
            e.currentTarget.classList.remove("drag-over");
            handleFiles(e.dataTransfer.files);
          }}
        >
          <FileAudio size={28} aria-hidden />
          <span>{files.length === 0 ? "Drop audio/video files here or click to browse" : "Add more files"}</span>
        </div>
      </div>

      {!ffmpegOk && (
        <p className="reader-error">
          <span>
            ffmpeg isn't installed on the server — install it (<code>brew install ffmpeg</code>) to render waveform videos.
          </span>
        </p>
      )}

      {files.length > 0 && (
        <ul className="wavemaker-filelist">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="wavemaker-file">
              <span className="wavemaker-file-name">{f.name}</span>
              <span className="wavemaker-file-size">{fmtSize(f.file.size)}</span>
              <button
                type="button"
                className="icon-btn"
                onClick={() => removeFile(i)}
                title="Remove"
                aria-label={`Remove ${f.name}`}
                disabled={converting}
              >
                <X size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}

      {files.length > 0 && (
        <section className="export-panel">
          <h3 className="export-heading">Waveform style</h3>
          <div className="export-grid">
            <div className="export-field">
              <span className="export-label">Style</span>
              <OptionPicker
                options={WAVE_STYLES}
                value={style}
                onChange={(v) => setStyle(v as WaveStyle)}
                label="Style"
              />
            </div>
            <div className="export-field">
              <span className="export-label">Resolution</span>
              <OptionPicker
                options={WAVE_RESOLUTIONS}
                value={resolution}
                onChange={(v) => setResolution(v)}
                label="Resolution"
              />
            </div>
            <div className="export-field">
              <span className="export-label">Audio bitrate</span>
              <OptionPicker
                options={WAVE_BITRATES.map((b) => ({ value: String(b), label: `${b} kbps` }))}
                value={String(bitrate)}
                onChange={(v) => setBitrate(Number(v))}
                label="Bitrate"
              />
            </div>
            <div className="export-field">
              <span className="export-label">Bar count</span>
              <input
                type="number"
                className="text-input wave-input-narrow"
                value={barCount}
                min={8}
                max={256}
                onChange={(e) => setBarCount(Math.min(256, Math.max(8, Number(e.target.value) || 64)))}
                aria-label="Number of bars"
              />
            </div>
            <div className="export-field">
              <span className="export-label">Sensitivity</span>
              <input
                type="range"
                className="wave-input-range"
                min={0.1}
                max={5}
                step={0.1}
                value={sensitivity}
                onChange={(e) => setSensitivity(Number(e.target.value))}
                aria-label="Waveform sensitivity"
              />
              <span className="wave-range-value">{sensitivity.toFixed(1)}×</span>
            </div>
          </div>

          <h3 className="export-heading">Colors</h3>
          <div className="export-grid export-grid-colors">
            <div className="export-field">
              <span className="export-label">Wave color</span>
              <div className="wave-color-row">
                <input
                  type="color"
                  className="wave-color-picker"
                  value={fgColor}
                  onChange={(e) => setFgColor(e.target.value)}
                  aria-label="Waveform foreground color"
                />
                <input
                  type="text"
                  className="text-input wave-color-text"
                  value={fgColor}
                  maxLength={7}
                  onChange={(e) => { if (/^#[0-9a-fA-F]{0,6}$/.test(e.target.value)) setFgColor(e.target.value); }}
                />
              </div>
            </div>
            {style === "filled" ? (
              <div className="export-field">
                <span className="export-label">Wave color</span>
                <div className="wave-color-row">
                  <input
                    type="color"
                    className="wave-color-picker"
                    value={fgColor}
                    onChange={(e) => setFgColor(e.target.value)}
                    aria-label="Waveform fill color"
                  />
                  <input
                    type="text"
                    className="text-input wave-color-text"
                    value={fgColor}
                    maxLength={7}
                    onChange={(e) => { if (/^#[0-9a-fA-F]{0,6}$/.test(e.target.value)) setFgColor(e.target.value); }}
                  />
                </div>
              </div>
            ) : (
              <div className="export-field">
                <span className="export-label">Wave color 2 (gradient)</span>
                <div className="wave-color-row">
                  <input
                    type="color"
                    className="wave-color-picker"
                    value={fgColor2}
                    onChange={(e) => setFgColor2(e.target.value)}
                    aria-label="Waveform secondary color"
                  />
                  <input
                    type="text"
                    className="text-input wave-color-text"
                    value={fgColor2}
                    maxLength={7}
                    onChange={(e) => { if (/^#[0-9a-fA-F]{0,6}$/.test(e.target.value)) setFgColor2(e.target.value); }}
                  />
                </div>
              </div>
            )}
            <div className="export-field">
              <span className="export-label">Background color</span>
              <div className="wave-color-row">
                <input
                  type="color"
                  className="wave-color-picker"
                  value={bgColor}
                  onChange={(e) => setBgColor(e.target.value)}
                  aria-label="Background color"
                />
                <input
                  type="text"
                  className="text-input wave-color-text"
                  value={bgColor}
                  maxLength={7}
                  onChange={(e) => { if (/^#[0-9a-fA-F]{0,6}$/.test(e.target.value)) setBgColor(e.target.value); }}
                />
              </div>
            </div>
          </div>

          <h3 className="export-heading">Save</h3>
          <div className="export-grid">
            <div className="export-field export-folder">
              <span className="export-label">
                Save folder <span className="export-label-hint">— overrides ~/Downloads</span>
              </span>
              <div className="export-folder-row">
                <input
                  className="text-input export-folder-input"
                  value={dir}
                  onChange={(e) => setDir(e.target.value)}
                  placeholder="Paste folder path to override ~/Downloads (e.g. ~/Music)"
                  aria-label="Save folder path"
                />
                <button
                  type="button"
                  className="btn ghost sm export-folder-paste"
                  onClick={() => void pasteFolder()}
                  title="Paste path from clipboard to override ~/Downloads"
                >
                  <Copy size={13} aria-hidden />
                  Paste path
                </button>
                {dir && (
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setDir("")}
                    title="Clear folder (use default ~/Downloads)"
                    aria-label="Clear folder"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
              <span className="field-hint">
                {dir
                  ? `Writing into "${dir}". Paste any folder (or file path) to override.`
                  : "Defaults to ~/Downloads. Paste any folder path above to override."}
              </span>
            </div>
          </div>

          <div className="export-actions">
            <button
              type="button"
              className="btn primary"
              onClick={() => void render()}
              disabled={converting}
            >
              {converting ? (
                <Loader2 size={15} className="spin" aria-hidden />
              ) : (
                <FileAudio size={15} aria-hidden />
              )}
              {converting
                ? `Rendering ${progress.done + 1} of ${progress.total}…`
                : `Render ${files.length === 1 ? "waveform" : `${files.length} waveforms`}`}
            </button>
          </div>
        </section>
      )}

      {error && <p className="reader-error"><span>{error}</span></p>}

      {results.length > 0 && (
        <ul className="wavemaker-results">
          {results.map((r, i) => (
            <li key={i} className={`wavemaker-result ${r.error ? "error" : "ok"}`}>
              <span className="wavemaker-result-name">{r.name}</span>
              {r.error ? (
                <span className="wavemaker-result-msg">{r.error}</span>
              ) : (
                <span className="wavemaker-result-msg">{r.path} ({fmtSize(r.size ?? 0)})</span>
              )}
            </li>
          ))}
        </ul>
      )}

      {results.length > 0 && !results.some((r) => r.error) && (
        <div className="export-actions" style={{ marginTop: 8 }}>
          <button
            type="button"
            className="btn ghost sm"
            onClick={() => {
              const lines = results
                .filter((r) => r.path && !r.error)
                .map((r) => `open "${r.path}"`);
              if (lines.length === 0) return;
              navigator.clipboard.writeText(lines.join("\n")).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }).catch(() => {});
            }}
          >
            {copied ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
            Copy paths
          </button>
        </div>
      )}
    </section>
  );
}