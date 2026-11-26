use std::fs::File;
use std::io::Read;

use super::{ExtractContext, ExtractError, Extractor};

#[derive(Default)]
pub struct MimeExtractor;

impl MimeExtractor {
    pub fn new() -> Self {
        Self
    }
}

impl Extractor for MimeExtractor {
    fn name(&self) -> &'static str {
        "mime"
    }

    fn apply(&self, ctx: &mut ExtractContext) -> Result<(), ExtractError> {
        let head = if let Some(cached) = &ctx.head_sample {
            cached.clone()
        } else {
            let mut file = File::open(&ctx.file_path)
                .map_err(|e| ExtractError::new(self.name(), format!("file open failed: {e}")))?;
            let mut buf = vec![0_u8; 8192];
            let n = file
                .read(&mut buf)
                .map_err(|e| ExtractError::new(self.name(), format!("head read failed: {e}")))?;
            buf.truncate(n);
            buf
        };

        let mime = detect_mime(&head, ctx.record.extension.as_deref());
        let media = detect_media_type(&mime);

        ctx.record.mime_type = Some(mime);
        ctx.record.media_type = Some(media.to_string());
        Ok(())
    }
}

fn detect_mime(head: &[u8], extension: Option<&str>) -> String {
    let ext = extension.map(|e| e.to_lowercase());
    let ext = ext.as_deref();

    // 1) Strong content signatures (not archives).
    if let Some(mime) = detect_content_mime(head, ext) {
        return mime.to_string();
    }

    // 2) Known types by extension — including ZIP-based documents / distros / binaries.
    if let Some(mime) = mime_for_extension(ext) {
        return mime.to_string();
    }

    // 3) Archives last: only if nothing more specific matched.
    if let Some(mime) = detect_archive_mime(head, ext) {
        return mime.to_string();
    }

    "application/octet-stream".to_string()
}

fn detect_content_mime(head: &[u8], ext: Option<&str>) -> Option<&'static str> {
    if head.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return Some("image/jpeg");
    }
    if head.starts_with(b"\x89PNG\r\n\x1A\n") {
        return Some("image/png");
    }
    if head.starts_with(b"GIF87a") || head.starts_with(b"GIF89a") {
        return Some("image/gif");
    }
    if head.starts_with(b"%PDF-") {
        return Some("application/pdf");
    }
    if head.starts_with(b"RIFF") && head.len() >= 12 && &head[8..12] == b"WEBP" {
        return Some("image/webp");
    }
    if head.starts_with(b"8BPS") {
        return Some("image/vnd.adobe.photoshop");
    }
    if head.starts_with(b"{\\rtf") {
        return Some("application/rtf");
    }
    if let Some(mime) = detect_jpeg2000_mime(head, ext) {
        return Some(mime);
    }
    if head.starts_with(b"BEGIN:VCARD") || head.starts_with(b"begin:vcard") {
        return Some("text/vcard");
    }
    // UTF-8 BOM + vCard
    if head.len() >= 14
        && head.starts_with(&[0xEF, 0xBB, 0xBF])
        && (head[3..].starts_with(b"BEGIN:VCARD") || head[3..].starts_with(b"begin:vcard"))
    {
        return Some("text/vcard");
    }

    // Legacy Office / OLE compound — refine by extension when known.
    // Misnamed OOXML (xlsx/docx/…) that is actually OLE still maps to Document, not Binary.
    if head.starts_with(&[0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]) {
        return Some(match ext {
            Some("doc") | Some("dot") | Some("docx") | Some("docm") | Some("dotx") => {
                "application/msword"
            }
            Some("xls") | Some("xlt") | Some("xlsx") | Some("xlsm") | Some("xlsb")
            | Some("xltx") => "application/vnd.ms-excel",
            Some("ppt") | Some("pot") | Some("pps") | Some("pptx") | Some("pptm")
            | Some("potx") => "application/vnd.ms-powerpoint",
            Some("msi") => "application/x-msi",
            _ => "application/x-ole-storage",
        });
    }

    // Executables (native binaries / libs).
    if let Some(mime) = detect_executable_mime(head, ext) {
        return Some(mime);
    }

    // Distributive: disk images / installers (not zip archives, not native executables).
    if let Some(mime) = detect_distro_mime(head, ext) {
        return Some(mime);
    }

    detect_ftyp_mime(head)
}

