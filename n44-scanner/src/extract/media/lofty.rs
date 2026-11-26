//! Media metadata via the `lofty` crate (audio tags + stream properties).

use std::path::Path;

use lofty::prelude::*;
use lofty::probe::Probe;
use serde_json::{json, Map};

use super::MediaParseResult;

pub fn extract_with_lofty(path: &Path) -> Result<Option<MediaParseResult>, String> {
    let tagged = Probe::open(path).map_err(|e| e.to_string())?.read().map_err(|e| e.to_string())?;

    let mut norm = Map::new();

    let props = tagged.properties();
    let duration_ms = props.duration().as_millis();
    if duration_ms > 0 {
        norm.insert("duration_ms".into(), json!(duration_ms));
    }
    if let Some(v) = props.sample_rate() {
        if v > 0 {
            norm.insert("sample_rate".into(), json!(v));
        }
    }
    if let Some(v) = props.channels() {
        if v > 0 {
            norm.insert("channels".into(), json!(v));
        }
    }
    if let Some(v) = props.bit_depth() {
        if v > 0 {
            norm.insert("bit_depth".into(), json!(v));
        }
    }
    if let Some(v) = props.audio_bitrate().or(props.overall_bitrate()) {
        if v > 0 {
            norm.insert("bitrate_kbps".into(), json!(v));
        }
    }

    if let Some(tag) = tagged.primary_tag().or_else(|| tagged.first_tag()) {
        if let Some(s) = tag.title() {
            norm.insert("title".into(), json!(s.as_ref()));
        }
        if let Some(s) = tag.artist() {
            norm.insert("artist".into(), json!(s.as_ref()));
        }
        if let Some(s) = tag.album() {
            norm.insert("album".into(), json!(s.as_ref()));
        }
        if let Some(s) = tag.genre() {
            norm.insert("genre".into(), json!(s.as_ref()));
        }
        if let Some(n) = tag.track() {
            norm.insert("track".into(), json!(n));
        }
        if let Some(n) = tag.disk() {
            norm.insert("disk".into(), json!(n));
        }
        if let Some(s) = tag.comment() {
            norm.insert("comment".into(), json!(s.as_ref()));
        }
        if let Some(ts) = tag.date() {
            norm.insert("date".into(), json!(ts.to_string()));
        }
    }

    if norm.is_empty() {
        Ok(None)
    } else {
        let result = MediaParseResult { audio: norm, ..Default::default() };
        Ok(Some(result))
    }
}
