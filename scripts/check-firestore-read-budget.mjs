#!/usr/bin/env node

import { spawnSync } from "node:child_process";

const METRIC = "firestore.googleapis.com/document/read_ops_count";
const DAILY_BUDGET = 50_000;

function readArgs(args) {
  let projectId = "";
  let date = "";
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index];
    const value = args[index + 1];
    if (flag === "--project" && !projectId) projectId = value || "";
    else if (flag === "--date" && !date) date = value || "";
    else throw new Error(`Invalid argument: ${flag}`);
  }
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId)) {
    throw new Error("Use --project with a valid Firebase project ID.");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error("Use --date YYYY-MM-DD in Costa Rica local time.");
  }
  const start = new Date(`${date}T06:00:00.000Z`);
  if (Number.isNaN(start.getTime()) || start.toISOString().slice(0, 10) !== date) {
    throw new Error("Invalid calendar date.");
  }
  const end = new Date(start.getTime() + 86_400_000);
  if (end.getTime() > Date.now() - 5 * 60_000) {
    throw new Error("The requested Costa Rica day is not complete yet.");
  }
  return { projectId, date, start, end };
}

function accessToken() {
  const command = process.platform === "win32" ? "gcloud.cmd" : "gcloud";
  const result = spawnSync(command, ["auth", "print-access-token"], {
    encoding: "utf8",
    windowsHide: true,
    shell: process.platform === "win32",
  });
  const token = String(result.stdout || "").trim();
  if (result.status !== 0 || !token) {
    throw new Error("gcloud authentication is required to read Cloud Monitoring.");
  }
  return token;
}

async function readTimeSeries({ projectId, start, end }, token) {
  const series = [];
  let pageToken = "";
  do {
    const url = new URL(`https://monitoring.googleapis.com/v3/projects/${projectId}/timeSeries`);
    url.searchParams.set("filter", `metric.type="${METRIC}" AND resource.type="firestore.googleapis.com/Database"`);
    url.searchParams.set("interval.startTime", start.toISOString());
    url.searchParams.set("interval.endTime", end.toISOString());
    url.searchParams.set("aggregation.alignmentPeriod", "86400s");
    url.searchParams.set("aggregation.perSeriesAligner", "ALIGN_SUM");
    url.searchParams.set("view", "FULL");
    url.searchParams.set("pageSize", "1000");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      throw new Error(`Cloud Monitoring request failed (${response.status}).`);
    }
    const data = await response.json();
    series.push(...(data.timeSeries || []));
    pageToken = data.nextPageToken || "";
  } while (pageToken);
  if (series.length === 0) {
    throw new Error("Cloud Monitoring returned no read series for this day.");
  }
  return series;
}

function summarize(series) {
  const perDatabase = new Map();
  for (const item of series) {
    const databaseId = item.resource?.labels?.database_id || "unknown";
    const readType = item.metric?.labels?.type || "unknown";
    const count = (item.points || []).reduce(
      (sum, point) => sum + Number(point.value?.int64Value || 0),
      0,
    );
    const entry = perDatabase.get(databaseId) || { databaseId, total: 0, byType: {} };
    entry.total += count;
    entry.byType[readType] = (entry.byType[readType] || 0) + count;
    perDatabase.set(databaseId, entry);
  }
  const databases = [...perDatabase.values()].sort((a, b) => a.databaseId.localeCompare(b.databaseId));
  return {
    total: databases.reduce((sum, database) => sum + database.total, 0),
    databases,
  };
}

async function main() {
  const options = readArgs(process.argv.slice(2));
  const result = summarize(await readTimeSeries(options, accessToken()));
  console.log(JSON.stringify({
    dateCR: options.date,
    projectId: options.projectId,
    budget: DAILY_BUDGET,
    status: result.total < DAILY_BUDGET ? "within-budget" : "over-budget",
    ...result,
  }));
  if (result.total >= DAILY_BUDGET) process.exitCode = 1;
}

main().catch((error) => {
  console.error(`[firestore-read-budget] ${error.message}`);
  process.exitCode = 2;
});
