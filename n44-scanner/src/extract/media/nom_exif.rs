//! Media metadata via the `nom-exif` crate (images + ISOBMFF/Matroska tracks).

use std::path::Path;

use nom_exif::{
    EntryValue, Exif, ExifDateTime, ExifTag, GPSInfo, ImageFormatMetadata, MediaKind, MediaParser,
    MediaSource, PngTextChunks, TrackInfo, TrackInfoTag,
};
use serde_json::{json, Map, Value};

use super::MediaParseResult;

/// Extract normalized + raw media fields using `nom-exif`.
///
/// Returns `Ok(None)` when the format is unsupported or has no usable metadata
/// (caller may fall through to another backend). I/O and unexpected parse
/// failures are returned as `Err`.
pub fn extract_with_nom_exif(path: &Path) -> Result<Option<MediaParseResult>, String> {
    let file = match std::fs::File::open(path) {
        Ok(f) => f,
        Err(e) => return Err(e.to_string()),
    };

    let ms = match MediaSource::seekable(file) {
        Ok(ms) => ms,
        Err(e) if is_soft_miss(&e) => return Ok(None),
        Err(e) => return Err(e.to_string()),
    };

    let mut parser = MediaParser::new();
    match ms.kind() {
        MediaKind::Image => {
            let iter = match parser.parse_exif(ms) {
                Ok(iter) => iter,
                // No EXIF → try format-specific metadata (PNG tEXt, etc.).
                Err(nom_exif::Error::ExifNotFound) => {
                    return extract_with_image_metadata(path);
                }
                Err(e) if is_soft_miss(&e) => return Ok(None),
                Err(e) => return Err(e.to_string()),
            };
            let has_embedded = iter.has_embedded_track();
            let exif: Exif = iter.into();
            let mut result = from_exif(&exif);

            if has_embedded {
                if let Ok(Some(track_result)) = extract_track_only(path) {
                    merge_embedded_track(&mut result, track_result);
                }
            }

            // PNG and similar formats may contain EXIF and format-specific text together.
            if let Ok(Some(extra)) = extract_with_image_metadata(path) {
                result.merge(extra);
            }

            Ok(empty_to_none(result))
        }
        MediaKind::Track => {
            let track = match parser.parse_track(ms) {
                Ok(t) => t,
                Err(e) if is_soft_miss(&e) => return Ok(None),
                Err(e) => return Err(e.to_string()),
            };
            Ok(empty_to_none(from_track(&track)))
        }
    }
}

/// Fallback for images without usable EXIF: `parse_image_metadata`
/// (PNG `tEXt`, legacy EXIF-in-text profiles, etc.).
fn extract_with_image_metadata(path: &Path) -> Result<Option<MediaParseResult>, String> {
    let file = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let ms = match MediaSource::seekable(file) {
        Ok(ms) => ms,
        Err(e) if is_soft_miss(&e) => return Ok(None),
        Err(e) => return Err(e.to_string()),
    };

    let mut parser = MediaParser::new();
    let img = match parser.parse_image_metadata(ms) {
        Ok(img) => img,
        Err(e) if is_soft_miss(&e) => return Ok(None),
        Err(e) => return Err(e.to_string()),
    };

    // Eager EXIF form for reuse of `from_exif`.
    let img: nom_exif::ImageMetadata = img.into();

    let mut result = match &img.exif {
        Some(exif) => from_exif(exif),
        None => MediaParseResult::default(),
    };

    if let Some(format) = &img.format {
        merge_format_metadata(&mut result, format);
    }

    Ok(empty_to_none(result))
}

fn merge_format_metadata(result: &mut MediaParseResult, format: &ImageFormatMetadata) {
    if let ImageFormatMetadata::Png(text) = format {
        merge_png_text(result, text);
    }
}

fn merge_png_text(result: &mut MediaParseResult, text: &PngTextChunks) {
    if text.is_empty() {
        return;
    }

    // Common PNG tEXt keywords → normalized keys (first match wins).
    for (src, dst) in [
        ("Title", "title"),
        ("Author", "author"),
        ("Description", "description"),
        ("Comment", "comment"),
        ("Software", "software"),
        ("Copyright", "copyright"),
        ("Creation Time", "created_at"),
        ("Source", "source"),
    ] {
        if let Some(v) = text.get(src) {
            result.png_text.entry(dst.to_string()).or_insert_with(|| json!(v));
        }
    }
}

