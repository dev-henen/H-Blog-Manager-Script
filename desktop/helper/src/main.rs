//! penrook-helper: the heavy jobs of Penrook Server, run as separate processes so a failure cannot take the
//! background service down. Every command writes JSON lines to standard output:
//!
//!   {"event":"progress","done":123,"total":456}   while working (total is 0 when unknown)
//!   {"event":"done", ...}                          on success (exit code 0)
//!   {"event":"error","message":"..."}              on failure (exit code 1)
//!
//! Commands:
//!   download <url> <file> [--sha256 <hex> | --sha512 <hex>]   download with resume (a .part file), then check it
//!   extract <archive> <dir> [--strip <n>]         unpack .zip, .tar.gz or .tgz safely (no paths outside <dir>)
//!   hash <file>                                   SHA-256 of a file
//!   size <dir>                                    total size and number of files
//!   backup <dir> <file.tar.gz> [--exclude <name>]...  pack a folder (streaming; names are relative to <dir>)
//!   restore <file.tar.gz> <dir>                   unpack a backup into <dir> (made if missing)

use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::fs::{self, File, OpenOptions};
use std::io::{self, BufReader, BufWriter, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::time::{Duration, Instant};

type Res<T> = Result<T, String>;

fn emit(v: Value) {
    let mut out = io::stdout().lock();
    let _ = writeln!(out, "{v}");
    let _ = out.flush();
}

/// Progress, at most every 200 ms (and always at the end).
struct Progress {
    total: u64,
    done: u64,
    last: Instant,
}

impl Progress {
    fn new(total: u64) -> Self {
        Progress { total, done: 0, last: Instant::now() - Duration::from_secs(1) }
    }
    fn add(&mut self, n: u64) {
        self.done += n;
        if self.last.elapsed() >= Duration::from_millis(200) {
            self.last = Instant::now();
            emit(json!({"event": "progress", "done": self.done, "total": self.total}));
        }
    }
    fn finish(&self) {
        emit(json!({"event": "progress", "done": self.done, "total": self.total.max(self.done)}));
    }
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let result = run(&args);
    match result {
        Ok(v) => {
            let mut v = v;
            v["event"] = json!("done");
            emit(v);
        }
        Err(message) => {
            emit(json!({"event": "error", "message": message}));
            std::process::exit(1);
        }
    }
}

fn run(args: &[String]) -> Res<Value> {
    let flag = |name: &str| args.iter().position(|a| a == name).and_then(|i| args.get(i + 1)).cloned();
    let positional: Vec<&String> = {
        let mut out = Vec::new();
        let mut skip = false;
        for a in args.iter().skip(1) {
            if skip { skip = false; continue; }
            if a.starts_with("--") { skip = true; continue; }
            out.push(a);
        }
        out
    };
    let need = |n: usize, usage: &str| -> Res<()> {
        if positional.len() < n { Err(format!("usage: penrook-helper {usage}")) } else { Ok(()) }
    };
    match args.first().map(String::as_str) {
        Some("download") => {
            need(2, "download <url> <file> [--sha256 <hex> | --sha512 <hex>]")?;
            download(positional[0], Path::new(positional[1]), flag("--sha256").as_deref(), flag("--sha512").as_deref())
        }
        Some("extract") => {
            need(2, "extract <archive> <dir> [--strip <n>]")?;
            let strip = flag("--strip").map(|s| s.parse::<usize>().map_err(|_| "--strip takes a number".to_string())).transpose()?.unwrap_or(0);
            extract(Path::new(positional[0]), Path::new(positional[1]), strip)
        }
        Some("hash") => {
            need(1, "hash <file>")?;
            Ok(json!({"sha256": sha256_file(Path::new(positional[0]))?}))
        }
        Some("size") => {
            need(1, "size <dir>")?;
            let (bytes, files) = dir_size(Path::new(positional[0]))?;
            Ok(json!({"bytes": bytes, "files": files}))
        }
        Some("backup") => {
            need(2, "backup <dir> <file.tar.gz> [--exclude <name>]...")?;
            let excludes: Vec<String> = args.windows(2).filter(|w| w[0] == "--exclude").map(|w| w[1].clone()).collect();
            backup(Path::new(positional[0]), Path::new(positional[1]), &excludes)
        }
        Some("restore") => {
            need(2, "restore <file.tar.gz> <dir>")?;
            extract(Path::new(positional[0]), Path::new(positional[1]), 0)
        }
        Some("version") => Ok(json!({"version": env!("CARGO_PKG_VERSION")})),
        _ => Err("commands: download, extract, hash, size, backup, restore, version".into()),
    }
}

/* ------------------------------------------------------------------ download */

fn download(url: &str, dest: &Path, sha256: Option<&str>, sha512: Option<&str>) -> Res<Value> {
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("cannot make {}: {e}", parent.display()))?;
    }
    let part = dest.with_extension(format!("{}part", dest.extension().map(|e| format!("{}.", e.to_string_lossy())).unwrap_or_default()));
    let have = fs::metadata(&part).map(|m| m.len()).unwrap_or(0);
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(30))
        .timeout_read(Duration::from_secs(120))
        .user_agent(concat!("penrook-helper/", env!("CARGO_PKG_VERSION")))
        .build();
    let mut req = agent.get(url);
    if have > 0 {
        req = req.set("Range", &format!("bytes={have}-"));
    }
    let resp = req.call().map_err(|e| format!("download failed: {e}"))?;
    let resumed = have > 0 && resp.status() == 206;
    let length: u64 = resp.header("Content-Length").and_then(|v| v.parse().ok()).unwrap_or(0);
    let total = if resumed { have + length } else { length };
    let mut file = if resumed {
        OpenOptions::new().append(true).open(&part)
    } else {
        File::create(&part)
    }
    .map_err(|e| format!("cannot write {}: {e}", part.display()))?;
    let mut progress = Progress::new(total);
    if resumed {
        progress.done = have;
    }
    let mut reader = resp.into_reader();
    let mut buf = vec![0u8; 256 * 1024];
    loop {
        let n = reader.read(&mut buf).map_err(|e| format!("download interrupted (it can be resumed): {e}"))?;
        if n == 0 { break; }
        file.write_all(&buf[..n]).map_err(|e| format!("cannot write {}: {e}", part.display()))?;
        progress.add(n as u64);
    }
    file.flush().map_err(|e| e.to_string())?;
    drop(file);
    progress.finish();
    let actual = sha256_file(&part)?;
    let check = |expected: &str, got: &str| -> Res<()> {
        if got.eq_ignore_ascii_case(expected.trim()) { return Ok(()); }
        let _ = fs::remove_file(&part);
        Err(format!("checksum mismatch: expected {expected}, got {got}; the download was removed"))
    };
    if let Some(expected) = sha256 { check(expected, &actual)?; }
    if let Some(expected) = sha512 { check(expected, &hash_file::<sha2::Sha512>(&part)?)?; }
    if dest.exists() {
        fs::remove_file(dest).map_err(|e| e.to_string())?;
    }
    fs::rename(&part, dest).map_err(|e| format!("cannot finish {}: {e}", dest.display()))?;
    Ok(json!({"file": dest.to_string_lossy(), "bytes": progress.done, "sha256": actual, "verified": sha256.is_some() || sha512.is_some()}))
}

