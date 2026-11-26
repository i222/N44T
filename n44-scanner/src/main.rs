use std::path::PathBuf;
use std::sync::Arc;

use anyhow::Result;
use clap::{Parser, ValueEnum};
use n44_scanner::config::Config;
use n44_scanner::console::ConsoleReporter;
use n44_scanner::extract::fs::FsExtractor;
use n44_scanner::extract::hash::{HashExtractor, HashMode};
use n44_scanner::extract::info_rules::InfoRulesExtractor;
use n44_scanner::extract::media::MediaExtractor;
use n44_scanner::extract::mime::MimeExtractor;
use n44_scanner::extract::volume::VolumeExtractor;
use n44_scanner::extract::xattr::XattrExtractor;
use n44_scanner::extract::{try_run_pipeline, ExtractorRef};
use n44_scanner::output::JsonlWriter;
use n44_scanner::walk::Walker;

#[derive(Debug, Clone, ValueEnum)]
enum CliHashMode {
    Auto,
    Full,
    Partial,
    None,
}

#[derive(Debug, Parser)]
#[command(name = "n44-scanner")]
#[command(about = "Standalone filesystem scanner that outputs JSONL records")]
struct Cli {
    #[arg(long)]
    root: PathBuf,

    #[arg(long)]
    config: PathBuf,

    /// JSONL output path. Default: next free scan-NNN.jsonl in the current directory.
    #[arg(long)]
    out: Option<PathBuf>,

    #[arg(long, value_enum, default_value = "auto")]
    hash: CliHashMode,
}

fn build_extractors(hash_mode: CliHashMode, config: &Config) -> Result<Vec<ExtractorRef>> {
    let hash_mode = match hash_mode {
        CliHashMode::Auto => HashMode::Auto,
        CliHashMode::Full => HashMode::Full,
        CliHashMode::Partial => HashMode::Partial,
        CliHashMode::None => HashMode::Disabled,
    };

    let info_rules = InfoRulesExtractor::new(&config.info_rules)
        .map_err(|e| anyhow::anyhow!("invalid info_rules: {e}"))?;

    Ok(vec![
        Arc::new(FsExtractor::new()),
        Arc::new(VolumeExtractor::new()),
        Arc::new(XattrExtractor::new()),
        Arc::new(HashExtractor::new(hash_mode)),
        Arc::new(MimeExtractor::new()),
        Arc::new(info_rules),
        Arc::new(MediaExtractor::new()),
    ])
}

fn main() -> Result<()> {
    let cli = Cli::parse();
    let config = Arc::new(Config::load_from_file(&cli.config)?);
    let extractors = build_extractors(cli.hash, &config)?;
    let mut writer = JsonlWriter::create(cli.out.as_deref())?;
    let root = cli.root.clone();
    let walker = Walker::new(root.clone(), &config)?;

    let mut console =
        ConsoleReporter::new(&root.display().to_string(), &writer.path().display().to_string());

    for entry in walker.iter_files() {
        console.set_skipped(walker.skipped_files());
        // Skip instance on unexpected panic from a secondary parser.
        let Some(record) = try_run_pipeline(&root, entry.path(), &config, &extractors) else {
            continue;
        };
        writer.write_record(&record)?;
        console.on_record(&record);
    }

    writer.flush()?;
    console.set_skipped(walker.skipped_files());
    console.finish();
    Ok(())
}
