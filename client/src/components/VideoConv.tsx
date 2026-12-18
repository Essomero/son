/**
 * The "Video" page: convert video files to audio. Upload an MP4, MOV, or
 * other video file, pick the output format and bitrate, and save the audio
 * to a folder on your machine. The server runs ffmpeg to extract the audio
 * stream — no re-encoding of the audio unless the format changes.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, FileVideo, Loader2, X } from "lucide-react";

import type { VideoConvFormat } from "../lib/types";
import { VIDEO_CONVERT_URL, sonFetch } from "../lib/son";
import { fmtSize, parseError, sanitizeStem, VIDEO_BITRATES, VIDEO_FORMATS } from "../lib/audioFile";
import { OptionPicker } from "./OptionPicker";

interface ConvertFile {
  file: File;
  name: string;
}

interface ConvertResult {
  name: string;
  path?: string;
  size?: number;
  error?: string;
}

interface ExportDefaults {
  dir: string;
  ffmpeg: boolean;
  ffprobe: boolean;
}

export function VideoConv() {
  const [files, setFiles] = useState<ConvertFile[]>([]);
  const [format, setFormat] = useState<VideoConvFormat>("mp3");
  const [bitrate, setBitrate] = useState(192);
  const [dir, setDir] = useState("");
  const [converting, setConverting] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [results, setResults] = useState<ConvertResult[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [ffmpegOk, setFfmpegOk] = useState(true);
  const inputRef = useRef<HTMLInputElement>(null);

  // Load defaults on mount
  useEffect(() => {
    sonFetch("/export/defaults")
      .then((r) => r.json().catch(() => null) as Promise<ExportDefaults | null>)
      .then((d) => {
        if (d) {
          setDir(d.dir || "");
          setFfmpegOk(d.ffmpeg);
        }
      })
      .catch(() => { /* server might not be up yet */ });
  }, []);

  const handleFiles = useCallback((picked: FileList | null) => {
    if (!picked || picked.length === 0) return;
    const videoExts = /\.(mp4|mov|avi|mkv|webm|wmv|flv|m4v|3gp|ogv)$/i;
    const valid: ConvertFile[] = [];
    for (const f of picked) {
      if (videoExts.test(f.name) || f.type.startsWith("video/")) {
        valid.push({ file: f, name: f.name });
      }
    }
    if (valid.length === 0) {
      setError("No video files found — select MP4, MOV, AVI, MKV, WebM, or other video formats.");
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
    } catch { /* permission denied — not critical */ }
  }, []);

  const convert = useCallback(async () => {
    if (files.length === 0 || converting) return;
    setConverting(true);
    setError(null);
    setResults([]);
    setProgress({ done: 0, total: files.length });

    const out: ConvertResult[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      try {
        const stem = sanitizeStem(f.name.replace(/\.[^.]+$/, ""));
        const formData = new FormData();
        formData.append("file", f.file);
        formData.append(
          "payload",
          JSON.stringify({
            format,
            bitrate,
            dir: dir.trim() || undefined,
            filename: `${stem}.${format}`,
          }),
        );

        const res = await sonFetch(VIDEO_CONVERT_URL, {
          method: "POST",
          body: formData,
        });
        const data = (await res.json().catch(() => null)) as {
          detail?: string;
          path?: string;
          size?: number;
        } | null;
        if (!res.ok) {
          out.push({ name: f.name, error: data?.detail || `Conversion failed (HTTP ${res.status}).` });
        } else {
          out.push({ name: f.name, path: data?.path ?? "", size: data?.size ?? 0 });
        }
      } catch (e) {
        out.push({ name: f.name, error: e instanceof Error ? e.message : "Conversion failed." });
      }
      setProgress({ done: i + 1, total: files.length });
    }
    setResults(out);
    setConverting(false);
  }, [files, format, bitrate, dir, converting]);

  const ffmpegCmd = useCallback(() => {
    if (results.length === 0) return;
    const lines = results
      .filter((r) => r.path && !r.error)
      .map((r) => `ffmpeg -i "${r.name}" -c:a libmp3lame -b:a ${bitrate}k "${r.path}"`);
    if (lines.length === 0) return;
    navigator.clipboard.writeText(lines.join("\n")).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }).catch(() => {});
  }, [results, bitrate]);

  return (
    <section className="videoconv">
      <div className="field">
        <p className="field-hint">
          Pick one or more video files to extract their audio tracks into {format.toUpperCase()} files.
          The server runs ffmpeg — audio is re-encoded to the chosen format and bitrate.
        </p>
      </div>

      <div className="videoconv-dropzone">
        <input
          ref={inputRef}
          type="file"
          accept="video/*,.mp4,.mov,.avi,.mkv,.webm,.wmv,.flv,.m4v,.3gp,.ogv"
          multiple
          className="videoconv-input"
          onChange={(e) => handleFiles(e.target.files)}
          aria-label="Select video files"
        />
        <div
          className="videoconv-drop-target"
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); e.currentTarget.classList.add("drag-over"); }}
          onDragLeave={(e) => { e.currentTarget.classList.remove("drag-over"); }}
          onDrop={(e) => {
            e.preventDefault();
            e.currentTarget.classList.remove("drag-over");
            handleFiles(e.dataTransfer.files);
          }}
        >
          <FileVideo size={28} aria-hidden />
          <span>{files.length === 0 ? "Drop video files here or click to browse" : "Add more files"}</span>
        </div>
      </div>

      {files.length > 0 && (
        <ul className="videoconv-filelist">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="videoconv-file">
              <span className="videoconv-file-name">{f.name}</span>
              <span className="videoconv-file-size">{fmtSize(f.file.size)}</span>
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
          <h3 className="export-heading">Convert &amp; save</h3>
          <div className="export-grid">
            <div className="export-field">
              <span className="export-label">Output format</span>
              <OptionPicker
                options={VIDEO_FORMATS}
                value={format}
                onChange={(v) => setFormat(v as VideoConvFormat)}
                label="Format"
              />
            </div>
            <div className="export-field">
              <span className="export-label">Bitrate</span>
              <OptionPicker
                options={VIDEO_BITRATES.map((b) => ({ value: String(b), label: `${b} kbps` }))}
                value={String(bitrate)}
                onChange={(v) => setBitrate(Number(v))}
                label="Bitrate"
              />
            </div>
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
              onClick={() => void convert()}
              disabled={converting || files.length === 0}
            >
              {converting ? (
                <Loader2 size={15} className="spin" aria-hidden />
              ) : (
                <FileVideo size={15} aria-hidden />
              )}
              {converting
                ? `Converting ${progress.done + 1} of ${progress.total}…`
                : `Convert ${files.length} ${files.length === 1 ? "file" : "files"} to ${format.toUpperCase()}`}
            </button>
          </div>

          {!ffmpegOk && (
            <p className="reader-error">
              <span>ffmpeg isn't installed on the server — install it (<code>brew install ffmpeg</code>) to convert video files.</span>
            </p>
          )}
          {error && (
            <p className="reader-error" role="alert">
              {error}
            </p>
          )}
          {results.length > 0 && (
            <>
              <ul className="tagger-results">
                {results.map((r, i) => (
                  <li key={`${r.name}-${i}`} className={r.error ? "tagger-ep-bad" : "export-result"}>
                    {r.error ? (
                      <>
                        <strong>{r.name}</strong> — {r.error}
                      </>
                    ) : (
                      <>
                        Saved <strong>{r.path}</strong> ({fmtSize(r.size ?? 0)})
                      </>
                    )}
                  </li>
                ))}
              </ul>
              <div className="export-actions">
                <button
                  type="button"
                  className={`icon-btn export-copy${copied ? " copied" : ""}`}
                  onClick={ffmpegCmd}
                  title="Copy ffmpeg commands"
                  aria-label="Copy ffmpeg commands"
                >
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                </button>
              </div>
            </>
          )}
        </section>
      )}

      {files.length === 0 && (
        <p className="reader-note">
          <FileVideo size={14} aria-hidden />
          Drop an MP4, MOV, or any video file to extract its audio. One file or
          many — each is converted independently to the chosen format.
        </p>
      )}
    </section>
  );
}