//! Apply `info` / `tags` from config `info_rules` based on path, name, extension, media_type.

use std::collections::BTreeMap;

use globset::{GlobBuilder, GlobSet, GlobSetBuilder};
use serde_json::{Map, Value};

use crate::config::{InfoRule, InfoRuleSet, InfoRulesConfig, MatchMode};

use super::{ExtractContext, ExtractError, Extractor};

/// `info` values are scalar strings; several matched values are joined with this separator.
pub const INFO_VALUE_SEPARATOR: &str = ", ";

pub struct InfoRulesExtractor {
    compiled: CompiledInfoRules,
}

impl InfoRulesExtractor {
    pub fn new(config: &InfoRulesConfig) -> Result<Self, String> {
        Ok(Self { compiled: CompiledInfoRules::compile(config)? })
    }
}

impl Extractor for InfoRulesExtractor {
    fn name(&self) -> &'static str {
        "info_rules"
    }

    fn apply(&self, ctx: &mut ExtractContext) -> Result<(), ExtractError> {
        if self.compiled.rules.is_empty() {
            return Ok(());
        }

        let path = ctx.record.path.as_deref().unwrap_or("");
        let file_name = ctx.record.file_name.as_deref().unwrap_or("");
        let extension = ctx.record.extension.as_deref();
        let media_type = ctx.record.media_type.as_deref();

        let applied = self.compiled.apply(path, file_name, extension, media_type);
        if applied.is_empty() {
            return Ok(());
        }

        let AppliedSet { tags, fields } = applied;
        if !tags.is_empty() {
            ctx.record.tags = Some(tags);
        }
        if !fields.is_empty() {
            ctx.record.info = Some(info_map(fields));
        }
        Ok(())
    }
}

struct CompiledInfoRules {
    match_mode: MatchMode,
    rules: Vec<CompiledRule>,
}

struct CompiledRule {
    case_sensitive: bool,
    path_globs: Option<GlobSet>,
    file_name_globs: Option<GlobSet>,
    extensions: Vec<String>,
    media_types: Vec<String>,
    set: InfoRuleSet,
}

#[derive(Debug, Default, PartialEq, Eq)]
struct AppliedSet {
    tags: Vec<String>,
    fields: BTreeMap<String, Vec<String>>,
}

impl AppliedSet {
    fn is_empty(&self) -> bool {
        self.tags.is_empty() && self.fields.is_empty()
    }

    fn merge_from(&mut self, set: &InfoRuleSet) {
        for tag in &set.tags {
            push_unique(&mut self.tags, tag);
        }
        for (key, values) in &set.fields {
            let entry = self.fields.entry(key.clone()).or_default();
            for value in values {
                push_unique(entry, value);
            }
        }
    }
}

fn info_map(fields: BTreeMap<String, Vec<String>>) -> Map<String, Value> {
    fields
        .into_iter()
        .map(|(key, values)| (key, Value::String(values.join(INFO_VALUE_SEPARATOR))))
        .collect()
}

impl CompiledInfoRules {
    fn compile(config: &InfoRulesConfig) -> Result<Self, String> {
        let mut rules = Vec::with_capacity(config.rules.len());
        for (idx, rule) in config.rules.iter().enumerate() {
            rules.push(
                CompiledRule::compile(rule, config.case_sensitive)
                    .map_err(|e| format!("info_rules.rules[{idx}]: {e}"))?,
            );
        }
        Ok(Self { match_mode: config.match_mode, rules })
    }

    fn apply(
        &self,
        path: &str,
        file_name: &str,
        extension: Option<&str>,
        media_type: Option<&str>,
    ) -> AppliedSet {
        let mut applied = AppliedSet::default();
        for rule in &self.rules {
            if !rule.matches(path, file_name, extension, media_type) {
                continue;
            }
            applied.merge_from(&rule.set);
            if self.match_mode == MatchMode::First {
                break;
            }
        }
        applied
    }
}

