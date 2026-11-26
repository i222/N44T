mod lofty;
mod nom_exif;
pub mod pdf;

use std::panic::{catch_unwind, AssertUnwindSafe};

use chrono::{DateTime, Local, NaiveDate, NaiveDateTime, TimeZone};
use serde_json::{Map, Value};

use super::{ExtractContext, ExtractError, Extractor};

#[derive(Debug, Default, Clone)]
pub struct MediaParseResult {
    pub exif: Map<String, Value>,
    pub track: Map<String, Value>,
    pub audio: Map<String, Value>,
    pub pdf: Map<String, Value>,
    pub png_text: Map<String, Value>,
}

impl MediaParseResult {
    fn merge(&mut self, other: Self) {
        merge_map(&mut self.exif, other.exif);
        merge_map(&mut self.track, other.track);
        merge_map(&mut self.audio, other.audio);
        merge_map(&mut self.pdf, other.pdf);
        merge_map(&mut self.png_text, other.png_text);
    }
}

#[derive(Default)]
pub struct MediaExtractor;

impl MediaExtractor {
    pub fn new() -> Self {
        Self
    }
}

impl Extractor for MediaExtractor {
    fn name(&self) -> &'static str {
        "media"
    }

    fn apply(&self, ctx: &mut ExtractContext) -> Result<(), ExtractError> {
        let mime = ctx.record.mime_type.as_deref();
        let media_type = ctx.record.media_type.as_deref();
        let extension = ctx.record.extension.as_deref();
        let path = ctx.file_path.as_path();
        let config = &ctx.config;
        let mut parsed = MediaParseResult::default();

        if (config.exif.as_ref().is_some_and(|section| !section.fields.is_empty())
            || config.track.as_ref().is_some_and(|section| !section.fields.is_empty())
            || config.png_text.as_ref().is_some_and(|section| !section.fields.is_empty()))
            && should_try_nom_exif(mime, media_type, extension)
        {
            if let Some(result) = soft_parse(|| nom_exif::extract_with_nom_exif(path)) {
                parsed.merge(result);
            }
        }
        if config.audio.as_ref().is_some_and(|section| !section.fields.is_empty())
            && should_try_lofty(mime, media_type, extension)
        {
            if let Some(result) = soft_parse(|| lofty::extract_with_lofty(path)) {
                parsed.merge(result);
            }
        }
        if config.pdf.as_ref().is_some_and(|section| !section.fields.is_empty())
            && pdf::should_try_pdf(mime, media_type, extension)
        {
            if let Some(result) = soft_parse(|| pdf::extract_pdf(path)) {
                parsed.merge(result);
            }
        }

        if let Some(section) = &config.exif {
            apply_section(&mut ctx.record, "exif", &section.fields, &section.tags, &parsed.exif);
        }
        if let Some(section) = &config.track {
            apply_section(&mut ctx.record, "track", &section.fields, &section.tags, &parsed.track);
        }
        if let Some(section) = &config.audio {
            apply_section(&mut ctx.record, "audio", &section.fields, &section.tags, &parsed.audio);
        }
        if let Some(section) = &config.pdf {
            apply_section(&mut ctx.record, "pdf", &section.fields, &section.tags, &parsed.pdf);
        }
        if let Some(section) = &config.png_text {
            apply_section(
                &mut ctx.record,
                "png_text",
                &section.fields,
                &section.tags,
                &parsed.png_text,
            );
        }

        Ok(())
    }
}

fn merge_map(target: &mut Map<String, Value>, source: Map<String, Value>) {
    for (key, value) in source {
        target.entry(key).or_insert(value);
    }
}

fn apply_section(
    record: &mut crate::record::ScanRecord,
    section_name: &str,
    fields: &[String],
    tags: &[String],
    values: &Map<String, Value>,
) {
    if fields.is_empty() {
        return;
    }
    let info = record.info.get_or_insert_with(Map::new);
    let mut copied = false;
    for field in fields {
        let Some(value) = values.get(field) else {
            continue;
        };
        if field == "gps" {
            copied |= copy_gps(info, section_name, value);
            continue;
        }
        let Some(value) = normalize_scalar(section_name, field, value) else {
            continue;
        };
        info.insert(format!("{section_name}_{field}"), value);
        copied = true;
    }
    if info.is_empty() {
        record.info = None;
    }
    if copied {
        let record_tags = record.tags.get_or_insert_with(Vec::new);
        for tag in tags {
            let tag = tag.trim();
            if !tag.is_empty() && !record_tags.iter().any(|existing| existing == tag) {
                record_tags.push(tag.to_string());
            }
        }
    }
}

fn normalize_scalar(section: &str, field: &str, value: &Value) -> Option<Value> {
    if is_date_field(section, field) {
        return value.as_str().and_then(parse_datetime).map(Value::from);
    }
    match value {
        Value::String(value) => {
            let trimmed = value.trim();
            (!trimmed.is_empty()).then(|| Value::String(trimmed.to_string()))
        }
        Value::Number(_) | Value::Bool(_) => Some(value.clone()),
        Value::Null | Value::Array(_) | Value::Object(_) => None,
    }
}

