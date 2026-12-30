use base64::{engine::general_purpose::STANDARD, Engine as _};
use tauri::AppHandle;
use tauri_plugin_clipboard_manager::ClipboardExt;

/**
 * Read an image from the native clipboard for webviews that omit in-memory
 * images from paste events. Text and file clipboards produce no image; the
 * webview's normal paste path owns those.
 */
#[tauri::command]
pub async fn clipboard_image(app: AppHandle) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let image = match app.clipboard().read_image() {
            Ok(image) => image,
            Err(_) => return Ok(None),
        };
        png_data_url(image.rgba(), image.width(), image.height())
    })
    .await
    .map_err(|error| error.to_string())?
}

fn png_data_url(rgba: &[u8], width: u32, height: u32) -> Result<Option<String>, String> {
    if width == 0 || height == 0 {
        return Ok(None);
    }
    let expected = (width as usize)
        .checked_mul(height as usize)
        .and_then(|pixels| pixels.checked_mul(4))
        .ok_or_else(|| "clipboard image is too large".to_string())?;
    if rgba.len() < expected {
        return Err("clipboard image data is incomplete".to_string());
    }

    let mut png = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut png, width, height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().map_err(|error| error.to_string())?;
        writer
            .write_image_data(&rgba[..expected])
            .map_err(|error| error.to_string())?;
    }

    Ok(Some(format!(
        "data:image/png;base64,{}",
        STANDARD.encode(png)
    )))
}
