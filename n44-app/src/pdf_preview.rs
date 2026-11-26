//! Live PDF → Markdown preview (no cache). Uses pdf-inspector.

use std::path::Path;

use pdf_inspector::{process_pdf, process_pdf_with_options, PdfOptions, PdfType};
use serde::Serialize;

use crate::state::AppError;

/// Auto preview extracts at most this many pages.
pub const PDF_PREVIEW_PAGE_LIMIT: u32 = 10;

#[derive(Debug, Clone, Serialize)]
pub struct PdfPreviewDto {
    pub pdf_type: &'static str,
    pub page_count: u32,
    /// Pages included in `markdown` (0 when no text extracted).
    pub pages_returned: u32,
    /// True when preview mode stopped before the last page.
    pub truncated: bool,
    pub has_text: bool,
    pub markdown: Option<String>,
}

fn pdf_type_label(pdf_type: PdfType) -> &'static str {
    match pdf_type {
        PdfType::TextBased => "text_based",
        PdfType::Scanned => "scanned",
        PdfType::ImageBased => "image_based",
        PdfType::Mixed => "mixed",
    }
}

fn map_pdf_err(err: pdf_inspector::PdfError) -> AppError {
    AppError::Message(err.to_string())
}

/// Extract markdown from a local PDF path.
///
/// - `full == false` → first [`PDF_PREVIEW_PAGE_LIMIT`] pages (when text exists)
/// - `full == true` → entire document
///
/// Scanned / image-based PDFs return `has_text: false` and no markdown (no OCR).
pub fn preview_pdf_markdown(path: &Path, full: bool) -> Result<PdfPreviewDto, AppError> {
    if !path.is_file() {
        return Err(AppError::Message("файл PDF недоступен".into()));
    }

    // Single document load: page filter for preview, full extract otherwise.
    // pdf-inspector skips extraction for Scanned / ImageBased.
    let result = if full {
        process_pdf(path).map_err(map_pdf_err)?
    } else {
        let pages: Vec<u32> = (1..=PDF_PREVIEW_PAGE_LIMIT).collect();
        process_pdf_with_options(path, PdfOptions::new().pages(pages)).map_err(map_pdf_err)?
    };

    let page_count = result.page_count;
    let markdown = result.markdown.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    let has_text = markdown.is_some();
    let truncated = !full && has_text && page_count > PDF_PREVIEW_PAGE_LIMIT;
    let pages_returned = if !has_text {
        0
    } else if truncated {
        PDF_PREVIEW_PAGE_LIMIT
    } else {
        page_count
    };

    Ok(PdfPreviewDto {
        pdf_type: pdf_type_label(result.pdf_type),
        page_count,
        pages_returned,
        truncated,
        has_text,
        markdown,
    })
}