fn is_date_field(section: &str, field: &str) -> bool {
    matches!(
        (section, field),
        ("exif", "captured_at")
            | ("track", "created_at")
            | ("audio", "date")
            | ("pdf", "created" | "modified")
            | ("png_text", "created_at")
    )
}

fn parse_datetime(raw: &str) -> Option<i64> {
    let raw = raw.trim();
    if raw.is_empty() {
        return None;
    }
    if let Ok(value) = DateTime::parse_from_rfc3339(raw) {
        return Some(value.timestamp());
    }
    let normalized = raw.strip_prefix("D:").unwrap_or(raw);
    if normalized.len() >= 8 && normalized[..8].chars().all(|ch| ch.is_ascii_digit()) {
        if let Some(value) = parse_pdf_datetime(normalized) {
            return Some(value);
        }
    }
    for format in ["%Y:%m:%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d %H:%M:%S"] {
        if let Ok(value) = NaiveDateTime::parse_from_str(raw, format) {
            return local_timestamp(value);
        }
    }
    NaiveDate::parse_from_str(raw, "%Y-%m-%d")
        .ok()
        .and_then(|date| date.and_hms_opt(0, 0, 0))
        .and_then(local_timestamp)
}

fn parse_pdf_datetime(raw: &str) -> Option<i64> {
    let digits: String = raw.chars().take_while(|ch| ch.is_ascii_digit()).collect();
    if digits.len() < 8 {
        return None;
    }
    let year = digits[0..4].parse().ok()?;
    let month = digits[4..6].parse().ok()?;
    let day = digits[6..8].parse().ok()?;
    let hour = digits.get(8..10).and_then(|value| value.parse().ok()).unwrap_or(0);
    let minute = digits.get(10..12).and_then(|value| value.parse().ok()).unwrap_or(0);
    let second = digits.get(12..14).and_then(|value| value.parse().ok()).unwrap_or(0);
    let naive = NaiveDate::from_ymd_opt(year, month, day)?.and_hms_opt(hour, minute, second)?;
    let rest = &raw[digits.len()..];
    if rest.starts_with('Z') {
        return Some(naive.and_utc().timestamp());
    }
    if let Some(sign) = rest.chars().next().filter(|value| matches!(value, '+' | '-')) {
        let offset_digits: String =
            rest[1..].chars().filter(|value| value.is_ascii_digit()).collect();
        if offset_digits.len() >= 2 {
            let hours: i32 = offset_digits[0..2].parse().ok()?;
            let minutes: i32 =
                offset_digits.get(2..4).and_then(|value| value.parse().ok()).unwrap_or(0);
            let seconds = hours.checked_mul(3600)?.checked_add(minutes.checked_mul(60)?)?;
            let seconds = if sign == '-' { -seconds } else { seconds };
            return chrono::FixedOffset::east_opt(seconds)?
                .from_local_datetime(&naive)
                .single()
                .map(|value| value.timestamp());
        }
    }
    local_timestamp(naive)
}

fn local_timestamp(value: NaiveDateTime) -> Option<i64> {
    Local.from_local_datetime(&value).earliest().map(|value| value.timestamp())
}

fn copy_gps(info: &mut Map<String, Value>, section: &str, value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    let Some(lat) = object.get("lat").and_then(Value::as_f64) else {
        return false;
    };
    let Some(lon) = object.get("lon").and_then(Value::as_f64) else {
        return false;
    };
    if !lat.is_finite()
        || !lon.is_finite()
        || !(-90.0..=90.0).contains(&lat)
        || !(-180.0..=180.0).contains(&lon)
    {
        return false;
    }
    info.insert(format!("{section}_gps_lat"), Value::from(lat));
    info.insert(format!("{section}_gps_lon"), Value::from(lon));
    if let Some(alt) = object.get("alt").and_then(Value::as_f64).filter(|alt| alt.is_finite()) {
        info.insert(format!("{section}_gps_alt"), Value::from(alt));
    }
    true
}

/// Run a media backend; map `Err` and panics (e.g. nom-exif overflow in `webm.rs`) to `None`.
fn soft_parse<F>(f: F) -> Option<MediaParseResult>
where
    F: FnOnce() -> Result<Option<MediaParseResult>, String>,
{
    match catch_unwind(AssertUnwindSafe(f)) {
        Ok(Ok(v)) => v,
        Ok(Err(_)) | Err(_) => None,
    }
}

fn should_try_nom_exif(
    mime: Option<&str>,
    media_type: Option<&str>,
    extension: Option<&str>,
) -> bool {
    if let Some(m) = mime {
        if matches!(
            m,
            "image/jpeg"
                | "image/png"
                | "image/heic"
                | "image/heif"
                | "image/avif"
                | "image/tiff"
                | "image/x-adobe-dng"
                | "audio/mp4"
                | "audio/x-m4a"
                | "audio/m4a"
        ) || m.starts_with("video/")
        {
            return true;
        }
    }

    if let Some(ext) = extension.map(|e| e.to_ascii_lowercase()) {
        if matches!(
            ext.as_str(),
            "jpg"
                | "jpeg"
                | "png"
                | "heic"
                | "heif"
                | "avif"
                | "tif"
                | "tiff"
                | "cr3"
                | "raf"
                | "iiq"
                | "mp4"
                | "m4v"
                | "m4a"
                | "mov"
                | "3gp"
                | "mkv"
                | "webm"
                | "mka"
        ) {
            return true;
        }
    }

    matches!(media_type, Some("Image") | Some("Video"))
}

