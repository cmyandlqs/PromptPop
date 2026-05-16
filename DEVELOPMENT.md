# PromptPop 开发文档

这份文档描述当前代码结构、运行方式和后续维护注意点。以仓库当前实现为准，不再保留早期的分阶段草稿。

## 产品形态

PromptPop 是一个双窗口 Tauri 桌面应用：

- `main`：设置和历史记录主窗口
- `capture`：全局快捷键唤起的轻量输入浮层

应用常驻系统托盘，关闭主窗口时默认隐藏，不直接退出。

## 当前实现

### 1. 全局快捷键

- 默认快捷键：`Ctrl + Shift + Space`
- 快捷键注册和暂停 / 恢复逻辑在 Rust 后端统一管理
- 前端只负责录制、显示和触发状态同步

相关代码：

- `src/components/MainWindow.tsx`
- `src-tauri/src/main.rs`

### 2. 捕获浮层

- 透明窗口 + 单张暖白圆角卡片
- 顶部只保留品牌名 `PromptPop` 和作者 `最菜灰夫人`
- 输入框占据主体空间
- 底部保留 `Enter / Shift+Enter / Esc` 提示

相关代码：

- `src/components/CaptureWindow.tsx`
- `src/index.css`
- `src-tauri/tauri.conf.json`

### 3. 历史记录与设置

- 最近 20 条历史记录保存在 `localStorage`
- 主窗口展示最近 5 条
- 支持历史复制、复用、清空
- 设置项目前包含：
  - 启动时显示主界面
  - 开机自启动

相关代码：

- `src/lib/promptStorage.ts`
- `src/components/MainWindow.tsx`

### 4. 托盘

系统托盘菜单包含：

- `打开 PromptPop`
- `捕获 Prompt`
- `暂停快捷键 / 恢复快捷键`
- `退出应用`

左键托盘图标会打开主窗口。

相关代码：

- `src-tauri/src/main.rs`
- `src-tauri/icons/`

### 5. 开机自启动

- 使用 `tauri-plugin-autostart`
- 前端通过插件 JS API 查询和切换状态
- 权限声明在 Tauri capability 中

相关代码：

- `package.json`
- `src-tauri/Cargo.toml`
- `src-tauri/capabilities/default.json`
- `src/components/MainWindow.tsx`
- `src-tauri/src/main.rs`

## 运行与构建

### 安装依赖

```bash
npm install
```

### 本地开发

```bash
npm run tauri:dev
```

### 前端构建

```bash
npm run build
```

### Rust 检查

```bash
cargo check --manifest-path src-tauri/Cargo.toml
```

### 桌面打包

```bash
npm run tauri:build
```

## 打包输出

- EXE：`src-tauri/target/release/promptpop.exe`
- MSI：`src-tauri/target/release/bundle/msi/`
- NSIS：`src-tauri/target/release/bundle/nsis/`

## 目录说明

```text
src/
  components/
    MainWindow.tsx
    CaptureWindow.tsx
  lib/
    promptStorage.ts
  App.tsx
  index.css

src-tauri/
  src/
    main.rs
  capabilities/
    default.json
  icons/
  tauri.conf.json
  Cargo.toml
```

## 最近一次实现重点

当前仓库已经完成以下关键收口：

- 托盘菜单与托盘常驻
- 快捷键后端化管理
- 捕获浮层视觉精简
- 透明背景图标重制
- 开机自启动开关
- 主窗口滚动与设置区可见性修复

## 维护注意事项

1. 修改快捷键逻辑时，优先改 Rust 后端，不要重新把注册逻辑拆回前端。
2. 修改捕获浮层尺寸时，注意同时检查：
   - `CaptureWindow.tsx`
   - `tauri.conf.json`
   - 透明外窗与卡片边界关系
3. 修改图标后，需要重新生成整套 Tauri 图标：

```bash
npm exec tauri icon -- ./src-tauri/icons/icon.svg
```

4. 如果 `tauri build` 失败，先检查是否有正在运行的 `promptpop.exe` 占用了发布产物。
5. 开机自启动属于真实系统行为，代码构建通过不等于桌面会话里已经人工验完；改这部分后，最好在本机登录态下再手动确认一次。