/// JPEG 2000 family: signature box `jP  `, optional `ftyp` brand, or raw codestream.
fn detect_jpeg2000_mime(head: &[u8], ext: Option<&str>) -> Option<&'static str> {
    // Raw codestream (no container).
    if head.starts_with(&[0xFF, 0x4F, 0xFF, 0x51]) {
        return Some(match ext {
            Some("jpf") | Some("jpx") => "image/jpx",
            Some("mj2") => "video/mj2",
            _ => "image/jp2",
        });
    }

    // Signature box: 0000000C 6A502020 …
    let has_jp_sig =
        head.len() >= 8 && head.starts_with(&[0x00, 0x00, 0x00, 0x0C]) && &head[4..8] == b"jP  ";
    if !has_jp_sig {
        return None;
    }

    // File Type box usually follows at offset 12.
    if head.len() >= 24 && &head[16..20] == b"ftyp" {
        let brand = &head[20..24];
        return Some(match brand {
            b"jpx " => "image/jpx",
            b"jp2 " => "image/jp2",
            b"mjp2" | b"mj2s" => "video/mj2",
            _ => jpeg2000_mime_for_ext(ext),
        });
    }

    Some(jpeg2000_mime_for_ext(ext))
}

fn jpeg2000_mime_for_ext(ext: Option<&str>) -> &'static str {
    match ext {
        Some("jpf") | Some("jpx") => "image/jpx",
        Some("mj2") => "video/mj2",
        _ => "image/jp2",
    }
}

fn detect_executable_mime(head: &[u8], ext: Option<&str>) -> Option<&'static str> {
    // ELF (Linux binaries, many AppImages).
    if head.starts_with(b"\x7FELF") {
        return Some(match ext {
            Some("so") => "application/x-sharedlib",
            Some("o") => "application/x-object",
            _ => "application/x-executable",
        });
    }
    // Mach-O (thin). Fat `cafe babe` overlaps Java .class — only claim Mach-O when not .class.
    if head.starts_with(&[0xFE, 0xED, 0xFA, 0xCE])
        || head.starts_with(&[0xCE, 0xFA, 0xED, 0xFE])
        || head.starts_with(&[0xFE, 0xED, 0xFA, 0xCF])
        || head.starts_with(&[0xCF, 0xFA, 0xED, 0xFE])
    {
        return Some("application/x-mach-binary");
    }
    if head.starts_with(&[0xCA, 0xFE, 0xBA, 0xBE]) {
        return Some(match ext {
            Some("class") => "application/java-vm",
            _ => "application/x-mach-binary",
        });
    }
    // PE / MZ (Windows exe/dll; MSI is OLE, not MZ).
    if head.starts_with(b"MZ") {
        return Some(match ext {
            Some("dll") | Some("cpl") | Some("ocx") | Some("sys") => "application/x-msdownload",
            _ => "application/vnd.microsoft.portable-executable",
        });
    }
    None
}

fn detect_distro_mime(head: &[u8], ext: Option<&str>) -> Option<&'static str> {
    // Encrypted Apple DMG.
    if head.starts_with(b"encrcdsa") {
        return Some("application/x-apple-diskimage");
    }
    // macOS installer package (xar).
    if head.starts_with(b"xar!") {
        return Some("application/x-xar");
    }
    // Debian package (ar with debian-binary).
    if head.starts_with(b"!<arch>\ndebian") {
        return Some("application/vnd.debian.binary-package");
    }
    // RPM.
    if head.starts_with(&[0xED, 0xAB, 0xEE, 0xDB]) {
        return Some("application/x-rpm");
    }
    // Rare: ISO primary volume in first 8KiB (normally at sector 16 / 32KiB).
    if head.len() > 0x8006 && &head[0x8001..0x8006] == b"CD001" {
        return Some("application/x-iso9660-image");
    }
    // Extension-only fallbacks are in mime_for_extension.
    let _ = ext;
    None
}

/// ISO BMFF (`ftyp`) brand → MIME. Common for HEIC/AVIF/MP4/MOV.
fn detect_ftyp_mime(head: &[u8]) -> Option<&'static str> {
    if head.len() < 12 || &head[4..8] != b"ftyp" {
        return None;
    }
    let brand = &head[8..12];
    Some(match brand {
        b"heic" | b"heix" | b"heim" | b"heis" | b"mif1" | b"msf1" => "image/heic",
        b"hevc" | b"hevx" => "image/heic",
        b"avif" | b"avis" => "image/avif",
        b"mp41" | b"mp42" | b"isom" | b"iso2" | b"iso5" | b"iso6" | b"dash" => "video/mp4",
        b"M4V " | b"M4VH" | b"M4VP" => "video/mp4",
        b"M4A " => "audio/mp4",
        b"qt  " => "video/quicktime",
        b"3gp4" | b"3gp5" | b"3g2a" => "video/3gpp",
        _ => return None,
    })
}