fn sha256_file(path: &Path) -> Res<String> {
    hash_file::<Sha256>(path)
}

fn hash_file<H: Digest>(path: &Path) -> Res<String> {
    let mut f = BufReader::new(File::open(path).map_err(|e| format!("cannot read {}: {e}", path.display()))?);
    let mut h = H::new();
    let mut buf = vec![0u8; 256 * 1024];
    loop {
        let n = f.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 { break; }
        h.update(&buf[..n]);
    }
    Ok(h.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

/* ------------------------------------------------------------------- extract */

/// A safe relative path inside the target: no absolute paths, no "..", with the first `strip` parts removed.
fn safe_relative(name: &Path, strip: usize) -> Option<PathBuf> {
    let mut out = PathBuf::new();
    for (i, c) in name.components().enumerate() {
        match c {
            Component::Normal(p) => { if i >= strip { out.push(p); } }
            Component::CurDir => {}
            _ => return None,
        }
    }
    if out.as_os_str().is_empty() { None } else { Some(out) }
}

fn extract(archive: &Path, dest: &Path, strip: usize) -> Res<Value> {
    fs::create_dir_all(dest).map_err(|e| format!("cannot make {}: {e}", dest.display()))?;
    let name = archive.to_string_lossy().to_lowercase();
    let total = fs::metadata(archive).map(|m| m.len()).unwrap_or(0);
    let files = if name.ends_with(".zip") {
        extract_zip(archive, dest, strip, total)?
    } else if name.ends_with(".tar.gz") || name.ends_with(".tgz") {
        extract_tar_gz(archive, dest, strip, total)?
    } else {
        return Err("only .zip, .tar.gz and .tgz archives are supported".into());
    };
    Ok(json!({"dir": dest.to_string_lossy(), "files": files}))
}

fn extract_zip(archive: &Path, dest: &Path, strip: usize, total: u64) -> Res<u64> {
    let file = File::open(archive).map_err(|e| format!("cannot read {}: {e}", archive.display()))?;
    let mut zip = zip::ZipArchive::new(BufReader::new(file)).map_err(|e| format!("not a valid zip: {e}"))?;
    let mut progress = Progress::new(total);
    let mut count = 0;
    for i in 0..zip.len() {
        let mut entry = zip.by_index(i).map_err(|e| e.to_string())?;
        let Some(rel) = entry.enclosed_name().and_then(|p| safe_relative(&p, strip)) else { continue };
        let out = dest.join(rel);
        if entry.is_dir() {
            fs::create_dir_all(&out).map_err(|e| e.to_string())?;
            continue;
        }
        if let Some(p) = out.parent() { fs::create_dir_all(p).map_err(|e| e.to_string())?; }
        let mut w = BufWriter::new(File::create(&out).map_err(|e| format!("cannot write {}: {e}", out.display()))?);
        io::copy(&mut entry, &mut w).map_err(|e| e.to_string())?;
        #[cfg(unix)]
        if let Some(mode) = entry.unix_mode() {
            use std::os::unix::fs::PermissionsExt;
            drop(w);
            let _ = fs::set_permissions(&out, fs::Permissions::from_mode(mode & 0o777));
        }
        progress.add(entry.compressed_size());
        count += 1;
    }
    progress.finish();
    Ok(count)
}

/// Counts bytes read from the compressed file, for progress.
struct Counting<R> { inner: R, progress: Progress }
impl<R: Read> Read for Counting<R> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let n = self.inner.read(buf)?;
        self.progress.add(n as u64);
        Ok(n)
    }
}

