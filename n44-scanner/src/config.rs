use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};

const DEFAULT_FULL_HASH_THRESHOLD_MB: u64 = 100;
const MIN_FULL_HASH_THRESHOLD_MB: u64 = 10;

pub const EXIF_FIELDS: &[&str] = &[
    "width",
    "height",
    "orientation",
    "make",
    "model",
    "lens_model",
    "artist",
    "software",
    "captured_at",
    "gps",
    "has_embedded_track",
];
pub const TRACK_FIELDS: &[&str] =
    &["width", "height", "duration_ms", "make", "model", "software", "author", "created_at", "gps"];
pub const AUDIO_FIELDS: &[&str] = &[
    "duration_ms",
    "sample_rate",
    "channels",
    "bit_depth",
    "bitrate_kbps",
    "title",
    "artist",
    "album",
    "genre",
    "track",
    "disk",
    "comment",
    "date",
];
pub const PDF_FIELDS: &[&str] = &[
    "title",
    "author",
    "subject",
    "keywords",
    "creator",
    "producer",
    "created",
    "modified",
    "page_count",
    "pdf_version",
    "encrypted",
];
pub const PNG_TEXT_FIELDS: &[&str] =
    &["title", "author", "description", "comment", "software", "copyright", "created_at", "source"];

/// Fixed full-hash threshold for in-app scans (not user-configurable).
pub const APP_FULL_HASH_THRESHOLD_MB: u64 = DEFAULT_FULL_HASH_THRESHOLD_MB;

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct Config {
    #[serde(default = "default_full_hash_threshold_mb")]
    pub full_hash_threshold_mb: u64,
    #[serde(default)]
    pub ignore_smaller_than_bytes: u64,
    #[serde(default)]
    pub ignore_larger_than_bytes: Option<u64>,
    #[serde(default)]
    pub exclude_paths: Vec<String>,
    #[serde(default)]
    pub exclude_patterns: Vec<String>,
    #[serde(default)]
    pub info_rules: InfoRulesConfig,
    #[serde(default)]
    pub exif: Option<ExifSectionConfig>,
    #[serde(default)]
    pub track: Option<MetadataSectionConfig>,
    #[serde(default)]
    pub audio: Option<MetadataSectionConfig>,
    #[serde(default)]
    pub pdf: Option<MetadataSectionConfig>,
    #[serde(default)]
    pub png_text: Option<MetadataSectionConfig>,
}

#[derive(Debug, Clone, Deserialize, Serialize, Default, PartialEq, Eq)]
pub struct MetadataSectionConfig {
    #[serde(default)]
    pub fields: Vec<String>,
    #[serde(default)]
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
pub struct ExifSectionConfig {
    #[serde(default)]
    pub fields: Vec<String>,
    #[serde(default = "default_exif_tags")]
    pub tags: Vec<String>,
}

impl Default for ExifSectionConfig {
    fn default() -> Self {
        Self { fields: Vec::new(), tags: default_exif_tags() }
    }
}

fn default_exif_tags() -> Vec<String> {
    vec!["exif".to_string()]
}

#[derive(Debug, Clone, Deserialize, Serialize, Default)]
pub struct InfoRulesConfig {
    /// Default: false (case-insensitive matching).
    #[serde(default)]
    pub case_sensitive: bool,
    /// Default: `"all"` — merge `set` from every matching rule.
    #[serde(default)]
    pub match_mode: MatchMode,
    #[serde(default)]
    pub rules: Vec<InfoRule>,
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize, Default, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum MatchMode {
    #[default]
    All,
    First,
}

/// Match conditions live at the rule root (AND across fields, OR within each list).
/// Omitted / empty fields are not checked. `set` holds values to add.
#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct InfoRule {
    /// Default: false. When omitted in JSON, falls back to `InfoRulesConfig::case_sensitive`.
    #[serde(default)]
    pub case_sensitive: bool,
    #[serde(default)]
    pub path_any: Vec<String>,
    #[serde(default)]
    pub file_name_any: Vec<String>,
    #[serde(default)]
    pub extensions: Vec<String>,
    #[serde(default)]
    pub media_types: Vec<String>,
    pub set: InfoRuleSet,
}

/// Values to apply when the rule matches. `tags` → record.tags; other keys → record.info.
#[derive(Debug, Clone, Deserialize, Serialize, Default, PartialEq, Eq)]
pub struct InfoRuleSet {
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(flatten)]
    pub fields: BTreeMap<String, Vec<String>>,
}