fn mime_for_extension(ext: Option<&str>) -> Option<&'static str> {
    let ext = ext?;
    Some(match ext {
        // Images
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "heic" | "heif" => "image/heic",
        "avif" => "image/avif",
        "tif" | "tiff" => "image/tiff",
        "psd" => "image/vnd.adobe.photoshop",
        "jp2" | "j2k" | "j2c" | "jpc" => "image/jp2",
        "jpf" | "jpx" => "image/jpx",
        // Video / audio
        "mp4" | "m4v" => "video/mp4",
        "mov" => "video/quicktime",
        "mkv" | "webm" => "video/x-matroska",
        "mj2" => "video/mj2",
        "m4a" => "audio/mp4",
        "mp3" => "audio/mpeg",
        "flac" => "audio/flac",
        // Documents (incl. ZIP-packaged — classified here, before archive step)
        "pdf" => "application/pdf",
        "rtf" => "application/rtf",
        "txt" | "md" => "text/plain",
        "csv" => "text/csv",
        "html" | "htm" => "text/html",
        "xml" => "application/xml",
        "json" => "application/json",
        "vcf" | "vcard" => "text/vcard",
        "ics" | "ifb" => "text/calendar",
        "rs" => "text/rust",
        "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "docm" => "application/vnd.ms-word.document.macroEnabled.12",
        "dotx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.template",
        "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "xlsm" => "application/vnd.ms-excel.sheet.macroEnabled.12",
        "xlsb" => "application/vnd.ms-excel.sheet.binary.macroEnabled.12",
        "xltx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.template",
        "pptx" => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "pptm" => "application/vnd.ms-powerpoint.presentation.macroEnabled.12",
        "potx" => "application/vnd.openxmlformats-officedocument.presentationml.template",
        "doc" | "dot" => "application/msword",
        "xls" | "xlt" => "application/vnd.ms-excel",
        "ppt" | "pot" | "pps" => "application/vnd.ms-powerpoint",
        "odt" => "application/vnd.oasis.opendocument.text",
        "ods" => "application/vnd.oasis.opendocument.spreadsheet",
        "odp" => "application/vnd.oasis.opendocument.presentation",
        "pages" => "application/vnd.apple.pages",
        "numbers" => "application/vnd.apple.numbers",
        "key" => "application/vnd.apple.keynote",
        "epub" => "application/epub+zip",
        // Distributive / disk image / installer (UDIF trailer is at EOF — rely on extension for most DMG)
        "dmg" | "smi" => "application/x-apple-diskimage",
        "iso" => "application/x-iso9660-image",
        "pkg" => "application/x-xar",
        "deb" => "application/vnd.debian.binary-package",
        "rpm" => "application/x-rpm",
        "msi" => "application/x-msi",
        // Executable / native lib (when magic missed)
        "exe" | "com" | "scr" => "application/vnd.microsoft.portable-executable",
        "dll" | "sys" | "cpl" | "ocx" => "application/x-msdownload",
        "so" => "application/x-sharedlib",
        "dylib" => "application/x-mach-binary",
        "appimage" => "application/x-executable",
        _ => return None,
    })
}

/// Archive signatures / extensions — only after content + known extensions.
fn detect_archive_mime(head: &[u8], ext: Option<&str>) -> Option<&'static str> {
    if head.starts_with(b"Rar!\x1A\x07") {
        return Some("application/vnd.rar");
    }
    if head.starts_with(b"7z\xBC\xAF\x27\x1C") {
        return Some("application/x-7z-compressed");
    }
    if head.starts_with(&[0x1F, 0x8B]) {
        return Some("application/gzip");
    }
    if head.starts_with(b"PK\x03\x04")
        || head.starts_with(b"PK\x05\x06")
        || head.starts_with(b"PK\x07\x08")
    {
        // Prefer packaged document / distro MIME when extension is known.
        if let Some(mime) = mime_for_extension(ext) {
            return Some(mime);
        }
        return Some(match ext {
            Some("jar") | Some("war") | Some("ear") => "application/java-archive",
            Some("apk") => "application/vnd.android.package-archive",
            Some("ipa") => "application/x-ios-app",
            _ => "application/zip",
        });
    }
    match ext {
        Some("zip") => Some("application/zip"),
        Some("rar") => Some("application/vnd.rar"),
        Some("7z") => Some("application/x-7z-compressed"),
        Some("gz") | Some("tgz") => Some("application/gzip"),
        Some("tar") => Some("application/x-tar"),
        Some("jar") | Some("war") | Some("ear") => Some("application/java-archive"),
        Some("apk") => Some("application/vnd.android.package-archive"),
        Some("ipa") => Some("application/x-ios-app"),
        _ => None,
    }
}

