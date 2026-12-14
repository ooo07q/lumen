fn main() {
    // read_transcript is the one command the shell offers its page (main.rs); the page is served by server.py, so main.rs
    // also allows it for that address, once the port is known
    let app = tauri_build::AppManifest::new().commands(&["read_transcript"]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(app)).expect("Lumen's build script failed");
}