fn extract_track_only(path: &Path) -> Result<Option<MediaParseResult>, String> {
    let file = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let ms = match MediaSource::seekable(file) {
        Ok(ms) => ms,
        Err(e) if is_soft_miss(&e) => return Ok(None),
        Err(e) => return Err(e.to_string()),
    };
    let mut parser = MediaParser::new();
    let track = match parser.parse_track(ms) {
        Ok(t) => t,
        Err(e) if is_soft_miss(&e) => return Ok(None),
        Err(e) => return Err(e.to_string()),
    };
    Ok(empty_to_none(from_track(&track)))
}

fn is_soft_miss(err: &nom_exif::Error) -> bool {
    matches!(
        err,
        nom_exif::Error::UnsupportedFormat
            | nom_exif::Error::ExifNotFound
            | nom_exif::Error::TrackNotFound
    )
}

fn empty_to_none(result: MediaParseResult) -> Option<MediaParseResult> {
    if result.exif.is_empty()
        && result.track.is_empty()
        && result.audio.is_empty()
        && result.pdf.is_empty()
        && result.png_text.is_empty()
    {
        None
    } else {
        Some(result)
    }
}

fn from_exif(exif: &Exif) -> MediaParseResult {
    let mut norm = Map::new();

    let (width, height) = exif_dimensions(exif);
    insert_dim(&mut norm, "width", width);
    insert_dim(&mut norm, "height", height);

    if let Some(v) = exif.get(ExifTag::Orientation).and_then(entry_as_u64) {
        norm.insert("orientation".into(), json!(v));
    }
    if let Some(s) = exif.get(ExifTag::Make).and_then(EntryValue::as_str) {
        norm.insert("make".into(), json!(s));
    }
    if let Some(s) = exif.get(ExifTag::Model).and_then(EntryValue::as_str) {
        norm.insert("model".into(), json!(s));
    }
    if let Some(s) = exif.get(ExifTag::LensModel).and_then(EntryValue::as_str) {
        norm.insert("lens_model".into(), json!(s));
    }
    if let Some(s) = exif_artist(exif) {
        norm.insert("artist".into(), json!(s));
    }
    if let Some(s) = exif.get(ExifTag::Software).and_then(EntryValue::as_str) {
        norm.insert("software".into(), json!(s));
    }
    if let Some(dt) =
        first_datetime(exif, &[ExifTag::DateTimeOriginal, ExifTag::CreateDate, ExifTag::ModifyDate])
    {
        norm.insert("captured_at".into(), json!(dt));
    }
    if let Some(gps) = exif.gps_info().and_then(gps_to_value) {
        norm.insert("gps".into(), gps);
    }

    if exif.has_embedded_track() {
        norm.insert("has_embedded_track".into(), json!(true));
    }

    MediaParseResult { exif: norm, ..Default::default() }
}

fn from_track(track: &TrackInfo) -> MediaParseResult {
    let mut norm = Map::new();

    insert_dim(&mut norm, "width", track.get(TrackInfoTag::Width).and_then(entry_as_u64));
    insert_dim(&mut norm, "height", track.get(TrackInfoTag::Height).and_then(entry_as_u64));
    if let Some(v) = track.get(TrackInfoTag::DurationMs).and_then(entry_as_u64) {
        norm.insert("duration_ms".into(), json!(v));
    }
    if let Some(s) = track.get(TrackInfoTag::Make).and_then(EntryValue::as_str) {
        norm.insert("make".into(), json!(s));
    }
    if let Some(s) = track.get(TrackInfoTag::Model).and_then(EntryValue::as_str) {
        norm.insert("model".into(), json!(s));
    }
    if let Some(s) = track.get(TrackInfoTag::Software).and_then(EntryValue::as_str) {
        norm.insert("software".into(), json!(s));
    }
    if let Some(s) = track.get(TrackInfoTag::Author).and_then(EntryValue::as_str) {
        norm.insert("author".into(), json!(s));
    }
    if let Some(dt) = track.get(TrackInfoTag::CreateDate).and_then(entry_datetime_string) {
        norm.insert("created_at".into(), json!(dt));
    }
    if let Some(gps) = track.gps_info().and_then(gps_to_value) {
        norm.insert("gps".into(), gps);
    }

    MediaParseResult { track: norm, ..Default::default() }
}

fn merge_embedded_track(target: &mut MediaParseResult, embedded: MediaParseResult) {
    target.exif.insert("has_embedded_track".into(), json!(true));
    for (key, value) in embedded.track {
        target.track.entry(key).or_insert(value);
    }
}

