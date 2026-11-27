#!/bin/bash
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
archive="$here/aha-voice-macos-arm64.tar.gz"
base="$HOME/Library/Application Support/Aha DSH Voice"

if [[ "$(uname -s)" != Darwin || "$(sysctl -n hw.optional.arm64 2>/dev/null || true)" != 1 ]]; then
  printf '%s\n' '此语音包适用于 Apple Silicon Mac。' >&2
  exit 1
fi
if [[ ! -f "$archive" ]]; then
  printf '%s\n' '请把 aha-voice-macos-arm64.tar.gz 放在安装脚本旁边。' >&2
  exit 1
fi

mkdir -p "$base"
if [[ -e "$base/current" && ! -L "$base/current" ]]; then
  printf '%s\n' '语音目录中的 current 是现有目录。请先备份该目录。' >&2
  exit 1
fi

stage="$(mktemp -d "$base/.install.XXXXXXXX")"
trap 'rm -r -- "$stage"' EXIT
release="$stage/payload"
mkdir "$release"
tar -xzf "$archive" -C "$release"
codesign --verify "$release/aha_voice"
for name in bert.onnx g2pW.onnx g2p_en/encoder_model.onnx g2p_en/decoder_model.onnx \
    t2s_fs_decoder.onnx t2s_s_decoder.onnx vits.onnx reference.json infer_params.json; do
  if [[ ! -s "$release/models/normal/$name" ]]; then
    printf '%s\n' "正常对白包缺少 $name。" >&2
    exit 1
  fi
done
if [[ "$(ls -A "$release/models")" != normal ]]; then
  printf '%s\n' '该语音包应仅包含正常对白模型。' >&2
  exit 1
fi

name="preview21.${stage##*.}"
mv "$release" "$base/$name"
ln -s "$name" "$stage/current"
if [[ -L "$base/current" ]] && [[ ! -e "$base/previous" || -L "$base/previous" ]]; then
  ln -s "$(readlink "$base/current")" "$stage/previous"
  mv -fh "$stage/previous" "$base/previous"
fi
mv -fh "$stage/current" "$base/current"
printf '%s\n' '阿哈正常对白已安装。重新打开 DeepSeek Harness 后，在「阿哈主题 → 语音」可试听。'
