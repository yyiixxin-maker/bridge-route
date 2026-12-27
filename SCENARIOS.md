# 场景与输出协议

使用 UTF-8 JSON。可以直接导入 [早班](scenarios/morning.json)、[施工](scenarios/rush.json)、[精确对照](scenarios/tiny.json) 或[反例](scenarios/counterexample.json)。以下示例从中桥西端出发，在东端等到 08:10，服务 3 分钟，08:16 回仓。

```json
{
  "name": "中桥往返",
  "depot": {"x": 9, "y": 6},
  "fleet": 1,
  "capacity": 5,
  "service": 3,
  "end": 60,
  "closed": [],
  "stops": [
    {"id": 1, "name": "东岸", "at": {"x": 10, "y": 6}, "load": 2, "open": 10, "close": 30}
  ]
}
```

## 输入约束

| 字段 | 含义 |
| --- | --- |
| name | 场景与站点名均为 1 至 48 个字符，不能为空白 |
| depot、at | 街道坐标，x 为 0 至 19，y 为 0 至 13。原点在西北，向东、向南递增 |
| fleet、capacity | 1 至 6 辆同型车辆，单车 1 至 100 件 |
| service、end | 单站服务 1 至 30 分钟，班次 1 至 720 分钟，08:00 出发 |
| closed | 不重复的 north、central、south 组合。空数组表示全部可通行 |
| stops | 1 至 40 个站点。允许多个需求位于同一路口 |
| id、load | 1 至 9999 的唯一站点编号，单站 1 至 100 件，不拆单 |
| open、close | 从 08:00 起算的整分钟，0 ≤ open ≤ close ≤ 720，允许在截止时刻开始服务 |

数字均为整数，整个文件最多 256 KiB。单站需求允许大于车容量，便于说明无法分配的原因。网页可直接重载自己导出的完整结果，实际会读取其中的 scenario 重新求解。命令行只接受场景对象。

## 输出约定

- `baseline` 和 `optimized` 始终给出就近方案和启发式方案。`exact` 在超过 8 站时为 null。
- `roads` 列出当前通行的无向边，包含 a 和 b 两端及行驶分钟数。
- 每个方案有 `served`、`meters`、`finish`、`routes`、`unserved`。没有车辆发车时，finish 为 0，页面显示短横线。
- 每辆出车记录有 `vehicle`、`load`、`meters`、`finish`、`visits`、`return_path`。每个 visit 包含站点编号、到达、服务开始和离开时刻，以及从上一站出发的完整路径。路径包含两端，重合点的路径长度为 1。
- `unserved` 记录 id 与 reason。disconnected、oversize、window 和 shift 分别表示道路不通、单站超载、最早到达已超时、无法在班次内回仓。unassigned 表示该方案没有纳入此站，不能单独据此断定不存在其他可行安排。
- 命令行执行成功返回 0，输入错误返回 2，并把错误写入标准错误流。CSV 文件仅用于查看当前排班，不能作为输入。
