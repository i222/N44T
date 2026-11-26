use std::collections::BTreeMap;
use std::io::{self, IsTerminal, Write};
use std::time::Instant;

use serde_json::Value;

use crate::extract::info_rules::INFO_VALUE_SEPARATOR;
use crate::record::ScanRecord;

#[derive(Debug, Default, Clone, Copy)]
struct TypeStats {
    files: u64,
    with_meta: u64,
}

/// Live progress / stats renderer for stderr. Separate from JSONL output.
pub struct ConsoleReporter {
    started_at: Instant,
    out_path: String,
    root: String,
    total_files: u64,
    total_bytes: u64,
    with_meta: u64,
    skipped_files: u64,
    by_mime: BTreeMap<String, TypeStats>,
    by_source: BTreeMap<String, u64>,
    last_path: String,
    last_render: Instant,
    rendered_lines: usize,
    enabled: bool,
    force_every: u64,
}

impl ConsoleReporter {
    pub fn new(root: &str, out_path: &str) -> Self {
        let enabled = io::stderr().is_terminal();
        let mut reporter = Self {
            started_at: Instant::now(),
            out_path: out_path.to_string(),
            root: root.to_string(),
            total_files: 0,
            total_bytes: 0,
            with_meta: 0,
            skipped_files: 0,
            by_mime: BTreeMap::new(),
            by_source: BTreeMap::new(),
            last_path: String::new(),
            last_render: Instant::now(),
            rendered_lines: 0,
            enabled,
            force_every: 25,
        };
        if enabled {
            hide_cursor();
            reporter.render(true);
        }
        // Non-TTY: only emit periodic/final lines from on_record / finish.
        reporter
    }

    pub fn set_skipped(&mut self, skipped: u64) {
        if skipped != self.skipped_files {
            self.skipped_files = skipped;
            self.render(false);
        }
    }

    pub fn on_record(&mut self, record: &ScanRecord) {
        self.total_files += 1;
        self.total_bytes += record.logical_size.unwrap_or(0);

        let mime = record.mime_type.as_deref().unwrap_or("unknown").to_string();
        let has_meta = record.info.as_ref().is_some_and(|info| {
            info.keys().any(|key| {
                ["exif_", "track_", "audio_", "pdf_", "png_text_"]
                    .iter()
                    .any(|prefix| key.starts_with(prefix))
            })
        });
        if has_meta {
            self.with_meta += 1;
        }

        let stats = self.by_mime.entry(mime).or_default();
        stats.files += 1;
        if has_meta {
            stats.with_meta += 1;
        }

        for source in sources_from_record(record) {
            *self.by_source.entry(source).or_default() += 1;
        }

        if let Some(path) = record.path.as_deref() {
            self.last_path = path.to_string();
        }

        let due = self.total_files.is_multiple_of(self.force_every)
            || self.last_render.elapsed().as_millis() >= 100;
        if due {
            self.render(false);
        }
    }

    pub fn finish(mut self) {
        self.render(true);
        if self.enabled {
            show_cursor();
        }
        let _ = io::stderr().flush();
    }

    fn render(&mut self, force: bool) {
        if !self.enabled && !force {
            return;
        }
        if !self.enabled {
            // Non-TTY: print a compact final (or periodic) line.
            if force || self.total_files.is_multiple_of(500) {
                eprintln!(
                    "scanned {} files · meta {} · skipped {} · sources {} · {} · {:.1} files/s · out {}",
                    self.total_files,
                    self.with_meta,
                    self.skipped_files,
                    self.by_source.len(),
                    format_bytes(self.total_bytes),
                    self.rate(),
                    self.out_path
                );
            }
            return;
        }

        let frame = self.format_frame();
        let lines: Vec<&str> = frame.lines().collect();
        let line_count = lines.len();
        let mut err = io::stderr().lock();

        if self.rendered_lines > 0 {
            let _ = write!(err, "\x1b[{}A", self.rendered_lines);
        }

        for line in &lines {
            let _ = writeln!(err, "\x1b[2K{line}");
        }
        // Clear leftover lines if the new frame is shorter.
        if line_count < self.rendered_lines {
            for _ in 0..(self.rendered_lines - line_count) {
                let _ = writeln!(err, "\x1b[2K");
            }
            let _ = write!(err, "\x1b[{}A", self.rendered_lines - line_count);
        }

        let _ = err.flush();
        self.rendered_lines = line_count;
        self.last_render = Instant::now();
    }

