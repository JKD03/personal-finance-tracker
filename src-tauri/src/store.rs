//! Local storage for finance_tracker: the SQLite database, settings.json, backups and exports.
//! Everything lives in %LOCALAPPDATA%\finance_tracker\ — never in the installation directory.

use argon2::password_hash::{rand_core::OsRng, PasswordHash, PasswordHasher, PasswordVerifier, SaltString};
use argon2::Argon2;
use rusqlite::types::{Value as SqlValue, ValueRef};
use rusqlite::{params_from_iter, Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

pub const DB_FILE: &str = "finance_tracker.db";
pub const SETTINGS_FILE: &str = "settings.json";

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Paths {
    pub root: PathBuf,
    pub db: PathBuf,
    pub settings: PathBuf,
    pub backups: PathBuf,
    pub exports: PathBuf,
}

impl Paths {
    pub fn new(root: PathBuf) -> Self {
        Paths {
            db: root.join(DB_FILE),
            settings: root.join(SETTINGS_FILE),
            backups: root.join("backups"),
            exports: root.join("exports"),
            root,
        }
    }
}

#[derive(Deserialize)]
pub struct Statement {
    pub sql: String,
    #[serde(default)]
    pub params: Vec<Value>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecResult {
    pub changes: usize,
    pub last_insert_id: i64,
}

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct BackupInfo {
    pub name: String,
    pub path: String,
    pub size: u64,
    pub created: String,
    pub reason: String,
    pub automatic: bool,
}

/// Profile and optional password. The password is stored only as an Argon2id hash.
#[derive(Serialize, Deserialize, Default, Clone)]
struct Profile {
    name: String,
    password_hash: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthStatus {
    pub name: Option<String>,
    pub protected: bool,
    pub unlocked: bool,
}

pub struct Store {
    pub paths: Paths,
    unlocked: AtomicBool,
    conn: Mutex<Option<Connection>>,
}

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn open_connection(path: &Path) -> Result<Connection, String> {
    let conn = Connection::open(path).map_err(err)?;
    conn.execute_batch(
        "PRAGMA foreign_keys = ON; PRAGMA journal_mode = DELETE; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 5000;",
    )
    .map_err(err)?;
    Ok(conn)
}

fn to_sql(v: &Value) -> SqlValue {
    match v {
        Value::Null => SqlValue::Null,
        Value::Bool(b) => SqlValue::Integer(*b as i64),
        Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                SqlValue::Integer(i)
            } else {
                SqlValue::Real(n.as_f64().unwrap_or(0.0))
            }
        }
        Value::String(s) => SqlValue::Text(s.clone()),
        other => SqlValue::Text(other.to_string()),
    }
}

fn from_sql(v: ValueRef) -> Value {
    match v {
        ValueRef::Null => Value::Null,
        ValueRef::Integer(i) => Value::from(i),
        ValueRef::Real(f) => serde_json::Number::from_f64(f).map(Value::Number).unwrap_or(Value::Null),
        ValueRef::Text(t) => Value::String(String::from_utf8_lossy(t).into_owned()),
        ValueRef::Blob(_) => Value::Null,
    }
}

fn sanitize(s: &str) -> String {
    let cleaned: String = s
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c.to_ascii_lowercase() } else { '-' })
        .collect();
    let trimmed = cleaned.trim_matches('-');
    if trimmed.is_empty() { "backup".into() } else { trimmed.chars().take(40).collect() }
}

/// Opens a candidate database read-only and checks it is a healthy finance_tracker database.
pub fn validate_database_file(path: &Path) -> Result<(), String> {
    let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|e| format!("Not a readable SQLite database: {e}"))?;
    let integrity: String = conn.query_row("PRAGMA integrity_check", [], |r| r.get(0)).map_err(|e| format!("Not a valid database: {e}"))?;
    if integrity != "ok" {
        return Err(format!("Integrity check failed: {integrity}"));
    }
    let tables: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name IN ('snapshots','snapshot_values','investments','categories','meta')",
            [],
            |r| r.get(0),
        )
        .map_err(err)?;
    if tables < 5 {
        return Err("This file is not a finance_tracker database.".into());
    }
    Ok(())
}

