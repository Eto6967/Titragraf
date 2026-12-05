use std::fs::{self, File};
use std::io::{ErrorKind, Write};
use std::path::PathBuf;
use tauri::Manager;

// A fájlokat csak a felhasználó által a párbeszédablakban kiválasztott útvonalon
// olvassuk/írjuk, ezért nincs szükség külön fs-plugin hatókör-beállításra.
#[tauri::command]
fn read_file(path: String) -> Result<Vec<u8>, String> {
    fs::read(&path).map_err(|e| format!("{}: {}", path, e))
}

#[tauri::command]
fn write_file(path: String, data: Vec<u8>) -> Result<(), String> {
    fs::write(&path, data).map_err(|e| format!("{}: {}", path, e))
}

// ——— Automatikus mentés (munkamenet-helyreállítás) ———
// Egyetlen fájl az alkalmazás saját adatmappájában. Ide a felhasználó nem lát bele, és nem a projektfájl:
// csak arra való, hogy bezárás, összeomlás vagy áramszünet után ugyanoda lehessen visszatérni.

const AUTOSAVE_FILE: &str = "munkamenet.json";

fn autosave_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| format!("{}: {}", dir.display(), e))?;
    Ok(dir.join(AUTOSAVE_FILE))
}

/// Atomikus írás: előbb ideiglenes fájlba, lemezre szinkronizálva, majd átnevezéssel a helyére.
/// Így áramszünet közben sem marad félig írt (használhatatlan) mentés: vagy a régi, vagy az új van meg.
#[tauri::command]
fn autosave_write(app: tauri::AppHandle, data: String) -> Result<(), String> {
    let path = autosave_path(&app)?;
    let tmp = path.with_extension("tmp");
    let mut f = File::create(&tmp).map_err(|e| format!("{}: {}", tmp.display(), e))?;
    f.write_all(data.as_bytes())
        .map_err(|e| format!("{}: {}", tmp.display(), e))?;
    f.sync_all().map_err(|e| format!("{}: {}", tmp.display(), e))?;
    drop(f);
    fs::rename(&tmp, &path).map_err(|e| format!("{}: {}", path.display(), e))
}

#[tauri::command]
fn autosave_read(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let path = autosave_path(&app)?;
    match fs::read_to_string(&path) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("{}: {}", path.display(), e)),
    }
}

#[tauri::command]
fn autosave_clear(app: tauri::AppHandle) -> Result<(), String> {
    let path = autosave_path(&app)?;
    match fs::remove_file(&path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("{}: {}", path.display(), e)),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            read_file,
            write_file,
            autosave_write,
            autosave_read,
            autosave_clear
        ])
        .run(tauri::generate_context!())
        .expect("hiba a program indításakor");
}
