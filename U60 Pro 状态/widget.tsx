import { Text, VStack, Widget } from "scripting"
import { fetchDashboardData } from "./api"
import { emptyDashboardData, type DashboardData } from "./model"
import { getConfig } from "./config"
import { U60ProWidget } from "./widget_view"

;(async () => {
  if (Widget.family !== "systemMedium") {
    Widget.present(
      <VStack padding>
        <Text font="headline">U60 Pro 状态</Text>
        <Text font="caption" foregroundStyle="secondaryLabel">
          请使用中号小组件
        </Text>
      </VStack>,
    )
    return
  }

  const cacheKey = "u60pro.last.dashboard.v2"
  const config = JSON.stringify(getConfig())
  let source: DashboardData["source"]
  try {
    const data = await fetchDashboardData(value => { source = value })
    Storage.set(cacheKey, { config, data })
    Widget.present(<U60ProWidget data={data} />)
  } catch (error) {
    const cached = Storage.get<{ config: string; data: DashboardData }>(cacheKey)
    const data = cached && cached.config === config && (!source || source === cached.data.source)
      ? cached.data : emptyDashboardData(shortError(error))
    data.stale = true
    Widget.present(<U60ProWidget data={data} />)
  }
})()

function shortError(error: unknown): string {
  const text = String(error instanceof Error ? error.message : error)
  return text.length > 22 ? `${text.slice(0, 21)}…` : text
}