impl Store {
    pub fn open(root: PathBuf) -> Result<Self, String> {
        let paths = Paths::new(root);
        for d in [&paths.root, &paths.backups, &paths.exports] {
            fs::create_dir_all(d).map_err(|e| format!("Cannot create {}: {e}", d.display()))?;
        }
        let conn = open_connection(&paths.db)?;
        let store = Store { paths, unlocked: AtomicBool::new(false), conn: Mutex::new(Some(conn)) };
        let open = store.profile()?.map_or(true, |p| p.password_hash.is_none());
        store.unlocked.store(open, Ordering::SeqCst);
        Ok(store)
    }

    // ---------------- Profile and lock ----------------

    fn profile_path(&self) -> PathBuf {
        self.paths.root.join("profile.json")
    }

    /// A damaged profile is an error, never silently treated as "no password".
    fn profile(&self) -> Result<Option<Profile>, String> {
        match fs::read_to_string(self.profile_path()) {
            Ok(s) => serde_json::from_str(&s).map(Some).map_err(|e| format!("profile.json is damaged: {e}")),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(format!("Cannot read profile.json: {e}")),
        }
    }

    pub fn auth_status(&self) -> Result<AuthStatus, String> {
        let p = self.profile()?;
        Ok(AuthStatus {
            protected: p.as_ref().is_some_and(|p| p.password_hash.is_some()),
            name: p.map(|p| p.name),
            unlocked: self.unlocked.load(Ordering::SeqCst),
        })
    }

    /// Every command that touches financial data calls this first.
    pub fn guard(&self) -> Result<(), String> {
        if self.unlocked.load(Ordering::SeqCst) { Ok(()) } else { Err("finance_tracker is locked.".into()) }
    }

    pub fn unlock(&self, password: &str) -> Result<bool, String> {
        let ok = match self.profile()?.and_then(|p| p.password_hash) {
            None => true,
            Some(h) => {
                let parsed = PasswordHash::new(&h).map_err(err)?;
                Argon2::default().verify_password(password.as_bytes(), &parsed).is_ok()
            }
        };
        if ok {
            self.unlocked.store(true, Ordering::SeqCst);
        }
        Ok(ok)
    }

    pub fn lock(&self) -> Result<(), String> {
        if self.profile()?.is_some_and(|p| p.password_hash.is_some()) {
            self.unlocked.store(false, Ordering::SeqCst);
        }
        Ok(())
    }

    pub fn set_name(&self, name: &str) -> Result<(), String> {
        self.guard()?;
        let name = name.trim();
        if name.is_empty() || name.chars().count() > 40 {
            return Err("Enter a name of up to 40 characters.".into());
        }
        let mut p = self.profile()?.unwrap_or_default();
        p.name = name.into();
        self.write_profile(&p)
    }

    /// Set, change (Some) or remove (None) the password. The current one is needed if set.
    pub fn set_password(&self, current: &str, new: Option<&str>) -> Result<(), String> {
        self.guard()?;
        let mut p = self.profile()?.ok_or("Choose a name first.")?;
        if p.password_hash.is_some() && !self.unlock(current)? {
            return Err("The current password is not correct.".into());
        }
        p.password_hash = match new {
            None => None,
            Some(n) if n.chars().count() < 4 => return Err("Use at least 4 characters.".into()),
            Some(n) => Some(Argon2::default().hash_password(n.as_bytes(), &SaltString::generate(&mut OsRng)).map_err(err)?.to_string()),
        };
        self.write_profile(&p)
    }

    fn write_profile(&self, p: &Profile) -> Result<(), String> {
        let tmp = self.paths.root.join("profile.json.tmp");
        fs::write(&tmp, serde_json::to_string_pretty(p).map_err(err)?).map_err(err)?;
        fs::rename(&tmp, self.profile_path()).map_err(err)
    }

