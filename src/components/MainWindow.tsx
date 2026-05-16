import { useState, useEffect, useCallback, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { emitTo, listen } from "@tauri-apps/api/event";
import { disable as disableAutostart, enable as enableAutostart, isEnabled as isAutostartEnabled } from "@tauri-apps/plugin-autostart";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import {
  clearHistory,
  DEFAULT_HOTKEY,
  type HistoryItem,
  HOTKEY_STATE_EVENT,
  HISTORY_UPDATED_EVENT,
  PREFILL_CAPTURE_EVENT,
  readHistory,
  readSettings,
  writeSettings,
} from "../lib/promptStorage";

type HotkeyStatus = "已启用" | "快捷键冲突" | "已暂停" | "未设置";
type RecordingStatus = "idle" | "recording" | "checking" | "invalid" | "conflict" | "success";
type HotkeyRuntimeStatus = "enabled" | "paused" | "conflict";

interface HotkeyStatePayload {
  hotkey: string;
  paused: boolean;
  status: HotkeyRuntimeStatus;
}

const formatHotkey = (keys: string[]): string => {
  return keys.join(" + ");
};

const mapHotkeyStatus = (status: HotkeyRuntimeStatus): HotkeyStatus => {
  switch (status) {
    case "enabled":
      return "已启用";
    case "paused":
      return "已暂停";
    case "conflict":
      return "快捷键冲突";
    default:
      return "未设置";
  }
};

export function MainWindow() {
  const [hotkey, setHotkey] = useState(DEFAULT_HOTKEY);
  const [hotkeyStatus, setHotkeyStatus] = useState<HotkeyStatus>("已启用");
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingStatus, setRecordingStatus] = useState<RecordingStatus>("idle");
  const [recordedKeys, setRecordedKeys] = useState<string[]>([]);
  const [errorMessage, setErrorMessage] = useState("");
  const [showOnLaunch, setShowOnLaunch] = useState(true);
  const [launchAtLogin, setLaunchAtLogin] = useState(false);
  const [isAutostartLoading, setIsAutostartLoading] = useState(true);
  const recordingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recordingContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let mounted = true;
    let unlistenHistory: (() => void) | undefined;
    let unlistenHotkeyState: (() => void) | undefined;

    const applyHotkeyState = (state: HotkeyStatePayload) => {
      if (!mounted) {
        return;
      }

      setHotkey(state.hotkey);
      setHotkeyStatus(mapHotkeyStatus(state.status));
    };

    const initialize = async () => {
      const settings = readSettings();

      if (!mounted) {
        return;
      }

      setHistory(readHistory().slice(0, 5));
      setShowOnLaunch(settings.showOnLaunch);
      applyHotkeyState(await invoke<HotkeyStatePayload>("sync_hotkey", { hotkey: settings.hotkey }));

      try {
        setLaunchAtLogin(await isAutostartEnabled());
      } catch (error) {
        console.error("Autostart status load failed:", error);
        setLaunchAtLogin(false);
      } finally {
        setIsAutostartLoading(false);
      }

      if (!settings.showOnLaunch) {
        await invoke("hide_main_window");
      }

      unlistenHistory = await listen(HISTORY_UPDATED_EVENT, () => {
        setHistory(readHistory().slice(0, 5));
      });

      unlistenHotkeyState = await listen<HotkeyStatePayload>(HOTKEY_STATE_EVENT, (event) => {
        applyHotkeyState(event.payload);
      });
    };

    void initialize();

    return () => {
      mounted = false;
      void unlistenHistory?.();
      void unlistenHotkeyState?.();
      if (recordingTimeoutRef.current) {
        clearTimeout(recordingTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (isRecording) {
      recordingContainerRef.current?.focus();
    }
  }, [isRecording]);

  const openCaptureWindow = async () => {
    await invoke("show_capture_window");
  };

  const handleCaptureNow = () => {
    openCaptureWindow();
  };

  const handleChangeHotkey = () => {
    setIsRecording(true);
    setRecordingStatus("recording");
    setRecordedKeys([]);
    setErrorMessage("");
  };

  const cancelRecording = () => {
    setIsRecording(false);
    setRecordingStatus("idle");
    setRecordedKeys([]);
    setErrorMessage("");
    if (recordingTimeoutRef.current) {
      clearTimeout(recordingTimeoutRef.current);
      recordingTimeoutRef.current = null;
    }
  };

  const validateHotkey = (keys: string[]): { valid: boolean; error?: string } => {
    if (keys.length < 2) {
      return { valid: false, error: "快捷键必须包含至少一个修饰键（Ctrl / Alt / Shift）和一个主键" };
    }

    const hasModifier = keys.some(k => ["Ctrl", "Alt", "Shift", "Meta"].includes(k));
    if (!hasModifier) {
      return { valid: false, error: "快捷键必须包含至少一个修饰键（Ctrl / Alt / Shift）" };
    }

    const hasMainKey = keys.some(k => !["Ctrl", "Alt", "Shift", "Meta"].includes(k));
    if (!hasMainKey) {
      return { valid: false, error: "快捷键必须包含一个主键（如 Space、P、Enter 等）" };
    }

    return { valid: true };
  };

  const processHotkey = async (keys: string[]) => {
    const validation = validateHotkey(keys);
    if (!validation.valid) {
      setRecordingStatus("invalid");
      setErrorMessage(validation.error || "快捷键格式不正确");

      recordingTimeoutRef.current = setTimeout(() => {
        setRecordingStatus("recording");
        setErrorMessage("");
        setRecordedKeys([]);
      }, 2000);
      return;
    }

    setRecordingStatus("checking");

    const newHotkey = formatHotkey(keys);

    try {
      const state = await invoke<HotkeyStatePayload>("set_hotkey", { hotkey: newHotkey });
      setHotkey(state.hotkey);
      setHotkeyStatus(mapHotkeyStatus(state.status));
      writeSettings({ hotkey: newHotkey, showOnLaunch });
      setRecordingStatus("success");

      recordingTimeoutRef.current = setTimeout(() => {
        cancelRecording();
      }, 1500);

    } catch (error) {
      console.error("Registration failed:", error);

      setRecordingStatus("conflict");
      setErrorMessage("该快捷键可能已被其他应用或系统占用，请换一个");
      const state = await invoke<HotkeyStatePayload>("get_hotkey_state");
      setHotkey(state.hotkey);
      setHotkeyStatus(mapHotkeyStatus(state.status));

      recordingTimeoutRef.current = setTimeout(() => {
        setRecordingStatus("recording");
        setErrorMessage("");
        setRecordedKeys([]);
      }, 3000);
    }
  };

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (!isRecording) return;

    e.preventDefault();
    e.stopPropagation();

    if (e.key === "Escape") {
      cancelRecording();
      return;
    }

    if (e.repeat) return;

    const keys: string[] = [];
    if (e.ctrlKey) keys.push("Ctrl");
    if (e.shiftKey) keys.push("Shift");
    if (e.altKey) keys.push("Alt");
    if (e.metaKey) keys.push("Meta");

    let key = e.key;
    if (key === " ") key = "Space";
    else if (key.startsWith("Arrow")) key = key.replace("Arrow", "");
    else if (key.startsWith("Digit")) key = key.replace("Digit", "");
    else if (key.length === 1) key = key.toUpperCase();

    if (!["Control", "Shift", "Alt", "Meta"].includes(key) && !keys.includes(key)) {
      keys.push(key);
    }

    setRecordedKeys(keys);

    if (keys.length >= 2) {
      void processHotkey(keys);
    } else if (keys.length === 1) {
      setRecordingStatus("invalid");
      setErrorMessage(`${keys[0]} 不能单独作为快捷键，请使用 Ctrl / Alt / Shift 组合键`);

      recordingTimeoutRef.current = setTimeout(() => {
        setRecordingStatus("recording");
        setErrorMessage("");
        setRecordedKeys([]);
      }, 1500);
    }
  }, [isRecording]);

  const handleClearHistory = () => {
    clearHistory();
    setHistory([]);
  };

  const handleCopyHistory = async (content: string) => {
    try {
      await writeText(content);
    } catch (error) {
      console.error("Copy failed:", error);
    }
  };

  const handleUseHistory = async (content: string) => {
    await emitTo("capture", PREFILL_CAPTURE_EVENT, { content });
    await openCaptureWindow();
  };

  const handleToggleAutostart = async () => {
    const nextValue = !launchAtLogin;
    setIsAutostartLoading(true);

    try {
      if (nextValue) {
        await enableAutostart();
      } else {
        await disableAutostart();
      }
      setLaunchAtLogin(nextValue);
    } catch (error) {
      console.error("Autostart update failed:", error);
      setLaunchAtLogin(await isAutostartEnabled());
    } finally {
      setIsAutostartLoading(false);
    }
  };

  const getStatusColor = () => {
    switch (hotkeyStatus) {
      case "已启用":
        return "bg-green-500";
      case "快捷键冲突":
        return "bg-orange-500";
      case "已暂停":
        return "bg-gray-400";
      default:
        return "bg-gray-400";
    }
  };

  const getStatusTextClass = () => {
    switch (hotkeyStatus) {
      case "已启用":
        return "text-green-600";
      case "快捷键冲突":
        return "text-orange-600";
      case "已暂停":
        return "text-gray-500";
      default:
        return "text-gray-500";
    }
  };

  const getRecordingStatusMessage = () => {
    switch (recordingStatus) {
      case "recording":
        return "正在录制快捷键，请按新的组合键...";
      case "checking":
        return "正在检测快捷键是否可用...";
      case "invalid":
        return errorMessage;
      case "conflict":
        return errorMessage;
      case "success":
        return `快捷键已更新为 ${recordedKeys.join(" + ")}`;
      default:
        return "";
    }
  };

  const getRecordingStatusIcon = () => {
    switch (recordingStatus) {
      case "checking":
        return "⏳";
      case "invalid":
      case "conflict":
        return "⚠️";
      case "success":
        return "✅";
      default:
        return "⌨️";
    }
  };

  return (
    <div
      ref={recordingContainerRef}
      className="h-screen overflow-y-auto bg-claude-bg p-6"
      onKeyDown={isRecording ? handleKeyDown : undefined}
      tabIndex={isRecording ? 0 : -1}
    >
      <div className="mx-auto max-w-md space-y-5 pb-6">
        {/* Header */}
        <div className="text-center">
          <h1 className="text-2xl font-semibold text-claude-text mb-1">
            PromptPop
          </h1>
          <p className="text-sm text-claude-textSecondary">
            AI 工作流中的 Prompt 快速捕获工具
          </p>
        </div>

        {/* Status Card */}
        <div className="bg-claude-surface rounded-xl border border-claude-border p-4 shadow-sm">
          <h2 className="text-xs font-medium text-claude-textSecondary mb-3">
            状态
          </h2>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm text-claude-text">应用状态</span>
              <div className="flex items-center gap-2">
                <span className={`w-2 h-2 rounded-full ${getStatusColor()}`} />
                <span className="text-sm text-claude-text">运行中</span>
              </div>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm text-claude-text">快捷键</span>
              <span className="text-sm font-mono text-claude-text">{hotkey}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm text-claude-text">状态</span>
              <span className={`text-sm ${getStatusTextClass()}`}>
                {hotkeyStatus}
              </span>
            </div>
          </div>
          {hotkeyStatus === "快捷键冲突" && !isRecording && (
            <p className="mt-3 text-xs text-orange-600 bg-orange-50 p-2 rounded-lg leading-relaxed">
              当前快捷键可能已被其他应用或系统占用，请更换一个快捷键。
            </p>
          )}
        </div>

        {/* Quick Actions */}
        <div className="bg-claude-surface rounded-xl border border-claude-border p-4 shadow-sm">
          <h2 className="text-xs font-medium text-claude-textSecondary mb-3">
            快速操作
          </h2>
          <div className="space-y-2">
            <button
              onClick={handleCaptureNow}
              disabled={isRecording}
              className="w-full py-2.5 px-4 rounded-lg bg-claude-orange text-white text-sm font-medium hover:bg-claude-orangeLight transition-colors disabled:opacity-50"
            >
              立即捕获
            </button>
            <button
              onClick={isRecording ? cancelRecording : handleChangeHotkey}
              className="w-full py-2.5 px-4 rounded-lg border border-claude-border text-claude-text text-sm font-medium hover:bg-claude-bg transition-colors"
            >
              {isRecording ? "取消录制 (Esc)" : "修改快捷键"}
            </button>
          </div>
        </div>

        {/* Recording State */}
        {isRecording && (
          <div className={`bg-claude-surface rounded-xl border transition-colors ${
            recordingStatus === "invalid" || recordingStatus === "conflict"
              ? "border-orange-300 bg-orange-50/50"
              : "border-claude-border"
          } p-4 shadow-sm`}>
            <div className="text-center space-y-3">
              <div className="flex items-center justify-center gap-2">
                <span className="text-lg">{getRecordingStatusIcon()}</span>
                <p className="text-sm text-claude-text font-medium">
                  {getRecordingStatusMessage()}
                </p>
              </div>

              {recordingStatus === "recording" && (
                <>
                  <div className="h-px bg-claude-border" />
                  <p className="text-xs text-claude-textSecondary">
                    例如：Ctrl + Alt + P
                  </p>
                  <p className="text-xs text-claude-textSecondary">
                    按 Esc 取消
                  </p>
                </>
              )}

              {recordedKeys.length > 0 && recordingStatus === "recording" && (
                <p className="text-lg font-mono text-claude-orange py-2">
                  {recordedKeys.join(" + ")}
                </p>
              )}

              {(recordingStatus === "invalid" || recordingStatus === "conflict") && (
                <p className="text-xs text-orange-600">
                  请继续按新的组合键，或按 Esc 取消
                </p>
              )}
            </div>
          </div>
        )}

        {/* Settings */}
        {!isRecording && (
          <div className="bg-claude-surface rounded-xl border border-claude-border p-4 shadow-sm">
            <h2 className="text-xs font-medium text-claude-textSecondary mb-3">
              设置
            </h2>
            <div className="space-y-3">
              <label className="flex items-center justify-between cursor-pointer">
                <span className="text-sm text-claude-text">启动时显示主界面</span>
                <button
                  onClick={() => {
                    const newValue = !showOnLaunch;
                    setShowOnLaunch(newValue);
                    writeSettings({ hotkey, showOnLaunch: newValue });
                  }}
                  className={`w-10 h-6 rounded-full transition-colors ${
                    showOnLaunch ? "bg-claude-orange" : "bg-gray-300"
                  }`}
                >
                  <div
                    className={`w-4 h-4 bg-white rounded-full transition-transform ${
                      showOnLaunch ? "translate-x-6" : "translate-x-1"
                    }`}
                  />
                </button>
              </label>

              <label className="flex items-center justify-between cursor-pointer">
                <div>
                  <span className="text-sm text-claude-text">开机自启动</span>
                  <p className="mt-1 text-xs text-claude-textSecondary">
                    Windows 登录后自动启动 PromptPop
                  </p>
                </div>
                <button
                  onClick={() => void handleToggleAutostart()}
                  disabled={isAutostartLoading}
                  className={`w-10 h-6 rounded-full transition-colors disabled:opacity-60 ${
                    launchAtLogin ? "bg-claude-orange" : "bg-gray-300"
                  }`}
                >
                  <div
                    className={`w-4 h-4 bg-white rounded-full transition-transform ${
                      launchAtLogin ? "translate-x-6" : "translate-x-1"
                    }`}
                  />
                </button>
              </label>
            </div>
          </div>
        )}

        {/* Recent Prompts */}
        {history.length > 0 && !isRecording && (
          <div className="bg-claude-surface rounded-xl border border-claude-border p-4 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-xs font-medium text-claude-textSecondary">
                最近记录
              </h2>
              <button
                onClick={handleClearHistory}
                className="text-xs text-claude-textSecondary hover:text-claude-text"
              >
                清空历史
              </button>
            </div>
            <div className="space-y-2">
              {history.map((item) => (
                <div
                  key={item.id}
                  className="flex items-start gap-2 p-2 rounded-lg hover:bg-claude-bg transition-colors group"
                >
                  <p className="flex-1 text-sm text-claude-text line-clamp-2">
                    {item.content}
                  </p>
                  <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button
                      onClick={() => handleUseHistory(item.content)}
                      className="p-1 rounded hover:bg-claude-border text-xs text-claude-textSecondary"
                      title="使用"
                    >
                      ✎
                    </button>
                    <button
                      onClick={() => handleCopyHistory(item.content)}
                      className="p-1 rounded hover:bg-claude-border text-xs text-claude-textSecondary"
                      title="复制"
                    >
                      ⧉
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Footer */}
        {!isRecording && (
          <div className="text-center">
            <p className="text-xs text-claude-textSecondary">
              按 {hotkey} 捕获 Prompt
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