impl CompiledRule {
    fn compile(rule: &InfoRule, global_case_sensitive: bool) -> Result<Self, String> {
        let case_sensitive = rule.case_sensitive || global_case_sensitive;
        Ok(Self {
            case_sensitive,
            path_globs: compile_globset(&rule.path_any, case_sensitive, "path_any")?,
            file_name_globs: compile_globset(&rule.file_name_any, case_sensitive, "file_name_any")?,
            extensions: rule.extensions.clone(),
            media_types: rule.media_types.clone(),
            set: rule.set.clone(),
        })
    }

    fn matches(
        &self,
        path: &str,
        file_name: &str,
        extension: Option<&str>,
        media_type: Option<&str>,
    ) -> bool {
        let case_sensitive = self.case_sensitive;
        if let Some(globs) = &self.path_globs {
            if !path_matches(globs, path) {
                return false;
            }
        }
        if let Some(globs) = &self.file_name_globs {
            if !globs.is_match(file_name) {
                return false;
            }
        }
        if !self.extensions.is_empty() {
            let Some(ext) = extension else {
                return false;
            };
            if !list_contains(&self.extensions, ext, case_sensitive) {
                return false;
            }
        }
        if !self.media_types.is_empty() {
            let Some(mt) = media_type else {
                return false;
            };
            if !list_contains(&self.media_types, mt, case_sensitive) {
                return false;
            }
        }
        true
    }
}

fn compile_globset(
    patterns: &[String],
    case_sensitive: bool,
    field: &str,
) -> Result<Option<GlobSet>, String> {
    if patterns.is_empty() {
        return Ok(None);
    }
    let mut builder = GlobSetBuilder::new();
    for pattern in patterns {
        let glob = GlobBuilder::new(pattern)
            .case_insensitive(!case_sensitive)
            .build()
            .map_err(|e| format!("{field} pattern `{pattern}`: {e}"))?;
        builder.add(glob);
    }
    builder.build().map(Some).map_err(|e| format!("{field}: {e}"))
}

/// Match directory path; also try with a trailing `/` so `**/dir/**` hits the dir itself.
fn path_matches(globs: &GlobSet, path: &str) -> bool {
    if globs.is_match(path) {
        return true;
    }
    if path.is_empty() || path.ends_with('/') {
        return false;
    }
    let with_slash = format!("{path}/");
    globs.is_match(&with_slash)
}

fn list_contains(list: &[String], value: &str, case_sensitive: bool) -> bool {
    if case_sensitive {
        list.iter().any(|item| item == value)
    } else {
        list.iter().any(|item| item.eq_ignore_ascii_case(value))
    }
}

