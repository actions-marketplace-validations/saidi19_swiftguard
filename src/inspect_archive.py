"""Inspect an XCFramework ZIP without extracting it or running package code."""
import hashlib
import json
import os
import plistlib
import re
import stat
import sys
import zipfile
import zlib

MIB = 1024 * 1024


class Unsupported(Exception):
    pass


def kind(entry):
    return stat.S_IFMT(entry.external_attr >> 16) if entry else None


def read_limited(z, entry, limit, too_large):
    with z.open(entry) as stream:
        data = stream.read(limit + 1)
    if len(data) > limit:
        raise too_large
    return data


def link_text(z, entry):
    if kind(entry) != stat.S_IFLNK or not 0 < entry.file_size <= 1024:
        raise ValueError("Missing or invalid framework symlink")
    data = read_limited(z, entry, 1024, ValueError("Missing or invalid framework symlink"))
    if not data:
        raise ValueError("Missing or invalid framework symlink")
    return data.decode("utf-8")


def framework_binary(z, index, prefix, library, relative):
    """Interpret only the conventional version links, entirely inside the ZIP."""
    name = library[:-len(".framework")]
    parts = relative.split("/")
    if (not name or parts[0] != library or parts[-1] != name or
            not (len(parts) == 2 or (len(parts) == 4 and parts[1] == "Versions"))):
        raise ValueError("Invalid framework BinaryPath")
    base = prefix + library + "/"
    alias = index.get(base + name)
    version = parts[2] if len(parts) == 4 else None
    linked = kind(alias) == stat.S_IFLNK
    if linked:
        if link_text(z, alias) != "Versions/Current/" + name:
            raise ValueError("Unexpected framework executable symlink")
    if linked or version == "Current":
        current = link_text(z, index.get(base + "Versions/Current"))
        if version not in (None, "Current", current):
            raise ValueError("Framework symlink disagrees with BinaryPath")
        version = current
    if version is None:
        return base + name
    if version == "Current" or not re.fullmatch(r"[A-Za-z0-9_-][A-Za-z0-9_.-]*", version):
        raise ValueError("Invalid framework version directory")
    return base + "Versions/" + version + "/" + name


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
    if not roots and any(".xcframework/" in name for name in index):
        raise ValueError("Nested XCFramework. Put the .xcframework at the ZIP root")
    if len(roots) != 1:
        raise ValueError("Expected exactly one top-level .xcframework bundle")
    root = roots.pop()
    info = index.get(root + "/Info.plist")
    if info is None or not info.file_size:
        raise ValueError("Missing or empty XCFramework Info.plist")
    if kind(info) not in (0, stat.S_IFREG):
        raise ValueError("XCFramework Info.plist is not a regular file")
    if info.file_size > MIB:
        raise Unsupported("XCFramework Info.plist exceeds 1 MiB")
    try:
        data = read_limited(z, info, MIB, Unsupported("XCFramework Info.plist exceeds 1 MiB"))
        plist = plistlib.loads(data)
    except (Unsupported, zipfile.BadZipFile, zlib.error):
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
        prefix = f"{root}/{identifier}/"
        relative = item.get("BinaryPath", library)
        if not isinstance(relative, str):
            raise ValueError("Invalid BinaryPath")
        if library.endswith(".framework"):
            executable = library[:-len(".framework")]
            if "BinaryPath" not in item:
                relative = library + "/" + executable
            path = framework_binary(z, index, prefix, library, relative)
        elif library.endswith((".a", ".dylib")):
            if relative != library:
                raise ValueError("Unexpected library BinaryPath")
            path = prefix + relative
        else:
            raise Unsupported("Unsupported XCFramework library type")
        parts = path.split("/")
        for i in range(1, len(parts)):
            parent = "/".join(parts[:i])
            if parent in index or kind(index.get(parent + "/")) not in (None, 0, stat.S_IFDIR):
                raise ValueError("A binary path component is not a directory")
        binary = index.get(path)
        if binary is None or not binary.file_size:
            raise ValueError("A declared library binary is missing or empty")
        if kind(binary) not in (0, stat.S_IFREG):
            raise Unsupported("A library binary is not a regular file")
    apple_double = 0
    expanded = 0
    for entry in entries:
        size = 0
        with z.open(entry) as stream:
            # Count in-bundle AppleDouble headers only. Ignore sibling __MACOSX trees.
            candidate = (entry.filename.startswith(root + "/") and
                         entry.filename.rsplit("/", 1)[-1].startswith("._") and
                         kind(entry) in (0, stat.S_IFREG) and entry.file_size >= 26)
            while chunk := stream.read(MIB):
                if candidate and size == 0 and chunk.startswith(bytes.fromhex("00051607")):
                    apple_double += 1
                size += len(chunk)
                expanded += len(chunk)
                if expanded > 2048 * MIB:
                    raise Unsupported("ZIP exceeds 25,000 entries or 2 GiB expanded")
        if size != entry.file_size:
            raise ValueError("ZIP entry size mismatch")
    return {"bundle": root, "slices": len(identifiers), "appleDoubleCount": apple_double}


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
