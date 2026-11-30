# Native shell / 原生壳

RoamEtch 的 Android/iOS 壳是可选的 Capacitor 8 包装层，用于在移动浏览器
挂起或节流 WebView 定位时，尽可能维持锁屏/后台轨迹记录。纯 Web 与 GitHub Pages
仍是完整支持的目标；浏览器构建不会加载 Capacitor 原生插件，也不会依赖原生运行时。

## 构建边界

| 命令 | 输出 | Service Worker / PWA |
| --- | --- | --- |
| `npm run build` | `dist/` | 保留 manifest、Workbox 与 `sw.js` |
| `npm run build:app` | `dist-app/` | 不生成 PWA 插件产物；启动时清理旧 SW/缓存 |

两个构建都使用相对资源路径（`./assets/...`），因此 Web 构建可以继续部署到
GitHub Pages 的 `/RoamEtch/` 子路径。原生壳固定使用 `webDir: 'dist-app'`，
应用 ID 为 `com.roametch.app`。

`android/` 与 `ios/` 是已提交的原生工程。修改 Web 代码后必须先重新执行
`npm run build:app`，再同步到原生工程；不要把 `dist/` 复制进原生工程。

## 工具链

- Node.js 22 或更高版本（Capacitor 8 要求）。
- Android：Android Studio 2025.2.1 或更高版本、Android SDK Platform 36，
  并使用 Android Studio 自带的兼容 JDK。Android CI 已显式固定 Node 22 和 JDK 21，
  不依赖 runner 默认值。
- iOS：macOS、Xcode 26.0 或更高版本及 Xcode Command Line Tools。
  当前 Capacitor iOS 部署目标为 iOS 15.0。
- Windows 可以生成和同步 Android/iOS 工程，但不能编译 iOS。当前开发机没有
  JDK/Android SDK，因此 APK 编译由 Android APK GitHub Actions 工作流执行；真机安全区和
  后台定位行为仍需在 Android 设备/模拟器与物理 iPhone 上验证。

## 构建与同步

```bash
npm ci                 # postinstall 自动应用 patch-package 补丁
npm run build          # 纯 Web/PWA，输出 dist/
npm run build:app       # 原生壳 Web 资源，输出 dist-app/
npx cap sync android
npx cap sync ios
npx cap open android
npx cap open ios
```

`npm ci` 必须成功应用
`patches/@capgo+background-geolocation+8.6.5.patch`。该补丁保证原生持久日志
写入完成后才触发 WebView 回调；如果补丁未应用，不要继续同步或发布原生包。

## 原生定位与持久队列

- `src/core/location.ts` 维护唯一一个原生后台定位实例，并用订阅引用计数决定何时
  启动、重配或停止。主录制、实时组队、重走和安全定位共享该实例；关闭组队定位
  不会误停主录制。
- 只有主录制启用原生持久日志。组队、重走和安全定位使用后台定位，但不写入该队列。
- 原生日志是本地明文临时队列：Android 使用 `getNoBackupFilesDir()`，iOS 使用
  排除备份且采用首次认证前完整文件保护的目录。日志不会进入 RoamEtch 备份。
- 队列按 `afterId`  oldest-first 消费，写入 Dexie 后才逐条清理；游标与轨迹写入
  处于同一事务中。录制停止时先排空队列，再释放原生服务。
- 可信原生 backlog 的分段与单调性校验使用相邻轨迹点时间戳，不使用恢复前台瞬间
  的墙钟时间。
- `locationLogSqlite` 保持为 `false`，避免 iOS SPM 场景下的 SQLite 依赖与备份问题。

## 权限与降级

Android 声明前台/后台定位、前台定位服务、通知权限，并按以下顺序请求：

1. 前台定位；
2. Android 13+ 通知权限；
3. 后台定位。

通知被拒绝会提示但不阻断录制；后台定位被拒绝时降级为仅前台原生录制并提示。
iOS 配置 `UIBackgroundModes=location`，并提供前台、始终、相机、相册和麦克风用途说明。
Android 另声明相机、录音与音频设置权限，相机硬件标记为可选。

