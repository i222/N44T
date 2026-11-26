//! PDF metadata via the `lopdf` crate (`Document::load_metadata`).

use std::path::Path;

use lopdf::Document;
use serde_json::{json, Map, Value};

use super::super::MediaParseResult;

pub(super) fn extract(path: &Path) -> Result<Option<MediaParseResult>, String> {
    let meta = Document::load_metadata(path).map_err(|e| e.to_string())?;
    Ok(from_pdf_metadata(&meta))
}

fn from_pdf_metadata(meta: &lopdf::PdfMetadata) -> Option<MediaParseResult> {
    let mut norm = Map::new();

    insert_str(&mut norm, "title", meta.title.as_deref());
    insert_str(&mut norm, "author", meta.author.as_deref());
    insert_str(&mut norm, "subject", meta.subject.as_deref());
    insert_str(&mut norm, "keywords", meta.keywords.as_deref());
    insert_str(&mut norm, "creator", meta.creator.as_deref());
    insert_str(&mut norm, "producer", meta.producer.as_deref());

    if let Some(d) = meta.creation_date.as_deref() {
        norm.insert("created".into(), json!(d));
    }
    if let Some(d) = meta.modification_date.as_deref() {
        norm.insert("modified".into(), json!(d));
    }

    if meta.page_count > 0 {
        norm.insert("page_count".into(), json!(meta.page_count));
    }
    if !meta.version.is_empty() {
        norm.insert("pdf_version".into(), json!(meta.version));
    }
    norm.insert("encrypted".into(), json!(meta.encrypted));

    if norm.is_empty() {
        None
    } else {
        Some(MediaParseResult { pdf: norm, ..Default::default() })
    }
}

fn insert_str(map: &mut Map<String, Value>, key: &str, value: Option<&str>) {
    if let Some(s) = value {
        if !s.is_empty() {
            map.insert(key.into(), json!(s));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn extract_info_from_minimal_pdf() {
        let dir = std::env::temp_dir().join(format!("n44-pdf-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("sample.pdf");
        write_minimal_pdf(&path).unwrap();

        let result = extract(&path).unwrap().expect("expected metadata");
        let norm = result.pdf;
        assert_eq!(norm["title"], "Hello PDF");
        assert_eq!(norm["author"], "Scanner");
        assert_eq!(norm["page_count"], 1);
        assert_eq!(norm["pdf_version"], "1.4");
        assert_eq!(norm["created"], "D:20240101120000Z");

        let _ = std::fs::remove_dir_all(&dir);
    }

    fn write_minimal_pdf(path: &Path) -> std::io::Result<()> {
        // Minimal PDF with Info + one empty page (offsets computed for this body).
        let body = b"%PDF-1.4\n\
1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n\
2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n\
3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>\nendobj\n\
4 0 obj\n<< /Title (Hello PDF) /Author (Scanner) /Creator (n44-test) /Producer (test) /CreationDate (D:20240101120000Z) >>\nendobj\n";

        let mut objects = [(1u32, 0usize), (2, 0), (3, 0), (4, 0)];
        // Recompute object offsets by scanning the body for "N 0 obj".
        let text = String::from_utf8_lossy(body);
        for (id, off) in objects.iter_mut() {
            let marker = format!("{id} 0 obj");
            *off = text.find(&marker).expect("obj marker");
        }

        let mut out = Vec::new();
        out.extend_from_slice(body);
        let xref_pos = out.len();
        out.extend_from_slice(b"xref\n0 5\n");
        out.extend_from_slice(b"0000000000 65535 f \n");
        for (_, off) in &objects {
            out.extend_from_slice(format!("{off:010} 00000 n \n").as_bytes());
        }
        out.extend_from_slice(
            format!(
                "trailer\n<< /Size 5 /Root 1 0 R /Info 4 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n"
            )
            .as_bytes(),
        );

        let mut f = std::fs::File::create(path)?;
        f.write_all(&out)?;
        Ok(())
    }
}