    fn with_conn<T>(&self, f: impl FnOnce(&mut Connection) -> Result<T, String>) -> Result<T, String> {
        let mut guard = self.conn.lock().map_err(|_| "Database lock poisoned".to_string())?;
        let conn = guard.as_mut().ok_or("The database is closed.")?;
        f(conn)
    }

    pub fn select(&self, sql: &str, params: &[Value]) -> Result<Vec<Map<String, Value>>, String> {
        self.with_conn(|conn| {
            let mut stmt = conn.prepare(sql).map_err(err)?;
            let names: Vec<String> = stmt.column_names().iter().map(|s| s.to_string()).collect();
            let mut rows = stmt.query(params_from_iter(params.iter().map(to_sql))).map_err(err)?;
            let mut out = Vec::new();
            while let Some(row) = rows.next().map_err(err)? {
                let mut m = Map::new();
                for (i, n) in names.iter().enumerate() {
                    m.insert(n.clone(), from_sql(row.get_ref(i).map_err(err)?));
                }
                out.push(m);
            }
            Ok(out)
        })
    }

    pub fn execute(&self, sql: &str, params: &[Value]) -> Result<ExecResult, String> {
        self.with_conn(|conn| {
            let changes = conn.execute(sql, params_from_iter(params.iter().map(to_sql))).map_err(err)?;
            Ok(ExecResult { changes, last_insert_id: conn.last_insert_rowid() })
        })
    }

    /// All statements in one transaction — either everything is written or nothing is.
    pub fn batch(&self, statements: &[Statement]) -> Result<(), String> {
        self.with_conn(|conn| {
            let tx = conn.transaction().map_err(err)?;
            for s in statements {
                tx.execute(&s.sql, params_from_iter(s.params.iter().map(to_sql))).map_err(|e| format!("{e} (in: {})", s.sql.chars().take(80).collect::<String>()))?;
            }
            tx.commit().map_err(err)
        })
    }

    // ---------------- Backups ----------------

    pub fn backup_create(&self, reason: &str, automatic: bool, retention: usize) -> Result<BackupInfo, String> {
        let stamp = chrono::Local::now().format("%Y-%m-%d_%H-%M-%S").to_string();
        let kind = if automatic { "auto" } else { "manual" };
        let mut name = format!("finance_tracker_{stamp}_{kind}_{}.db", sanitize(reason));
        let mut n = 1;
        while self.paths.backups.join(&name).exists() {
            n += 1;
            name = format!("finance_tracker_{stamp}_{kind}_{}_{n}.db", sanitize(reason));
        }
        let target = self.paths.backups.join(&name);
        let target_sql = target.to_string_lossy().replace('\'', "''");
        self.with_conn(|conn| conn.execute_batch(&format!("VACUUM INTO '{target_sql}'")).map_err(err))?;
        validate_database_file(&target)?;
        if automatic {
            self.prune_automatic(retention)?;
        }
        self.backup_info(&target).ok_or_else(|| "Backup was not written.".into())
    }

    fn backup_info(&self, p: &Path) -> Option<BackupInfo> {
        let name = p.file_name()?.to_string_lossy().to_string();
        // <app>_<name>_<date>_<time>_<kind>_<reason>.db
        if !name.ends_with(".db") || name.split('_').count() < 5 {
            return None;
        }
        let meta = fs::metadata(p).ok()?;
        let parts: Vec<&str> = name.trim_end_matches(".db").splitn(5, '_').collect();
        // finance_tracker_<date>_<time>_<kind>_<reason>  →  ["finance", "tracker", date, time, "kind_reason"]
        let (created, kind, reason) = if parts.len() == 5 {
            let mut kr = parts[4].splitn(2, '_');
            let kind = kr.next().unwrap_or("manual").to_string();
            let reason = kr.next().unwrap_or("").replace('-', " ");
            (format!("{} {}", parts[2], parts[3].replace('-', ":")), kind, reason)
        } else {
            (String::new(), "manual".into(), String::new())
        };
        Some(BackupInfo { name, path: p.to_string_lossy().to_string(), size: meta.len(), created, reason, automatic: kind == "auto" })
    }

