import { useState, useEffect, useRef } from "react";
import { emitTo, listen } from "@tauri-apps/api/event";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { invoke } from "@tauri-apps/api/core";
import {
  HISTORY_UPDATED_EVENT,
  PREFILL_CAPTURE_EVENT,
  saveHistoryItem,
} from "../lib/promptStorage";

export function CaptureWindow() {
  const [input, setInput] = useState("");
  const [copied, setCopied] = useState(false);
  const [emptyWarning, setEmptyWarning] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let unlistenFocus: (() => void) | undefined;
    let unlistenPrefill: (() => void) | undefined;

    const focusInput = () => {
      const textarea = inputRef.current;
      if (!textarea) {
        return;
      }

      textarea.focus();
      const cursorPosition = textarea.value.length;
      textarea.setSelectionRange(cursorPosition, cursorPosition);
    };

    const initialize = async () => {
      focusInput();

      unlistenFocus = await listen("focus-input", () => {
        focusInput();
      });

      unlistenPrefill = await listen<{ content: string }>(PREFILL_CAPTURE_EVENT, (event) => {
        setInput(event.payload.content);
        focusInput();
      });
    };

    void initialize();

    return () => {
      void unlistenFocus?.();
      void unlistenPrefill?.();
    };
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleCopy();
    } else if (e.key === "Escape") {
      handleClose();
    }
  };

  const handleCopy = async () => {
    if (!input.trim()) {
      setEmptyWarning(true);
      // 轻微摇晃输入框效果
      const textarea = inputRef.current;
      if (textarea) {
        textarea.style.transform = "translateX(-4px)";
        setTimeout(() => {
          textarea.style.transform = "translateX(4px)";
          setTimeout(() => {
            textarea.style.transform = "translateX(0)";
          }, 50);
        }, 50);
      }
      setTimeout(() => setEmptyWarning(false), 500);
      return;
    }

    try {
      await writeText(input);
      setCopied(true);

      saveHistoryItem(input);
      await emitTo("main", HISTORY_UPDATED_EVENT);

      setTimeout(() => setCopied(false), 200);
      setTimeout(() => handleClose(), 100);
    } catch (error) {
      console.error("Copy failed:", error);
    }
  };

  const handleClose = async () => {
    await invoke("hide_capture_window");
    setInput("");
    setCopied(false);
    setEmptyWarning(false);
  };

  return (
    <div className="flex h-full w-full select-none items-stretch justify-center overflow-hidden bg-transparent p-3">
      <div className="flex h-full w-full flex-col overflow-hidden rounded-[20px] bg-[rgba(251,249,245,0.98)] shadow-[0_28px_64px_-34px_rgba(28,25,23,0.34),0_16px_28px_-24px_rgba(28,25,23,0.18)] backdrop-blur-xl">
        <div className="flex items-center justify-between gap-3 px-4 pt-3 pb-2">
          <div className="min-w-0">
            <h1 className="text-[13px] font-medium tracking-[0.01em] text-claude-text">
              PromptPop
            </h1>
            <p className="mt-0.5 text-[11px] leading-4 text-[#9A9085]">
              最菜灰夫人
            </p>
          </div>
          <button
            onClick={handleClose}
            className="mt-0.5 inline-flex h-7 w-7 items-center justify-center rounded-full text-sm leading-none text-[#9B948A] transition-colors hover:bg-white/70 hover:text-claude-text"
            aria-label="关闭"
          >
            ✕
          </button>
        </div>

        <div className="min-h-0 flex-1 px-4 pb-2.5">
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="输入你的 Prompt、想法或下一步指令..."
            className="h-full min-h-0 w-full resize-none rounded-[15px] border border-[#EEE7DE] bg-white px-4 py-3 text-[15px] leading-6 text-claude-text shadow-[inset_0_1px_0_rgba(255,255,255,0.78)] outline-none transition-[border-color,box-shadow,transform] placeholder:text-[#A8A097] focus:border-[#E8D8C1] focus:ring-4 focus:ring-[#F5E8D3]/65"
          />
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-[#F1ECE5] px-4 py-2.5">
          <p className="text-[11px] leading-5 text-[#958C81]">
            Enter 复制并关闭 · Shift+Enter 换行 · Esc 关闭
          </p>
          <div className="flex min-w-[56px] items-center justify-end gap-2 text-[11px]">
            {emptyWarning && (
              <span className="font-medium text-orange-500">请输入内容</span>
            )}
            {copied && (
              <span className="font-medium text-claude-orange">已复制</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
