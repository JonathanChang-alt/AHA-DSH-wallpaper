"""Copy the published normal-voice files from a verified Mac voice archive."""

from pathlib import Path
from shutil import copyfileobj
from sys import argv
from tarfile import open as open_tar


FILES = {
    "models/normal/bert.onnx",
    "models/normal/g2pW.onnx",
    "models/normal/g2p_en/encoder_model.onnx",
    "models/normal/g2p_en/decoder_model.onnx",
    "models/normal/t2s_fs_decoder.onnx",
    "models/normal/t2s_s_decoder.onnx",
    "models/normal/vits.onnx",
    "models/normal/reference.json",
    "models/normal/infer_params.json",
}


def extract(archive, destination):
    remaining = FILES.copy()
    with open_tar(archive, "r|gz") as tar:
        for member in tar:
            if member.name not in FILES:
                continue
            if member.name not in remaining or not member.isfile() or member.size == 0:
                raise ValueError(f"Invalid model entry {member.name}")
            target = destination / member.name
            target.parent.mkdir(parents=True, exist_ok=True)
            with tar.extractfile(member) as source, target.open("xb") as output:
                copyfileobj(source, output, length=1024 * 1024)
            remaining.remove(member.name)
    if remaining:
        raise ValueError(f"Missing models: {', '.join(sorted(remaining))}")


if __name__ == "__main__":
    extract(argv[1], Path(argv[2]))
