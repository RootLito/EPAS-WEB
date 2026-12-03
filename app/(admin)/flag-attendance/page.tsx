"use client";

import {
  getFlagAttendances,
  FlagAttendanceRow,
} from "@/services/flagAttendanceService";
import { FlagAttendanceTable } from "@/app/components/admin/FlagAttendanceTable";
import { FlagScannerModal } from "@/app/components/admin/FlagScannerModal";
import { exportFlagAttendanceToExcel } from "@/services/flagExportService";
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  Search,
  ScanBarcode,
} from "lucide-react";
import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  useCallback,
} from "react";

const STATUS_PILLS = [
  { id: "All Status", label: "All Status", dotColor: null },
  { id: "Present", label: "Present", dotColor: "bg-emerald-500" },
  { id: "Did Not Attend", label: "Did Not Attend", dotColor: "bg-rose-500" },
];

export default function FlagAttendancePage() {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedStatusTab, setSelectedStatusTab] = useState("All Status");

  const [selectedDate, setSelectedDate] = useState<string>("");

  useEffect(() => {
    setSelectedDate(new Date().toISOString().split("T")[0]);
  }, []);

  // Default to Raising
  const [ceremonyType, setCeremonyType] = useState<
    "Flag Raising" | "Flag Lowering"
  >("Flag Raising");

  const [attendanceList, setAttendanceList] = useState<FlagAttendanceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;
  const [isScannerOpen, setIsScannerOpen] = useState(false);

  const dateInputRef = useRef<HTMLInputElement>(null);

  // Formatted date string for the button display
  const formattedDateDisplay = useMemo(() => {
    if (!selectedDate) return "Loading date...";
    const [year, month, day] = selectedDate.split("-").map(Number);
    return new Date(year, month - 1, day).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }, [selectedDate]);

  const handleDateChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.value) return;
    setSelectedDate(e.target.value);
  };

  const fetchFlagLogs = useCallback(async () => {
    if (!selectedDate) return;
    setLoading(true);
    try {
      const data = await getFlagAttendances(ceremonyType, selectedDate);
      setAttendanceList(data);
    } catch (err) {
      console.error("Error loading flag attendance:", err);
    } finally {
      setLoading(false);
    }
  }, [ceremonyType, selectedDate]);

  useEffect(() => {
    fetchFlagLogs();
    setCurrentPage(1);
  }, [fetchFlagLogs]);

  const filteredData = useMemo(() => {
    return attendanceList.filter((item) => {
      const name = item.user?.fullname?.toLowerCase() || "";
      const office = item.user?.office?.toLowerCase() || "";
      const query = searchQuery.toLowerCase().trim();
      const matchesSearch = name.includes(query) || office.includes(query);

      let matchesStatus = true;
      if (selectedStatusTab === "Present") {
        matchesStatus = item.status.toLowerCase() === "present";
      } else if (selectedStatusTab === "Did Not Attend") {
        matchesStatus =
          item.status.toLowerCase() === "did not attend" ||
          item.status.toLowerCase() === "absent";
      }

      return matchesSearch && matchesStatus;
    });
  }, [attendanceList, searchQuery, selectedStatusTab]);

  const totalPages = Math.ceil(filteredData.length / itemsPerPage) || 1;
  const paginatedData = filteredData.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage,
  );

  const handleExport = () => {
    if (attendanceList.length === 0) return;
    const [year, month, day] = selectedDate.split("-");

    exportFlagAttendanceToExcel(
      {
        ceremonyType,
        month,
        dayNum: Number(day),
        year,
        formattedDate: selectedDate,
      },
      attendanceList,
    );
  };

  return (
    <div className="space-y-6">
      {/* 1. Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Flag Attendance
          </h1>
          <p className="hidden sm:block text-sm text-muted-foreground">
            Monitor ceremonial flag raising and lowering logs
          </p>
        </div>
        <div className="w-full sm:w-auto flex items-center gap-2.5 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setIsScannerOpen(true)}
            className="flex w-1/2 sm:w-auto items-center justify-center gap-2 bg-primary hover:bg-primary/90 text-primary-foreground px-4 py-2.5 rounded-md text-sm font-semibold transition cursor-pointer whitespace-nowrap"
          >
            <ScanBarcode className="w-4 h-4" />
            Scan Attendance
          </button>

          <button
            type="button"
            onClick={handleExport}
            className="flex w-1/2 sm:w-auto items-center justify-center gap-2 bg-secondary hover:bg-secondary/80 text-foreground border border-border px-4 py-2.5 rounded-md text-sm font-semibold transition cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            Export Excel
          </button>
        </div>
      </div>

      {/* 2. Date and Ceremony Filters Toolbar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        {/* Search Input */}
        <div className="flex items-center flex-1 sm:max-w-sm bg-card border border-border px-4 py-2.5 rounded-md text-foreground shadow-none">
          <Search className="w-4 h-4 text-muted-foreground shrink-0" />
          <input
            type="text"
            placeholder="Search name or office..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="flex-1 ml-3 bg-transparent text-sm text-foreground font-medium outline-none placeholder:text-muted-foreground/70"
          />
        </div>

        {/* Date Button + Ceremony Type Selector */}
        <div className="flex items-center gap-3">
          {/* Native Date Picker Trigger */}
          <div className="relative flex-1 sm:flex-initial">
            <button
              type="button"
              onClick={() => dateInputRef.current?.showPicker()}
              className="w-full sm:w-auto flex items-center justify-center gap-2 bg-card border border-border px-4 py-2.5 rounded-md text-foreground text-sm font-medium hover:bg-secondary/60 transition cursor-pointer shadow-none whitespace-nowrap"
            >
              <Calendar className="w-4 h-4 text-muted-foreground shrink-0" />
              <span>{formattedDateDisplay}</span>
            </button>

            <input
              ref={dateInputRef}
              type="date"
              value={selectedDate}
              onChange={handleDateChange}
              className="sr-only"
              tabIndex={-1}
            />
          </div>

          {/* Ceremony Type Selector (Just Raising & Lowering) */}
          <div className="flex-1 sm:w-44">
            <select
              value={ceremonyType}
              onChange={(e) =>
                setCeremonyType(
                  e.target.value as "Flag Raising" | "Flag Lowering",
                )
              }
              className="w-full bg-card border border-border px-4 py-2.5 rounded-md text-foreground text-sm font-medium outline-none cursor-pointer shadow-none"
            >
              <option value="Flag Raising" className="bg-card text-foreground">
                Raising
              </option>
              <option value="Flag Lowering" className="bg-card text-foreground">
                Lowering
              </option>
            </select>
          </div>
        </div>
      </div>

      {/* 3. Status Filter Tabs */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {STATUS_PILLS.map((pill) => {
          const isActive = selectedStatusTab === pill.id;
          return (
            <button
              key={pill.id}
              type="button"
              onClick={() => setSelectedStatusTab(pill.id)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold transition shrink-0 border cursor-pointer ${
                isActive
                  ? "bg-primary text-primary-foreground border-primary shadow-none"
                  : "bg-card border-border text-muted-foreground hover:bg-secondary hover:text-foreground"
              }`}
            >
              {pill.dotColor && (
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    isActive ? "bg-primary-foreground" : pill.dotColor
                  }`}
                />
              )}
              <span>{pill.label}</span>
            </button>
          );
        })}
      </div>

      {/* 4. Content Area */}
      {loading ? (
        <div className="p-12 bg-card border border-border rounded-md flex items-center justify-center shadow-none">
          <Loader2 className="w-6 h-6 animate-spin text-primary" />
        </div>
      ) : filteredData.length > 0 ? (
        <div className="bg-card border border-border rounded-md overflow-hidden shadow-none flex flex-col">
          <FlagAttendanceTable data={paginatedData} />

          {/* Pagination Footer */}
          <div className="flex items-center justify-between px-5 py-3 border-t border-border bg-card text-xs text-muted-foreground">
            <span>
              Showing page{" "}
              <strong className="text-foreground">{currentPage}</strong> of{" "}
              <strong className="text-foreground">{totalPages}</strong>
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
                disabled={currentPage === 1}
                className="w-7 h-7 rounded-md bg-secondary border border-border text-muted-foreground hover:text-foreground disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center transition cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() =>
                  setCurrentPage((p) => Math.min(p + 1, totalPages))
                }
                disabled={currentPage === totalPages}
                className="w-7 h-7 rounded-md bg-secondary border border-border text-muted-foreground hover:text-foreground disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center transition cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="p-12 bg-card border border-border border-dashed rounded-md flex items-center justify-center text-center shadow-none">
          <p className="text-sm font-medium text-muted-foreground">
            No flag attendance records found for this date.
          </p>
        </div>
      )}

      {/* 5. Scanner Modal */}
      <FlagScannerModal
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        ceremonyType={ceremonyType}
        targetDate={selectedDate}
        onScanSuccess={fetchFlagLogs}
      />
    </div>
  );
}
