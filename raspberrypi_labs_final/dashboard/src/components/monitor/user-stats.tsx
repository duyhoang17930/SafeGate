"use client";

import { useMemo, useState } from "react";
import { BarChart3 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { classify, type LogRow, type User, type UserStats } from "@/lib/types";
import { usePoll } from "@/lib/usePoll";

import { OutcomePill } from "./status";

type Range = "all" | "today";

/** Local date as YYYY-MM-DD, matching the Pi's local-time log timestamps. */
function localDay(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * Fallback for a Pi running an older preview_server.py without /api/stats:
 * same counting as read_user_stats(), but only over the latest log rows.
 */
function statsFromLogs(logs: LogRow[], users: User[], day: string | null): UserStats[] {
  const byName = new Map<string, UserStats>();
  const entry = (name: string) => {
    let item = byName.get(name);
    if (!item) {
      item = {
        name,
        student_id: null,
        registered: false,
        total: 0,
        granted: 0,
        ppe_missing: 0,
        missing_helmet: 0,
        missing_vest: 0,
        denied: 0,
        last_seen: null,
        last_status: null,
      };
      byName.set(name, item);
    }
    return item;
  };
  for (const user of users) Object.assign(entry(user.name), { student_id: user.student_id, registered: true });
  for (const row of logs) {
    const timestamp = row.timestamp ?? "";
    if (day && !timestamp.startsWith(day)) continue;
    const detail = (row.detail ?? "").toUpperCase();
    const outcome = classify(row.status, detail);
    const item = entry((row.name ?? "").trim() || "Unknown");
    item.total += 1;
    item[outcome] += 1;
    if (outcome === "ppe_missing") {
      if (detail.includes("HELMET")) item.missing_helmet += 1;
      if (detail.includes("VEST")) item.missing_vest += 1;
    }
    if (item.last_seen === null || timestamp > item.last_seen) {
      item.last_seen = timestamp;
      item.last_status = outcome;
    }
  }
  return [...byName.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}

/** Stacked bar: green = granted, amber = PPE missing, red = denied. */
function OutcomeBar({ row }: { row: UserStats }) {
  if (row.total === 0) return <div className="h-2 w-full rounded-full bg-muted" />;
  const pct = (n: number) => `${(n / row.total) * 100}%`;
  return (
    <div
      className="flex h-2 w-full gap-px overflow-hidden rounded-full bg-muted"
      title={`${row.granted} granted · ${row.ppe_missing} PPE missing · ${row.denied} denied`}
    >
      {row.granted > 0 && <div className="bg-emerald-500" style={{ width: pct(row.granted) }} />}
      {row.ppe_missing > 0 && <div className="bg-amber-400" style={{ width: pct(row.ppe_missing) }} />}
      {row.denied > 0 && <div className="bg-red-500" style={{ width: pct(row.denied) }} />}
    </div>
  );
}

function Count({ value, className }: { value: number; className: string }) {
  return <span className={value > 0 ? className : "text-muted-foreground"}>{value}</span>;
}

export function UserStatsCard({ base }: { base: string | null }) {
  const [range, setRange] = useState<Range>("all");
  const query = range === "today" ? `?day=${localDay()}` : "";
  const stats = usePoll<UserStats[]>(base && `${base}/api/stats${query}`, 5000);
  // Older Pi code has no /api/stats: count from the latest 1000 log rows instead.
  const fallback = !stats.data && stats.error !== null;
  const logs = usePoll<LogRow[]>(fallback && base ? `${base}/api/logs?limit=1000` : null, 5000);
  const users = usePoll<User[]>(fallback && base ? `${base}/api/users` : null, 10000);
  const day = range === "today" ? localDay() : null;
  const fallbackRows = useMemo(
    () => (logs.data ? statsFromLogs(logs.data, users.data ?? [], day) : null),
    [logs.data, users.data, day],
  );
  const data = stats.data ?? fallbackRows;
  const rows = data ?? [];
  const totalScans = rows.reduce((sum, row) => sum + row.total, 0);

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 p-4 pb-3">
        <CardTitle className="flex items-center gap-2 text-sm">
          <BarChart3 className="h-4 w-4 text-sky-500" />
          Scans per user
          <span className="text-xs font-normal text-muted-foreground">· {totalScans} scans</span>
          {!stats.data && fallbackRows && (
            <span className="text-xs font-normal text-amber-600" title={`/api/stats unavailable (${stats.error}); update preview_server.py on the Pi`}>
              · latest 1000 log rows only
            </span>
          )}
        </CardTitle>
        <div className="flex gap-1" role="group" aria-label="Time range">
          {(["all", "today"] as const).map((value) => (
            <Button
              key={value}
              size="sm"
              variant={range === value ? "secondary" : "ghost"}
              className="h-7 px-2.5 text-xs"
              aria-pressed={range === value}
              onClick={() => setRange(value)}
            >
              {value === "all" ? "All time" : "Today"}
            </Button>
          ))}
        </div>
      </CardHeader>
      <CardContent className="p-4 pt-0">
        <div className="app-scrollbar max-h-96 overflow-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>User</TableHead>
                <TableHead className="text-right">Scans</TableHead>
                <TableHead className="text-right">Pass</TableHead>
                <TableHead className="text-right">PPE missing</TableHead>
                <TableHead className="text-right">No helmet</TableHead>
                <TableHead className="text-right">No vest</TableHead>
                <TableHead className="text-right">Denied</TableHead>
                <TableHead className="min-w-28">Pass rate</TableHead>
                <TableHead>Last scan</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => {
                const rate = row.total ? Math.round((row.granted / row.total) * 100) : null;
                return (
                  <TableRow key={row.name}>
                    <TableCell>
                      <div className="font-medium">{row.name}</div>
                      <div className="font-mono text-xs text-muted-foreground">
                        {row.student_id ?? (row.registered ? "-" : "not registered")}
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-semibold">{row.total}</TableCell>
                    <TableCell className="text-right">
                      <Count value={row.granted} className="font-medium text-emerald-600" />
                    </TableCell>
                    <TableCell className="text-right">
                      <Count value={row.ppe_missing} className="font-medium text-amber-600" />
                    </TableCell>
                    <TableCell className="text-right text-xs">
                      <Count value={row.missing_helmet} className="text-amber-600" />
                    </TableCell>
                    <TableCell className="text-right text-xs">
                      <Count value={row.missing_vest} className="text-amber-600" />
                    </TableCell>
                    <TableCell className="text-right">
                      <Count value={row.denied} className="font-medium text-red-600" />
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <OutcomeBar row={row} />
                        <span className="w-9 text-right font-mono text-xs">{rate === null ? "-" : `${rate}%`}</span>
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {row.last_seen && row.last_status ? (
                        <div className="flex flex-col items-start gap-1">
                          <OutcomePill outcome={row.last_status} />
                          <span className="font-mono text-xs text-muted-foreground">{row.last_seen.replace("T", " ")}</span>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">Never</span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
              {data && rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={9} className="py-8 text-center text-muted-foreground">
                    No scans {range === "today" ? "today" : "yet"}.
                  </TableCell>
                </TableRow>
              )}
              {!data && (
                <TableRow>
                  <TableCell colSpan={9} className="py-8 text-center text-muted-foreground">
                    {logs.error ? `Cannot load statistics (${logs.error}).` : "Loading…"}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}
