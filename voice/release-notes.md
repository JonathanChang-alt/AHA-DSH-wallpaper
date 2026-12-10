## 阿哈正常对白 B 版支持 Windows x64

主题插件同一版本可在 Windows 与 macOS 上使用。两平台使用同一套正常对白模型，合成在本机完成。

- **Windows 10/11 x64** 下载并完整解压 `aha-voice-windows-x64.zip`。退出 DeepSeek Harness 后，双击 `Install-Aha-Voice.cmd` 安装。包内含推理程序、运行库和模型。
- **Apple Silicon Mac** 可继续使用 [Mac 语音包和安装脚本](https://github.com/JonathanChang-alt/AHA-DSH-wallpaper/releases/tag/v0.1.0-preview.21)。已安装的 Mac 语音包可直接配合新版主题使用。
- 两平台都安装当前下载区中的主题插件 `.tgz` 并启用。打开 DSH 后，到「阿哈主题 → 语音」试听。回复下方的「听阿哈念」可以朗读整条回复或选中的文字。

发布前在 GitHub Actions 的 Windows x64 环境验证解压、安装和通过主题语音桥合成两段中文 WAV。DSH 桌面窗口内的实际播放体验仍待 Windows 真机复测。