启动时还会检查安全上下文、WebCrypto 与 AES-GCM 往返能力。失败时会明确停用
加密组队和加密备份；录制、轨迹分析、明文导出等仍可使用，不会静默降级加密。

## 原生导出、相机与持久化

- 原生壳中的文件导出先把 Blob 写入 `Directory.Cache` 下的唯一目录，再通过
  `Filesystem.getUri()` 取得 `file://` URI 并调用系统分享面板。浏览器仍使用原来的
  Blob/anchor 下载路径，不依赖 Capacitor。
- 用户取消分享视为已处理，不会误触发复制/下载回退，也不会把备份或导出记录为成功；
  写入或分享失败会显示错误。Cache 文件由系统按临时存储管理，分享后不立即删除，避免
  目标应用仍在读取文件时出错。
- 相机与录音继续使用 `getUserMedia` / `MediaRecorder`。Android WebView 相机捕获使用
  `CAMERA`，录音使用 `RECORD_AUDIO` 与 `MODIFY_AUDIO_SETTINGS`；iOS 已补充麦克风用途
  说明。嵌入式相机启动失败时，原生壳提供系统相机/file-input 回退入口。
- 文件选择器支持取消与多选；临时 input 会在完成或取消后移除。照片解码回退路径会及时
  释放 object URL。
- 原生启动时会探测 localStorage、IndexedDB、Cache Storage 与 Storage API；仅在原生壳
  请求持久化授权。结果通过 `storage:probed` 缓存并更新设置页 Data 卡片。
- 每个应用版本首次原生启动会显示加密备份提醒，可跳转到设置页 Data 区块；组队、分享、
  demo 与 sim 入口不会打断。提醒不会自动备份，也不会更改现有数据。
- iOS 已加入 Filesystem 所需的 `PrivacyInfo.xcprivacy`。目前没有增加加密原生快照回退；
  只有真机冷启动证明系统清理或持久化风险后，才单独评估并实施。

## 全面屏安全区

- `index.html` 已使用 `viewport-fit=cover`。
- Capacitor `SystemBars` 使用 `insetsHandling: 'css'`，并请求
  `initialViewportFitValueHint: 'cover'`。
- Android `MainActivity` 启用 `EdgeToEdge`。
- 现有 CSS 通过 `--safe-t` / `--safe-b` 消费顶部和底部安全区。

浏览器和无障碍头部环境只能验证配置与布局代码，不能证明物理状态栏、刘海、
手势条或 Android 厂商系统栏的实际行为。真机上需确认顶部卡片、底部 Tab 栏与系统栏
不重叠。

## 平台限制

- 浏览器/PWA 在锁屏或系统挂起后无法保证持续定位；原生壳用于改善这一点，但不能
  承诺绝对不丢点。
- Android 10+ 的后台定位是独立授权，用户可能只在设置页授予。OEM 电池优化、
  Doze、系统省电模式和厂商任务管理器仍可能延迟或停止服务。
- iOS 由系统决定后台调度，可能显示蓝色状态栏。用户拒绝“始终”授权、开启低电量
  模式或强制退出应用都会改变行为；强制退出后，系统通常不会自动重新拉起应用，
  需要用户再次打开。
- 后台定位能力受应用商店政策约束。上架必须如实填写用途说明和审核材料，不能把
  “提高记录成功率”当作无限后台运行的保证。

## 免费 Apple 签名

使用个人 Apple ID 的免费 provisioning profile 只能用于本地测试，签名通常在
**7 天后过期**。过期后需要重新签名并重新安装；这不是长期分发方案。需要稳定测试
分发或 App Store 上架时，应加入 Apple Developer Program，并使用 TestFlight/正式
发布流程。免费签名也不免除后台定位权限、隐私说明和商店审核要求。

## iOS 无签名 IPA 构建与安装

