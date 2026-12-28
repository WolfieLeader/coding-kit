"""An archive that may write outside the folder it's unpacked in."""

import tarfile


def unpack(file: str) -> None:
    with tarfile.open(file) as archive:
        archive.extractall("/srv/files", filter="fully_trusted")  # want python-tar-fully-trusted
