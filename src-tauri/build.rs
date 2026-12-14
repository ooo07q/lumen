fn main() {
    // the commands the shell offers its page (main.rs); the page is served by server.py, so main.rs allows them for that
    // address, once the port is known
    let app = tauri_build::AppManifest::new().commands(&["read_transcript", "set_labels", "close_window"]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(app)).expect("Lumen's build script failed");
}