`.github/workflows/build-ios.yml` 在 GitHub 官方 `macos-latest` runner 上使用 Node.js 22、
可用的 Xcode 与 Swift Package Manager 构建未签名 IPA。当前 `ios/App` 没有 `Podfile`，工作流
直接解析 `CapApp-SPM` 并构建 `App.xcodeproj`；如果将来切换到 CocoaPods，会自动执行
`pod install` 并改用 `App.xcworkspace`。默认不读取或存储任何苹果开发者证书。

- 手动触发：Actions → Build unsigned iOS IPA → Run workflow。
- 标签触发：推送 `v*` 标签时自动构建；如果同名 GitHub Release 已存在，IPA 会作为 Release
  附件上传，否则只保留为 Workflow Artifact。
- 产物：Artifact 名为 `roametch-ios-unsigned-<sha>`，压缩包内文件为
  `RoamEtch-ios-unsigned.ipa`，默认保留 14 天。

Windows、Linux 或没有 Mac 的用户可按以下步骤安装：

1. 从 Actions Artifact 或 Releases 下载 `RoamEtch-ios-unsigned.ipa`。未签名 IPA 不能直接
   安装，必须先使用 SideStore、AltStore 或 Sideloadly 等工具，用自己的 Apple ID 重新签名。
2. 在 Windows/Linux 电脑上运行所选签名工具，登录 Apple ID 并选择该 IPA，按工具提示把
   RoamEtch 安装到 iPhone。免费 Apple ID 无需加入付费开发者计划，但会受签名额度与工具限制。
3. 首次打开 RoamEtch 前，前往 iPhone 的 设置 → 通用 → VPN 与设备管理（旧系统可能显示为
   设备管理），信任刚安装的开发者证书；随后再次打开 App。
4. 前往 设置 → 隐私与安全性 → 定位服务 → RoamEtch，选择 始终，并按需开启 精确位置。
   只有在“始终”授权下，iOS 才可能在锁屏后继续记录；系统省电模式、强制退出与后台调度
   仍可能中断定位。

免费 Apple ID 签名通常在 **7 天后过期**，需要在过期前重新签名并安装；重新安装可能移除
本地数据，重要行程请先通过 App 内的加密备份或导出功能保留。需要长期稳定分发时，应使用
付费 Apple Developer Program、TestFlight 或 App Store，而不是依赖免费签名。

## 任务二验证清单

- [ ] `npm run build` 仍生成 `manifest.webmanifest`、`sw.js` 与 Workbox 资源。
- [ ] `npm run build:app` 不生成上述 PWA 产物，HTML 资源路径保持相对路径。
- [ ] GitHub Pages `/RoamEtch/` 子路径加载最新包，控制台无错误。
- [ ] App 模式启动后无 Service Worker 注册或旧缓存。
- [ ] 非 Capacitor 环境自动回退浏览器定位，录制可正常开始和结束。
- [ ] 不安全上下文显示明确提示，加密组队与加密备份入口被禁用。
- [ ] Android 分别验证允许/拒绝通知、允许/拒绝后台定位时的提示与录制行为。
- [ ] Android 真机验证状态栏、顶部卡片和底部 Tab 栏无遮挡。
- [ ] iPhone 验证“使用期间”到“始终”授权、锁屏 10–30 分钟记录与安全区。
- [ ] 免费签名下确认 7 天过期后的重新安装流程。

## 任务三验证清单

本地自动化验证：

- [x] `npm test` 全部通过。
- [x] `npm run build` 保留 manifest、Service Worker 与 Workbox 产物。
- [x] `npm run build:app` 不生成 PWA 产物，HTML 资源路径保持相对路径。
- [x] `npx cap sync android` 与 `npx cap sync ios` 成功，iOS PrivacyInfo 资源仍保留。
- [x] 纯 Web 生产预览启动无控制台错误，Service Worker 正常注册。
- [x] 纯 Web 与 App 模式在普通浏览器中均回退到 `navigator.geolocation`，录制可开始、
  写入点位、停止并清理测试行程。