fn should_try_lofty(mime: Option<&str>, media_type: Option<&str>, extension: Option<&str>) -> bool {
    if matches!(media_type, Some("Audio")) {
        return true;
    }
    if let Some(m) = mime {
        if m.starts_with("audio/") {
            return true;
        }
    }
    if let Some(ext) = extension.map(|e| e.to_ascii_lowercase()) {
        return matches!(
            ext.as_str(),
            "mp3"
                | "flac"
                | "ogg"
                | "oga"
                | "opus"
                | "wav"
                | "aiff"
                | "aif"
                | "aac"
                | "m4a"
                | "mp4"
                | "wma"
                | "ape"
        );
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nom_exif_for_jpeg_mime() {
        assert!(should_try_nom_exif(Some("image/jpeg"), Some("Image"), Some("jpg")));
    }

    #[test]
    fn lofty_for_mp3() {
        assert!(should_try_lofty(Some("audio/mpeg"), Some("Audio"), Some("mp3")));
        assert!(!should_try_nom_exif(Some("audio/mpeg"), Some("Audio"), Some("mp3")));
    }

    #[test]
    fn nom_exif_for_heic_by_extension() {
        assert!(should_try_nom_exif(
            Some("application/octet-stream"),
            Some("Binary"),
            Some("heic")
        ));
    }

    #[test]
    fn pdf_for_application_pdf() {
        assert!(pdf::should_try_pdf(Some("application/pdf"), Some("Document"), Some("pdf")));
        assert!(!should_try_lofty(Some("application/pdf"), Some("Document"), Some("pdf")));
        assert!(!should_try_nom_exif(Some("application/pdf"), Some("Document"), Some("pdf")));
    }

    #[test]
    fn soft_parse_swallows_err() {
        assert!(soft_parse(|| Err("boom".into())).is_none());
    }

    #[test]
    fn soft_parse_swallows_panic() {
        assert!(soft_parse(|| panic!("nom-exif overflow")).is_none());
    }

    #[test]
    fn soft_parse_keeps_ok() {
        let got = soft_parse(|| {
            let mut result = MediaParseResult::default();
            result.audio.insert("artist".into(), Value::String("Artist".into()));
            Ok(Some(result))
        });
        assert!(got.is_some());
    }

    #[test]
    fn normalizes_scalars_and_rejects_empty_composites() {
        assert_eq!(
            normalize_scalar("audio", "artist", &Value::String("  A  ".into())),
            Some(Value::String("A".into()))
        );
        assert_eq!(normalize_scalar("pdf", "encrypted", &Value::Bool(false)), Some(false.into()));
        assert_eq!(normalize_scalar("audio", "track", &Value::from(0)), Some(0.into()));
        assert!(normalize_scalar("audio", "genre", &Value::Array(Vec::new())).is_none());
    }

    #[test]
    fn gps_is_atomic() {
        let mut info = Map::new();
        assert!(!copy_gps(&mut info, "exif", &serde_json::json!({"lat": 1.0})));
        assert!(info.is_empty());
        assert!(copy_gps(
            &mut info,
            "exif",
            &serde_json::json!({"lat": 1.0, "lon": 2.0, "alt": 3.0})
        ));
        assert_eq!(info["exif_gps_lon"], 2.0);
    }

    #[test]
    fn section_copies_selected_values_and_adds_tags_only_on_success() {
        let mut record = crate::record::ScanRecord {
            tags: Some(vec!["existing".into()]),
            info: Some(Map::from_iter([("source".into(), Value::String("rule".into()))])),
            ..Default::default()
        };
        let values = Map::from_iter([
            ("artist".into(), Value::String("  Artist  ".into())),
            ("album".into(), Value::String(" ".into())),
        ]);

        apply_section(
            &mut record,
            "audio",
            &["artist".into(), "album".into()],
            &["music".into(), "existing".into()],
            &values,
        );

        let info = record.info.unwrap();
        assert_eq!(info["source"], "rule");
        assert_eq!(info["audio_artist"], "Artist");
        assert!(!info.contains_key("audio_album"));
        assert_eq!(record.tags.unwrap(), vec!["existing", "music"]);

        let mut empty_record = crate::record::ScanRecord::default();
        apply_section(&mut empty_record, "audio", &["album".into()], &["music".into()], &values);
        assert!(empty_record.tags.is_none());
        assert!(empty_record.info.is_none());
    }

    #[test]
    fn dates_convert_to_unix_seconds() {
        assert_eq!(parse_datetime("2024-01-01T12:00:00Z"), Some(1_704_110_400));
        assert_eq!(parse_datetime("D:20240101120000+02'00'"), Some(1_704_103_200));
        assert!(parse_datetime("2024").is_none());
    }
}