    pub fn backup_list(&self) -> Result<Vec<BackupInfo>, String> {
        let mut list: Vec<BackupInfo> = fs::read_dir(&self.paths.backups)
            .map_err(err)?
            .filter_map(|e| e.ok())
            .filter_map(|e| self.backup_info(&e.path()))
            .collect();
        list.sort_by(|a, b| (&b.created, &b.name).cmp(&(&a.created, &a.name)));
        Ok(list)
    }

    fn prune_automatic(&self, retention: usize) -> Result<(), String> {
        let keep = retention.max(1);
        let autos: Vec<BackupInfo> = self.backup_list()?.into_iter().filter(|b| b.automatic).collect();
        for b in autos.iter().skip(keep) {
            let _ = fs::remove_file(&b.path);
        }
        Ok(())
    }

    fn resolve_backup(&self, name: &str) -> Result<PathBuf, String> {
        if name.contains('/') || name.contains('\\') || name.contains("..") {
            return Err("Invalid backup name.".into());
        }
        let p = self.paths.backups.join(name);
        if !p.exists() {
            return Err("Backup not found.".into());
        }
        Ok(p)
    }

    pub fn backup_delete(&self, name: &str) -> Result<(), String> {
        let p = self.resolve_backup(name)?;
        fs::remove_file(p).map_err(err)
    }

    /// Replace the live database with a validated copy. A safety backup of the current
    /// database is always taken first, and rolled back to if anything fails.
    pub fn restore_from_file(&self, source: &Path, retention: usize) -> Result<BackupInfo, String> {
        validate_database_file(source)?;
        let safety = self.backup_create("before-restore", true, retention.max(2))?;
        let staging = self.paths.root.join("finance_tracker.restore.tmp");
        fs::copy(source, &staging).map_err(err)?;
        let mut guard = self.conn.lock().map_err(|_| "Database lock poisoned".to_string())?;
        // Close the live connection so the file can be replaced.
        if let Some(c) = guard.take() {
            let _ = c.close();
        }
        let swap = (|| -> Result<Connection, String> {
            let _ = fs::remove_file(self.paths.db.with_extension("db-journal"));
            fs::rename(&staging, &self.paths.db).or_else(|_| fs::copy(&staging, &self.paths.db).map(|_| ())).map_err(err)?;
            let _ = fs::remove_file(&staging);
            let c = open_connection(&self.paths.db)?;
            let ok: String = c.query_row("PRAGMA integrity_check", [], |r| r.get(0)).map_err(err)?;
            if ok != "ok" {
                return Err("Restored database failed its integrity check.".into());
            }
            Ok(c)
        })();
        match swap {
            Ok(c) => {
                *guard = Some(c);
                Ok(safety)
            }
            Err(e) => {
                let _ = fs::copy(&safety.path, &self.paths.db);
                *guard = open_connection(&self.paths.db).ok();
                Err(format!("Restore failed and your previous data was kept: {e}"))
            }
        }
    }

    pub fn restore_backup(&self, name: &str, retention: usize) -> Result<BackupInfo, String> {
        let p = self.resolve_backup(name)?;
        // Copy first, so the safety backup taken during restore cannot prune the source.
        let tmp = self.paths.root.join("finance_tracker.source.tmp");
        fs::copy(&p, &tmp).map_err(err)?;
        let r = self.restore_from_file(&tmp, retention);
        let _ = fs::remove_file(&tmp);
        r
    }

    pub fn restore_from_bytes(&self, bytes: &[u8], retention: usize) -> Result<BackupInfo, String> {
        let tmp = self.paths.root.join("finance_tracker.upload.tmp");
        fs::write(&tmp, bytes).map_err(err)?;
        let r = self.restore_from_file(&tmp, retention);
        let _ = fs::remove_file(&tmp);
        r
    }

