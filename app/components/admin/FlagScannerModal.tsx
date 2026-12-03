"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
import {
  Camera,
  Barcode,
  X,
  CheckCircle2,
  AlertCircle,
  Loader2,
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

export function FlagScannerModal({
  isOpen,
  onClose,
  ceremonyType,
  onScanSuccess,
}: FlagScannerModalProps) {
  const [activeTab, setActiveTab] = useState<"hardware" | "camera">("hardware");
  const [isProcessing, setIsProcessing] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
    subtext?: string;
  } | null>(null);

  // Hardware Scanner State
  const [barcodeInput, setBarcodeInput] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  // Camera Elements
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animationFrameId = useRef<number | null>(null);

  // 1. Auto-detect Phone vs Computer
  useEffect(() => {
    if (typeof window !== "undefined") {
      const isMobile =
        /android|iphone|ipad|ipod/i.test(navigator.userAgent) ||
        (navigator.maxTouchPoints > 1 && window.innerWidth < 768);
      setActiveTab(isMobile ? "camera" : "hardware");
    }
  }, [isOpen]);

  // Keep input focused when in Hardware mode
  useEffect(() => {
    if (isOpen && activeTab === "hardware") {
      setTimeout(() => inputRef.current?.focus(), 150);
    }
  }, [isOpen, activeTab]);

  // 2. Attendance Processor
  const handleProcessScan = useCallback(
    async (code: string) => {
      const cleanCode = code.trim();
      if (!cleanCode || isProcessing) return;

      setIsProcessing(true);
      setFeedback(null);

      try {
        const supabase = createClient();
        const today = new Date().toISOString().split("T")[0];
        const currentTime = new Date().toTimeString().split(" ")[0];

        const { data: user, error: userErr } = await supabase
          .from("users")
          .select("*")
          .eq("code", cleanCode)
          .maybeSingle();

        if (userErr || !user) {
          setFeedback({
            type: "error",
            message: "User Not Found",
            subtext: `No profile matches barcode: ${cleanCode}`,
          });
          return;
        }

        const existing = await checkExistingFlagAttendance(
          user.id,
          ceremonyType,
          today
        );

        if (existing) {
          setFeedback({
            type: "error",
            message: "Already Scanned",
            subtext: `${user.fullname} has already logged for today's ${ceremonyType}.`,
          });
          return;
        }

        let status = "Present";
        const [hours, mins] = currentTime.split(":").map(Number);
        if (
          ceremonyType === "Flag Raising" &&
          (hours > 8 || (hours === 8 && mins > 0))
        ) {
          status = "Late";
        }

        await recordFlagAttendance({
          client_id: user.id,
          code: user.code,
          ceremony_type: ceremonyType,
          status: status,
          scan_date: today,
          scan_time: currentTime,
        });

        setFeedback({
          type: "success",
          message: `${user.fullname}`,
          subtext: `${user.office || "BFAR"} • Marked as ${status}`,
        });

        onScanSuccess?.();
      } catch (err: any) {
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
    [ceremonyType, isProcessing, activeTab, onScanSuccess]
  );

  // 3. Fast Native Barcode Detection Loop (No external libraries)
  useEffect(() => {
    if (!isOpen || activeTab !== "camera") {
      stopCamera();
      return;
    }

    let isRunning = true;

    const startNativeCamera = async () => {
      try {
        if (!("BarcodeDetector" in window)) {
          throw new Error(
            "Native BarcodeDetector is not supported in this browser. Please use Chrome on Android or enable Barcode Detection in Safari Advanced Settings."
          );
        }

        // @ts-ignore - native browser API
        const detector = new window.BarcodeDetector({
          formats: ["code_128", "code_39", "ean_13", "upc_a", "qr_code"],
        });

        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });

        streamRef.current = stream;

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();

          // 60fps Native Loop
          const renderLoop = async () => {
            if (!isRunning) return;

            if (
              videoRef.current &&
              videoRef.current.readyState >= 2 &&
              !isProcessing
            ) {
              try {
                const barcodes = await detector.detect(videoRef.current);
                if (barcodes.length > 0 && barcodes[0].rawValue) {
                  handleProcessScan(barcodes[0].rawValue);
                  // Cooldown pause so it doesn't duplicate
                  await new Promise((res) => setTimeout(res, 1000));
                }
              } catch (e) {
                // Drop frame silently
              }
            }

            if (isRunning) {
              animationFrameId.current = requestAnimationFrame(renderLoop);
            }
          };

          renderLoop();
        }
      } catch (err: any) {
        console.error("Camera start error:", err);
        setFeedback({
          type: "error",
          message: "Camera Notice",
          subtext: err.message || "Failed to initialize camera.",
        });
      }
    };

    startNativeCamera();

    return () => {
      isRunning = false;
      stopCamera();
    };
  }, [isOpen, activeTab, isProcessing, handleProcessScan]);

  const stopCamera = () => {
    if (animationFrameId.current) {
      cancelAnimationFrame(animationFrameId.current);
      animationFrameId.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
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
              stopCamera();
              onClose();
            }}
            className="p-1 rounded-md text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex p-2 bg-secondary/30 border-b border-border gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("hardware")}
            className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-semibold cursor-pointer ${
              activeTab === "hardware"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Barcode className="w-4 h-4" />
            Barcode Gun (Computer)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("camera")}
            className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-semibold cursor-pointer ${
              activeTab === "camera"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Camera className="w-4 h-4" />
            Phone / Camera
          </button>
        </div>

        {/* Content */}
        <div className="p-5 flex flex-col items-center justify-center min-h-[300px]">
          {activeTab === "hardware" ? (
            <div className="w-full flex flex-col items-center text-center space-y-4">
              <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center text-primary">
                <Barcode className="w-8 h-8 animate-pulse" />
              </div>
              <p className="text-xs text-muted-foreground max-w-xs">
                Scan using your USB/Bluetooth barcode scanner or enter the code.
              </p>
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
                  placeholder="Scan code..."
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  className="flex-1 bg-secondary border border-border rounded-md px-3 py-2 text-sm text-foreground outline-none"
                  autoFocus
                />
                <button
                  type="submit"
                  disabled={isProcessing || !barcodeInput.trim()}
                  className="bg-primary text-primary-foreground px-4 py-2 rounded-md text-xs font-semibold"
                >
                  Enter
                </button>
              </form>
            </div>
          ) : (
            <div className="w-full flex flex-col items-center">
              <div className="relative w-full max-w-[340px] aspect-4/3 rounded-xl overflow-hidden border border-border bg-black">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-x-8 top-1/2 -translate-y-1/2 h-0.5 bg-rose-500 shadow-[0_0_8px_#f43f5e] animate-pulse" />
              </div>
              <p className="text-xs text-muted-foreground mt-2">
                Point red line across the barcode
              </p>
            </div>
          )}

          {isProcessing && (
            <div className="mt-4 flex items-center gap-2 text-primary text-xs font-medium">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Recording attendance...</span>
            </div>
          )}

          {feedback && !isProcessing && (
            <div
              className={`w-full mt-4 p-3.5 rounded-lg border flex items-start gap-3 ${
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
                  <p className="text-xs opacity-90 mt-0.5 font-medium">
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
              stopCamera();
              onClose();
            }}
            className="px-4 py-2 rounded-md bg-secondary text-foreground text-xs font-semibold cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}