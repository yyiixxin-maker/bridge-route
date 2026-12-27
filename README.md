# BridgeRoute

[在线试用](https://yyiixxin-maker.github.io/bridge-route/) · [English](README.en.md) · [求解过程](ALGORITHMS.md) · [500 组实验数据](benchmarks.csv) · [场景格式](SCENARIOS.md)

三座桥连接一座城市的两岸。中桥临时封闭，三辆车能在时间窗内多送几站？在地图上改载重、封桥或移动站点，切换策略，再沿时间轴查看车辆在哪里行驶、等待和交付。

[![BridgeRoute 早班场景，三条路线跨越澜江，右侧时间轴可回放配送过程](docs/preview.png)](https://yyiixxin-maker.github.io/bridge-route/)

Rust 求解器同时服务命令行和浏览器。Web 端以 WebAssembly 运行同一份逻辑，TypeScript 负责交互和 SVG 绘制。地图为自建的虚构路网，无需地图密钥、外部瓦片或后端。下载 [docs/index.html](docs/index.html) 的原始文件即可离线使用。

## 先试这几个场景

| 可交互场景 | 就近派送 | 优化方案 | 精确解 |
| --- | ---: | ---: | ---: |
| [澜湾早班](https://yyiixxin-maker.github.io/bridge-route/) | 18 站，34.8 km | 18 站，31.8 km | 超出计算上限 |
| [中桥施工](https://yyiixxin-maker.github.io/bridge-route/?scene=rush) | 16 站，50.4 km | 19 站，39.0 km | 超出计算上限 |
| [八站精确对照](https://yyiixxin-maker.github.io/bridge-route/?scene=tiny) | 8 站，25.8 km | 8 站，24.0 km | 8 站，24.0 km |
| [八站反例 007](https://yyiixxin-maker.github.io/bridge-route/?scene=counterexample) | 5 站，21.6 km | 6 站，22.2 km | 7 站，22.8 km |

反例值得先看。只看里程，会把漏掉三站的就近派送选为赢家。这里按顺序比较 **未送达站点数、总行驶距离、用车数**，优先完成更多站点。只在送达数相同时展示节省的路程。

- 点击地图数字，可以改需求件数、移动位置、设置最早与最晚服务时间。
- 点击车辆，可以单独看路线和每站服务时刻。深色时间条表示服务，浅色表示行驶或等待。
- 关闭三座桥，尝试区分道路断开、单件需求超限、无法及时回仓和当前方案未排入。
- 导出场景 JSON 或完整结果再导入，也可以下载当前方案的 CSV 班次表。

## 怎么知道结果可信

[路网](src/network.rs) 使用 Dijkstra 从仓库和每个站点计算行驶时间，并保存前驱以复原道路。优化器尝试就近派送、多起点插入、2-opt、换位、移位和局部重新分配。8 站以内额外执行可行路线枚举与子集动态规划。精确解独立运行，不传回启发式搜索。

为了交叉验证，另用 Python 和 [OR-Tools CP-SAT](https://developers.google.com/optimization/cp/cp_solver) 建立带时间和载重约束的弧流模型。程序会重新构建路网、逐段检查行程，并要求 CP-SAT 证明最优后才比较目标值。

| 指标 | 开发样例 1–100 | 后续样例 101–500 | 合计 |
| --- | ---: | ---: | ---: |
| Rust 精确解与 CP-SAT 的三个目标一致 | 100 / 100 | 400 / 400 | **500 / 500** |
| 就近派送达到最优目标 | 4 / 100 | 25 / 400 | 29 / 500 |
| 启发式优化达到最优目标 | 86 / 100 | 348 / 400 | **434 / 500** |
| 启发式优化送达数达到最优 | 95 / 100 | 391 / 400 | 486 / 500 |

数据为固定种子的八站合成实例。结果只适用于这个生成器和参数范围，不能推断真实配送成本或 40 站场景的最优率。详见[实验设计及反例](ALGORITHMS.md)和[逐实例 CSV](benchmarks.csv)。

## 本地运行

只用命令行需要稳定版 Rust。程序从指定文件或标准输入读入一个场景，向标准输出写出 JSON。Windows PowerShell 可使用 `npm.cmd` 运行后续 Web 命令。

```bash
cargo run --locked --release -- scenarios/morning.json
cargo test --locked
```

构建网页还需 Node.js 和 npm，仓库在 Node.js 24 上验证。构建产物为单个 HTML，已包含 WebAssembly、场景、样式和许可声明。

```bash
rustup target add wasm32-unknown-unknown
npm ci
npm run build
npm test
```

复核 500 组结果需要先构建 release 命令行程序。去掉 `--verify` 可只用 Python 标准库重放路线、检查约束并比较两个 Rust 求解器。完整复核使用 Python 3.13。

```bash
cargo build --locked --release
python -m pip install ortools==9.15.6755
python tools/benchmark.py --cases 500 --verify --csv results.csv
```

可选浏览器测试使用 Python Playwright。安装 Chromium 后运行 `python tests/browser_check.py`，或加 `--webkit` 使用 WebKit。

## 使用范围

每辆车只运行一个从仓库出发且回到仓库的班次。街道双向、车速固定，服务可以提前到达并等待，没有实时交通、车辆差异或途中补货。8 站以上使用有界搜索，未分配站点不等于已证明不可送达。

[MIT](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.txt) · [测试及构建记录](https://github.com/yyiixxin-maker/bridge-route/actions)