    // ---------------- Settings ----------------

    pub fn settings_read(&self) -> Result<Value, String> {
        match fs::read_to_string(&self.paths.settings) {
            Ok(s) => Ok(serde_json::from_str(&s).unwrap_or(Value::Object(Map::new()))),
            Err(_) => Ok(Value::Object(Map::new())),
        }
    }

    pub fn settings_write(&self, settings: &Value) -> Result<(), String> {
        let tmp = self.paths.settings.with_extension("json.tmp");
        fs::write(&tmp, serde_json::to_string_pretty(settings).map_err(err)?).map_err(err)?;
        fs::rename(&tmp, &self.paths.settings).map_err(err)
    }

    // ---------------- Exports ----------------

    pub fn export_save(&self, filename: &str, bytes: &[u8]) -> Result<String, String> {
        let p = Path::new(filename);
        let stem = sanitize(&p.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default());
        let ext = p.extension().map(|s| sanitize(&s.to_string_lossy())).unwrap_or_else(|| "bin".into());
        let stem = format!("finance_tracker_{}", stem.trim_start_matches("finance_tracker_").trim_start_matches("finance-tracker-"));
        let mut target = self.paths.exports.join(format!("{stem}.{ext}"));
        let mut n = 1;
        while target.exists() {
            n += 1;
            target = self.paths.exports.join(format!("{stem}_{n}.{ext}"));
        }
        fs::write(&target, bytes).map_err(err)?;
        Ok(target.to_string_lossy().to_string())
    }

    pub fn db_size(&self) -> u64 {
        fs::metadata(&self.paths.db).map(|m| m.len()).unwrap_or(0)
    }