fn detect_media_type(mime: &str) -> &'static str {
    if mime.starts_with("image/") {
        "Image"
    } else if mime.starts_with("video/") {
        "Video"
    } else if mime.starts_with("audio/") {
        "Audio"
    } else if is_document_mime(mime) {
        "Document"
    } else if is_code_mime(mime) {
        "Code"
    } else if let Some(media) = executable_media_type(mime) {
        media
    } else if let Some(media) = distributive_media_type(mime) {
        media
    } else if is_archive_mime(mime) {
        "Archive"
    } else {
        "Binary"
    }
}

fn is_code_mime(mime: &str) -> bool {
    matches!(mime, "application/java-vm")
}

fn is_document_mime(mime: &str) -> bool {
    mime == "application/pdf"
        || mime == "application/rtf"
        || mime == "application/msword"
        || mime == "application/epub+zip"
        || mime == "application/json"
        || mime == "application/xml"
        || mime.starts_with("text/")
        || mime.starts_with("application/vnd.openxmlformats-officedocument.")
        || mime.starts_with("application/vnd.oasis.opendocument.")
        || mime.starts_with("application/vnd.apple.")
        || mime.starts_with("application/vnd.ms-word")
        || mime.starts_with("application/vnd.ms-excel")
        || mime.starts_with("application/vnd.ms-powerpoint")
}

/// Native binary / lib → `Executable/<OS>`.
fn executable_media_type(mime: &str) -> Option<&'static str> {
    Some(match mime {
        "application/vnd.microsoft.portable-executable" | "application/x-msdownload" => {
            "Executable/Windows"
        }
        "application/x-mach-binary" => "Executable/macOS",
        "application/x-executable" | "application/x-sharedlib" | "application/x-object" => {
            "Executable/Linux"
        }
        _ => return None,
    })
}

/// Installer / disk image / mobile package → `Distributive/<OS>` (ISO: no single OS).
fn distributive_media_type(mime: &str) -> Option<&'static str> {
    Some(match mime {
        "application/x-apple-diskimage" | "application/x-xar" => "Distributive/macOS",
        "application/x-msi" => "Distributive/Windows",
        "application/vnd.debian.binary-package" | "application/x-rpm" => "Distributive/Linux",
        "application/vnd.android.package-archive" => "Distributive/Android",
        "application/x-ios-app" => "Distributive/iOS",
        "application/java-archive" => "Distributive/Java",
        "application/x-iso9660-image" => "Distributive",
        _ => return None,
    })
}

