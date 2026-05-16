# PromptPop

一个面向 AI 工作流的桌面 Prompt 快速捕获工具。按下全局快捷键，桌面中央会弹出一个轻量输入浮层，输入完成后按 `Enter` 即可复制到系统剪贴板并写入历史记录。

## 当前能力

- 全局快捷键唤起捕获弹窗
- 透明外窗 + 单张暖白圆角卡片的捕获浮层
- `Enter` 复制并关闭
- `Shift + Enter` 换行
- `Esc` 关闭弹窗
- 最近 20 条历史记录
- 主窗口内修改快捷键并检测冲突
- 系统托盘图标与托盘菜单
- 快捷键暂停 / 恢复
- Windows 开机自启动开关
- 主窗口关闭后隐藏到托盘继续运行

## 使用方式

### 捕获弹窗

- 默认快捷键：`Ctrl + Shift + Space`
- 在弹窗内输入 Prompt、想法或下一步指令
- `Enter`：复制到剪贴板并关闭
- `Shift + Enter`：插入换行
- `Esc`：关闭弹窗

### 主窗口

主窗口提供以下操作：

- 查看当前快捷键与运行状态
- 手动打开捕获弹窗
- 录制新的全局快捷键
- 查看最近 5 条历史记录，并支持复制或复用
- 设置：
  - 启动时显示主界面
  - 开机自启动

### 托盘菜单

应用启动后会常驻系统托盘，右键菜单包含：

- `打开 PromptPop`
- `捕获 Prompt`
- `暂停快捷键 / 恢复快捷键`
- `退出应用`

左键点击托盘图标会显示主窗口。

## 开发命令

```bash
# 安装依赖
npm install

# 启动开发环境
npm run tauri:dev

# 构建前端
npm run build

# 检查 Rust 后端
cargo check --manifest-path src-tauri/Cargo.toml

# 打包桌面应用
npm run tauri:build
```

## 技术栈

- 前端：React 18 + TypeScript + Tailwind CSS
- 桌面壳：Tauri 2
- 构建：Vite
- Tauri 插件：
  - Global Shortcut
  - Clipboard Manager
  - Autostart
  - Shell

## 项目结构

```text
PromptPop/
├── src/
│   ├── components/
│   │   ├── MainWindow.tsx       # 主窗口
│   │   └── CaptureWindow.tsx    # 捕获弹窗
│   ├── lib/
│   │   └── promptStorage.ts     # 本地设置与历史记录
│   ├── App.tsx
│   ├── index.css
│   └── main.tsx
├── src-tauri/
│   ├── capabilities/
│   │   └── default.json
│   ├── icons/
│   ├── src/
│   │   └── main.rs              # 托盘、快捷键、窗口控制
│   ├── Cargo.toml
│   └── tauri.conf.json
├── DEVELOPMENT.md
└── README.md
```

## 打包产物

默认打包输出路径：

- 可执行文件：`src-tauri/target/release/promptpop.exe`
- MSI：`src-tauri/target/release/bundle/msi/`
- NSIS：`src-tauri/target/release/bundle/nsis/`

## 当前界面说明

- 捕获浮层顶部仅保留品牌信息：
  - `PromptPop`
  - `最菜灰夫人`
- 输入框作为主视觉中心，尽量占满可用输入区域
- 底部保留快捷键提示，不额外堆叠说明文字

## 备注

- 托盘图标已经针对小尺寸显示做过强化，但最终显示大小仍会受到 Windows 系统托盘槽位和缩放设置影响。
- 开机自启动当前按 Windows 登录后自动启动桌面应用的方式工作。

## License

MIT
