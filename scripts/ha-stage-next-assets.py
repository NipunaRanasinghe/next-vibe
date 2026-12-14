"""Retain immutable browser chunks from both releases before switching HA traffic."""
from contextlib import contextmanager
import fcntl
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time

# Keep this allowlist aligned with @asset in ha/edge-lb/routing/ingress.caddy.
# Every content-hashed file a browser of either release can request: shared and
# dynamic chunks, App Router segment chunks (chunks/app/[locale]/(auth)/...),
# per-build locale chunks, CSS and fonts/images under media/. Only the build
# manifests (<buildId>/_buildManifest.js, unhashed) stay origin-only.
ASSET = re.compile(
    r"(?:(?:chunks|css)/(?:[a-zA-Z0-9_.~()\[\]@-]+/)*[a-zA-Z0-9_.~-]*[0-9a-f]{8,}"
    r"[a-zA-Z0-9_.~-]*\.(?:js|css)|chunks/locales/[a-zA-Z0-9_-]{8,}/[0-9]+\.js"
    r"|media/[a-zA-Z0-9_.~-]*[0-9a-f]{8,}[a-zA-Z0-9_.~-]*"
    r"\.(?:woff2?|ttf|otf|eot|png|jpe?g|gif|svg|webp|avif|ico))"
)
# Keep this public-only asset path aligned with @cached_public_image in ingress.caddy.
# Excludes robots.txt so edge canaries still probe the live application.
PUBLIC_IMAGE = re.compile(
    r"(?:images/(?:(?:badges|business|providers|skill-preview)/)?[a-z0-9](?:[a-z0-9-]*|\.[a-z0-9-]+)*\.(?:png|svg|jpe?g|webp)|favicon\.(?:ico|svg)|logo\.png|og-image\.jpg)"
)
ROOT_PUBLIC_ASSETS = ("favicon.ico", "favicon.svg", "logo.png", "og-image.jpg")
RETENTION_SECONDS = 7 * 24 * 60 * 60
RELEASE_KEEP = 10
RELEASE_MAX_AGE = 3 * 24 * 60 * 60
REVISION = re.compile(r"[a-f0-9]{40}")


def is_asset(name):
    """Allowlisted release file; segment names may hold dots ([...path]) but
    never a "." or ".." segment that could leave the cache directory."""
    return bool(ASSET.fullmatch(name)) and not {".", ".."} & set(name.split("/"))
# Keep in sync with runtimeEnvPlaceholder() in
# src/vibe/platforms/cli/runtime/runtime-env-placeholders.ts.
RUNTIME_ENV_SENTINEL = re.compile(rb"__VIBE_RUNTIME_ENV_[A-Z0-9_]+__")


def write_atomic(dest, data):
    dest.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=dest.parent, prefix=".incoming-", delete=False) as pending:
        try:
            pending.write(data)
            pending.flush()
            os.fchmod(pending.fileno(), 0o644)
            os.replace(pending.name, dest)
        finally:
            Path(pending.name).unlink(missing_ok=True)


def stage(source, root, patched=True, authoritative=frozenset(), shared_media=None):
    """Copy release assets into the edge cache; returns the staged names.

    The filename hash is computed BEFORE the container patches its runtime env
    sentinels into the bundle, so the same name holds different bytes in the
    image and in the running app. patched=True (a running container): its copy
    is what browsers must get, so it replaces a differing cached copy.
    patched=False (the raw image): a file with a sentinel is never staged (it
    would crash every page for a year of immutable browser caching, prod
    2026-11-25 23:02 .. 11-26 07:45 UTC); an older cached copy of it is dropped
    unless this run's running container supplied it (`authoritative`), so the
    edge falls through to the patched origin.
    """
    staged = set()
    recognized = 0
    with tarfile.open(fileobj=source, mode="r|") as archive:
        for member in archive:
            name = member.name.removeprefix("./")
            if not member.isfile() or not is_asset(name):
                continue
            recognized += 1
            dest = root / name
            with archive.extractfile(member) as stream:
                data = stream.read()
            if not patched and RUNTIME_ENV_SENTINEL.search(data):
                if name not in authoritative:
                    dest.unlink(missing_ok=True)
                continue
            if dest.is_file() and (not patched or dest.read_bytes() == data):
                # Same release content: only refresh the retention clock.
                os.utime(dest, None)
            else:
                write_atomic(dest, data)
            # CSS-relative font and image URLs need their content-hashed
            # files at the legacy path as well; the browser drops the query.
            if shared_media is not None and name.startswith("media/"):
                shared = shared_media / name
                if not shared.is_file():
                    write_atomic(shared, data)
                elif shared.read_bytes() != data:
                    raise ValueError(f"colliding immutable media asset: {name}")
                else:
                    os.utime(shared, None)
            staged.add(name)
    if not recognized:
        raise ValueError("release has no recognized immutable browser assets")
    return staged


@contextmanager
def read_archive(command):
    with subprocess.Popen(["timeout", "180", *command], stdout=subprocess.PIPE) as proc:
        try:
            yield proc.stdout
        finally:
            proc.stdout.close()
        if proc.wait() != 0:
            raise RuntimeError("could not read release static directory")


def stage_release(command, root, patched=True, authoritative=frozenset(), shared_media=None):
    with read_archive(command) as archive:
        return stage(archive, root, patched, authoritative, shared_media)


