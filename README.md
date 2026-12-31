# OrbisLoom Studio — Open-Source Public Beta Releases, CLI & Examples (MIT)

> **AI 游戏可视化创作桌面 · 开源版本快照 / 无头与自带浏览器模式 / 标杆示例项目**
>
> Official Site: https://orbisloom.com · Direct Download: https://studio.orbisloom.com/download · Play Portal: https://play.orbisloom.com

本仓库按版本以 **MIT License** 公开发布 OrbisLoom Studio 的干净源码快照、~1.1 MB 无头/自带浏览器启动器、以及严格基于 `@orbisloom/vertecs` + OrbisLoom Studio 构建的独立示例项目。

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
- **Windows**：如弹出 Microsoft Defender SmartScreen，点击 **「更多信息」→「仍要运行」**。
- **macOS**：将 `OrbisLoom Studio.app` 拖入「应用程序」后，如提示无法验证开发者，在终端执行：
  ```bash
  xattr -cr "/Applications/OrbisLoom Studio.app"
  ```

---

## 3. 官方标杆示例项目（严格 `@orbisloom/vertecs` + Studio 联动）

### [`examples/ancient-realms`](./examples/ancient-realms) — 四朝神迹 · 体素古文明沙盒
- **100% 独立零私有依赖**：仅依赖公开发布的 `@orbisloom/vertecs@^0.3.2` + `three`，零外部重资产包；
- **完整接入 OrbisLoom Studio**：
  - `src/domains/realms/defs.ts` 导出 `REALM_BALANCE`（10 项）与 `GOD_POWERS`（7 项），Studio Domain Atlas 自动扫描并在运行中 0ms 滑杆热调；
  - `src/main.ts` 接入 `connectOrbisStudio`（`/ws/devtools` CommandBus 派发、实时画面抓帧、3D 空间 `@AI` 点击拾取）；
  - 自带无头确定性双世界测试（`G5`）与领域单测。

```bash
cd examples/ancient-realms
npm install
npm run dev       # 打开 http://127.0.0.1:5173/?autostart=1
npm test          # 跑无头确定性与平衡表热调测试
```

在 OrbisLoom Studio 中点击 **Attach Companion Repo** 选择 `examples/ancient-realms`，即可在 Domain Atlas 与 3D Stage 中实时调试。

---

## 4. 从源码构建 OrbisLoom Studio（MIT License）

```bash
git clone https://github.com/OrbisLoom/studio-releases.git
cd studio-releases
pnpm install
pnpm build
pnpm typecheck
pnpm test
```

---

## 5. 三步接入 AI 编程助手（Claude Code / Codex / Antigravity）

```bash
claude mcp add --transport http orbisloom-studio http://127.0.0.1:18420/mcp
```

---

## 6. 公测反馈与开源生态

- **Bug / 功能建议**：[GitHub Issues](https://github.com/OrbisLoom/studio-releases/issues/new/choose)
- **开源引擎与协议**：[@orbisloom/vertecs](https://github.com/OrbisLoom/vertecs) · [@orbisloom/open-game-protocol](https://github.com/OrbisLoom/open-game-protocol) · [@orbisloom/arcade-sdk](https://github.com/OrbisLoom/arcade-sdk)
- **License**：[MIT](./LICENSE)
