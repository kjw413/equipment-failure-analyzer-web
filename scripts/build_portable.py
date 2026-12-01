"""Package the prepared web application for another Windows x64 PC."""

from __future__ import annotations

import argparse
import json
import platform
import shutil
import sys
import sysconfig
import tempfile
from datetime import datetime
from pathlib import Path

WEB = Path(__file__).resolve().parents[1]
ROOT = WEB.parent
BUNDLE = "EFA_Web_Portable"
IGNORED = shutil.ignore_patterns("__pycache__", "*.pyc", "*.bak")


def bundle_python(destination: Path) -> None:
    base = Path(sys.base_prefix)
    destination.mkdir(parents=True)
    for name in (
        "python.exe",
        "python3.dll",
        f"python3{sys.version_info.minor}.dll",
        "LICENSE.txt",
    ):
        shutil.copy2(base / name, destination)
    for dll in base.glob("vcruntime*.dll"):
        shutil.copy2(dll, destination)
    for directory in ("DLLs", "tcl"):
        shutil.copytree(base / directory, destination / directory, ignore=IGNORED)
    shutil.copytree(
        base / "Lib",
        destination / "Lib",
        ignore=shutil.ignore_patterns("site-packages", "__pycache__", "test", "ensurepip"),
    )
    shutil.copytree(
        sysconfig.get_path("purelib"), destination / "Lib" / "site-packages", ignore=IGNORED
    )


def bundle_node(node: Path, destination: Path) -> None:
    for name in ("LICENSE", "LICENSE.txt"):
        local_license = node.with_name(name)
        if local_license.is_file():
            destination.mkdir(parents=True)
            shutil.copy2(node, destination / "node.exe")
            shutil.copy2(local_license, destination / "LICENSE.txt")
            return
    raise SystemExit("공식 Node.js Windows ZIP을 풀고 --node로 그 안의 node.exe를 지정하세요.")


def bundle_frontend(destination: Path) -> None:
    source = WEB / "frontend"
    shutil.copytree(
        source / ".next",
        destination / ".next",
        ignore=shutil.ignore_patterns("cache", "diagnostics", "trace", "types"),
    )
    for name in ("package.json", "next.config.mjs"):
        shutil.copy2(source / name, destination)
    if (source / "public").is_dir():
        shutil.copytree(source / "public", destination / "public")
    lock = json.loads((source / "package-lock.json").read_text(encoding="utf-8"))
    for name, package in lock["packages"].items():
        if name.startswith("node_modules/") and not package.get("dev") and (source / name).is_dir():
            shutil.copytree(source / name, destination / name, dirs_exist_ok=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--node", type=Path, help="공식 Node.js ZIP에서 압축 해제한 node.exe 경로")
    args = parser.parse_args()
    if sys.platform != "win32" or platform.machine().upper() not in {"AMD64", "X86_64"}:
        raise SystemExit("Windows x64에서 배포 ZIP을 빌드하세요.")
    if Path(sys.prefix).resolve() != (WEB / ".venv").resolve():
        raise SystemExit("web-v2/.venv/Scripts/python.exe로 배포 ZIP을 빌드하세요.")
    node = args.node or shutil.which("node")
    if not node or not Path(node).is_file() or not (WEB / "frontend/.next/BUILD_ID").is_file():
        raise SystemExit("Node.js를 준비하고 웹 프런트엔드를 빌드하세요.")

    dist = ROOT / "dist"
    dist.mkdir(exist_ok=True)
    archive = dist / f"{BUNDLE}_win64_{datetime.now():%Y%m%d_%H%M%S}.zip"
    with tempfile.TemporaryDirectory(prefix="efa-web-", dir=dist) as staging:
        root = Path(staging) / BUNDLE
        web = root / WEB.name
        web.mkdir(parents=True)
        bundle_node(Path(node), web / "runtime" / "node")
        for name in ("core", "report", "config"):
            shutil.copytree(ROOT / name, root / name, ignore=IGNORED)
        for name in ("version.py", "THIRD_PARTY_NOTICES.md"):
            shutil.copy2(ROOT / name, root)
        (root / "examples").mkdir()
        shutil.copy2(ROOT / "examples/demo_input.xlsx", root / "examples")
        for name in ("backend", "scripts"):
            shutil.copytree(WEB / name, web / name, ignore=IGNORED)
        shutil.copy2(WEB / "run.py", web)
        bundle_frontend(web / "frontend")
        bundle_python(web / "runtime" / "python")
        (root / "설비 고장 분석기 실행.bat").write_text(
            '@echo off\ncall "%~dp0web-v2\\scripts\\start-web.bat" --select-source %*\n',
            encoding="ascii",
        )
        (root / "실행 안내.txt").write_text(
            "ZIP 전체를 압축 해제한 뒤 ‘설비 고장 분석기 실행.bat’를 엽니다.\n"
            "Excel 파일을 실행 창에 끌어놓거나 파일 선택 버튼으로 엽니다.\n"
            "Windows 64비트용입니다. Python과 Node.js가 포함되어 있습니다.\n",
            encoding="utf-8-sig",
        )
        bundled_archive = shutil.make_archive(
            str(Path(staging) / BUNDLE), "zip", root_dir=staging, base_dir=BUNDLE
        )
        Path(bundled_archive).replace(archive)
    print(archive)


if __name__ == "__main__":
    main()