fn gps_to_value(gps: &GPSInfo) -> Option<Value> {
    let mut obj = Map::new();
    if let Some(lat) = gps.latitude_decimal() {
        obj.insert("lat".into(), json!(lat));
    }
    if let Some(lon) = gps.longitude_decimal() {
        obj.insert("lon".into(), json!(lon));
    }
    if let Some(alt) = gps.altitude_meters() {
        obj.insert("alt".into(), json!(alt));
    }
    if !obj.contains_key("lat") || !obj.contains_key("lon") {
        None
    } else {
        Some(Value::Object(obj))
    }
}

fn exif_artist(exif: &Exif) -> Option<String> {
    const ARTIST: u16 = 0x013b;
    const XP_AUTHOR: u16 = 0x9c9d;

    let artist = exif.iter().find(|entry| entry.tag.code() == ARTIST).map(|entry| entry.value);
    let xp_author =
        exif.iter().find(|entry| entry.tag.code() == XP_AUTHOR).map(|entry| entry.value);
    select_exif_artist(artist, xp_author)
}

fn select_exif_artist(
    artist: Option<&EntryValue>,
    xp_author: Option<&EntryValue>,
) -> Option<String> {
    artist.and_then(entry_text).or_else(|| xp_author.and_then(entry_utf16le_text))
}

fn entry_text(value: &EntryValue) -> Option<String> {
    value.as_str().map(str::trim).filter(|text| !text.is_empty()).map(str::to_owned)
}

fn entry_utf16le_text(value: &EntryValue) -> Option<String> {
    let bytes = match value {
        EntryValue::U8Array(bytes) | EntryValue::Undefined(bytes) => bytes,
        _ => return entry_text(value),
    };
    let units = bytes
        .chunks_exact(2)
        .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
        .take_while(|unit| *unit != 0)
        .collect::<Vec<_>>();
    String::from_utf16(&units)
        .ok()
        .map(|text| text.trim().to_owned())
        .filter(|text| !text.is_empty())
}

fn exif_dimensions(exif: &Exif) -> (Option<u64>, Option<u64>) {
    let width = exif
        .get(ExifTag::ExifImageWidth)
        .and_then(entry_as_u64)
        .or_else(|| exif.get(ExifTag::ImageWidth).and_then(entry_as_u64))
        .or_else(|| value_by_tag_code(exif, 0x0100))
        // HEIF sometimes surfaces ispe size as TileWidth/TileLength.
        .or_else(|| value_by_tag_code(exif, 0x0142));

    let height = exif
        .get(ExifTag::ExifImageHeight)
        .and_then(entry_as_u64)
        .or_else(|| exif.get(ExifTag::ImageHeight).and_then(entry_as_u64))
        .or_else(|| value_by_tag_code(exif, 0x0101))
        .or_else(|| value_by_tag_code(exif, 0x0143));

    (width, height)
}

fn value_by_tag_code(exif: &Exif, code: u16) -> Option<u64> {
    exif.iter().find(|e| e.tag.code() == code).and_then(|e| entry_as_u64(e.value))
}

fn first_datetime(exif: &Exif, tags: &[ExifTag]) -> Option<String> {
    tags.iter().find_map(|t| exif.get(*t).and_then(entry_datetime_string))
}

fn entry_as_u64(v: &EntryValue) -> Option<u64> {
    if let Some(n) = v.try_as_integer() {
        if n >= 0 {
            return Some(n as u64);
        }
    }
    v.try_as_float().map(|f| f.round() as u64)
}

fn entry_datetime_string(v: &EntryValue) -> Option<String> {
    match v.as_datetime()? {
        ExifDateTime::Aware(dt) => Some(dt.to_rfc3339()),
        ExifDateTime::Naive(ndt) => Some(ndt.format("%Y-%m-%dT%H:%M:%S").to_string()),
    }
}

fn insert_dim(map: &mut Map<String, Value>, key: &str, value: Option<u64>) {
    if let Some(v) = value {
        if v > 0 {
            map.insert(key.into(), json!(v));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn xp_author(value: &str) -> EntryValue {
        let bytes =
            value.encode_utf16().chain(std::iter::once(0)).flat_map(u16::to_le_bytes).collect();
        EntryValue::U8Array(bytes)
    }

    #[test]
    fn artist_takes_priority_over_xp_author() {
        let artist = EntryValue::Text(" Artist ".into());
        let xp_author = xp_author("XP Author");

        assert_eq!(select_exif_artist(Some(&artist), Some(&xp_author)).as_deref(), Some("Artist"));
    }

    #[test]
    fn xp_author_is_used_when_artist_is_empty() {
        let artist = EntryValue::Text(" ".into());
        let xp_author = xp_author("ibm-user");

        assert_eq!(
            select_exif_artist(Some(&artist), Some(&xp_author)).as_deref(),
            Some("ibm-user")
        );
    }
}
