//! Guest credential for the Hong Kong preset. No credential is returned over IPC.
use crate::process;
use rustix::{
    fs::{open, Mode, OFlags},
    process::geteuid,
};
use std::{
    env,
    fs::{self, File},
    io::{Read, Write},
    os::unix::fs::{DirBuilderExt, MetadataExt, PermissionsExt},
    path::{Path, PathBuf},
};
use tempfile::NamedTempFile;

const SETUP_HINT: &str = "Continue as Guest to set up Hong Kong access.";
const INVALID: &str = "Expected a single FRP token of 1–4096 bytes, without whitespace.";
const INSECURE: &str =
    "Use a regular relay token file owned by you with mode 0600 in a private workcody directory.";

fn path() -> Result<PathBuf, String> {
    let base = env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .filter(|path| path.is_absolute())
        .or_else(|| process::home().map(|p| p.join(".config")))
        .ok_or("Cannot locate the current user's config directory.")?;
    Ok(base.join("workcody").join("hk.guest-v1.token"))
}

fn check_directory(dir: &Path) -> Result<(), String> {
    let info = fs::symlink_metadata(dir).map_err(|_| SETUP_HINT)?;
    if !info.is_dir() || info.uid() != geteuid().as_raw() || info.mode() & 0o022 != 0 {
        return Err(INSECURE.into());
    }
    Ok(())
}

fn validate(bytes: &[u8]) -> Result<(), String> {
    if !(1..=4096).contains(&bytes.len())
        || bytes
            .iter()
            .any(|b| b.is_ascii_whitespace() || b.is_ascii_control())
    {
        return Err(INVALID.into());
    }
    Ok(())
}

fn read(path: &Path) -> Result<Vec<u8>, String> {
    check_directory(path.parent().ok_or(SETUP_HINT)?)?;
    // Inspect the opened descriptor. Never follow links or block on a FIFO.
    let flags = OFlags::RDONLY | OFlags::NOFOLLOW | OFlags::CLOEXEC | OFlags::NONBLOCK;
    let file = File::from(open(path, flags, Mode::empty()).map_err(|_| SETUP_HINT)?);
    let info = file.metadata().map_err(|_| INSECURE)?;
    if !info.is_file()
        || info.uid() != geteuid().as_raw()
        || info.mode() & 0o777 != 0o600
        || info.nlink() != 1
    {
        return Err(INSECURE.into());
    }
    let mut bytes = Vec::new();
    file.take(4099)
        .read_to_end(&mut bytes)
        .map_err(|_| SETUP_HINT)?;
    if bytes.last() == Some(&b'\n') {
        bytes.pop();
        if bytes.last() == Some(&b'\r') {
            bytes.pop();
        }
    }
    validate(&bytes)?;
    Ok(bytes)
}

pub fn load() -> Result<Option<Vec<u8>>, String> {
    let path = path()?;
    match fs::symlink_metadata(&path) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        _ => read(&path).map(Some),
    }
}

pub fn store(bytes: &[u8]) -> Result<(), String> {
    save(&path()?, bytes)
}

fn save(path: &Path, bytes: &[u8]) -> Result<(), String> {
    validate(bytes)?;
    let dir = path.parent().ok_or(SETUP_HINT)?;
    fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(dir)
        .map_err(|_| "Could not create a private WorkCody directory.")?;
    check_directory(dir)?;
    let mut temp = NamedTempFile::new_in(dir).map_err(|_| "Cannot create the token file.")?;
    temp.as_file()
        .set_permissions(fs::Permissions::from_mode(0o600))
        .and_then(|_| temp.write_all(bytes))
        .and_then(|_| temp.as_file().sync_all())
        .map_err(|_| "Cannot write the token file.")?;
    temp.persist_noclobber(path)
        .map_err(|_| "Cannot save the token file.")?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::symlink;

    #[test]
    fn setup_never_reuses_or_replaces_the_legacy_token() {
        let dir = tempfile::tempdir().unwrap();
        let old = dir.path().join("hk.token");
        let new = dir.path().join("hk.guest-v1.token");
        save(&old, b"old").unwrap();
        assert!(read(&new).is_err());
        save(&new, b"new").unwrap();
        assert_eq!(read(&old).unwrap(), b"old");
        assert_eq!(read(&new).unwrap(), b"new");
    }

    #[test]
    fn setup_is_private_and_invalid_input_preserves_old_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("workcody/hk.token");
        save(&path, b"example-only").unwrap();
        assert_eq!(fs::metadata(&path).unwrap().mode() & 0o777, 0o600);
        for invalid in [b"".as_slice(), b"\n", b"two lines", b"a\nb", &[b'x'; 4097]] {
            assert!(save(&path, invalid).is_err());
        }
        assert_eq!(read(&path).unwrap(), b"example-only");
        assert!(save(&path, b"replacement").is_err());
        assert_eq!(read(&path).unwrap(), b"example-only");
        assert_eq!(fs::read_dir(path.parent().unwrap()).unwrap().count(), 1);
    }

    #[test]
    fn manual_token_allows_one_trailing_line_ending_only() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("hk.token");
        save(&path, b"example").unwrap();
        for content in ["example\n", "example\r\n"] {
            fs::write(&path, content).unwrap();
            assert_eq!(read(&path).unwrap(), b"example");
        }
        fs::write(&path, "one\ntwo\n").unwrap();
        assert!(read(&path).is_err());
    }

    #[test]
    fn refuse_shared_files_and_links() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("hk.token");
        save(&path, b"example").unwrap();
        let link = dir.path().join("alias");
        symlink(&path, &link).unwrap();
        assert!(read(&link).is_err());
        fs::set_permissions(&path, fs::Permissions::from_mode(0o644)).unwrap();
        assert!(read(&path).is_err());
        fs::set_permissions(&path, fs::Permissions::from_mode(0o600)).unwrap();
        fs::hard_link(&path, dir.path().join("copy")).unwrap();
        assert!(read(&path).is_err());
    }
}
