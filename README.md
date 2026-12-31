# OrbisLoom Studio — Public Beta Releases & CLI

> **AI 游戏可视化创作桌面 · 桌面端安装包 / 无头与自带浏览器模式 / 公测问题反馈**
>
> Official Site: https://orbisloom.com · Direct Download: https://studio.orbisloom.com/download · Play Portal: https://play.orbisloom.com

---

## 1. 极速免装 / 无头浏览器模式（推荐开发者，~1.1 MB）

无需下载 Electron 桌面壳、**无未签名系统拦截**，直接用你本机的 Chrome / Edge / Safari 打开可视化画布和 3D Stage，或以纯无头模式只跑本地 MCP Daemon：

```bash
# 默认：下载并校验 ~1.1 MB 运行时，自动在你的默认浏览器打开 Studio
npx github:OrbisLoom/studio-releases

# 纯无头模式（仅启动本地 Daemon + MCP，不弹浏览器，适合 SSH / WSL / CLI 工作流）
npx github:OrbisLoom/studio-releases --headless

# 自定义端口或局域网协作
npx github:OrbisLoom/studio-releases --port 18420 --lan
```

> 环境要求：Node.js `>= 20`。首次运行自动从 Cloudflare R2 边缘直链拉取并校验 SHA-256，缓存在 `~/.orbisloom/cli-runtime`。

---

## 2. 桌面安装包直链（Cloudflare R2 全球边缘加速）

| 平台 | 文件 | 说明 |
| --- | --- | --- |
| **Windows x64** | [OrbisLoom-Studio-Setup-0.1.3-win-x64.exe](https://pub-7599771b5ab34e0d9c6975686457d4a8.r2.dev/studio/OrbisLoom-Studio-Setup-0.1.3-win-x64.exe) | 安装向导（支持自动增量更新） |
| **Windows x64 便携版** | [OrbisLoom-Studio-0.1.3-win-x64.zip](https://pub-7599771b5ab34e0d9c6975686457d4a8.r2.dev/studio/OrbisLoom-Studio-0.1.3-win-x64.zip) | 免安装解压即用 |
| **macOS Apple Silicon** | [OrbisLoom-Studio-0.1.3-mac-arm64.dmg](https://pub-7599771b5ab34e0d9c6975686457d4a8.r2.dev/studio/OrbisLoom-Studio-0.1.3-mac-arm64.dmg) | M1 / M2 / M3 / M4 原生镜像 |
| **macOS Apple Silicon ZIP** | [OrbisLoom-Studio-0.1.3-mac-arm64.zip](https://pub-7599771b5ab34e0d9c6975686457d4a8.r2.dev/studio/OrbisLoom-Studio-0.1.3-mac-arm64.zip) | 压缩包 |
| **完整性校验** | [SHA256SUMS.txt](https://pub-7599771b5ab34e0d9c6975686457d4a8.r2.dev/studio/SHA256SUMS.txt) | 全部发行文件 SHA-256 校验值 |

### 公测版未签名首次启动说明

公测阶段桌面安装包暂未购置商业代码签名证书（若不想处理系统弹窗，推荐直接用上方 **1.1 MB 自带浏览器模式**）：
- **Windows**：如弹出 Microsoft Defender SmartScreen，点击 **「更多信息」→「仍要运行」**。
- **macOS**：将 `OrbisLoom Studio.app` 拖入「应用程序」后，如提示「已损坏 / 无法验证开发者」，在终端执行：
  ```bash
  xattr -cr "/Applications/OrbisLoom Studio.app"
  ```

---

## 3. 三步上手（接入 Claude Code / Codex / Antigravity）

1. **启动 Studio**（桌面端或 `npx github:OrbisLoom/studio-releases`），默认本地端口为 `http://127.0.0.1:18420`。
2. **一行接入你的 AI 编程助手**：
   ```bash
   claude mcp add --transport http orbisloom-studio http://127.0.0.1:18420/mcp
   ```
3. **开工**：在单画布上记录创意、拆分里程碑、标注修改点（`@AI`），或直接把任意已有项目挂载到 Studio 的 3D Stage 实时预览与微调。

---

## 4. 公测反馈与问题提交

- **Bug / 功能建议**：直接在本仓库提交 [GitHub Issue](https://github.com/OrbisLoom/studio-releases/issues/new/choose)
- **开源引擎核心**：[@orbisloom/vertecs](https://github.com/OrbisLoom/vertecs) · [@orbisloom/open-game-protocol](https://github.com/OrbisLoom/open-game-protocol) · [@orbisloom/arcade-sdk](https://github.com/OrbisLoom/arcade-sdk)
