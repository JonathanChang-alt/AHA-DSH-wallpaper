#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
work="$1"
mkdir -p "$work"

fetch_tar() {
  local url="$1" hash="$2" target="$3" archive actual
  archive="$(mktemp "$work/source.XXXXXXXX")"
  curl --fail --silent --show-error --location --retry 3 "$url" -o "$archive"
  actual="$(sha256sum "$archive")"
  if [[ "${actual%% *}" != "$hash" ]]; then
    printf 'Unexpected checksum for %s\n' "$url" >&2
    return 1
  fi
  mkdir -p "$target"
  tar -xzf "$archive" --strip-components=1 -C "$target"
}

fetch_tar 'https://codeload.github.com/bailu-dev/gpt-sovits-onnx-rs/tar.gz/45b090142f742ea137ad7cecc8a19f86b004528d' \
  ba56003ac0044a383e3c9e39d31fbaadf259de4fb1654f05d05960796e3a735c "$work/sovits"
fetch_tar 'https://codeload.github.com/bailu-dev/pyannote-rs/tar.gz/f9019f2572afef70f774af17284dfe2980f4f884' \
  3ee482a0597dad764baaf525d0e8db0acf6c7bbef36e274d5c0142ca6212f844 "$work/pyannote-rs"
fetch_tar 'https://codeload.github.com/csukuangfj/kaldi-native-fbank/tar.gz/7be9151d8c7428457356e006eb8b5fe548a69a40' \
  a63b37a6860fd49873d16065e775e04fbbcbedf020b15ef5efcf6736ea14de92 "$work/pyannote-rs/crates/knf-rs/sys/knf"

(
  cd "$work/sovits"
  git init --quiet
  git -c core.autocrlf=false apply "$here/windows-runtime.patch"
  cp "$here/aha_voice.rs" examples/aha_voice.rs
  cp "$here/Cargo.lock" Cargo.lock
)