fn is_archive_mime(mime: &str) -> bool {
    matches!(
        mime,
        "application/zip"
            | "application/gzip"
            | "application/x-tar"
            | "application/x-7z-compressed"
            | "application/vnd.rar"
            | "application/x-rar-compressed"
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ooxml_is_document_even_with_zip_magic() {
        let head = b"PK\x03\x04........";
        assert_eq!(
            detect_mime(head, Some("docx")),
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        );
        assert_eq!(detect_media_type(&detect_mime(head, Some("docx"))), "Document");
        assert_eq!(detect_media_type(&detect_mime(head, Some("xlsx"))), "Document");
        assert_eq!(detect_media_type(&detect_mime(head, Some("pptx"))), "Document");
        assert_eq!(detect_media_type(&detect_mime(head, Some("pages"))), "Document");
        assert_eq!(detect_media_type(&detect_mime(head, Some("epub"))), "Document");
    }

    #[test]
    fn plain_zip_detected_last_as_archive() {
        let head = b"PK\x03\x04........";
        assert_eq!(detect_mime(head, Some("zip")), "application/zip");
        assert_eq!(detect_mime(head, None), "application/zip");
        assert_eq!(detect_mime(head, Some("bin")), "application/zip");
        assert_eq!(detect_media_type("application/zip"), "Archive");
    }

    #[test]
    fn ole_legacy_office() {
        let head: &[u8] = &[0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1, 0, 0];
        assert_eq!(detect_mime(head, Some("doc")), "application/msword");
        assert_eq!(detect_media_type("application/msword"), "Document");
        // Misnamed OOXML extension on OLE body must still be Document, not Binary.
        assert_eq!(detect_mime(head, Some("xlsx")), "application/vnd.ms-excel");
        assert_eq!(detect_media_type(&detect_mime(head, Some("xlsx"))), "Document");
    }

    #[test]
    fn jpeg2000_and_vcard_not_binary() {
        let mut jp = vec![0x00, 0x00, 0x00, 0x0C, b'j', b'P', b' ', b' ', 0x0D, 0x0A, 0x87, 0x0A];
        jp.extend_from_slice(&[
            0x00, 0x00, 0x00, 0x14, b'f', b't', b'y', b'p', b'j', b'p', b'x', b' ',
        ]);
        assert_eq!(detect_mime(&jp, Some("jpf")), "image/jpx");
        assert_eq!(detect_media_type(&detect_mime(&jp, Some("jpf"))), "Image");
        assert_eq!(detect_media_type(&detect_mime(b"....", Some("jpf"))), "Image");
        assert_eq!(detect_mime(b"....", Some("jp2")), "image/jp2");

        assert_eq!(detect_mime(b"BEGIN:VCARD\nVERSION:3.0", Some("vcf")), "text/vcard");
        assert_eq!(detect_media_type(&detect_mime(b"hello", Some("vcf"))), "Document");
        let bom_vcf =
            [0xEF, 0xBB, 0xBF, b'B', b'E', b'G', b'I', b'N', b':', b'V', b'C', b'A', b'R', b'D'];
        assert_eq!(detect_mime(&bom_vcf, Some("txt")), "text/vcard");
    }

    #[test]
    fn webp_psd_textish_not_binary() {
        let mut webp = b"RIFF....WEBP".to_vec();
        webp[4..8].copy_from_slice(&[0, 0, 0, 0]);
        assert_eq!(detect_mime(&webp, Some("webp")), "image/webp");
        assert_eq!(detect_media_type("image/webp"), "Image");

        assert_eq!(detect_mime(b"8BPS....", Some("psd")), "image/vnd.adobe.photoshop");
        assert_eq!(detect_media_type("image/vnd.adobe.photoshop"), "Image");

        assert_eq!(detect_mime(b"hello", Some("csv")), "text/csv");
        assert_eq!(detect_media_type("text/csv"), "Document");
        assert_eq!(detect_mime(b"hello", Some("xml")), "application/xml");
        assert_eq!(detect_media_type("application/xml"), "Document");
    }

    #[test]
    fn rar_archive_by_magic() {
        let head = b"Rar!\x1A\x07\x00....";
        assert_eq!(detect_mime(head, Some("rar")), "application/vnd.rar");
        assert_eq!(detect_media_type("application/vnd.rar"), "Archive");
    }

    #[test]
    fn executable_and_distributive_with_os() {
        assert_eq!(
            detect_media_type(&detect_mime(b"MZ..............", Some("exe"))),
            "Executable/Windows"
        );
        assert_eq!(
            detect_media_type(&detect_mime(b"\x7FELF............", Some("bin"))),
            "Executable/Linux"
        );
        assert_eq!(
            detect_media_type(&detect_mime(&[0xCF, 0xFA, 0xED, 0xFE, 0, 0, 0, 0], Some("dylib"))),
            "Executable/macOS"
        );

        assert_eq!(
            detect_media_type(&detect_mime(b"encrcdsa........", Some("dmg"))),
            "Distributive/macOS"
        );
        assert_eq!(
            detect_media_type(&detect_mime(b"not-a-magic.....", Some("dmg"))),
            "Distributive/macOS"
        );
        assert_eq!(
            detect_media_type(&detect_mime(b"xar!\n...........", Some("pkg"))),
            "Distributive/macOS"
        );
        assert_eq!(
            detect_media_type(&detect_mime(b"!<arch>\ndebian-binary", Some("deb"))),
            "Distributive/Linux"
        );
        let rpm = [0xED, 0xAB, 0xEE, 0xDB, 0, 0, 0, 0];
        assert_eq!(detect_media_type(&detect_mime(&rpm, Some("rpm"))), "Distributive/Linux");
        assert_eq!(detect_media_type(&detect_mime(b"........", Some("iso"))), "Distributive");
        let ole = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1, 0, 0];
        assert_eq!(detect_media_type(&detect_mime(&ole, Some("msi"))), "Distributive/Windows");

        assert_eq!(
            detect_media_type(&detect_mime(b"PK\x03\x04........", Some("apk"))),
            "Distributive/Android"
        );
        assert_eq!(
            detect_media_type(&detect_mime(b"PK\x03\x04........", Some("ipa"))),
            "Distributive/iOS"
        );
        assert_eq!(
            detect_media_type(&detect_mime(b"PK\x03\x04........", Some("jar"))),
            "Distributive/Java"
        );
        assert_eq!(
            detect_media_type(&detect_mime(b"PK\x03\x04........", Some("war"))),
            "Distributive/Java"
        );
    }
}