    fn format_frame(&self) -> String {
        let elapsed = format_duration(self.started_at.elapsed().as_secs());
        let rate = self.rate();
        let mut out = String::new();

        out.push_str("┌─ n44-scanner ──────────────────────────────────────────\n");
        out.push_str(&format!("│ root   {}\n", truncate(&self.root, 52)));
        out.push_str(&format!("│ out    {}\n", truncate(&self.out_path, 52)));
        out.push_str("├────────────────────────────────────────────────────────\n");
        out.push_str(&format!(
            "│ files  {:>10}    {:>7.1}/s    {}\n",
            format_count(self.total_files),
            rate,
            elapsed
        ));
        out.push_str(&format!("│ size   {:>10}\n", format_bytes(self.total_bytes)));
        out.push_str(&format!(
            "│ meta   {:>10}    skipped {:>10}\n",
            format_count(self.with_meta),
            format_count(self.skipped_files)
        ));
        out.push_str("├─ by mime                              files      meta ─\n");

        if self.by_mime.is_empty() {
            out.push_str("│ (waiting…)\n");
        } else {
            for (mime, stats) in &self.by_mime {
                out.push_str(&format!(
                    "│ {:<34} {:>8} {:>9}\n",
                    truncate(mime, 34),
                    format_count(stats.files),
                    format_count(stats.with_meta)
                ));
            }
        }

        out.push_str("├─ by source                                    files ─\n");
        if self.by_source.is_empty() {
            out.push_str("│ (none)\n");
        } else {
            for (source, count) in &self.by_source {
                out.push_str(&format!(
                    "│ {:<40} {:>12}\n",
                    truncate(source, 40),
                    format_count(*count)
                ));
            }
        }

        out.push_str("├────────────────────────────────────────────────────────\n");
        out.push_str(&format!(
            "│ last   {}\n",
            if self.last_path.is_empty() {
                "—".to_string()
            } else {
                truncate(&self.last_path, 52)
            }
        ));
        out.push_str("└────────────────────────────────────────────────────────");
        out
    }

    fn rate(&self) -> f64 {
        let secs = self.started_at.elapsed().as_secs_f64().max(0.001);
        self.total_files as f64 / secs
    }
}

impl Drop for ConsoleReporter {
    fn drop(&mut self) {
        if self.enabled {
            show_cursor();
        }
    }
}

fn sources_from_record(record: &ScanRecord) -> Vec<String> {
    let Some(info) = record.info.as_ref() else {
        return Vec::new();
    };
    let Some(value) = info.get("source") else {
        return Vec::new();
    };
    match value {
        // Several matched rules are joined into one string; count each value separately.
        Value::String(s) => s
            .split(INFO_VALUE_SEPARATOR.trim())
            .map(str::trim)
            .filter(|item| !item.is_empty())
            .map(str::to_string)
            .collect(),
        _ => Vec::new(),
    }
}

fn hide_cursor() {
    let _ = write!(io::stderr(), "\x1b[?25l");
}

fn show_cursor() {
    let _ = write!(io::stderr(), "\x1b[?25h");
}

fn format_count(n: u64) -> String {
    let s = n.to_string();
    let mut out = String::new();
    for (i, ch) in s.chars().rev().enumerate() {
        if i > 0 && i % 3 == 0 {
            out.push(',');
        }
        out.push(ch);
    }
    out.chars().rev().collect()
}

fn format_bytes(bytes: u64) -> String {
    const UNITS: [&str; 5] = ["B", "KB", "MB", "GB", "TB"];
    let mut value = bytes as f64;
    let mut unit = 0;
    while value >= 1024.0 && unit < UNITS.len() - 1 {
        value /= 1024.0;
        unit += 1;
    }
    if unit == 0 {
        format!("{} {}", bytes, UNITS[unit])
    } else {
        format!("{:.1} {}", value, UNITS[unit])
    }
}

fn format_duration(secs: u64) -> String {
    let h = secs / 3600;
    let m = (secs % 3600) / 60;
    let s = secs % 60;
    format!("{h:02}:{m:02}:{s:02}")
}

fn truncate(s: &str, max: usize) -> String {
    let chars: Vec<char> = s.chars().collect();
    if chars.len() <= max {
        s.to_string()
    } else if max <= 1 {
        "…".to_string()
    } else {
        let keep = max - 1;
        let start = chars.len().saturating_sub(keep);
        format!("…{}", chars[start..].iter().collect::<String>())
    }
}