fn extract_tar_gz(archive: &Path, dest: &Path, strip: usize, total: u64) -> Res<u64> {
    let file = File::open(archive).map_err(|e| format!("cannot read {}: {e}", archive.display()))?;
    let counting = Counting { inner: BufReader::new(file), progress: Progress::new(total) };
    let mut tar = tar::Archive::new(flate2::read::GzDecoder::new(counting));
    tar.set_preserve_permissions(cfg!(unix));
    let mut count = 0;
    for entry in tar.entries().map_err(|e| format!("not a valid tar.gz: {e}"))? {
        let mut entry = entry.map_err(|e| format!("damaged archive: {e}"))?;
        let path = entry.path().map_err(|e| e.to_string())?.into_owned();
        let Some(rel) = safe_relative(&path, strip) else { continue };
        let kind = entry.header().entry_type();
        if kind.is_symlink() || kind.is_hard_link() {
            // Links could point outside the folder: only links that stay inside are kept (Unix only).
            #[cfg(unix)]
            {
                if let Ok(Some(target)) = entry.link_name() {
                    if !target.is_absolute() && !target.components().any(|c| c == Component::ParentDir) {
                        let out = dest.join(&rel);
                        if let Some(p) = out.parent() { let _ = fs::create_dir_all(p); }
                        let _ = fs::remove_file(&out);
                        let _ = std::os::unix::fs::symlink(&target, &out);
                    }
                }
            }
            continue;
        }
        let out = dest.join(&rel);
        if kind.is_dir() {
            fs::create_dir_all(&out).map_err(|e| e.to_string())?;
            continue;
        }
        if let Some(p) = out.parent() { fs::create_dir_all(p).map_err(|e| e.to_string())?; }
        entry.unpack(&out).map_err(|e| format!("cannot write {}: {e}", out.display()))?;
        count += 1;
    }
    Ok(count)
}

/* ------------------------------------------------------------- size, backup */

fn walk(dir: &Path, f: &mut dyn FnMut(&Path, &fs::Metadata) -> Res<()>) -> Res<()> {
    let entries = fs::read_dir(dir).map_err(|e| format!("cannot read {}: {e}", dir.display()))?;
    for entry in entries {
        let entry = entry.map_err(|e| e.to_string())?;
        let meta = fs::symlink_metadata(entry.path()).map_err(|e| e.to_string())?;
        f(&entry.path(), &meta)?;
        if meta.is_dir() {
            walk(&entry.path(), f)?;
        }
    }
    Ok(())
}

fn dir_size(dir: &Path) -> Res<(u64, u64)> {
    let (mut bytes, mut files) = (0u64, 0u64);
    walk(dir, &mut |_, m| { if m.is_file() { bytes += m.len(); files += 1; } Ok(()) })?;
    Ok((bytes, files))
}