    /// Release the database connection (called when the application exits).
    pub fn close(&self) {
        if let Ok(mut g) = self.conn.lock() {
            if let Some(c) = g.take() {
                let _ = c.close();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn temp_root(tag: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("finance_tracker_test_{tag}_{}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        p
    }

    fn seed(store: &Store) {
        store
            .batch(&[
                Statement { sql: "CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)".into(), params: vec![] },
                Statement { sql: "CREATE TABLE categories (id INTEGER PRIMARY KEY, name TEXT)".into(), params: vec![] },
                Statement { sql: "CREATE TABLE investments (id INTEGER PRIMARY KEY, name TEXT)".into(), params: vec![] },
                Statement { sql: "CREATE TABLE snapshots (id INTEGER PRIMARY KEY, valuation_date TEXT UNIQUE)".into(), params: vec![] },
                Statement { sql: "CREATE TABLE snapshot_values (snapshot_id INTEGER, investment_id INTEGER, invested REAL, current_value REAL)".into(), params: vec![] },
                Statement { sql: "INSERT INTO snapshots (valuation_date) VALUES (?)".into(), params: vec![json!("2023-10-20")] },
                Statement { sql: "INSERT INTO snapshot_values VALUES (1, 1, ?, ?)".into(), params: vec![json!(50000), json!(54321.5)] },
            ])
            .unwrap();
    }

    #[test]
    fn creates_data_directories_and_roundtrips_values() {
        let root = temp_root("basic");
        let store = Store::open(root.clone()).unwrap();
        assert!(root.join("finance_tracker.db").exists());
        assert!(root.join("backups").is_dir() && root.join("exports").is_dir());
        seed(&store);
        let rows = store.select("SELECT invested, current_value FROM snapshot_values", &[]).unwrap();
        assert_eq!(rows[0]["invested"], json!(50000.0));
        assert_eq!(rows[0]["current_value"], json!(54321.5));
        store.close();
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn batch_is_atomic() {
        let root = temp_root("atomic");
        let store = Store::open(root.clone()).unwrap();
        seed(&store);
        let bad = store.batch(&[
            Statement { sql: "INSERT INTO snapshots (valuation_date) VALUES ('2026-10-01')".into(), params: vec![] },
            Statement { sql: "INSERT INTO snapshots (valuation_date) VALUES ('2023-10-20')".into(), params: vec![] }, // duplicate
        ]);
        assert!(bad.is_err());
        let n = store.select("SELECT COUNT(*) AS n FROM snapshots", &[]).unwrap();
        assert_eq!(n[0]["n"], json!(1));
        store.close();
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn backup_and_restore() {
        let root = temp_root("backup");
        let store = Store::open(root.clone()).unwrap();
        seed(&store);
        let b = store.backup_create("manual test", false, 5).unwrap();
        assert!(!b.automatic);
        store.execute("DELETE FROM snapshots", &[]).unwrap();
        assert_eq!(store.select("SELECT * FROM snapshots", &[]).unwrap().len(), 0);
        let safety = store.restore_backup(&b.name, 5).unwrap();
        assert!(safety.automatic);
        assert_eq!(store.select("SELECT * FROM snapshots", &[]).unwrap().len(), 1);
        // The safety backup holds the pre-restore (empty) state.
        validate_database_file(Path::new(&safety.path)).unwrap();
        store.close();
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn rejects_invalid_restore_files_and_keeps_data() {
        let root = temp_root("invalid");
        let store = Store::open(root.clone()).unwrap();
        seed(&store);
        assert!(store.restore_from_bytes(b"definitely not sqlite", 5).is_err());
        assert_eq!(store.select("SELECT * FROM snapshots", &[]).unwrap().len(), 1);
        assert!(store.restore_backup("..\\evil.db", 5).is_err());
        store.close();
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn prunes_automatic_backups_only() {
        let root = temp_root("prune");
        let store = Store::open(root.clone()).unwrap();
        seed(&store);
        store.backup_create("keep me", false, 2).unwrap();
        for i in 0..5 {
            store.backup_create(&format!("auto {i}"), true, 2).unwrap();
        }
        let list = store.backup_list().unwrap();
        assert_eq!(list.iter().filter(|b| b.automatic).count(), 2);
        assert_eq!(list.iter().filter(|b| !b.automatic).count(), 1);
        store.close();
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn settings_and_exports() {
        let root = temp_root("settings");
        let store = Store::open(root.clone()).unwrap();
        assert_eq!(store.settings_read().unwrap(), json!({}));
        store.settings_write(&json!({"theme": "light", "backupRetention": 30})).unwrap();
        assert_eq!(store.settings_read().unwrap()["backupRetention"], json!(30));
        let p1 = store.export_save("Portfolio Summary.xlsx", b"x").unwrap();
        let p2 = store.export_save("Portfolio Summary.xlsx", b"y").unwrap();
        assert!(p1.ends_with("finance_tracker_portfolio-summary.xlsx"));
        assert_ne!(p1, p2);
        assert!(store.export_save("..\\..\\x.exe", b"z").unwrap().starts_with(&*root.join("exports").to_string_lossy()));
        store.close();
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn password_locks_and_unlocks() {
        let root = temp_root("auth");
        let store = Store::open(root.clone()).unwrap();
        assert!(store.auth_status().unwrap().name.is_none());
        store.set_name("  Asha ").unwrap();
        store.set_password("", Some("s3cret")).unwrap();
        assert!(!fs::read_to_string(root.join("profile.json")).unwrap().contains("s3cret"));
        store.close();
        let store = Store::open(root.clone()).unwrap();
        assert!(store.guard().is_err());
        assert!(store.set_name("x").is_err() && store.set_password("", None).is_err());
        assert!(!store.unlock("wrong").unwrap());
        assert!(store.guard().is_err());
        assert!(store.unlock("s3cret").unwrap());
        assert!(store.guard().is_ok());
        assert!(store.set_password("wrong", None).is_err());
        store.set_password("s3cret", None).unwrap();
        assert!(!store.auth_status().unwrap().protected);
        fs::write(root.join("profile.json"), "{broken").unwrap();
        store.close();
        assert!(Store::open(root.clone()).is_err());
        let _ = fs::remove_dir_all(root);
    }
}
