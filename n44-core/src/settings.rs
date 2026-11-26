//! Per-database scanner settings persisted in `app_settings`.

use std::fs;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use n44_scanner::config::{
    Config as ScannerConfig, ExifSectionConfig, InfoRule, InfoRuleSet, InfoRulesConfig, MatchMode,
    MetadataSectionConfig, APP_FULL_HASH_THRESHOLD_MB,
};
use n44_scanner::extract::info_rules::InfoRulesExtractor;
use n44_scanner::walk::Walker;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::DbError;

pub const SCANNER_SETTINGS_KEY: &str = "scanner";
pub const SETTINGS_FILE_VERSION: u32 = 1;

#[derive(Debug, Error)]
pub enum SettingsError {
    #[error(transparent)]
    Db(#[from] DbError),
    #[error("json: {0}")]
    Json(#[from] serde_json::Error),
    #[error("io: {0}")]
    Io(#[from] std::io::Error),
    #[error("validation: {0}")]
    Validation(String),
    #[error("unsupported settings file version: {found} (expected {expected})")]
    UnsupportedFileVersion { found: u32, expected: u32 },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ScannerSettings {
    #[serde(default)]
    pub ignore_smaller_than_bytes: u64,
    #[serde(default)]
    pub ignore_larger_than_bytes: Option<u64>,
    #[serde(default)]
    pub exclude_paths: Vec<String>,
    #[serde(default)]
    pub exclude_patterns: Vec<String>,
    #[serde(default)]
    pub info_rules: StoredInfoRulesConfig,
    #[serde(default = "default_exif_metadata")]
    pub exif: StoredMetadataSection,
    #[serde(default)]
    pub track: StoredMetadataSection,
    #[serde(default)]
    pub audio: StoredMetadataSection,
    #[serde(default)]
    pub pdf: StoredMetadataSection,
    #[serde(default)]
    pub png_text: StoredMetadataSection,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
pub struct StoredMetadataSection {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default)]
    pub fields: Vec<String>,
    #[serde(default)]
    pub tags: Vec<String>,
}

fn default_exif_metadata() -> StoredMetadataSection {
    StoredMetadataSection { tags: vec!["exif".to_string()], ..Default::default() }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
pub struct StoredInfoRulesConfig {
    #[serde(default)]
    pub case_sensitive: bool,
    #[serde(default)]
    pub match_mode: MatchMode,
    #[serde(default)]
    pub rules: Vec<StoredInfoRule>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StoredInfoRule {
    #[serde(default = "default_enabled")]
    pub enabled: bool,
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
    #[serde(default)]
    pub set: InfoRuleSet,
}

fn default_enabled() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScannerSettingsFile {
    pub n44_settings_version: u32,
    pub scanner: ScannerSettings,
}

impl ScannerSettings {
    pub fn defaults() -> Self {
        Self::from_scanner_config(&ScannerConfig::app_defaults())
    }

    fn from_scanner_config(config: &ScannerConfig) -> Self {
        Self {
            ignore_smaller_than_bytes: config.ignore_smaller_than_bytes,
            ignore_larger_than_bytes: config.ignore_larger_than_bytes,
            exclude_paths: config.exclude_paths.clone(),
            exclude_patterns: config.exclude_patterns.clone(),
            info_rules: StoredInfoRulesConfig {
                case_sensitive: config.info_rules.case_sensitive,
                match_mode: config.info_rules.match_mode,
                rules: config
                    .info_rules
                    .rules
                    .iter()
                    .map(|rule| StoredInfoRule {
                        enabled: true,
                        case_sensitive: rule.case_sensitive,
                        path_any: rule.path_any.clone(),
                        file_name_any: rule.file_name_any.clone(),
                        extensions: rule.extensions.clone(),
                        media_types: rule.media_types.clone(),
                        set: rule.set.clone(),
                    })
                    .collect(),
            },
            exif: config
                .exif
                .as_ref()
                .map(|section| StoredMetadataSection {
                    enabled: true,
                    fields: section.fields.clone(),
                    tags: section.tags.clone(),
                })
                .unwrap_or_else(default_exif_metadata),
            track: stored_metadata(config.track.as_ref()),
            audio: stored_metadata(config.audio.as_ref()),
            pdf: stored_metadata(config.pdf.as_ref()),
            png_text: stored_metadata(config.png_text.as_ref()),
        }
    }

    pub fn to_scanner_config(&self) -> ScannerConfig {
        let active_rules: Vec<InfoRule> = self
            .info_rules
            .rules
            .iter()
            .filter(|rule| rule.enabled)
            .map(|rule| InfoRule {
                case_sensitive: rule.case_sensitive,
                path_any: rule.path_any.clone(),
                file_name_any: rule.file_name_any.clone(),
                extensions: rule.extensions.clone(),
                media_types: rule.media_types.clone(),
                set: rule.set.clone(),
            })
            .collect();

        ScannerConfig {
            full_hash_threshold_mb: APP_FULL_HASH_THRESHOLD_MB,
            ignore_smaller_than_bytes: self.ignore_smaller_than_bytes,
            ignore_larger_than_bytes: self.ignore_larger_than_bytes,
            exclude_paths: self.exclude_paths.clone(),
            exclude_patterns: self.exclude_patterns.clone(),
            info_rules: InfoRulesConfig {
                case_sensitive: false,
                match_mode: self.info_rules.match_mode,
                rules: active_rules,
            },
            exif: self.exif.enabled.then(|| ExifSectionConfig {
                fields: self.exif.fields.clone(),
                tags: self.exif.tags.clone(),
            }),
            track: scanner_metadata(&self.track),
            audio: scanner_metadata(&self.audio),
            pdf: scanner_metadata(&self.pdf),
            png_text: scanner_metadata(&self.png_text),
        }
    }

    pub fn validate(&self) -> Result<(), SettingsError> {
        let config = self.to_scanner_config();
        Walker::new(std::env::temp_dir(), &config)
            .map_err(|e| SettingsError::Validation(e.to_string()))?;
        InfoRulesExtractor::new(&config.info_rules)
            .map_err(|e| SettingsError::Validation(format!("info_rules: {e}")))?;
        config.validate_metadata().map_err(SettingsError::Validation)?;
        Ok(())
    }
}

fn stored_metadata(section: Option<&MetadataSectionConfig>) -> StoredMetadataSection {
    section
        .map(|section| StoredMetadataSection {
            enabled: true,
            fields: section.fields.clone(),
            tags: section.tags.clone(),
        })
        .unwrap_or_default()
}

fn scanner_metadata(section: &StoredMetadataSection) -> Option<MetadataSectionConfig> {
    section.enabled.then(|| MetadataSectionConfig {
        fields: section.fields.clone(),
        tags: section.tags.clone(),
    })
}

pub fn get_scanner_settings(conn: &Connection) -> Result<ScannerSettings, SettingsError> {
    match read_setting_json(conn, SCANNER_SETTINGS_KEY)? {
        Some(raw) => {
            let mut settings: ScannerSettings = serde_json::from_str(&raw)?;
            migrate_info_rules(&mut settings.info_rules);
            settings.validate()?;
            Ok(settings)
        }
        None => {
            let defaults = ScannerSettings::defaults();
            set_scanner_settings(conn, &defaults)?;
            Ok(defaults)
        }
    }
}

pub fn set_scanner_settings(
    conn: &Connection,
    settings: &ScannerSettings,
) -> Result<(), SettingsError> {
    settings.validate()?;
    let json = serde_json::to_string(settings)?;
    upsert_setting(conn, SCANNER_SETTINGS_KEY, &json)
}

pub fn reset_scanner_settings(conn: &Connection) -> Result<ScannerSettings, SettingsError> {
    let defaults = ScannerSettings::defaults();
    set_scanner_settings(conn, &defaults)?;
    Ok(defaults)
}

pub fn load_scanner_config(conn: &Connection) -> Result<ScannerConfig, SettingsError> {
    Ok(get_scanner_settings(conn)?.to_scanner_config())
}

pub fn export_scanner_settings_to_file(
    conn: &Connection,
    path: &Path,
) -> Result<(), SettingsError> {
    let settings = get_scanner_settings(conn)?;
    let file =
        ScannerSettingsFile { n44_settings_version: SETTINGS_FILE_VERSION, scanner: settings };
    let raw = serde_json::to_string_pretty(&file)?;
    fs::write(path, raw)?;
    Ok(())
}

pub fn import_scanner_settings_from_file(
    conn: &Connection,
    path: &Path,
) -> Result<ScannerSettings, SettingsError> {
    let raw = fs::read_to_string(path)?;
    let settings = parse_settings_file(&raw)?;
    set_scanner_settings(conn, &settings)?;
    Ok(settings)
}

pub fn parse_settings_file(raw: &str) -> Result<ScannerSettings, SettingsError> {
    let file: ScannerSettingsFile = serde_json::from_str(raw)?;
    if file.n44_settings_version != SETTINGS_FILE_VERSION {
        return Err(SettingsError::UnsupportedFileVersion {
            found: file.n44_settings_version,
            expected: SETTINGS_FILE_VERSION,
        });
    }
    file.scanner.validate()?;
    Ok(file.scanner)
}

fn read_setting_json(conn: &Connection, key: &str) -> Result<Option<String>, SettingsError> {
    let mut stmt = conn
        .prepare("SELECT value_json FROM app_settings WHERE key = ?1")
        .map_err(DbError::Sqlite)?;
    let mut rows = stmt.query(params![key]).map_err(DbError::Sqlite)?;
    match rows.next().map_err(DbError::Sqlite)? {
        Some(row) => {
            let value: String = row.get(0).map_err(DbError::Sqlite)?;
            Ok(Some(value))
        }
        None => Ok(None),
    }
}

fn upsert_setting(conn: &Connection, key: &str, value_json: &str) -> Result<(), SettingsError> {
    let updated_at = unix_now();
    conn.execute(
        "INSERT INTO app_settings (key, value_json, updated_at) VALUES (?1, ?2, ?3)
         ON CONFLICT(key) DO UPDATE SET
           value_json = excluded.value_json,
           updated_at = excluded.updated_at",
        params![key, value_json, updated_at],
    )
    .map_err(DbError::Sqlite)?;
    Ok(())
}

fn unix_now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}

/// Move legacy global `case_sensitive` onto each rule (once), then clear the global flag.
fn migrate_info_rules(config: &mut StoredInfoRulesConfig) {
    if !config.case_sensitive {
        return;
    }
    for rule in &mut config.rules {
        rule.case_sensitive = true;
    }
    config.case_sensitive = false;
}

#[cfg(test)]
mod tests {
    use super::*;
    use n44_db::migrate;
    use rusqlite::Connection;

    fn mem_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn).unwrap();
        conn
    }

    #[test]
    fn defaults_seed_on_first_read() {
        let conn = mem_conn();
        let settings = get_scanner_settings(&conn).unwrap();
        assert!(!settings.exclude_paths.is_empty());
        let n: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM app_settings WHERE key = ?1",
                params![SCANNER_SETTINGS_KEY],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(n, 1);
    }

    #[test]
    fn disabled_rules_omitted_from_scanner_config() {
        let mut settings = ScannerSettings::defaults();
        settings.info_rules.rules[0].enabled = false;
        let config = settings.to_scanner_config();
        assert!(config.info_rules.rules.len() < settings.info_rules.rules.len());
    }

    #[test]
    fn legacy_settings_default_to_empty_file_filter_only() {
        let settings: ScannerSettings =
            serde_json::from_str(r#"{"exclude_paths":[],"exclude_patterns":[],"info_rules":{}}"#)
                .unwrap();

        assert_eq!(settings.ignore_smaller_than_bytes, 0);
        assert_eq!(settings.ignore_larger_than_bytes, None);
        assert!(!settings.exif.enabled);
        assert_eq!(settings.exif.tags, vec!["exif"]);
        assert!(!settings.audio.enabled);
    }

    #[test]
    fn invalid_file_size_range_is_rejected() {
        let mut settings = ScannerSettings::defaults();
        settings.ignore_smaller_than_bytes = 100;
        settings.ignore_larger_than_bytes = Some(100);

        assert!(settings.validate().is_err());
    }

    #[test]
    fn round_trip_settings_file() {
        let mut settings = ScannerSettings::defaults();
        settings.audio = StoredMetadataSection {
            enabled: true,
            fields: vec!["artist".into(), "album".into()],
            tags: vec!["music".into()],
        };
        let raw = serde_json::to_string(&ScannerSettingsFile {
            n44_settings_version: SETTINGS_FILE_VERSION,
            scanner: settings.clone(),
        })
        .unwrap();
        let parsed = parse_settings_file(&raw).unwrap();
        assert_eq!(parsed, settings);
    }
}