def stage_public_images(source, public):
    count = 0
    images = public / "images"
    if images.is_symlink():
        raise ValueError("public image cache must use regular directories")
    with tarfile.open(fileobj=source, mode="r|") as archive:
        for member in archive:
            name = member.name.removeprefix("./")
            if not member.isfile() or not PUBLIC_IMAGE.fullmatch(name):
                continue
            dest = public / name
            if dest.parent.is_symlink():
                raise ValueError("public image cache must use regular directories")
            with archive.extractfile(member) as stream:
                data = stream.read()
            if dest.is_symlink() or not dest.is_file() or dest.read_bytes() != data:
                write_atomic(dest, data)
            else:
                os.utime(dest, None)
            count += 1
    if images.is_dir():
        cutoff = time.time() - RETENTION_SECONDS
        for file in images.rglob("*"):
            if (
                not file.is_symlink()
                and file.is_file()
                and PUBLIC_IMAGE.fullmatch(file.relative_to(public).as_posix())
                and file.stat().st_mtime < cutoff
            ):
                file.unlink()
    return count


def stage_running_public_images(app, public):
    # A self-hosted build can omit images or root brand assets. Stream only what exists.
    roots = " ".join(ROOT_PUBLIC_ASSETS)
    cmd = (
        f"cd /app/public && items=''; "
        f"if test -d images; then items='images'; fi; "
        f"for f in {roots}; do if test -f \"$f\"; then items=\"$items $f\"; fi; done; "
        f"if test -n \"$items\"; then tar -cf - $items; else tar -cf - -T /dev/null; fi"
    )
    with read_archive(["docker", "exec", app, "sh", "-c", cmd]) as archive:
        return stage_public_images(archive, public)


def running_deployment(app):
    result = subprocess.run(
        ["timeout", "10", "docker", "exec", app, "sh", "-c",
         "if test -f /app/.vibe-next-deployment-id; then cat /app/.vibe-next-deployment-id; fi"],
        text=True, capture_output=True, check=True,
    )
    revision = result.stdout.strip()
    if revision and not REVISION.fullmatch(revision):
        raise ValueError("invalid Next deployment ID")
    return revision


def expire_assets(cache, cutoff):
    for file in cache.rglob("*"):
        if is_asset(file.relative_to(cache).as_posix()) and file.is_file():
            if file.stat().st_mtime < cutoff:
                file.unlink()


def expire_releases(releases, now, protected):
    """Keep the newest releases and every release staged in the last three days."""
    staged = []
    for release in releases.iterdir():
        if not REVISION.fullmatch(release.name) or release.is_symlink() or not release.is_dir():
            continue
        static = release / "_next" / "static"
        if static.parent.is_symlink() or static.is_symlink() or not static.is_dir():
            continue
        staged.append((release.stat().st_mtime, release))
    staged.sort(reverse=True)
    for mtime, release in staged[RELEASE_KEEP:]:
        if release.name not in protected and mtime < now - RELEASE_MAX_AGE:
            shutil.rmtree(release)


def release_cache(releases, revision):
    release = releases / revision
    static = release / "_next" / "static"
    if any(path.is_symlink() for path in (release, static.parent, static)):
        raise ValueError("release cache must use regular directories")
    return static


def main(app, image, edge_dir):
    public = Path(edge_dir) / "ha-public"
    cache = public / "_next" / "static"
    public.mkdir(parents=True, exist_ok=True)
    with (public / ".next-assets.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        args = ["-C", "/app/.next-prod/static", "-cf", "-", "."]
        revision = running_deployment(app)
        releases = public / "releases"
        if releases.is_symlink():
            raise ValueError("release cache must be a directory")
        releases.mkdir(exist_ok=True)
        running_cache = release_cache(releases, revision) if revision else cache
        outgoing = stage_release(
            ["docker", "exec", app, "tar", *args], running_cache,
            shared_media=cache if revision else None,
        )
        images = stage_running_public_images(app, public)
        if image == "--running":
            # The replacement app has patched its runtime environment and
            # passed its health check. Publish those bytes before rejoining.
            if revision:
                os.utime(releases / revision, None)
            try:
                expire_releases(releases, time.time(), {revision})
            except OSError as error:
                print(f"Release asset retention failed: {error.strerror}", file=sys.stderr)
            print(f"Staged {len(outgoing)} running immutable assets and {images} public images")
            return
        candidate = subprocess.check_output(
            ["timeout", "10", "docker", "image", "inspect", "-f",
             '{{index .Config.Labels "org.opencontainers.image.revision"}}', image],
            text=True,
        ).strip()
        if not REVISION.fullmatch(candidate):
            raise ValueError("candidate image is missing its OCI revision")
        # Prestage immutable image bytes on both edges. Files patched inside
        # the container are published by --running, after health succeeds.
        incoming = stage_release(
            ["docker", "run", "--rm", "--network", "none", "--read-only",
             "--pull", "never", "--entrypoint", "tar", image, *args],
            release_cache(releases, candidate),
            patched=False,
            authoritative=frozenset(outgoing) if revision == candidate else frozenset(),
            shared_media=cache,
        )
        if revision:
            os.utime(releases / revision, None)
        os.utime(releases / candidate, None)
        expire_assets(cache, time.time() - RETENTION_SECONDS)
        print(f"Staged {len(outgoing)} outgoing and {len(incoming)} incoming immutable assets, and {images} public images")


if __name__ == "__main__":
    main(*sys.argv[1:])
