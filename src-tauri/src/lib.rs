//! TÜRGEN masaüstü kabuğu.
//!
//! Arayüz (React) ve şimdilik benzetim motoru (TypeScript, Web Worker'da) web görünümünde çalışır.
//! Rust benzetim motoru hazır olduğunda buraya Tauri komutu olarak eklenecek
//! (ör. `#[tauri::command] fn benzetim_calistir(model: String) -> String`).

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("TÜRGEN başlatılamadı");
}
