"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
import {
  Camera,
  Barcode,
  X,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Volume2,
  RefreshCw,
} from "lucide-react";
import { createClient } from "@/utils/supabase/client";
import {
  checkExistingFlagAttendance,
  recordFlagAttendance,
} from "@/services/flagAttendanceService";

interface FlagScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  ceremonyType: "Flag Raising" | "Flag Lowering";
  onScanSuccess?: () => void;
}

type ScanMode = "hardware" | "camera";

// Audio feedback helper (plays a quick check-in beep)
function playBeep(success = true) {
  try {
    const ctx = new (
      window.AudioContext || (window as any).webkitAudioContext
    )();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = success ? "sine" : "sawtooth";
    osc.frequency.setValueAtTime(success ? 880 : 300, ctx.currentTime); // High pitch or low buzz
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.2);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.2);
  } catch (e) {
    // Audio might be blocked until user interacts
  }
}

export function FlagScannerModal({
  isOpen,
  onClose,
  ceremonyType,
  onScanSuccess,
}: FlagScannerModalProps) {
  // Device detection: default to camera on mobile, barcode reader on computer
  const [activeTab, setActiveTab] = useState<ScanMode>("hardware");
  const [isProcessing, setIsProcessing] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
    subtext?: string;
  } | null>(null);

  // Hardware Scanner State
  const [barcodeInput, setBarcodeInput] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const hardwareBuffer = useRef<string>("");
  const lastKeyTime = useRef<number>(0);

  // Camera Scanner Reference
  const qrScannerRef = useRef<any>(null);
  const isScannerRunning = useRef(false);

  // 1. Automatic Device Detection
  useEffect(() => {
    if (typeof window !== "undefined") {
      const userAgent =
        navigator.userAgent || navigator.vendor || (window as any).opera;
      const isMobile =
        /android|iphone|ipad|ipod|blackberry|iemobile|opera mini/i.test(
          userAgent.toLowerCase(),
        ) ||
        (navigator.maxTouchPoints > 1 && window.innerWidth < 768);

      setActiveTab(isMobile ? "camera" : "hardware");
    }
  }, [isOpen]);

  // Keep focus on input for Hardware USB Scanner
  useEffect(() => {
    if (isOpen && activeTab === "hardware") {
      setTimeout(() => inputRef.current?.focus(), 150);
    }
  }, [isOpen, activeTab]);

  // 2. Attendance Processing Logic
  const handleProcessScan = useCallback(
    async (scannedCode: string) => {
      const code = scannedCode.trim();
      if (!code || isProcessing) return;

      setIsProcessing(true);
      setFeedback(null);

      try {
        const supabase = createClient();
        const today = new Date().toISOString().split("T")[0];
        const currentTime = new Date().toTimeString().split(" ")[0];

        // 1. Look up user by code
        const { data: user, error: userErr } = await supabase
          .from("users")
          .select("*")
          .eq("code", code)
          .maybeSingle();

        if (userErr || !user) {
          playBeep(false);
          setFeedback({
            type: "error",
            message: "User Not Found",
            subtext: `No profile matches barcode: ${code}`,
          });
          return;
        }

        // 2. Check if already scanned today
        const existing = await checkExistingFlagAttendance(
          user.id,
          ceremonyType,
          today,
        );

        if (existing) {
          playBeep(false);
          setFeedback({
            type: "error",
            message: "Already Scanned",
            subtext: `${user.fullname} has already logged for today's ${ceremonyType}.`,
          });
          return;
        }

        // 3. Determine Status (On Time / Late / Present)
        let status = "Present";
        const [hours, mins] = currentTime.split(":").map(Number);
        if (
          ceremonyType === "Flag Raising" &&
          (hours > 8 || (hours === 8 && mins > 0))
        ) {
          status = "Late";
        }

        // 4. Record attendance
        await recordFlagAttendance({
          client_id: user.id,
          code: user.code,
          ceremony_type: ceremonyType,
          status: status,
          scan_date: today,
          scan_time: currentTime,
        });

        playBeep(true);
        setFeedback({
          type: "success",
          message: `${user.fullname}`,
          subtext: `${user.office || "BFAR"} • Marked as ${status}`,
        });

        onScanSuccess?.();
      } catch (err: any) {
        playBeep(false);
        setFeedback({
          type: "error",
          message: "Scan Failed",
          subtext: err.message || "An unexpected error occurred.",
        });
      } finally {
        setIsProcessing(false);
        setBarcodeInput("");
        if (activeTab === "hardware") {
          setTimeout(() => inputRef.current?.focus(), 100);
        }
      }
    },
    [ceremonyType, isProcessing, activeTab, onScanSuccess],
  );

  // 3. Hardware USB Scanner Listener (HID rapid keystrokes)
  useEffect(() => {
    if (!isOpen || activeTab !== "hardware") return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't intercept if user is typing elsewhere
      if (
        document.activeElement &&
        document.activeElement.tagName === "INPUT" &&
        document.activeElement !== inputRef.current
      ) {
        return;
      }

      const now = Date.now();
      const diff = now - lastKeyTime.current;
      lastKeyTime.current = now;

      // Barcode scanners usually fire keys within 50ms of each other
      if (e.key === "Enter") {
        if (hardwareBuffer.current.length > 2) {
          e.preventDefault();
          handleProcessScan(hardwareBuffer.current);
          hardwareBuffer.current = "";
        }
      } else if (e.key.length === 1) {
        if (diff > 100) {
          // If typed slowly, reset buffer
          hardwareBuffer.current = e.key;
        } else {
          hardwareBuffer.current += e.key;
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, activeTab, handleProcessScan]);

  // 4. Camera Scanner Lifecycle (Html5Qrcode)
  useEffect(() => {
    if (!isOpen || activeTab !== "camera") {
      stopCameraScanner();
      return;
    }

    let isMounted = true;

    const startScanner = async () => {
      try {
        const { Html5Qrcode } = await import("html5-qrcode");
        if (!isMounted) return;

        const scannerId = "reader-element";
        const scanner = new Html5Qrcode(scannerId);
        qrScannerRef.current = scanner;

        const config = {
          fps: 10,
          qrbox: { width: 250, height: 250 },
          aspectRatio: 1.0,
        };

        await scanner.start(
          { facingMode: "environment" }, // Back camera on mobile
          config,
          (decodedText) => {
            if (!isProcessing) {
              handleProcessScan(decodedText);
            }
          },
          undefined,
        );
        isScannerRunning.current = true;
      } catch (err) {
        console.warn("Camera start error:", err);
      }
    };

    startScanner();

    return () => {
      isMounted = false;
      stopCameraScanner();
    };
  }, [isOpen, activeTab, handleProcessScan]);

  const stopCameraScanner = async () => {
    if (qrScannerRef.current && isScannerRunning.current) {
      try {
        await qrScannerRef.current.stop();
        qrScannerRef.current.clear();
      } catch (err) {
        // Ignored
      }
      isScannerRunning.current = false;
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-card border border-border w-full max-w-lg rounded-xl shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <div>
            <h2 className="text-lg font-bold text-foreground">
              Scan Flag Attendance
            </h2>
            <p className="text-xs text-muted-foreground">
              {ceremonyType} • Today's Session
            </p>
          </div>
          <button
            onClick={() => {
              stopCameraScanner();
              onClose();
            }}
            className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary cursor-pointer transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Selection */}
        <div className="flex p-2 bg-secondary/30 border-b border-border gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("hardware")}
            className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-semibold transition cursor-pointer ${
              activeTab === "hardware"
                ? "bg-primary text-primary-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground hover:bg-secondary"
            }`}
          >
            <Barcode className="w-4 h-4" />
            Barcode Gun (Computer)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("camera")}
            className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-semibold transition cursor-pointer ${
              activeTab === "camera"
                ? "bg-primary text-primary-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground hover:bg-secondary"
            }`}
          >
            <Camera className="w-4 h-4" />
            Phone / Camera
          </button>
        </div>

        {/* Scanner Body */}
        <div className="p-5 flex flex-col items-center justify-center min-h-[300px]">
          {activeTab === "hardware" ? (
            /* Mode 1: USB / Hardware Scanner Input */
            <div className="w-full flex flex-col items-center text-center space-y-4">
              <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center text-primary">
                <Barcode className="w-8 h-8 animate-pulse" />
              </div>

              <div>
                <h3 className="font-semibold text-foreground text-sm">
                  Ready to Scan Barcode
                </h3>
                <p className="text-xs text-muted-foreground max-w-xs mt-1">
                  Point your USB/Bluetooth handheld barcode scanner at the ID
                  and pull the trigger.
                </p>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleProcessScan(barcodeInput);
                }}
                className="w-full max-w-xs flex gap-2"
              >
                <input
                  ref={inputRef}
                  type="text"
                  placeholder="Scan or enter code..."
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  disabled={isProcessing}
                  className="flex-1 bg-secondary border border-border rounded-md px-3 py-2 text-sm text-foreground focus:ring-2 focus:ring-primary outline-none"
                  autoFocus
                />
                <button
                  type="submit"
                  disabled={isProcessing || !barcodeInput.trim()}
                  className="bg-primary text-primary-foreground px-4 py-2 rounded-md text-xs font-semibold hover:bg-primary/90 disabled:opacity-50 cursor-pointer"
                >
                  Enter
                </button>
              </form>
            </div>
          ) : (
            /* Mode 2: Camera Scanner */
            <div className="w-full flex flex-col items-center">
              <div
                id="reader-element"
                className="w-full max-w-[320px] aspect-square rounded-lg overflow-hidden border border-border bg-black"
              />
              <p className="text-xs text-muted-foreground mt-3 text-center">
                Align the barcode or QR code inside the viewfinder
              </p>
            </div>
          )}

          {/* Processing Indicator */}
          {isProcessing && (
            <div className="mt-4 flex items-center gap-2 text-primary text-xs font-medium">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Verifying and recording attendance...</span>
            </div>
          )}

          {/* Feedback Display */}
          {feedback && !isProcessing && (
            <div
              className={`w-full mt-4 p-3.5 rounded-lg border flex items-start gap-3 transition-all ${
                feedback.type === "success"
                  ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
                  : "bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400"
              }`}
            >
              {feedback.type === "success" ? (
                <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
              )}
              <div className="flex-1 min-w-0">
                <p className="text-sm font-bold leading-tight">
                  {feedback.message}
                </p>
                {feedback.subtext && (
                  <p className="text-xs opacity-90 mt-0.5 font-medium truncate">
                    {feedback.subtext}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-border bg-secondary/20 flex justify-end">
          <button
            type="button"
            onClick={() => {
              stopCameraScanner();
              onClose();
            }}
            className="px-4 py-2 rounded-md bg-secondary text-foreground text-xs font-semibold hover:bg-secondary/80 transition cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
