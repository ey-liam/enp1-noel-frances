#!/usr/bin/env python3
"""Audit the Noël ENP 1 web source without modifying it.

Checks:
  * duplicate DOM ids and broken local references in index.html
  * missing JavaScript module imports and static getElementById targets
  * missing files in the service-worker app shell
  * missing covers / lyrics / audio stems referenced by data/catalog.json
  * block <-> track consistency
  * build/version coherence across index.html, JavaScript, sw.js and catalog.json
  * basic presence of the local-cabin build script

Usage:
  python scripts/audit_site.py
  python scripts/audit_site.py --json
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import urllib.parse
from collections import Counter
from pathlib import Path

EXTERNAL_PREFIXES = ("http:", "https:", "data:", "mailto:", "tel:", "//", "javascript:")


def load_json(path: Path):
    with path.open(encoding="utf-8") as handle:
        return json.load(handle)


def clean_ref(value: str) -> str:
    return value.split("?")[0].split("#")[0].strip()


def audit(root: Path) -> dict:
    errors: list[dict] = []
    warnings: list[dict] = []

    index_path = root / "index.html"
    sw_path = root / "sw.js"
    catalog_path = root / "data" / "catalog.json"

    for required in (index_path, sw_path, catalog_path):
        if not required.is_file():
            errors.append({"kind": "missing-file", "file": str(required.relative_to(root))})
    if errors:
        return {"ok": False, "errors": errors, "warnings": warnings}

    html = index_path.read_text(encoding="utf-8")
    sw = sw_path.read_text(encoding="utf-8")
    catalog = load_json(catalog_path)

    # 1. DOM ids
    ids = re.findall(r'\bid="([^"]+)"', html)
    duplicates = sorted(key for key, count in Counter(ids).items() if count > 1)
    if duplicates:
        errors.append({"kind": "duplicate-dom-ids", "ids": duplicates})

    # 2. Local references from index.html
    refs: set[str] = set()
    for match in re.finditer(r'(?:src|href)="([^"]+)"', html):
        ref = clean_ref(match.group(1))
        if not ref or ref.startswith(EXTERNAL_PREFIXES):
            continue
        if ref.startswith("./"):
            ref = ref[2:]
        refs.add(ref)
    missing_refs = sorted(ref for ref in refs if not (root / ref).is_file())
    if missing_refs:
        errors.append({"kind": "missing-html-refs", "files": missing_refs})

    # 3. JavaScript module imports and references to static HTML IDs
    js_files = sorted((root / "js").glob("*.js"))
    missing_modules: list[dict] = []
    missing_dom_ids: list[dict] = []
    js_asset_versions: list[dict] = []
    module_pattern = re.compile(r'\b(?:from\s*|import\s*(?:\(\s*)?)["\']([^"\']+)["\']')
    for js_path in js_files:
        source = js_path.read_text(encoding="utf-8")
        for match in re.finditer(r'\bdocument\.getElementById\(\s*["\']([^"\']+)["\']\s*\)', source):
            dom_id = match.group(1)
            if dom_id not in ids:
                missing_dom_ids.append({"file": js_path.relative_to(root).as_posix(), "id": dom_id})

        for match in module_pattern.finditer(source):
            specifier = match.group(1)
            if specifier.startswith(EXTERNAL_PREFIXES):
                continue
            if not specifier.startswith(("./", "../")):
                continue
            parsed = urllib.parse.urlsplit(specifier)
            target = (js_path.parent / urllib.parse.unquote(parsed.path)).resolve()
            try:
                target.relative_to(root)
            except ValueError:
                missing_modules.append({"file": js_path.relative_to(root).as_posix(), "specifier": specifier})
                continue
            if not target.is_file():
                missing_modules.append({"file": js_path.relative_to(root).as_posix(), "specifier": specifier})

        for match in re.finditer(r'[?&]v=(v?\d+)', source):
            js_asset_versions.append({
                "file": js_path.relative_to(root).as_posix(),
                "version": match.group(1),
            })

    if missing_modules:
        errors.append({"kind": "missing-js-imports", "imports": missing_modules})
    if missing_dom_ids:
        errors.append({"kind": "missing-static-dom-ids", "references": missing_dom_ids})

    # 3. Catalog assets
    missing_assets: list[dict] = []
    for item in (catalog.get("tracks") or []) + (catalog.get("interludes") or []):
        item_id = item.get("id", "?")
        for key in ("cover", "lrc"):
            value = item.get(key)
            if value and not (root / clean_ref(value)).is_file():
                missing_assets.append({"id": item_id, "kind": key, "file": value})
        for stem in item.get("stems") or []:
            for key in ("src", "srcHifi"):
                value = clean_ref(stem.get(key) or "")
                if value.startswith("assets/") and not (root / value).is_file():
                    missing_assets.append({"id": item_id, "kind": key, "file": value})
    if missing_assets:
        errors.append({"kind": "missing-catalog-assets", "assets": missing_assets})

    # 4. Block / track consistency
    tracks = {item["id"]: item for item in catalog.get("tracks") or []}
    referenced: list[str] = []
    for block in catalog.get("blocks") or []:
        block_id = block.get("id")
        block_tracks = block.get("trackIds") or []
        if not block_tracks:
            warnings.append({"kind": "empty-block", "block": block_id})
        for track_id in block_tracks:
            referenced.append(track_id)
            if track_id not in tracks:
                errors.append({"kind": "unknown-track-in-block", "block": block_id, "track": track_id})
    duplicates_in_blocks = sorted(
        key for key, count in Counter(referenced).items() if count > 1
    )
    if duplicates_in_blocks:
        warnings.append({"kind": "track-in-multiple-blocks", "tracks": duplicates_in_blocks})
    unreferenced = sorted(set(tracks) - set(referenced))
    if unreferenced:
        warnings.append({"kind": "tracks-not-in-any-block", "tracks": unreferenced})

    # 6. Version coherence
    app_build = re.search(r'var APP_BUILD = "([^"]+)"', html)
    sw_cache = re.search(r'CACHE_NAME = "([^"]+)"', sw)
    asset_versions = sorted(set(re.findall(r"\?v=(v?\d+)", html)))
    sw_asset_versions = sorted(set(re.findall(r"[?&]v=(v?\d+)", sw)))
    js_versions = sorted({item["version"] for item in js_asset_versions})
    app_shell_match = re.search(r"const APP_SHELL\s*=\s*\[(.*?)\];", sw, re.S)
    missing_shell_files: list[str] = []
    if app_shell_match:
        for ref in re.findall(r'["\']([^"\']+)["\']', app_shell_match.group(1)):
            clean = clean_ref(ref)
            if clean.startswith(EXTERNAL_PREFIXES):
                continue
            if clean.startswith("./"):
                clean = clean[2:]
            target = (root / clean).resolve()
            if not target.is_file() and not (ref.endswith("/") and target.is_dir()):
                missing_shell_files.append(ref)
    else:
        errors.append({"kind": "missing-sw-app-shell"})
    if missing_shell_files:
        errors.append({"kind": "missing-sw-shell-files", "files": sorted(missing_shell_files)})

    info = {
        "appBuild": app_build.group(1) if app_build else None,
        "swCache": sw_cache.group(1) if sw_cache else None,
        "assetVersions": asset_versions,
        "jsAssetVersions": js_versions,
        "swAssetVersions": sw_asset_versions,
        "catalogVersion": catalog.get("version"),
        "tracks": len(tracks),
        "interludes": len(catalog.get("interludes") or []),
        "blocks": len(catalog.get("blocks") or []),
    }
    if not app_build:
        errors.append({"kind": "missing-app-build"})
    if not sw_cache:
        errors.append({"kind": "missing-sw-cache"})
    if app_build and sw_cache and sw_cache.group(1) != f"noel-enp1-{app_build.group(1)}":
        errors.append(
            {
                "kind": "build-cache-mismatch",
                "appBuild": app_build.group(1),
                "swCache": sw_cache.group(1),
            }
        )
    if app_build:
        build_number = app_build.group(1).removeprefix("v")
        if str(catalog.get("version")) != build_number:
            errors.append({
                "kind": "catalog-build-mismatch",
                "appBuild": app_build.group(1),
                "catalogVersion": catalog.get("version"),
            })
        for label, versions in (("index", asset_versions), ("javascript", js_versions), ("service-worker", sw_asset_versions)):
            stale = sorted(version for version in versions if version.removeprefix("v") != build_number)
            if stale:
                errors.append({
                    "kind": "stale-asset-versions",
                    "source": label,
                    "expected": build_number,
                    "found": stale,
                })

    # 6. Local cabin builder
    builder = root / "scripts" / "build_local.py"
    if not builder.is_file():
        warnings.append({"kind": "missing-local-builder", "file": "scripts/build_local.py"})

    return {
        "ok": not errors,
        "root": str(root),
        "info": info,
        "errors": errors,
        "warnings": warnings,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Audit the Noël ENP 1 source tree.")
    parser.add_argument("--root", default=str(Path(__file__).resolve().parent.parent))
    parser.add_argument("--json", action="store_true", help="Emit machine-readable JSON.")
    args = parser.parse_args()

    report = audit(Path(args.root).resolve())

    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        status = "OK" if report["ok"] else "FAIL"
        info = report.get("info", {})
        print(f"[{status}] Noël ENP 1 audit")
        print(
            "  build={appBuild} sw={swCache} catalog={catalogVersion} "
            "tracks={tracks} interludes={interludes} blocks={blocks}".format(**info)
        )
        for error in report["errors"]:
            print(f"  ERROR {error['kind']}: {json.dumps(error, ensure_ascii=False)}")
        for warning in report["warnings"]:
            print(f"  WARN  {warning['kind']}: {json.dumps(warning, ensure_ascii=False)}")
        if report["ok"] and not report["warnings"]:
            print("  No issues found.")

    return 0 if report["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