fn default_full_hash_threshold_mb() -> u64 {
    DEFAULT_FULL_HASH_THRESHOLD_MB
}

impl Config {
    pub fn load_from_file(path: &Path) -> Result<Self> {
        let raw = fs::read_to_string(path)
            .with_context(|| format!("failed to read config file: {}", path.display()))?;
        let mut config: Self = serde_json::from_str(&raw)
            .with_context(|| "failed to parse config JSON".to_string())?;
        config.clamp_threshold();
        config.validate_metadata().map_err(anyhow::Error::msg)?;
        Ok(config)
    }

    /// Embedded defaults for in-app scans (plan: constants until saved rule sets).
    pub fn app_defaults() -> Self {
        let mut config: Self = serde_json::from_str(include_str!("../scanner.config.example.json"))
            .expect("embedded scanner.config.example.json must parse");
        config.clamp_threshold();
        config
            .validate_metadata()
            .expect("embedded scanner.config.example.json metadata fields must be valid");
        config
    }

    pub fn full_hash_threshold_bytes(&self) -> u64 {
        self.full_hash_threshold_mb * 1024 * 1024
    }

    fn clamp_threshold(&mut self) {
        if self.full_hash_threshold_mb < MIN_FULL_HASH_THRESHOLD_MB {
            self.full_hash_threshold_mb = MIN_FULL_HASH_THRESHOLD_MB;
        }
    }

    pub fn validate_metadata(&self) -> Result<(), String> {
        validate_section("exif", self.exif.as_ref().map(|section| &section.fields), EXIF_FIELDS)?;
        validate_section(
            "track",
            self.track.as_ref().map(|section| &section.fields),
            TRACK_FIELDS,
        )?;
        validate_section(
            "audio",
            self.audio.as_ref().map(|section| &section.fields),
            AUDIO_FIELDS,
        )?;
        validate_section("pdf", self.pdf.as_ref().map(|section| &section.fields), PDF_FIELDS)?;
        validate_section(
            "png_text",
            self.png_text.as_ref().map(|section| &section.fields),
            PNG_TEXT_FIELDS,
        )?;
        Ok(())
    }
}

fn validate_section(
    name: &str,
    fields: Option<&Vec<String>>,
    allowed: &[&str],
) -> Result<(), String> {
    let Some(fields) = fields else {
        return Ok(());
    };
    for field in fields {
        if !allowed.contains(&field.as_str()) {
            return Err(format!("{name}.fields: unknown field `{field}`"));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn absent_metadata_sections_are_disabled() {
        let config: Config = serde_json::from_str(r#"{"info_rules":{}}"#).unwrap();
        assert!(config.exif.is_none());
        assert!(config.audio.is_none());
    }

    #[test]
    fn exif_default_tag_and_explicit_empty_tags() {
        let default_tags: Config = serde_json::from_str(r#"{"exif":{"fields":["make"]}}"#).unwrap();
        assert_eq!(default_tags.exif.unwrap().tags, vec!["exif"]);

        let no_tags: Config =
            serde_json::from_str(r#"{"exif":{"fields":["make"],"tags":[]}}"#).unwrap();
        assert!(no_tags.exif.unwrap().tags.is_empty());
    }

    #[test]
    fn unknown_metadata_field_fails_validation() {
        let config: Config =
            serde_json::from_str(r#"{"audio":{"fields":["artist","unknown"]}}"#).unwrap();
        assert!(config.validate_metadata().is_err());
    }
}