fn push_unique(list: &mut Vec<String>, value: &str) {
    if !list.iter().any(|existing| existing == value) {
        list.push(value.to_string());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::{InfoRule, InfoRuleSet, InfoRulesConfig, MatchMode};
    use std::collections::BTreeMap;

    fn set(source: &[&str], tags: &[&str]) -> InfoRuleSet {
        let mut fields = BTreeMap::new();
        if !source.is_empty() {
            fields.insert("source".into(), source.iter().map(|s| (*s).to_string()).collect());
        }
        InfoRuleSet { tags: tags.iter().map(|s| (*s).to_string()).collect(), fields }
    }

    fn rule(
        path_any: &[&str],
        file_name_any: &[&str],
        extensions: &[&str],
        media_types: &[&str],
        set: InfoRuleSet,
    ) -> InfoRule {
        InfoRule {
            case_sensitive: false,
            path_any: path_any.iter().map(|s| (*s).to_string()).collect(),
            file_name_any: file_name_any.iter().map(|s| (*s).to_string()).collect(),
            extensions: extensions.iter().map(|s| (*s).to_string()).collect(),
            media_types: media_types.iter().map(|s| (*s).to_string()).collect(),
            set,
        }
    }

    #[test]
    fn matches_path_and_merges_all() {
        let config = InfoRulesConfig {
            case_sensitive: false,
            match_mode: MatchMode::All,
            rules: vec![
                rule(&["**/viber*/**"], &[], &[], &[], set(&["viber"], &["messenger"])),
                rule(&["**/viber*/**"], &[], &["jpg"], &["Image"], set(&["chat-image"], &[])),
            ],
        };
        let compiled = CompiledInfoRules::compile(&config).unwrap();
        let applied = compiled.apply("/media/ViberDownloads", "photo", Some("jpg"), Some("Image"));
        assert_eq!(applied.tags, vec!["messenger"]);
        assert_eq!(applied.fields.get("source"), Some(&vec!["viber".into(), "chat-image".into()]));
    }

    #[test]
    fn info_values_are_scalar_strings() {
        let single = info_map(BTreeMap::from([("source".to_string(), vec!["viber".to_string()])]));
        assert_eq!(single.get("source"), Some(&Value::String("viber".into())));

        let merged = info_map(BTreeMap::from([(
            "source".to_string(),
            vec!["viber".to_string(), "chat-image".to_string()],
        )]));
        assert_eq!(merged.get("source"), Some(&Value::String("viber, chat-image".into())));
    }

    #[test]
    fn and_between_fields_or_inside_lists() {
        let config = InfoRulesConfig {
            case_sensitive: false,
            match_mode: MatchMode::All,
            rules: vec![rule(
                &["**/Screenshots/**"],
                &["Screenshot*"],
                &["png", "jpg"],
                &["Image"],
                set(&["screenshot"], &["screenshot"]),
            )],
        };
        let compiled = CompiledInfoRules::compile(&config).unwrap();

        let hit =
            compiled.apply("/Users/x/Screenshots", "Screenshot 1", Some("png"), Some("Image"));
        assert!(!hit.is_empty());

        let miss_ext =
            compiled.apply("/Users/x/Screenshots", "Screenshot 1", Some("txt"), Some("Document"));
        assert!(miss_ext.is_empty());

        let miss_name = compiled.apply("/Users/x/Screenshots", "photo", Some("png"), Some("Image"));
        assert!(miss_name.is_empty());
    }

    #[test]
    fn first_mode_stops_after_first_match() {
        let config = InfoRulesConfig {
            case_sensitive: false,
            match_mode: MatchMode::First,
            rules: vec![
                rule(&["**/Telegram*/**"], &[], &[], &[], set(&["telegram"], &[])),
                rule(&["**/Telegram*/**"], &[], &[], &[], set(&["other"], &[])),
            ],
        };
        let compiled = CompiledInfoRules::compile(&config).unwrap();
        let applied = compiled.apply("/Telegram Desktop", "file", Some("pdf"), Some("Document"));
        assert_eq!(applied.fields.get("source"), Some(&vec!["telegram".into()]));
    }

    #[test]
    fn case_sensitive_path() {
        let mut r = rule(&["**/Viber*/**"], &[], &[], &[], set(&["viber"], &[]));
        r.case_sensitive = true;
        let config =
            InfoRulesConfig { case_sensitive: false, match_mode: MatchMode::All, rules: vec![r] };
        let compiled = CompiledInfoRules::compile(&config).unwrap();
        assert!(!compiled.apply("/ViberDownloads", "x", None, None).is_empty());
        assert!(compiled.apply("/viberdownloads", "x", None, None).is_empty());
    }

    #[test]
    fn global_case_sensitive_fallback() {
        let config = InfoRulesConfig {
            case_sensitive: true,
            match_mode: MatchMode::All,
            rules: vec![rule(&["**/Viber*/**"], &[], &[], &[], set(&["viber"], &[]))],
        };
        let compiled = CompiledInfoRules::compile(&config).unwrap();
        assert!(!compiled.apply("/ViberDownloads", "x", None, None).is_empty());
        assert!(compiled.apply("/viberdownloads", "x", None, None).is_empty());
    }
}
