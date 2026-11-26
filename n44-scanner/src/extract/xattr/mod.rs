use super::{ExtractContext, ExtractError, Extractor};

#[derive(Default)]
pub struct XattrExtractor;

impl XattrExtractor {
    pub fn new() -> Self {
        Self
    }
}

impl Extractor for XattrExtractor {
    fn name(&self) -> &'static str {
        "xattr"
    }

    fn apply(&self, ctx: &mut ExtractContext) -> Result<(), ExtractError> {
        #[cfg(target_os = "macos")]
        {
            const KEY: &str = "user.n44.file_uuid";
            let value = xattr::get(&ctx.file_path, KEY)
                .map_err(|e| ExtractError::new(self.name(), format!("xattr read failed: {e}")))?;
            if let Some(bytes) = value {
                let value = String::from_utf8_lossy(&bytes).trim().to_string();
                if !value.is_empty() {
                    ctx.record.xattr_uuid = Some(value);
                }
            }
        }

        #[cfg(not(target_os = "macos"))]
        {
            ctx.record.xattr_uuid = None;
        }

        Ok(())
    }
}