fn backup(dir: &Path, out: &Path, excludes: &[String]) -> Res<Value> {
    if !dir.is_dir() {
        return Err(format!("{} is not a folder", dir.display()));
    }
    let (total, _) = dir_size(dir)?;
    if let Some(p) = out.parent() { fs::create_dir_all(p).map_err(|e| e.to_string())?; }
    let tmp = out.with_extension("gz.part");
    let file = File::create(&tmp).map_err(|e| format!("cannot write {}: {e}", tmp.display()))?;
    let gz = flate2::write::GzEncoder::new(BufWriter::new(file), flate2::Compression::new(6));
    let mut tar = tar::Builder::new(gz);
    tar.follow_symlinks(false);
    let mut progress = Progress::new(total);
    let mut files = 0u64;
    let excluded = |p: &Path| -> bool {
        let rel = p.strip_prefix(dir).unwrap_or(p).to_string_lossy().replace('\\', "/");
        excludes.iter().any(|x| rel == *x || rel.starts_with(&format!("{x}/")))
    };
    let mut result: Res<()> = Ok(());
    walk(dir, &mut |p, m| {
        if result.is_err() || excluded(p) { return Ok(()); }
        let rel = p.strip_prefix(dir).map_err(|e| e.to_string())?;
        if m.is_dir() {
            tar.append_dir(rel, p).map_err(|e| e.to_string())?;
        } else if m.is_file() {
            let mut f = File::open(p).map_err(|e| format!("cannot read {}: {e}", p.display()))?;
            tar.append_file(rel, &mut f).map_err(|e| e.to_string())?;
            progress.add(m.len());
            files += 1;
        }
        Ok(())
    }).or_else(|e| { result = Err(e.clone()); Err(e) })?;
    let gz = tar.into_inner().map_err(|e| e.to_string())?;
    gz.finish().map_err(|e| e.to_string())?.flush().map_err(|e| e.to_string())?;
    progress.finish();
    if out.exists() { fs::remove_file(out).map_err(|e| e.to_string())?; }
    fs::rename(&tmp, out).map_err(|e| e.to_string())?;
    let size = fs::metadata(out).map(|m| m.len()).unwrap_or(0);
    Ok(json!({"file": out.to_string_lossy(), "files": files, "bytes": total, "size": size, "sha256": sha256_file(out)?}))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("penrook-helper-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn safe_paths() {
        assert_eq!(safe_relative(Path::new("a/b/c.txt"), 1), Some(PathBuf::from("b/c.txt")));
        assert_eq!(safe_relative(Path::new("../evil"), 0), None);
        assert_eq!(safe_relative(Path::new("a/../../evil"), 0), None);
        assert_eq!(safe_relative(Path::new("only"), 1), None);
    }

    #[test]
    fn backup_and_restore_round_trip() {
        let src = tmp("src");
        fs::create_dir_all(src.join("uploads/2026")).unwrap();
        fs::create_dir_all(src.join("storage/cache")).unwrap();
        fs::write(src.join("uploads/2026/a.txt"), b"hello").unwrap();
        fs::write(src.join("index.php"), b"<?php").unwrap();
        fs::write(src.join("storage/cache/skip.bin"), vec![0u8; 1000]).unwrap();
        let out = tmp("out").join("site.tar.gz");
        let v = backup(&src, &out, &["storage/cache".to_string()]).unwrap();
        assert_eq!(v["files"], 2);
        let dest = tmp("restore");
        extract(&out, &dest, 0).unwrap();
        assert_eq!(fs::read(dest.join("uploads/2026/a.txt")).unwrap(), b"hello");
        assert!(!dest.join("storage/cache/skip.bin").exists());
        assert_eq!(dir_size(&dest).unwrap(), (10, 2));
    }

    #[test]
    fn zip_strip_and_traversal() {
        let dir = tmp("zip");
        let archive = dir.join("a.zip");
        {
            let mut z = zip::ZipWriter::new(File::create(&archive).unwrap());
            let o = zip::write::SimpleFileOptions::default();
            z.start_file("top/bin/tool.txt", o).unwrap();
            z.write_all(b"tool").unwrap();
            z.start_file("../escape.txt", o).unwrap();
            z.write_all(b"no").unwrap();
            z.finish().unwrap();
        }
        let dest = dir.join("out");
        let v = extract(&archive, &dest, 1).unwrap();
        assert_eq!(v["files"], 1);
        assert_eq!(fs::read(dest.join("bin/tool.txt")).unwrap(), b"tool");
        assert!(!dir.join("escape.txt").exists());
    }

    #[test]
    fn hashes() {
        let dir = tmp("hash");
        fs::write(dir.join("x"), b"abc").unwrap();
        assert_eq!(sha256_file(&dir.join("x")).unwrap(), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    }
}
