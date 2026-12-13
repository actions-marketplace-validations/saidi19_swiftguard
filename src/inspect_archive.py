"""Inspect an XCFramework ZIP without extracting it or running package code."""
import hashlib
import json
import os
import plistlib
import stat
import sys
import zipfile
import zlib

MIB = 1024 * 1024


class Unsupported(Exception):
    pass


def validate(z):
    entries = z.infolist()
    if len(entries) > 25000 or sum(f.file_size for f in entries) > 2048 * MIB:
        raise Unsupported("ZIP exceeds 25,000 entries or 2 GiB expanded")
    index = {}
    for entry in entries:
        path = entry.orig_filename
        if (path != entry.filename or "\\" in path or ":" in path or
                any(part in ("", ".", "..") for part in path.removesuffix("/").split("/"))):
            raise ValueError("Unexpected ZIP entry path")
        if path in index:
            raise ValueError("Duplicate ZIP entry")
        if entry.flag_bits & 1:
            raise Unsupported("Encrypted ZIP entries are unsupported")
        if entry.compress_type not in (zipfile.ZIP_DEFLATED, zipfile.ZIP_STORED):
            raise Unsupported("Expected stored or deflated ZIP entries")
        index[path] = entry

    roots = {name.split("/")[0] for name in index
             if "/" in name and name.split("/")[0].endswith(".xcframework")}
    if len(roots) != 1:
        raise ValueError("Expected exactly one top-level .xcframework bundle")
    root = roots.pop()
    info = index.get(root + "/Info.plist")
    if info is None or not info.file_size:
        raise ValueError("Missing or empty XCFramework Info.plist")
    if info.file_size > MIB:
        raise Unsupported("XCFramework Info.plist exceeds 1 MiB")
    try:
        plist = plistlib.loads(z.read(info))
    except (zipfile.BadZipFile, zlib.error):
        raise
    except Exception as exc:
        raise ValueError("Unreadable XCFramework Info.plist") from exc
    slices = plist.get("AvailableLibraries") if isinstance(plist, dict) else None
    if not isinstance(slices, list) or not slices:
        raise ValueError("Info.plist has no library slices")

    identifiers = set()
    for item in slices:
        if not isinstance(item, dict):
            raise ValueError("Invalid library slice")
        identifier = item.get("LibraryIdentifier")
        library = item.get("LibraryPath")
        for field in (identifier, library):
            if (not isinstance(field, str) or not field or field in (".", "..")
                    or any(c in field for c in "/\\:\x00")):
                raise ValueError("Invalid LibraryIdentifier or LibraryPath")
        if identifier in identifiers:
            raise ValueError("Duplicate library slice identifier")
        identifiers.add(identifier)
        # Recent Xcode builds record the real executable under Versions/A.
        # Look up that entry directly. Never traverse a symlink on disk.
        relative = item.get("BinaryPath", library)
        if not isinstance(relative, str):
            raise ValueError("Invalid BinaryPath")
        if library.endswith(".framework"):
            executable = library[:-len(".framework")]
            if "BinaryPath" not in item:
                relative = library + "/" + executable
            parts = relative.split("/")
            if (parts[0] != library or not executable or parts[-1] != executable
                    or not (len(parts) == 2 or (len(parts) == 4 and parts[1] == "Versions"
                                               and parts[2] not in ("", ".", "..")))):
                raise ValueError("Invalid framework BinaryPath")
        elif library.endswith((".a", ".dylib")):
            if relative != library:
                raise ValueError("Unexpected library BinaryPath")
        else:
            raise Unsupported("Unsupported XCFramework library type")
        path = f"{root}/{identifier}/{relative}"
        binary = index.get(path)
        if binary is None or not binary.file_size:
            raise ValueError("A declared library binary is missing or empty")
        if stat.S_IFMT(binary.external_attr >> 16) not in (0, stat.S_IFREG):
            raise Unsupported("A library binary is not a regular file")
    if z.testzip() is not None:
        raise ValueError("ZIP integrity check failed")
    return {"bundle": root, "slices": len(identifiers)}


def inspect(path):
    result = {}
    try:
        if not stat.S_ISREG(os.stat(path).st_mode):
            raise OSError()
        with open(path, "rb") as stream:
            before = os.fstat(stream.fileno())
            if before.st_size > 1024 * MIB:
                raise Unsupported("Archive exceeds 1 GiB")
            sha = hashlib.sha256()
            for chunk in iter(lambda: stream.read(MIB), b""):
                sha.update(chunk)
            result["actual"] = sha.hexdigest()
            with zipfile.ZipFile(stream) as archive:
                result.update(validate(archive))
            after = os.fstat(stream.fileno())
            if (before.st_size, before.st_mtime_ns) != (after.st_size, after.st_mtime_ns):
                raise OSError()
            result["structure"] = "VALID"
    except (Unsupported, NotImplementedError) as exc:
        result.update(structure="UNSUPPORTED", reason=str(exc))
    except (zipfile.BadZipFile, EOFError, zlib.error):
        result.update(structure="INVALID", reason="Invalid ZIP or corrupt entry")
    except ValueError as exc:
        result.update(structure="INVALID", reason=str(exc))
    except OSError:
        return {"structure": "ERROR", "reason": "Cannot read stable local archive file"}
    return result


if __name__ == "__main__":
    print(json.dumps(inspect(sys.argv[1])))
