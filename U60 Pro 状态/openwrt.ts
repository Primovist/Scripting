import { fetch } from "scripting"
import { emptyDashboardData, formatBytes, formatUpdateTime } from "./model"

const anonymous = "0".repeat(32)

export async function detectOpenWrt(baseURL: string): Promise<boolean> {
  const res = await fetch(`${baseURL}/cgi-bin/luci/`, {
    timeout: 5, allowInsecureRequest: true,
  })
  if (res.status >= 500) throw new Error(`固件识别失败（HTTP ${res.status}）`)
  return /\bluci_username\b|<title>[^<]*\bLuCI\s*<\/title>/i.test(await res.text())
}

export async function fetchOpenWrt(baseURL: string, username: string, password: string) {
  async function call(sid: string, object: string, method: string, args: Record<string, unknown>) {
    const res = await fetch(`${baseURL}/ubus/`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "call", params: [sid, object, method, args] }),
      timeout: 8, allowInsecureRequest: true,
    })
    if (!res.ok) throw new Error(`OpenWrt 请求失败（HTTP ${res.status}）`)
    const payload = await res.json()
    if (payload?.result?.[0] !== 0) throw new Error(object === "session" ? "OpenWrt 登录失败，请检查账号密码" : "OpenWrt 无法读取 U60 状态，请检查权限")
    return payload.result[1]
  }

  const session = await call(anonymous, "session", "login", { username, password, timeout: 60 })
  const sid = session?.ubus_rpc_session
  if (typeof sid !== "string" || !/^[a-f0-9]{32}$/i.test(sid)) throw new Error("OpenWrt 未返回有效会话")
  const file = await call(sid, "file", "read", { path: "/tmp/u60-state.json" })
  const s = JSON.parse(file.data)
  if (!s?.system || !s?.power || !s?.modem) throw new Error("未取得 OpenWrt U60 状态数据")

  const { system, modem, power } = s
  const wifi = s.wifi?.radios ?? {}
  const bands = ([['2g', '2.4G'], ['5g', '5G'], ['6g', '6G']] as const).filter(([key]) => wifi[key]?.active === true)
  const ssid = s.wifi_ssid || wifi[bands[0]?.[0] ?? '']?.ssid
  const wifiBand = bands.find(([key]) => wifi[key]?.ssid === ssid)?.[1] ?? (bands.length === 1 ? bands[0][1] : '--')
  const day = bytes(s.traffic?.today_bytes ?? s.today_bytes)
  const month = bytes(s.traffic?.month_bytes ?? s.month_bytes)
  const memTotal = number(system.mem_total_mb)
  const memFree = number(system.mem_avail_mb)
  const signal = !s.airplane_mode && modem.registered
  const qci = [modem.qci, modem.qci2].map(number).find(n => n !== null && Number.isInteger(n) && n > 0)
  return {
    ...emptyDashboardData(""),
    model: "U60 Pro",
    version: system.openwrt_version || "OpenWrt",
    signalBars: signal ? Math.max(0, Math.min(5, Math.round(number(modem.signal_bars) ?? 0))) : 0,
    battery: number(power.battery_pct),
    charging: power.charging === true,
    externalConnected: power.usb_online === true,
    // Wireless/USB configuration alone cannot verify an active USB network link.
    externalNetwork: false,
    dailyValue: day.value, dailyUnit: day.unit,
    monthlyValue: month.value, monthlyUnit: month.unit,
    providerAndType: s.airplane_mode ? "飞行模式" : [modem.operator_zh || modem.operator_short, modem.rat].filter(Boolean).join(" · ") || "--",
    band: signal ? modem.band || "--" : "--",
    qci: signal && qci !== undefined ? String(qci) : "--",
    cpu: percentage(system.cpu_pct),
    cpuTemperature: text(power.temp_cpu_c, 1),
    batteryTemperature: text(power.temp_bat_c, 1),
    ssid: ssid || "--", wifiBand,
    memory: memTotal !== null && memTotal > 0 && memFree !== null ? percentage((1 - memFree / memTotal) * 100) : "--",
    clients: text(s.wifi_clients_count),
    unreadSMS: text(modem.sms_unread ?? s.sms_unread),
    rsrp: signal ? text(modem.rsrp) : "--",
    rsrq: signal ? text(modem.rsrq) : "--",
    snr: signal ? text(modem.sinr) : "--",
    updateTime: formatUpdateTime(new Date()),
    source: "OpenWrt" as const,
  }
}


function number(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null
}
function text(value: unknown, digits = 0) {
  return number(value)?.toFixed(digits) ?? "--"
}
function percentage(value: unknown) {
  const n = number(value)
  return n === null ? "--" : `${Math.round(Math.max(0, Math.min(100, n)))}%`
}
function bytes(value: unknown) {
  const n = number(value)
  return n === null || n < 0 ? { value: "--", unit: "" } : formatBytes(n)
}
