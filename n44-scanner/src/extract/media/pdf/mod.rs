//! PDF media metadata — pluggable backends behind a stable facade.
//!
//! Call [`extract_pdf`] for the default backend, or [`extract_pdf_with`] to pick
//! one explicitly (config / CLI can wire this later).

mod backend_lopdf;

use std::path::Path;

use super::MediaParseResult;

/// PDF metadata backend. Add variants here when a second implementation lands.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum PdfBackend {
    /// Pure-Rust Info dictionary + page count via `lopdf::Document::load_metadata`.
    #[default]
    Lopdf,
}

/// Extract PDF metadata with the default backend ([`PdfBackend::Lopdf`]).
pub fn extract_pdf(path: &Path) -> Result<Option<MediaParseResult>, String> {
    extract_pdf_with(path, PdfBackend::default())
}

/// Extract PDF metadata with an explicit backend.
pub fn extract_pdf_with(
    path: &Path,
    backend: PdfBackend,
) -> Result<Option<MediaParseResult>, String> {
    match backend {
        PdfBackend::Lopdf => backend_lopdf::extract(path),
    }
}

pub(super) fn should_try_pdf(
    mime: Option<&str>,
    _media_type: Option<&str>,
    extension: Option<&str>,
) -> bool {
    if mime == Some("application/pdf") {
        return true;
    }
    extension.map(|e| e.eq_ignore_ascii_case("pdf")).unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_pdf_by_mime() {
        assert!(should_try_pdf(Some("application/pdf"), Some("Document"), Some("pdf")));
        assert!(!should_try_pdf(Some("image/jpeg"), Some("Image"), Some("jpg")));
    }

    #[test]
    fn detects_pdf_by_extension() {
        assert!(should_try_pdf(Some("application/octet-stream"), Some("Binary"), Some("PDF")));
    }
}
