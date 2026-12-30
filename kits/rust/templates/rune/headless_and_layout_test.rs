//! Copy-and-adapt starter for Rune desktop workspaces:
//! 1. Compile-time 64-bit `size_of` layout locks for hot UI/model structs (with cold-field boxing).
//! 2. Headless CLI snapshot (`--snap`) and element-tree (`--tree`) smoke verification without a
//!    display server.

use std::env;
use std::fs;
use std::mem::size_of;
use std::path::PathBuf;
use std::process::Command;

/// Rare or cold metadata boxed out of the hot struct so everyday commits stay compact.
#[derive(Debug, Default)]
pub struct NodeCold {
    pub tooltip: Option<Box<str>>,
    pub diagnostics: Vec<String>,
}

/// Example hot view-model record whose byte size is locked on 64-bit targets.
#[derive(Debug, Default)]
pub struct RowModel {
    pub id: u64,
    pub flags: u32,
    pub selected: bool,
    pub label: Option<Box<str>>,
    pub cold: Option<Box<NodeCold>>,
}

impl RowModel {
    /// Resets cold metadata only when already allocated, avoiding allocate-just-to-clear churn.
    pub fn clear_cold(&mut self) {
        if let Some(cold) = self.cold.as_deref_mut() {
            cold.tooltip = None;
            cold.diagnostics.clear();
        }
    }
}

// Compile-time layout lock: fails the build immediately if a new field silently bloats the hot
// struct past its cache-line budget on 64-bit hosts.
#[cfg(target_pointer_width = "64")]
const _: () = assert!(size_of::<RowModel>() <= 40);

#[cfg(target_pointer_width = "64")]
const _: () = assert!(size_of::<NodeCold>() <= 48);

#[test]
fn hot_struct_layout_locks_hold() {
    #[cfg(target_pointer_width = "64")]
    {
        assert!(size_of::<RowModel>() <= 40);
        assert!(size_of::<NodeCold>() <= 48);
    }

    let mut row = RowModel::default();
    row.clear_cold();
    assert!(row.cold.is_none());
}

/// Runs a built Rune desktop binary headlessly (`--list-scenes`, `--snap`, `--tree`) without a
/// display server. Set `RUNE_APP_BIN=/path/to/app` to point at your built desktop executable.
#[test]
fn headless_snapshot_and_tree_smoke() {
    let Ok(bin) = env::var("RUNE_APP_BIN") else {
        return;
    };

    let tmp_dir = env::temp_dir().join(format!("rune-headless-smoke-{}", std::process::id()));
    let _ = fs::remove_dir_all(&tmp_dir);
    fs::create_dir_all(&tmp_dir).unwrap_or_else(|e| panic!("mkdir {}: {e}", tmp_dir.display()));

    let snap_path: PathBuf = tmp_dir.join("scene.png");
    let tree_path: PathBuf = tmp_dir.join("tree.json");
    let scene = env::var("RUNE_SMOKE_SCENE").unwrap_or_else(|_| "default".to_owned());

    let output = Command::new(&bin)
        .args([
            "--scene", &scene, "--size", "1280x820", "--scale", "2", "--settle", "--snap",
        ])
        .arg(&snap_path)
        .arg("--tree")
        .arg(&tree_path)
        .output()
        .unwrap_or_else(|e| panic!("run {bin}: {e}"));

    assert!(
        output.status.success(),
        "headless run failed ({:?}): {}",
        output.status,
        String::from_utf8_lossy(&output.stderr)
    );

    let png = fs::read(&snap_path).unwrap_or_else(|e| panic!("read {}: {e}", snap_path.display()));
    assert!(
        png.starts_with(b"\x89PNG\r\n\x1a\n"),
        "snapshot is not a valid PNG"
    );

    let tree = fs::read_to_string(&tree_path)
        .unwrap_or_else(|e| panic!("read {}: {e}", tree_path.display()));
    assert!(
        tree.trim_start().starts_with('{') || tree.trim_start().starts_with('['),
        "element tree dump is not JSON"
    );

    let _ = fs::remove_dir_all(&tmp_dir);
}