- [x] App 模式在普通浏览器中不注册 Service Worker、不生成 manifest，也不显示原生提醒。

真机冷启动验收（浏览器自动化不能替代）：

- [ ] 全新安装后完成一次行程，锁屏 10–30 分钟，强制停止并重新打开，确认行程、点位和
      设置仍在；分别记录 Android 与 iPhone 的结果。
- [ ] 在原生壳导出 GPX/GeoJSON/KML、单页 HTML、图片、视频与加密备份，确认系统分享面板、
      保存/分享目标应用与取消行为正确，备份历史不误记为成功。
- [ ] 验证相机拍照、相册选择、语音消息录制与权限拒绝提示；嵌入式相机失败时确认系统相机
      回退可用。
- [ ] 确认首次启动备份提醒只出现一次，关闭后跳转设置页 Data 区块；升级版本后再次出现。
- [ ] 确认清除缓存与应用数据/卸载的区别；只有在真机证明存在数据清理风险后，才考虑加密
      原生快照回退。
- [ ] 复验 Android 状态栏/手势条与 iPhone 刘海/底部安全区，确认顶部卡片和底部 Tab 栏无遮挡。

## Android APK 自动构建

`.github/workflows/android.yml` 只负责 Android APK，不参与 Web/GitHub Pages 发布。工作流
显式使用 Node.js 22、Temurin JDK 21、Android SDK Platform 36 与 Build Tools 36.0.0；
`npm ci` 会先应用背景定位补丁，再构建 `dist-app/` 并执行 `npx cap sync android`。

- 手动触发：Actions → Android APK → Run workflow，默认选择 `debug`。
- 标签触发：推送 `v*` 标签时自动构建 Debug APK，不会尝试读取签名 Secrets。
- Release：仅手动选择 `release` 时构建；缺少任一签名 Secret 会直接失败，不会产出
  未签名包冒充发布包。

Release 签名通过以下 GitHub Actions Secrets 注入：

| Secret | 内容 |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | JKS 密钥库文件的 Base64 内容 |
| `ANDROID_KEYSTORE_PASSWORD` | 密钥库密码 |
| `ANDROID_KEY_ALIAS` | 签名密钥别名 |
| `ANDROID_KEY_PASSWORD` | 签名密钥密码 |

Base64 应编码为单行；Linux/macOS 可用 `base64 -w 0 release.jks` 生成（macOS 使用
`base64 -i release.jks | tr -d '\n'`），再把输出写入 Secret。

工作流把密钥库解码到 runner 临时目录，并通过 `ROAMETCH_KEYSTORE_PATH` 等环境变量交给
Gradle；本地 `android/app/build.gradle` 仅在检测到 `ROAMETCH_KEYSTORE_PATH` 时启用
Release 签名。Debug 构建不读取这些变量。`.jks` 与 `.keystore` 已加入 Android 忽略规则，
密钥库和密码不得提交到仓库。

产物保留 14 天：

- Debug：`roametch-android-debug-<sha>`，文件为 `app-debug.apk`。
- Release：`roametch-android-release-<sha>`，文件为已签名的 `app-release.apk`。

## 任务四验证清单

- [x] 工作流支持 `workflow_dispatch` 与 `v*` 标签触发，Debug 为默认构建类型。
- [x] Node.js 22、JDK 21、Android SDK 36 与 Build Tools 36.0.0 均显式固定。
- [x] Release 签名只通过 Secrets/环境变量注入，密钥库不进入仓库。
- [x] Debug 与 Release 产物分别上传为 Actions artifact。
- [ ] 推送后确认 GitHub Actions 实际完成 Debug APK 构建并下载安装。
- [ ] 配置 Secrets 后手动执行一次 Release，确认签名、安装与版本信息正确。

## 许可

原生壳包含 Capacitor（MIT）与 `@capgo/background-geolocation`（MPL-2.0）。
完整说明和许可证副本见
[`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md) 与
[`THIRD_PARTY_LICENSES/`](../THIRD_PARTY_LICENSES/)。
