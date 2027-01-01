# World Lab · 接入与验收

[软件设计](README.md)　·　[工作台](../index.html)　·　[可导入示例](contracts/example.flow.json)

使用 Node.js 24 验证，无需安装第三方运行依赖。下文命令从同时包含 `design` 和 `src` 的目录执行。只使用浏览器工作台时无需启动服务。

## 自动标定、批量定载与三轴时序 · v0.38

HTTP 的 `POST /v1/protocol` 与 MCP 的 `world_protocol` 使用相同字段。在仓库根目录可以直接运行下面的调用。

```js
const { call } = require('./design/interfaces.cjs');
const query = require('./examples/World-Lab-v0.38-matrix.json');
const args = { question: query.question, autoSource: true, grid: query.grid };
const draft = call('world_protocol', args);
console.log(draft.sourceDesign, JSON.parse(draft.inputJson).source);
const run = call('world_protocol', { ...args, action: 'run' });
console.table(run.gridTrials);
console.table(run.physicalChecks);
```

| 字段 | 约定 |
| --- | --- |
| `autoSource` | 按目标选择来源。与 `sourceQuestion`、非空 `historyJson` 互斥。只生成计划时也会在 `inputJson` 返回完整来源问题 |
| `grid` | `materials` 为分子式数组，`loads` 为沿用 B 装置单位的正数数组。最多 16 个组合，包括主实验，排除来源物质。需传 `autoSource: true` 或 `sourceQuestion` |
| `forceLearning` | 默认开启电子响应。传 `false` 复验三项模型。经验文件新版为 `world-lab/experience-3`，兼容旧版 1 与 2 |
| `gridTrials`、`gridSummary` | 各点分别返回预测、参考预测、实算、偏差和是否在容差内。`verified` 和 `sceneJson` 针对 B 主实验。主实验通过不代表每行预测均符合容差 |
| `transferTrials` | 三轴各一项，重排前后的结果都保留。四项径向模型给出 `coefficients`。同载荷三项预测在 `referencePrediction`、`referenceResidual` 和 `referenceTrace` 中 |
| `schedules` | 预计的轴向设置、脉宽与峰值占比。标签标记实际复算分支。使用[月球条件](../examples/World-Lab-v0.38-lunar.json)时把文件中的 `source` 作为 `sourceQuestion` 发送 |
| `physicalChecks` | 逐段报告最大归一化残差所在步、绝对残差、单位和容差。适用于定载和三轴自动规划任务 |

批量任务的每行各自从来源的只读副本开始。完整任务结束后才合并历史，来源和独立对照的开销分开统计。详见[复验指南](../docs/lab-0.38.md)。

## 跨实验迁移 · v0.37

浏览器、`world_protocol` 和 `POST /v1/protocol` 使用同一套问题解析、物理积分与数值学习。以下代码在仓库根目录的 Node.js 环境中执行。条件文件仅包含输入。

```js
const { call } = require('./design/interfaces.cjs');
const { source, question, policy } = require('./examples/World-Lab-v0.37-light.json');
const result = call('world_protocol', { ...policy, sourceQuestion: source, question, action: 'run' });
console.log(result.verified, result.connectivity, result.comparison);
console.table(result.transferTrials.map(t => ({
  method: t.method, forecast: t.prediction, actual: t.observation,
  first: t.firstStep, final: t.finalValue, diagnosis: t.diagnosis,
})));
```

| 字段 | 约定 |
| --- | --- |
| `sourceQuestion` | 实算来源 → 关闭学习独立求解 → 只参考来源重新求解。不得与 `historyJson` 同时传入。两题都要允许学习，目标还要允许迁移。 |
| `historyJson` | 多次调用时由调用方保存上次返回的字符串。接口仅接受不超过 40,000 字符的数值库。旧格式缺少物质和装置描述，只参与同类匹配。 |
| `learn`、`transfer` | 前者关闭历史读写，后者只关闭跨实验提议。单独禁用迁移时仍可使用同一装置的历史。 |
| `comparison` | 隔离标志、来源步数和样本数、两次目标试算组数以及是否都通过。制备成本另计。 |
| `transferTrials[]` | 每个通道返回来源、实际控制量、预测、观测、首次超差步、平均绝对误差和校正结果。双脉冲的位置与速度各有一条。只有事件时间时轨迹数组为空。 |
| `forceModel`、`localRefit`、`linear` | 在通道中给出径向拟合说明、目标轨迹重拟合和同载荷线性估计。不适用时为空串或空值。 |
| `fixed`、`target` | 定载正向任务中前者为真，后者为 `null`。总响应的 `verified` 表示模拟与复算，通道的 `matched` 表示预测在容差内。两者可以不同。 |
| `connectivity`、`redesign` | 已通过的双原子任务报告末态组成和断键事件，发生换装时保留原设备、预算和验证结论。 |

在跨调用的学习模式下，先运行 A，随后给 B 传入 A 返回的 `historyJson`。不传历史时请求之间相互隔离。详见[实验操作及验证边界](../docs/lab-0.37.md)。

## 多阶段实验

调用 `world_protocol` 或向 `/v1/protocol` 发送 POST。两者共用[输入输出契约](protocol.cjs)和浏览器的求解器。接口版本 1.29.0。默认 `action` 为 `draft`，只拆解问题，积分步数为零。改为 `run` 后自动组装、校验、试算和连续复验。

```json
{
  "question": "先放一个电子，初速度(0.5,0.08,0) Å/fs，观察2 fs，记录末速度X、末速度Y、末位置X。然后观察3fs，要求末速度Y比上一阶段提高25%，记录末速度X。",
  "action": "run",
  "repair": true,
  "align": true,
  "hardware": true,
  "repairLimit": 3
}
```

第一段实际读出 Y 速度 0.08 Å/fs，第二段据此得到 0.1 Å/fs 的目标。修改初速度或第一段的场强，第二段的目标也会变。调用方可先检查 `stages[].task` 和 `why`，再决定是否运行。

v0.35.1 会提前规划后段引用的读数。问题中写“只记录”可限定通道。原料不足时，只有在问题中明确允许补料且开启 `hardware` 与 `repair` 后，才会尝试补入中性原子。检查 `rounds` 的 `supplement` 项可查看核数差额和投料方式。

| 字段 | 含义 |
| --- | --- |
| `question` | 必填，最多 3600 字。每段最多 1200 字，总共 1–6 段。支持[问题示例与限制](../docs/lab-0.35.md)。 |
| `repair`、`align`、`hardware` | 默认开启。分别控制失败后的重试、接线与对准、补装装置。问题里的锁定条件和未授权操作仍生效。 |
| `repairLimit` | 0–5 的整数，默认每段允许 3 次装置或观察策略修正。连续变量试算按问题中另行指定的预算计数。 |
| `status`、`verified`、`resolved` | 整体状态为 `draft`、`passed` 或 `blocked`。仅当所有阶段从起点复算、整页复算都一致且目标满足时，`verified` 才为真。`resolved` 为通过的阶段数。 |
| `stages[]` | 含阶段时间范围、目标和读数、诊断及证据、实际改动、试算总组数、末轮所选序号、撤回对照与稳定性核对。缺测为 `null`。受阻段后的步骤标注为 `skipped`。 |
| `inputJson`、`sceneJson`、`report` | 前者可在多阶段面板中导入。仅全部验证通过才提供可在实验室打开的场景，其他情况为空串。报告以 Markdown 输出。 |

接口不连接外部模型，不写本地实验页。接口无法解析的整体问题返回输入错误。能拆分但装置不成立、前段缺测或预算耗尽的实验返回带原因的 `blocked`。调用方应同时检查响应状态和 `verified`。如需逐步轨迹、每次提议与对应模拟值，可用页面的 **数据** 和 **CSV** 导出。

### 回溯与历史学习

| 字段 | 约定 |
| --- | --- |
| `backtrack`、`branchBudget` | 默认允许回溯，全程共用 20 组候选，可指定 1–48。关闭 `repair` 或设 `repairLimit: 0` 也会禁止回溯。 |
| `learn`、`historyJson` | 默认学习。服务端无持久学习库。要续用历史，调用方把前次输出的 `historyJson` 字符串传回，输入和输出各限 40000 字符。只接收经过结构和范围检查的数值样本。 |
| `backtracks[]` | 受阻阶段 `failed` 和重算起点 `from` 都从 1 开始，另含实际尝试次数、采用组号、复验状态、证据与干预。整页是否成功应读顶层 `verified`。 |
| `learning` | 本次是否启用、样本数、匹配次数与提议。超出传输上限时优先保留最近更新的完整分组。`returned` 是实际传回的样本数。 |

以下代码可以在仓库根目录用 Node.js 对同类装置改变目标。每个请求都重新组装和积分。

```js
const { call } = require('./design/interfaces.cjs');
const { question } = require('./examples/World-Lab-v0.36-push.json');
const run = (question, historyJson = '') =>
  call('world_protocol', { action: 'run', question, historyJson });
const original = run(question);
const next = question.replace('5.75米', '4.1米');
const cold = run(next);
const warm = run(next, original.historyJson);
console.log(cold.backtracks, warm.backtracks, warm.learning);
```

完整复现方法见[回溯实验](../docs/lab-0.36.md)。浏览器的本机学习库与接口调用分开保存。外部模型只负责提出可修改的分段草案。

## 从空白实验接入 · v0.34.1

空白微观实验将初始核组成与观测目标分开。设置 `bound`、`electrons` 或 `capture` 时可分别检查中心束缚电子数、自由电子数和首次俘获时刻。`linkDelay` 使用同一中心从俘获到首次确认成键的间隔，单位为 fs。对应事件缺失时该值为空。试算的 `audit` 中保留 `initialCounts`、`finalCounts`、`changes` 和 `link`，见[多阶段实验](../examples/World-Lab-v0.34-sequence.json)。

`world_optimize` 及 `world_setup` 都能读取空白装置。用「从空白开始」开头，或提交搭建器导出的 `presetJson`。先以 `draft` 检查器材、单位、可调范围和观测，再以 `optimize` 执行。下面是 `world_optimize` 的参数。

```json
{
  "question": "从空白开始，电子初速 (0.6,0,0.08) Å/fs，磁场 Z 10000 到 120000 T，观察 8 fs，目标末位置 Y 2.5 Å，最多 16 组。",
  "action": "optimize"
}
```

返回的 `presetJson` 是原始条件，`alternativeJson` 是复算后的候选条件。可以把非空候选交给 `world_setup` 并指定 `action: "trial"` 单独重算。试次读数向量按 `observables` 的顺序排列。装置说明、物理上界和可用的解析式检查见 `notes`。解析失败时保留现有页面，目标缺测时没有有效候选。

通过浏览器的 **从空白推演 → 连接语言模型 → 导出请求** 可取得仅含空白器材的目录和当前问题。模型可用 `kit: "micro"` 或 `kit: "blank"`，逐项填写 `parts`，并提供 `bench`。以下是有效的微观提案。

```json
{
  "kit": "micro",
  "settings": {"steps": 80},
  "parts": [{"kind": "e", "values": {"vx": 0.6, "vz": 0.08}}],
  "bench": {"a": 1, "values": {"magZ": 65000}},
  "variables": [{"key": "bench.magZ", "min": 10000, "max": 120000}],
  "goals": [{"key": "posy", "op": "target", "value": 2.5, "tolerance": 0.02}],
  "budget": 16
}
```

对象编号 `a`、`b`、`c`、`gate`、`meter` 从 1 开始，器材变量 `part.0.vx` 使用从 0 开始的数组下标。自动优化不会移动门或表来追求达标。微观角度为 B–A–C。宏观仪表的 `subject` 应与 A 相同。连接弹簧使用 `spring: true`，固定 B 端可追加 `anchor: true`。外部提案仅接受白名单数字和选项，不接受执行脚本与回放轨迹。复验见[空白实验手册](../docs/lab-0.34.md)。

## 1. 共用契约

| 操作 | HTTP | MCP 工具 | 请求与返回 |
| --- | --- | --- | --- |
| 连续实验 | `POST /v1/protocol` | `world_protocol` | [由问题规划、诊断与复验](../docs/lab-0.35.md)，返回修正记录和可重算的场景。 |
| 联合实验 | `POST /v1/optimize` | `world_optimize` | [问题、限制和复验方法](../docs/lab-0.33.md)。可先检查 draft，再用确认过的 presetJson 执行 optimize。 |
| 实验搭建 | `POST /v1/setup` | `world_setup` | 从问题或条件构造可导入的初态预设，按需运行、对照或搜索一个变量。[字段与复现](../docs/lab-0.32.md#机器接口) |
| 电子响应对照 | `POST /v1/reference` | `world_reference` | 在相同初态和电场下分别积分两种参考方法，逐帧输出偶极、张量、受力和位置差 |
| 案例计算 | `POST /v1/model` | `world_model` | 传入案例编号、数值与可选参数。返回结果、公式、适用条件和可比的参考值 |
| 宏观力学 | `POST /v1/macro` | `world_macro` | 逐帧输出球心运动、动量、非接触合力、弹簧力、接触冲量、系统能量与仪器事件 |
| 跨物质学习、光谱校准与同位素 | `POST /v1/isotope` | `world_isotope` | 留出整个分子式，迁移受力参数，比较振动、气体热力学、三轴电场响应和双缸行程 |
| 电子结构与材料 | `POST /v1/structure` | `world_structure` | 计算多体竞争、价轨道和振动。可在末态的独立副本上训练与装缸或进行轴向加载 |
| 分子实验 | `POST /v1/chemistry` | `world_chemistry` | 传入原子或场景初态，返回连接、事件、几何和光谱对照。可加同帧拉伸、局部学习与宏观取样 |
| 连续多体推演 | `POST /v1/chain` | `world_chain` | 钢球落体、七体连锁、氢气活塞或自建设备，返回预测、对照、事件、曲线和物体误差 |
| 斜面碰撞 | `POST /v1/contact` | `world_contact` | 传入球与绝对平面，返回探测过程、留出结果、可选外部对照及冻结后的逐步核对 |
| 观测学习 | `POST /v1/discover` | `world_discover` | 提交实验初态或自定义数据，返回训练、验证、推测、时间序列与可选新高度复验 |
| 三维积分 | `POST /v1/integrate` | `world_integrate` | 输入三维初态和粒子编号。返回逐帧位置、速度、搭档、组成和事件 |
| 性质探究 | `POST /v1/inquire` | `world_inquire` | 直接传入[性质定义](contracts/example.inquiry.json)。返回预测、复验值、现实对照、训练数据、逐轮问题和 Markdown 报告 |
| 列模板 | `GET /v1/templates` | `world_templates` | 空参数，返回四份可复制的流程 |
| 检查草稿 | `POST /v1/validate` | `world_validate` | 传入 `{workflow}`，返回 `valid` 及 `problems`。结构错误直接拒绝，业务依赖不全时列出问题 |
| 独立预测 | `POST /v1/predict` | `world_predict` | 传入 `{scene}`，返回模型名、结局、采样间隔与 401 个核间距值 |
| 执行任务 | `POST /v1/run` | `world_run` | 传入 `{workflow}`，返回冻结的流程、执行记录、证据和所选节点的结果 |
| 局部学习 | `POST /v1/study` | `world_study` | 输入 `{scene,lo,hi}`，返回 33 点扫描的训练和验证数据。服务端不读取浏览器的私人档案 |
| 粒子资料 | `POST /v1/particle` | `world_particle` | 输入 `{"kind":"e"}` 或 `{"kind":"p"}`。每条记录包含单位、不确定度、关系符、来源及限制 |
| 瞬时观测 | `POST /v1/observe` | `world_observe` | 输入粒子导出中的 `initial`。位置为 Å、速度为 Å/fs、磁场为 T，Z 轴自旋投影用 ℏ 表示。返回力、能量和动量等 |

双氢任务的 `scene` 支持三维快照 `layout: "pair/2"`，含两颗 H、最多六块可旋转的绝对平面及作用强度和耗散。自制 H 的子结构可以带速度、自旋和制备磁场。来源 ID 仅作引用，不会赋予外部工具读取本地记录的能力。

旧版 `scene` 保留四个可变参数。速度为第一颗原子的 X 轴分量，范围 −0.5 到 0.5 Å/fs。第二颗固定 −0.085 Å/fs。初始坐标为 (−1.9, 0, 1.6) 和 (1.9, 0, 1.6) Å。平面位于 x = −0.55 Å。强度系数为 0.4 到 1.6，耗散为 0 到 0.15 fs⁻¹。其余参数由版本固定。

```json
{"scene":{"barrier":false,"speed":0.085,"strength":1,"damping":0.055}}
```

工作流文件本身是一份[草稿对象](contracts/workflow.schema.json)。提交运行时在外层加 `workflow` 字段。版本号是玩家的流程版本，`format` 决定怎样解析。契约不接受脚本、任意网址、文件路径字段或额外命令。问句只作文本处理。字段的合法性和节点之间的先后关系都需要验证。

### 改变参考方法的对照实验 · 1.23 起

可直接给 `world_reference` 或 `POST /v1/reference` 传入一份[示例请求](../examples/World-Lab-v0.31-request.json)。只填 `molecule` 即可取当前模型与对照模型的初始读数。两组共享初态和外场，随后各自逐步积分。A 为第一项，B 为第二项，均使用同一套受力代码。

```json
{
  "molecule": "n2",
  "a": "n2-qz",
  "b": "n2-limit",
  "geometry": {"bohr": 2.16},
  "field": [0.012, -0.004, 0.016],
  "wave": {"kind": "cosine", "durationFs": 12},
  "steps": 240,
  "every": 10
}
```

| 输入 | 取值与含义 |
| --- | --- |
| `molecule` | `ch2` 或 `n2`。CH₂ 采用单重态模型。 |
| `a`、`b` | CH₂ 默认 `ch2-raw-u` 和 `ch2-pure-u`。`raw` 表示 DZ 原始 CCSD(T)，`core` 表示分别按平均键长和键角作全电子修正的诊断模型，`cas` 表示单重态 CASSCF，`pure` 表示带受限迁移校准的单重态。末尾 `r` 或 `u` 分别使用受限起点或非受限起点。N₂ 默认 `legacy` 和 `n2-core`，另可选 `n2-tz`、`n2-qz`、`n2-lang` 和 `n2-limit`。`n2-core` 在两个方向分别外推并加上 MP2 芯层修正，不用均值标签。两种分子均可用 `legacy` 重现 v0.30。 |
| `geometry` | 省略时沿用工作台起始位置及速度。填写时按工作台的几何干预规则清零速度。N₂ 填 `bohr`（1.68–2.67 a₀），CH₂ 必须合填 `r1`、`r2`（各 1–1.21 Å）和 `angle`（90–114°）。允许操作范围大于标定范围，读取每帧的 `within`。 |
| `field`、`wave` | 场的三轴分量各为 −0.02 至 0.02 V/Å。省略波形时为恒定场。余弦 `cosine` 或单次脉冲 `pulse` 的 `durationFs` 为 2–200 fs，步进 0.1 fs。 |
| `steps`、`every` | 0–600 步，每步 0.1 fs。每 1–600 步记录一次，始末帧必存。稀疏采样只改变输出。 |

返回 `world-lab/reference-1`。`rows[i].a` 和 `.b` 中 `forces` 与 `energy` 仅指电场力和场能。`position` 与 `velocity` 同时受键势等内力和外场影响。`seedS2` 是同几何下的 UHF 起始行列式估计，只在适用区间内提供。`positionRms` 和 `forceRms` 对原子求矢量均方根。`permanentGap`、`inducedGap` 为两种偶极矢量之差的模，`energyChange` 为 B 减 A。初帧只改变参考方法，运动后差值也含两组构型分离的影响。组别与页面上下位置无关。

```sh
node -e "const a=require('./design/interfaces.cjs'),q=require('./examples/World-Lab-v0.31-request.json'); console.log(a.call('world_reference',q).rows.at(-1))"
npm run check:reference
```

网页导出的双轨迹 JSON 同时包含 `version` 和 `page`，支持重新导入。用 `npm run check:reference -- --file 双轨迹.json` 可从时间轴重算并逐帧核对所有测量。接口返回纯数值结果，适合分析和 `node scripts/check-field.cjs 文件路径` 复验。接口与网页均不向求解器传递文献表或留出标签。

沿用下节的 `world_isotope` 请求时，也可在 `probe.adaptive=true` 下传入 `probe.curve`。填写与分子匹配的新模型名，省略即保留原有响应。选项只作用于实时响应和相应场力。`fixed` 单点、学习模型和同位素校准保留原有方法。更多例子见[实验与证据](../docs/lab-0.31.md)。

### 实时电子响应 · 1.22 起

向 `POST /v1/isotope` 或 `world_isotope` 传入[完整请求](../examples/World-Lab-v0.30-request.json)。`calibration.source` 取 `transfer`，显式指定 `calibration.spin`。`probe.adaptive=true` 启用实时响应。单重态 CH₂ 还需 `spin=1`、`probe.refine=true` 和 `probe.singlet="cluster"`。N₂ 可采用 `preset="nitrogen"` 和 `target=[14,14]`，移除 `probe.singlet`。`driveStart` 指定实际施力的起点。只比较平衡构型时，一并省略 `driveStart`、`driveWave`、`driveTarget`。省略 `adaptive` 时保留旧行为。

需要调场时一并填写 `driveStart` 和 `driveWave`。示例中 `"driveWave": {"kind":"cosine","durationFs":12}` 从第 20 步开始，`probe.field` 表示各轴峰值，第 50 步过零，第 80 步反向到峰值。`kind` 还可选 `pulse`，仅在 0 到脉宽间施加一次正弦平方脉冲。`durationFs` 可取 2 到 200，步进 0.1。省略 `driveWave` 则持续施加恒定场。`driveTarget="opposed"` 时两区始终反向。`every` 改变输出密度，所有力仍在子步端点计算。

| 结果路径 | 含义 |
| --- | --- |
| `electric.electronic.field.live` | B 平衡构型的快速电子响应。`fixed` 保留原平衡求解结果供复核 |
| `motion.rows[i].electronic` | 当前组的瞬时价轨道能级、占据、布居、键指标、有效电荷、局域偶极、张量及迹均值 |
| `motion.rows[i].partner.electronic` | 双组实验中的 A，保留自己的位置和电场 |
| `motion.rows[i].wave` | 仅在启用波形时返回。`origin` 为触发步，`duration` 为 fs，`peak` 和 `field` 为峰值和瞬时三轴场，`factor` 为当前倍率，`rate` 为 V/(Å·fs) |
| `motion.rows[i].wave.power` 与 `motion.rows[i].power` | 调场功率与外场对原子做功的功率，均为 eV/fs。每个区域单独记录 |
| `electronic.bondScale` | 世界规则中的平衡键长倍率。各键的轨道跃迁长度按元素对和倍率确定，重新连接保持同一标尺 |
| `electronic.surface` | `ch2` 单重态局部模型、`n2` 固定核距离模型或 `local` 局部近似。`within` 表示是否在支持范围，氮分子另有 `insideTrainingRange` 标记 |
| `electronic.charges` 与 `electronic.local` | 每个原子的中性有效电荷与剩余的分子局域偶极。位置与电荷的一阶矩乘 4.803204713 后加上 local 即总偶极，单位 D |

`levels` 使用 eV，`populations` 是紧束缚价电子布居。`tensor` 和 `tensorMean` 使用 Å³。`every` 只抽取返回的时间点，不跳过积分步。数据不含每步高阶波函数。固定核校准值与跨物质气体回归值分别报告。

### 双组施力与精算 · 1.21 起

浏览器默认对新电子态场景启用精算。接口保留旧请求的计算方式。使用[双组三轴场请求](../examples/World-Lab-v0.29-request.json)调用 `POST /v1/isotope` 或 `world_isotope`。下列命令可直接从仓库根目录运行。

```js
const { call } = require('./design/interfaces.cjs')
const input = require('./examples/World-Lab-v0.29-request.json')
const out = call('world_isotope', input)
const end = out.motion.rows.at(-1)
console.log(out.electric.electronic.field.method, end.frame, end.partner.rms, end.rms)
```

| 可选输入 | 值与约束 |
| --- | --- |
| `probe.refine` | 布尔值。使用 `calibration.source=transfer` 且指定 `spin` 时可开启。缺省兼容旧版 |
| `probe.singlet` | `cluster` 选择扩展受限 CCSD(T) 偶极，需有可用解，不能与显式的 `refine=false` 同用。仍支持 `pair`、`mixed` |
| `driveTarget` | 传入时必须同时指定 `driveStart`。取 `A`、`B`（默认）、`both`（同向）或 `opposed`（A 反向） |

例子先从原场景第 150 步抽样，再在新双样本第 20 步加场，运行到第 150 步。每 10 步输出一行，共 14 行。双组时 `motion.rows[i]` 对应 B，`partner` 对应同一帧 A。仅 A 时主记录对应 A，不存在 `partner`。旧版仅 B 保持原字段。两组均与相同干预前状态的无场副本比较。`rows` 继续返回无场测量。`reveal=false` 不返回目标参考值。

`field.trial` 在适用时包含第二基组权重与前版轴向分量。`dipole.refined` 记录单重态半步与外推结果。`field.momentS2` 在 `cluster` 分支指受限参考态，`field.momentAtoms` 使用电子对布居，积分器约束有效电荷以符合所选偶极。固定核间距的复合校核通过浏览器或 `npm run check:response -- --distance-only` 发起，未覆盖运动参数。

### 外场进入原子运动 · 1.20 起

[受力请求](../examples/World-Lab-v0.28-request.json)使用同一个 `POST /v1/isotope` 和 MCP 工具 `world_isotope`。输入指定数值型 `calibration.spin`（0 表示自动选态），可选整数 `driveStart` 的范围是 0 至 `stop - 1`。每轴场强范围为 ±0.02 V/Å。示例使用 CH₂ 单重态，从双组实验的第 20 步开始施力，总共运行到第 150 步。普通 `rows` 继续返回无场基准，另起独立的 `motion.rows`，两者按绝对帧号对齐。

```js
const api = require('./design/interfaces.cjs')
const input = require('./examples/World-Lab-v0.28-request.json')
const out = api.call('world_isotope', input)
const f = out.electric.electronic.field
const motion = out.motion.rows
console.log(f.method, f.momentS2, motion.length)
console.log(motion[0].rms, motion.at(-1).frame, motion.at(-1).rms)
console.table(motion.at(-1).members)
```

- 此例的 `method` 为 `pair`，每十步保留一行，共 14 行。位移从 0 增至约 0.003820 Å。省略 `driveStart` 时不会新增受力段，零场请求得到相同轨迹。每个原子都有 `position`、`free`、`velocity`、`freeVelocity`、`force`、`charge`、`pinned`。外场力用 eV/Å，能量与转矩用 eV，速度用 Å/fs，功率用 eV/fs。受力段始终输出首尾帧，`every` 只影响返回密度。
- API 取 B 平衡构型的电荷和张量，按实时姿态计算场力。`source: null` 代表平衡构型。浏览器另可使用重新求解的现场快照。样本拓扑不再有效时中止相应核对，不会沿用断开的电荷和张量。
- `field.momentAtoms` 是计算永久偶极所用电子态的原子布居，`field.momentS2` 是该分支的自旋读数。受力使用经过中性约束和稳定方向投影的有效电荷。单重态默认优先选 `pair`，不可用时回退到受限分支。只有显式的 `probe.singlet = "mixed"` 会采用破缺对称的对照。指定不可用分支会报错。
- `field.tensorMean` 和 `alpha.predicted` 分别提供方向张量均值和气相标量。对照上一版使用 `field.axial.v027`、`alpha.response.v027`。数据稀少时可查 `alpha.response.guard.mode` 的 `sparse` 分支、`ceiling` 和 `capped`。严格检查响应的调用方应同步 [OpenAPI](contracts/openapi.json) 和 [MCP 契约](contracts/mcp-tools.json)。[模型边界及复验](../docs/lab-0.28.md)

### 单重态永久偶极和方向分量 · 1.19 起

[单重态电子对示例](../examples/World-Lab-v0.27-request.json)同时适用于 `POST /v1/isotope` 和 `world_isotope`。示例显式指定 `calibration.spin=1`。`probe.singlet` 可省略，也可填 `"mixed"` 选择低自旋近似、`"pair"` 选择自旋纯电子对解。显式指定的分支不可用时返回错误。这个参数只改变永久偶极及其相关输出，不会强行改变自旋多重度。

```js
const api = require('./design/interfaces.cjs');
const q = require('./examples/World-Lab-v0.27-request.json');
const predict = (singlet, reveal = false) => api.call('world_isotope', {
  ...q, probe: { ...q.probe, singlet }, reveal
}).electric.electronic;
const e = predict('pair');
console.log(e.field.method, e.field.magnitude, e.reference);
console.log(e.dipole.pair.s2, e.dipole.pair.occupations.slice(0, 2));
console.log(e.dipole.weak?.spread, e.dipole.weak?.expanded?.magnitude);
```

- 默认样例输出约 `pair 1.74191 null`。`field.magnitude` 是永久偶极大小，单位 D。`field.total` 为永久与诱导矢量之和。`field.method` 给出实际采用的算法，`dual` 表示两套 UMP2 矢量取平均。`dipole.weak.bases`、`dipole.pair` 和 `dipole.weak.expanded` 可用性受构型和计算预算限制，读取可选结果前先判空。
- 线性分子的 `field.axial.predicted`、`scaled` 和 `previous` 是算法输出、等比缩放与前一版本规则的分量对，顺序为沿轴、横向，单位 Å³。`polar.axial.axis` 为分子轴。`reference.axial` 仅在揭示且有匹配来源时提供。无适用轴向数据时相关字段为空。
- `alpha.response.previous` 在相同供体和几何上复算旧规则。`sensitivity` 给出逐一或成对移除电学供体的范围与最敏感组合。`selected` 新增 `bounded`、`compact`、`extended` 和 `curvature`，分别表示限制越界、低端回退、高端过渡和直接使用能量曲率。严格校验输出的客户端请同步 [OpenAPI](contracts/openapi.json) 或 [MCP 契约](contracts/mcp-tools.json)。[复验说明](../docs/lab-0.27.md)

### 电子态、联合弛豫与电学学习 · 1.17 起

[完整示例](../examples/World-Lab-v0.26-request.json)可作为 `POST /v1/isotope` 的请求体或 MCP 工具 `world_isotope` 的 `arguments`。使用 `calibration.source="transfer"`。省略 `spin` 沿用 1.16 算法，`spin: 0` 自动比较同一初始构型的两个多重度。偶数电子可指定 1 或 3，奇数电子可指定 2 或 4。场为 V/Å，自填 `probe.moments` 的 `dipole` 使用 D，`probe.data` 的 `alpha` 使用 Å³。只能填写当前训练库内未移除的其他分子。

```js
const api = require('./design/interfaces.cjs');
const q = require('./examples/World-Lab-v0.26-request.json');
const run = (spin, reveal) => api.call('world_isotope', {
  ...q, calibration: { ...q.calibration, spin }, reveal
}).electric.electronic;
const blind = run(1, false);
const scored = run(1, true);
console.log(blind.field.magnitude, blind.reference, scored.reference.theory.dipole);
console.log(scored.dipole.weak?.s2, scored.dipole.weak?.cluster?.magnitude);
```

- `rank` 给出候选和选定多重度，`state` 保留选定态的布居、空间对称性和自旋诊断。`scan.joint` 仅适用于两臂不同且联合求解通过的中心，带两根键的平衡长度、混合曲率和下降历史，顺序见 `scan.arms`。角度单位为度。`scan.fallback` 记录拒绝原因。
- `dipole.weak` 单列低自旋破缺对称分支。`state.s2` 是原行列式，`dipole.weak.s2` 是替代分支，两者不可混用。`weak.cluster` 为独立的有限基限制性 CCSD(T) 结果。`field.permanent` 和 `field.tensor` 是实际使用的矢量与张量。
- 1.18 新增 `alpha.response.baseMethod`、`beforeGuard` 和 `guard`。其中 `low/high` 表示训练集的 HF 范围，`weight` 为过渡权重，`folds` 为内层可比行数，`mae` 为空表示没有可用的复核误差。`selected` 在 `raw / ridge / combined` 外新增 `consensus`（中位数复核）和 `limited`（只减弱区间外偏移）。使用严格枚举的客户端请更新输出定义。默认 N₂ 可用上方示例改为 `preset: "nitrogen", target: [14, 14]`，保留 `spin: 0`。将 `reveal` 设为 `false`，可以在无参考分数时查看复核依据。
- `alpha.response` 包含原残差回归、联合校正、内层误差与最后采用的方案。`alpha.rows[].without` 每次都移除一整种供体后重新选模型。`calibration.omit` 可排除多种供体，当前目标默认排除，勿重复填写。以 CO₂ 为目标时加 `omit: ["N2"]`，以 N₂ 为目标时加 `omit: ["CO2"]`。
- 未揭示时，目标参考为空。揭示后，已知基态与选定态不匹配时仍隔离基态数据。`electronic.reference.theory` 和 `aux` 是分开的理论及目录对照，`equilibrium` 单列匹配的 HCO 光谱平衡结构，均不写回训练。复验用 `npm run check:electronic`。

### 跨物质学习与性质推演 · 1.16 起

在 [NH₂ 请求](../examples/World-Lab-v0.25-request.json)中设置 `calibration.source="transfer"`。复用 `POST /v1/isotope` 或 `world_isotope`。前者沿用本机服务的鉴权方式，后者把相同 JSON 放进 `arguments`。下例直接在进程内调用同一实现，先存预测，再揭示参考。

```js
const api = require('./design/interfaces.cjs');
const q = require('./examples/World-Lab-v0.25-request.json');
const run = (reveal, patch = {}) => api.call('world_isotope', { ...q, reveal, ...patch });
const blind = run(false);
const route = blind.heating.meta.recommended;
console.log(route, blind.heating.end[route].endT, blind.electric.gas.alpha);
console.log(blind.heating.end.reference); // null
const scored = run(true);
console.log(scored.calibration.maeAfter, scored.heating.end.reference?.endT);
const ablated = run(false, { calibration: { ...q.calibration, omit: ['H2O'] } });
console.log(ablated.heating.end[ablated.heating.meta.recommended].endT);
const reverse = run(false, { heating: { initial: 700, mmol: 20, endT: 900 } });
console.log(reverse.heating.end.field.heat);
```

| 字段 | 本机接口约定 |
| --- | --- |
| `calibration` | `kind` 取 `fundamental` 或 `harmonic`，`vary` 取 `joint`、`depth` 或 `bend`。可选 `pool` 为 `core` 或 `extended`。按母体分子式排除目标。`omit` 额外移除库内物质，例 `["H2O"]` |
| `calibration.data` | 替换某项训练谱线，例 `[{"formula":"H2O","bands":[1595,3657,3756]}]`。与所选口径相同，单位 cm⁻¹，升序、保留简并、条数匹配。不接收目标、重复或已移除物质 |
| `heating` | `initial` 100–3000 K，`pressure` 0.01–10000 kPa，`mmol` 1–100。前两项省略时使用实验温度和压力，气量默认 20 mmol。给定 `heat` −5000 至 5000 J 或 `endT` 100–3000 K，严格二选一。无可行解时报错 |
| `probe` | `field` 按 x、y、z 给出电场，分量在 ±0.02 V/Å 以内。`data` 可替换其他训练物质的极化率体积，例 `[{"formula":"NH3","alpha":2.42}]`，单位 Å³，属于自填数据 |
| `device` | `source="calibration"` 对比同一 B 样本的原始和迁移频谱。`observeSteps` 取 1–120，活塞行程 m，差值 `deltaMm` 用 mm。该装置与定压计算分开计时 |

`heating` 和 `probe` 只用于结构迁移。省略时使用默认设置。`learn` 控制旧版热容学习的详细输出。此开关不关闭迁移实验内部计算的热容模型。`reveal=false` 隐藏目标的参照、几何偏差和评分，保留训练记录。它是实验流程控制，数据随离线软件分发，不能作为保密机制。

- `calibration.transfer` 保存伸缩与弯曲权重、各训练物质的贡献和内层复验，`calibration.geometry.rows` 给出平衡几何。质量相同时，A 用原受力，B 用迁移受力。质量不同时，A、B 同用迁移参数，另算原参数 B0。
- `heating.rows` 的 ΔH 和 ΔS 相对 500 K。`heating.end` 从给定初温起算，`raw`、`field`、`learned` 分别对应原参数、结构迁移和联合估计。`meta.recommended` 选择其中一条。焓变用 J/mol，热容和熵变用 J/(mol·K)，热量、做功、内能变化用 J。表值不覆盖时对应位置为 `null`。
- `electric.field`、`electric.measurement`、`electric.learning` 分别描述平衡结构的电场读数、三轴微扰与跨物质回归。未满足训练条件时 `learning.trained` 为 `null`。`gas.source` 标明诱导介电估计所用的极化率来源。探针不修改运动方程。

执行 `npm run check:transfer` 对照[实验报告](../examples/World-Lab-v0.25-result.json)与[逐种留出得分](../examples/World-Lab-v0.25-holdout.json)。报告为便于阅读的摘录。完整字段以 [OpenAPI](contracts/openapi.json) 和 [MCP](contracts/mcp-tools.json) 为准。[实验手册](../docs/lab-0.25.md)列出外推与误差限制。

### 势能校准 · 1.15 起

沿用 `world_isotope` 和 `POST /v1/isotope`。省略 `calibration` 保持原来的实验方式。使用[完整输入](../examples/World-Lab-v0.24-request.json)时，建议先关闭 `reveal` 生成预测，第二次只打开 `reveal` 复算并查看误差。

```sh
node -e "const a=require('./design/interfaces.cjs'),q=require('./examples/World-Lab-v0.24-request.json'); for(const reveal of [false,true]){const r=a.call('world_isotope',{...q,reveal});console.log(r.calibration.params,r.calibration.maeAfter,r.devices[0].peaks)}"
npm run check:calibration
```

| 输入 | 约定 |
| --- | --- |
| `calibration.source` | `light` 为默认值，仅拟合 A。`others` 排除当前分子式，再用训练表中有同口径数据的物质。`custom` 必须同时提供 `calibration.bands`，表示玩家自填的 A 光谱。 |
| `calibration.kind` | `fundamental` 拟合基频，得到等效参数。`harmonic` 拟合谐振常数。氢分子默认后者，其他默认前者。没有同口径数据时不替换。 |
| `calibration.vary` | `depth` 只调势阱深度倍率，`bend` 只调相对弯曲刚度，`joint` 默认同时拟合。仅有双原子训练样本时只估计深度。 |
| `observedB` | 可选顶层数组，与 `calibration.bands` 分开。只用于预测之后的评分，来源标为 `player`，不能替换内置参考。两个数组均要求升序、完整、简并项重复、1–20000 cm⁻¹。 |
| `device.source` | 用 `calibration` 为同一个 B 装入校准前后的两份频谱。仅需 `calibration` 参数。`field` 在校准实验中使用校准后的 A/B。`learned` 或 `guarded` 需 `learn=true`，独立采用原参数的 A/B。 |

`calibration.history` 记录接受的迭代，`loss` 是无量纲的对数均方根误差。`training` 保存训练分子、来源、目标和拟合前后的谱线。`role` 区分同位素留出、母体留出、同质量复验及来源未核实。`rows[].B0` 来自原参数的独立积分，`calibration.measurement` 和 `B.measurement` 对应校准前后的过零测量。`cp.contributions` 按振型配对给出热容变化，`cp.residual` 是总变化减去各项之和。热容单位为 J/(mol·K)。`devices[].peaks` 给出四项绝对值最大时的有符号差值、步数和装缸后秒数。

`reveal=false` 时保留校准用的训练信息，隐藏目标参考、评分、验证温度序列和 `calibration.external`。同质量复验中 A 的训练谱线也对应 B，不能视作盲测。用户输入的光谱应自行核实来源。见[参数和局限](../docs/lab-0.24.md)及[复验输出](../examples/World-Lab-v0.24-result.json)。

### 同位素双样本 · 1.14

把[水的完整请求](../examples/World-Lab-v0.23-request.json)作为本机 HTTP 请求体或 MCP 工具 `world_isotope` 的 `arguments`。若只需在本机复算，可以直接调用相同的处理函数。

```sh
node -e "const api=require('./design/interfaces.cjs'),req=require('./examples/World-Lab-v0.23-request.json'); const r=api.call('world_isotope',req); console.log(r.sourceIds,r.A.measurement,r.B.measurement,r.shift,r.devices[0].rows.at(-1))"
```

| 字段 | 含义与边界 |
| --- | --- |
| `steps`、`atom` | `steps` 必填，先对初始场景积分 0–600 步。可选 `atom` 指向目标分子的一个原子。未选时取第一个已连接的分子。取样失败会返回错误。 |
| `preset`、`atoms` | 可选其一。默认水初态。自设原子、`settings` 和 `reaction` 与 `world_structure` 共用校验。单次接口限制为至多 8 个原子，密集团簇另有计算量限制。 |
| `target` | 按返回的 `sourceIds` 顺序给出 B 各原子的质量数。可先省略此项查看顺序。默认水的编号是 `[1,6,7]`，`[16,2,2]` 将两个氢换为氘，`[16,1,1]` 作同质量对照。 |
| `mode`、`work`、`stop` | `mode` 按 A 组波数升序从 0 开始，默认最高频。每份激发 0.00001–0.08 eV，默认 0.003。随后每步 0.1 fs，运行 10–2400 步，默认 720。 |
| `every` | 每隔多少步返回一次位移，保留首末点，至多 160 个间隔。周期始终使用所有积分步。`measurement.nu` 在没有完整周期时为 `null`。 |
| `T`、`pressure` | 气体性质的温度 100–3000 K、压强 0.01–10000 kPa。默认 700 K、101.325 kPa。 |
| `learn`、`reveal` | 两个布尔项默认为 `false`。`learn` 排除两份样本的母体后训练。`reveal` 控制参考和误差是否出现在响应中。无对应核素数据时参考为空。 |
| `device` | 省略时不装缸。`source` 可取 `field`、`learned`、`guarded`，后两者要求 `learn=true`。`observeSteps` 为 1–120 步，每步 0.05 s。可另设 `T`、`outside`、`amount`、`volume` 和 `mass`，单位为 K、kPa、mmol、L、kg。 |

`A` 和 `B` 含波数、测量、气体和理想链性质，`matched` 给出配对、重叠和歧义。`rows` 是位移投影，单位 Å。`devices[0].rows` 按装缸后秒数记录两只活塞。`x` 用 m，`work` 用 J。差值按 B 减 A，`deltaMm` 用 mm。查看[默认输入的逐步结果](../examples/World-Lab-v0.23-isotope-pistons.csv)和[误差定义](../docs/lab-0.23.md)。

揭示且 B 组有匹配光谱时，`followup` 会给出偏差最大的模式、偏差、复验建议和要修改的单个字段。按其 `field` 把 `mode`、`work` 或 `stop` 改为 `value` 即可复验。建议延长窗口时可省略 `every` 以自动选择抽样间隔。模式简并或不能再调整时字段为空。原请求、模型权重和参考表保持不变。

### 电子结构与材料 · 1.13 起

[水与双缸](../examples/World-Lab-v0.22-request.json)和[三体换键](../examples/World-Lab-v0.22-exchange-request.json)都可作为请求体或工具的 `arguments`。以下命令直接调用同一处理函数。

```sh
node -e "const api=require('./design/interfaces.cjs'),req=require('./examples/World-Lab-v0.22-request.json'); const {electrons,thermal,fiber}=api.call('world_structure',req);console.log(electrons.gap,thermal.summary,thermal.cells.at(-1),fiber.inferred.modulus)"
node -e "const api=require('./design/interfaces.cjs'),req=require('./examples/World-Lab-v0.22-exchange-request.json'); for(const speed of [0.09,0.065])console.log(speed,api.call('world_structure',{...req,speed}).events)"
```

| 请求字段 | 行为与单位 |
| --- | --- |
| `steps`、`every` | 必填步数 0–600。每步 0.1 fs，返回首末步，最多 100 个间隔。单次计算有规模限制，密集团簇可能需要减少步数。 |
| `preset` 或 `atoms` | 默认 `exchange`。预设包括 `water`、`dihydrogen`、`formaldehyde`。自设 1–8 个原子，沿用下节原子字段。`atom` 按末帧编号选择目标，未提供则优先选择已成键的组。 |
| `speed`、`offset` | 仅对 `exchange` 设置 N 入射速度（Å/fs）及偏移（Å）。`settings` 控制原子相互作用。`reaction` 省略时保留预设，`{}` 开启默认多体规则，`null` 关闭。可设置 `competition`、`coupling`、`hopping`。 |
| `thermal` | 请求弛豫、振动与热容。`T` 为 K，`outside` 为 kPa。`learn` 为真才允许 `measured`、`reveal` 或双缸。默认不训练、不揭示。`measured` 的行如 `{"formula":"CH4","T":700,"cp":64.1}`，单位 J/(mol·K)，拒绝重复和目标物质。 |
| `thermal.install` | `field` 为原始单缸，`pair` 为原始和学习两缸，`guarded` 为原始和验证加权两缸。后两者需要 `thermal.learn=true`。可用 `thermal.validation=true` 单独取得权重、预测和已揭示的误差。`amount` 为 mmol，`volume` 为 L，`mass` 为 kg，`observeSteps` 为 1–120 个 0.05 s 步。省略安装时请同时省略气缸参数和观察步数。 |
| `fiber` | `pair` 取两端原子编号，如 `"6/7"`。`joint` 为 N/m，`gap` 为 Å，`site` 为 Å²，`fill` 为 0–1 间的正数，`length` 为 mm，`section` 为 mm²，`strain` 以百分数输入。`observeSteps` 为 1–500 个微观步。 |

读 `frames` 中的 `competitions`、`correction`、`momentum` 与 `events` 可追踪换键。`truncated` 表示事件数超出 4096 条。`electrons` 是末帧团簇，HOMO 和 LUMO 的下标从零起。`thermal.fit.training` 保存训练输入，`thermal.variation` 记录再去掉一种训练物质后的预测。`thermal.reference` 及 `evaluation` 只在揭示后提供参考对照。`thermal.spectralCheck` 同样仅在揭示后提供，按升序核对独立光谱数据。`harmonic` 为空表示缺少谐振参考。`thermal.cells` 按经过时间分组，`fiber.trace` 记录另一副本的实时加载，`fiber.detached` 表示结构是否失去夹持。缺少稳定成键结构时，振动与夹持请求会被拒绝。

[模型边界、单位与复验](../docs/lab-0.22.md) · [请求校验和求解](structure.cjs) · [完整约束](contracts/openapi.json)

### 分子实验 · 1.12

[水的拉伸请求](../examples/World-Lab-v0.21-request.json)、[氧气长观察窗](../examples/World-Lab-v0.21-oxygen-request.json)与[同推力载荷](../examples/World-Lab-v0.21-loads-request.json)均可直接作为 HTTP 请求体或 MCP 的 `arguments`。本机也可用下列命令直接调用共用入口。

```sh
node -e "const api=require('./design/interfaces.cjs'),req=require('./examples/World-Lab-v0.21-request.json'); console.log(api.call('world_chemistry',req).study.actual)"
```

| 字段 | 约束与含义 |
| --- | --- |
| `steps`、`every` | 运行 1 至 1200 步，微观每步 0.1 fs。默认按步数除以 100 向上取整采样，最多 120 个常规间隔。额外保留干预帧和末帧 |
| `preset` 或 `atoms` | 默认 `water`，也可用 `methane`、`ammonia`、`carbon`（二氧化碳）、`oxygen`、`nitrogen`。自定义时给出 1 至 12 个对象，每个含 `k`（小写 h、o、c、n、p、e）和三维坐标 `x,y,z`（Å）。可选 `vx,vy,vz`（Å/fs）和 `pin`。固定对象不能带非零速度 |
| `settings` | 可选参数 `depth`、`drag`、`bend`、`scale`、`dwell`、`waterAngle`，默认值和上下限与界面共用[规则表](../src/live-chemistry.js) |
| `stretch` | 第 `at` 步对已确认的键 `id`（较小编号在前，如 `1/6`）输入 `work`，单位 eV。启用 `learn` 才能设置同帧 `control`（默认 2 eV）和 `windowFs`（8、16 或 24，默认 8）。干预后须保留完整观察窗。两个能量均限 0.001 至 50 eV |
| `dose` | 对末态原子 `id` 所在组分，用 `moles` 和 `force` 返回千克与推力单独贡献的加速度。给出 `observeSteps`（1 至 120）才继续运行宏观副本。开启 `pair` 时加入同推力双倍质量球，未指定观察步数时默认走 10 步。每球至少 1 g，取样量至多 10000 mol |

返回 `frames` 中的 `linked` 区分候选和已确认的键。`groups` 使用分子实验末态。`study` 的 `train`、`probes` 和 `check` 分别是初始训练、自选探测和留出验证。读 `trainingBreaks` 和 `trainingCount` 判断是否见过两种结局。`trace` 同时保存两条路径的距离与连接状态。断开时间 `brokenAt` 是相对干预的步数，乘以 `dtFs` 才是 fs。

`dose.trace` 从取样一刻重新计秒。每步 0.05 s，`loads` 同时给出当前推力贡献 `forceOnlyAx` 和通过速度差算出的 `actualAx`，第一行后者为 `null`。这些步骤在副本内继续计算，不改写分子末态。接口验证示例见[自动测试](../tests/chemistry.test.js)，参数和适用范围见[实验手册](../docs/lab-0.21.md)。

### 复算三维实验与独立案例

以下请求可直接作为 HTTP 请求体或 MCP 工具的 arguments。使用 `world_model` 时，`x` 对应[案例](../src/casebook.js)里的主输入。例如 C07 取 10 s、初始浓度 16 mmol/L、速率常数 0.15 s⁻¹。额外参数只允许所选模型使用的字段。

```json
{"id":"C07","x":10,"params":{"initial":16,"rate":0.15}}
```

使用 `world_macro` 可直接复算[宏观力学](../docs/live.md#宏观力学)。可组合球、方块和圆柱轮共最多 12 个运动体，或使用已指定氢气的独立气室，支持最多 8 个绝对平面和 1 至 200 步。每个球必须有 `x,y,z,massKg`。其余参数见 [OpenAPI](contracts/openapi.json)。坐标、质量、时间、外力使用 m、kg、s、N，平面角度用度，角速度用 rad/s。重力向量为 (gx, gy, −gravity)，默认 (0, 0, −9.81)。`air` 为介质密度，默认 0。每步 0.05 s，首帧保留输入。下例在一秒时球心为 (1, 0, 5.095) m。

```json
{"steps":20,"balls":[{"x":0,"y":0,"z":10,"massKg":2,"fx":4}],"environment":{"gravity":9.81},"planes":[{"z":0,"ry":0}]}
```

协议 1.6 的 `world_macro` 还支持最多 12 件 `instruments` 和 48 根 `springs`。仅使用这些旧字段时球从 1 开始编号，依次分配平面和仪器编号。弹簧参数 `a,b` 是两个球的编号，`length,stiffness,damping` 分别为原长、刚度、阻尼，单位为 m、N/m、N·s/m。同一对球最多连接一次。

协议 1.7 新增 `boards` 和 `rods`。最多 8 块有限板，编号接在仪器后。板中心用 `x,y,z`，尺寸用 `length,width,thickness`，旋转角用 `rx,ry,a`。杆按两球输入时的距离连接，最长 100 m，12 球最多 66 对。相同端点不能再接弹簧。各帧 `rods` 提供设计长度、实际间距和有符号误差，`stepReading.meanRod` 表示该球的整帧平均杆合力，单位 N。

下例中两颗球的质量分别为 1 kg 和 3 kg。第一颗球受水平 8 N 推力。无重力时定长杆使两球的水平加速度均为 2 m/s²，杆合力的 X 分量分别为 −6 N 和 +6 N。有限板位于球下方。

```json
{"steps":20,"balls":[{"x":0,"y":0,"z":1,"massKg":1,"fx":8},{"x":1,"y":0,"z":1,"massKg":3}],"environment":{"gravity":0},"boards":[{"z":0,"ry":0,"length":5,"width":2,"thickness":0.1}],"rods":[{"a":1,"b":2}]}
```

```json
{"steps":20,"environment":{"gravity":0},"balls":[{"x":-1.5,"y":0,"z":1.3,"massKg":1},{"x":1.5,"y":0,"z":1.3,"massKg":2}],"springs":[{"a":1,"b":2,"length":2.2,"stiffness":6,"damping":0.08}],"instruments":[{"kind":"timer","x":-1.2,"y":0,"z":1.3,"ry":90,"rad":0.6,"direction":"positive"}]}
```

此例两端起始受力为 +4.8 N 和 −4.8 N，弹簧初始势能 1.92 J。仪器可选方向光电门 `timer` 或球形探针 `probe`。每帧 `system.energy` 含弹性势能，单球 `energy` 仅含球本身的动能和重力势能。`stepReading` 给出整帧平均接触力及加速度，初态为 null。帧内穿越和碰撞时刻见 `events[].seconds`。两球碰撞的 `before`、`after` 和 `masses` 按事件中的 `id,target` 排列。响应顶层的 `substeps` 是基础子步数，实际子步数以各帧为准。`incomplete` 为 true 时应检查该帧是否达到接触或事件上限。

使用 `world_integrate` 时，每行按类型和 XYZ 输入，可附速度三分量。按顺序从 1 编号，H 的组分可用 `H1.1e` 等标识。每步 0.1 fs，每步内含 5 个小步，允许 1 至 200 步。结果的第 0 帧是设置环绕参数后的初态。下例跟踪第 2 行的电子。

```json
{"rows":"p,0,0,1.25\ne,.529,0,1.25","follow":"2","steps":10,"rules":{"fieldY":0.01},"orbit":{"radius":0.529,"factor":1,"inclination":58,"node":28,"phase":120,"radial":0,"reverse":false}}
```

当可相互作用的粒子恰为两个质子和一个电子时，每帧的 `ion` 附带[双中心计算](../docs/mechanics.md)的核间距、重叠、成键与反键能量和力。其他构型返回 null。独立计算不会修改浏览器中的实验或读取本地存档。

### 装置与仪表学习 · 1.8

`world_macro` 按 `balls → rigids → cells → planes → instruments → boards → meters` 从 1 分配对象编号。`hinges`、`springs`、`rods` 是连接，不占对象编号。轮轴默认通过 B 的质心，支持世界坐标系中的轴向和锚点。转速为 rad/s，限矩为 N·m。下例把一只轮装到固定的基座上，通过仪表读取相对角速度。

```json
{"steps":12,"rigids":[{"kind":"box","x":0,"y":0,"z":1,"pin":true},{"kind":"wheel","x":0,"y":-0.45,"z":1}],"hinges":[{"a":1,"b":2,"speed":5,"limit":1}],"meters":[{"subject":2,"channel":"rate","threshold":1}]}
```

气缸示例使用指定的 H₂ 气样。负载编号为 1，气室编号为 2。气量单位 mmol，温度 K，面积 cm²，容积 L，背压与压力读数 kPa，行程 m。下例返回气缸行程、功、压力、仪表与机械系统读数。实际微观来源可在三维工作台的取样记录中检查。

```json
{"steps":12,"rigids":[{"kind":"box","x":0,"y":0,"z":1,"massKg":2.4}],"cells":[{"species":"H2","amount":33,"piston":{"load":1}}],"meters":[{"subject":2,"channel":"pressure","threshold":132,"edge":"falling"}]}
```

`world_discover` 的 `scene` 采用上述宏观输入，省略 `steps`。现场任务 `flight`、`impact`、`spring`、`gas` 分别控制施力、入射速度、弹簧端距、气室体积。`id` 和 `peer` 指定目标与搭档。`thermal` 使用仓库参考表，`table` 接收 `data` 数值对或仪表序列。可用 `reference`、`referenceSource` 补充对照，`reuse` 接收上次响应里的同名训练字段。工作流的 `test` 在冻结留出预测后才进行核对。

```json
{"kind":"thermal","n":7,"workflow":["plan","sample","fit","sample","fit","test","report"],"holdout":[450,800,1300],"query":800}
```

[可直接发送的仪表学习请求](../examples/World-Lab-v0.17-request.json)在第 10 步冻结 12 个预测，再将起始高度改为 3 m。仪表使用 `kind: "table"` 与 `meterSeries`，不能同时指定外部表格、历史样本、轨迹或其他留出点。原试验与可选的换高度试验合计不超过 400 步。

- `metrics` 对应末段历史留出，`series.metrics` 对应冻结后新取得的读数。两组不能混用。
- `meterSeries.reboundZ` 是新球心高度。仅允许竖直单球、水平反弹面和逐步 Z 速度采样。返回 `rebound.baseline`、`rebound.revised` 和 `rebound.rows`。两种速度误差都使用预测减去模拟仪表，单位 m/s。
- `trajectorySteps` 适用于已识别质量和重力的自由运动。训练数据与请求副本不写入浏览器档案。[协议回归](../tests/machine-api.test.js)与[换高度测试](../tests/rebound.test.js)覆盖参数、边界及读数。

### 连续多体推演 · 1.10

### v1.11 连续预测与外部对照

`POST /v1/chain` 和 MCP 工具 `world_chain` 接受相同参数。浏览器新实验默认选择 `audit` 和 0.0001。兼容旧接口的调用默认使用 `fast` 和 0.01。

| 输入 | 说明 |
|---|---|
| `profile` | `fast` 使用 RBF-40 和较少子步，`refined` 使用 RBF-72-X 和主模拟积分设置，`audit` 加上快速与双倍宏观子步对照 |
| `resolution` | 0.01、0.001、0.0001。速度单位 m/s，力单位 N。沿用首轮标定时不可更换读数精度 |
| `preset: "fall"` | 两颗钢球。target 选 1 或 2，建议 12 步。未传 external 时附带对应教学样例 |
| `external` | `kind` 取 `instrument` 或 `reference`，`source` 填来源，`csv` 传数字 CSV 文本。位置指定 `target`，气室指定 `cell` |
| `external.interpolation` | 位置用 `linear` 或 `hermite`。外部读数首列 `frame` 或 `t_s` 均按场景绝对时间，不按干预重新归零 |
| `external.fitGravity` | 仅无额外竖向作用的自由球可选。用前半段 `z_m` 拟合，后半段验证。结果独立返回，不自动修改请求场景 |

```js
const { call } = require('./design/interfaces.cjs');
const args = require('./examples/World-Lab-v0.20-request.json');
const report = call('world_chain', args);
console.log(report.external.gravity, report.diagnostics.metrics);
const gas = call('world_chain', { preset: 'transducer', steps: 300, profile: 'audit' });
console.log(gas.diagnostics.first, gas.diagnostics.firstBond);
```

`diagnostics.metrics` 中的 `primary` 为同步预测，`fast` 为快速基线，`half` 要求双倍宏观子步。`sameFrame` 为已匹配且同一步的事件数，`missed` 是预测后未发生的次数，`extra` 是模拟中出现、预测未覆盖的次数。时间差分别以秒和飞秒计。 `diagnostics.contacts` 列出同一步多次接触或计数不一致的对象对，含子步、门槛与接触时刻。`external.channels` 的每个样本保留原始值、预测、模拟与状态，跳过时数值用 null。完整列名和插值边界见[实验手册](../docs/lab-0.20.md)。

### 原有移门对照

使用 [完整请求](../examples/World-Lab-v0.19-request.json) 就能复算移门对照。以下代码演示同一份处理函数，运行不需要启动网络服务。

```js
const { call } = require('./design/interfaces.cjs');
const request = require('./examples/World-Lab-v0.19-request.json');
const gate = call('world_chain', request);
console.log(gate.overlap, gate.contrast);
const gas = call('world_chain', { preset: 'transducer', steps: 300 });
console.log(gas.chambers[0].peakStroke);
```

| 字段 | 用法 |
| --- | --- |
| `steps` | 必填整数。内置场景 1 至 360，外部自建场景 1 至 100 |
| `preset` 或 `scene` | 两者只可填一个。省略时用七体装置 `cascade`。氢气活塞为 `transducer`。自建 `scene` 采用 `world_macro` 的初始对象、仪器和环境字段，步数写在请求外层 |
| `target` | 重点跟踪的宏观运动体编号。默认取内置车架、气缸负载或第一件自建运动体 |
| `range` | 设为 true 时额外计算两次标定扰动。返回 `rows[].range`，单位 m。默认关闭 |
| `change` | 可选的单变量干预。给出 `kind`、`id`、`value` 和可选的 `at`。干预步从 0 开始，必须早于窗口终点 |
| `reuse` | 仅用于有干预的请求。true 表示只沿用原接触或弹簧标定，默认重新探测 |

`move` 设置门或探针的 Y 坐标，`spring` 设置弹簧刚度，`detach` 断开弹簧且不填值。弹簧按数组从 0 起编号。`gravity` 使用 id 0，设置朝负 Z 的重力。`mass`、`vx`、`mu`、`amount` 分别指定运动体质量、X 速度、接触摩擦和气室取样量，按场景对象编号填写。气量单位为 mmol。

返回的 `rows` 只覆盖干预后的核对窗口。`position` 是逐步位置平均差，`overlap` 只比较相同对象和时刻的新旧预测，`contrast` 比较实际模拟与未改动副本。`scores` 记录事件配对，`events` 逐条保留预测时间、观测时间和冲量，时差为观测减预测。单位为 m、s、N·s、J，微观事件另列 fs。气室返回 `chambers` 中的压强 kPa 和行程 m。两种世界时间按步号对齐。完整限制见[模型说明](../docs/lab-0.19.md)。

### 单次接触与材料 · 1.9

[最小完整请求](../examples/World-Lab-v0.18-request.json)同时适用于 `POST /v1/contact` 与 MCP 的 `world_contact`。调用仅使用请求中的球与平面，返回结果不会写入网页档案。运行以下 Node.js 代码可直接对照本机内核。网络和进程接入见下文。

```js
const { call } = require('./design/interfaces.cjs');
const input = require('./examples/World-Lab-v0.18-request.json');
for (const options of [{}, { condition: 'pass' }]) {
  const result = call('world_contact', { ...input, ...options });
  console.log(result.fit, result.measured.mean, result.measured.rows.at(-1).position);
}
```

| 输入 | 含义 |
| --- | --- |
| `ball`、`plane` | 必填，宏观碰撞球与绝对平面，字段沿用 `world_macro` 单件输入。可提供 `environment` 指定重力、风和空气密度 |
| `advance`、`budget` | 先推进 0 至 80 步，默认 0。探测上限 3 至 12 次，默认 9。每步 0.05 s |
| `run` | `learn` 默认仅学习，`live` 冻结当前初态并实算，`trial` 在独立副本核对不同的入射条件 |
| `trial` | 仅在 `run: "trial"` 时必填。提供法向入射速率 `u`、沿面速度 `t`、有符号轮缘速度 `s`（m/s）及面内方位 `angle`（度） |
| `condition` | 可在 live 或 trial 冻结后只改为 `bounce`、`pass` 或 `stick`。同初态的 live 分支需与当前模式不同。省略会沿用原模式 |
| `material` | 可选。用 `data` 中的 `{x,y}` 数值对拟合一个性质。需提供 `x,y,unitX,unitY,query,source`，可选 `mode,holdout`。以 `field` 指定 `rho,rest,mu,cd` 之一。换算后在推进前应用到球 |
| `reference` | 可选。写明 `source` 与 `data`，每行 `[u,n]` 或 `[u,t,s,n,v,w]`，共 1 至 64 行。只做外部误差对比，具体方向见[斜面说明](../docs/lab-0.18.md) |

`training` 与 `tests` 分列探测和留出。若 `fit.complete` 为假，只报告可识别范围，不能假定存在 `run` 或 `measured`。完整核对结果里，`measured.mean` 为三维速度误差均值，`measured.free` 为无接触预测的对应误差，`measured.position` 是平均位置差，终点差要读 `measured.rows.at(-1).position`。返回的 `report` 含方法、逐步读数及复验建议。

`world_macro` 另提供可选 `stepReading.ledger`，含当步质量、重力、外力、平均阻力、弹簧力与各接触对象的法向、切向冲量。冲量单位 N·s，按步长换算成 N 后再与平均力汇总。无有效积分步时不应把缺失读数当成零力。

`npm run check:contact` 会检查两份逐步 CSV 与共用入口的计算结果。[协议测试](../tests/machine-api.test.js)另行通过 HTTP 与标准输入输出调用。浏览器离线包不包含 Node.js 服务进程。

## 2. 本机 AI API

[OpenAPI 描述文件](contracts/openapi.json)按 [OpenAPI 3.1.1](https://spec.openapis.org/oas/v3.1.1.html) 编写。在宿主进程中设置临时环境变量 `WL_TOKEN`（32 至 256 位随机字符串），再运行 `node design/bridge.cjs --http`。本机客户程序从同一受信环境取得该令牌。浏览器工作台直接调用内核，无需令牌。下列 Node.js 客户端示例可保存为 `client.mjs`，用 `node client.mjs` 运行。

```js
const base = 'http://127.0.0.1:8787/v1';
const headers = { Authorization: 'Bearer ' + process.env.WL_TOKEN };
const index = await fetch(base + '/templates', {headers});
if (!index.ok) throw new Error('GET ' + index.status);
const {templates} = await index.json();
const result = await fetch(base + '/run', {
  method: 'POST',
  headers: {...headers, 'Content-Type': 'application/json'},
  body: JSON.stringify({workflow: templates[0]})
});
if (!result.ok) throw new Error('POST ' + result.status);
console.log((await result.json()).summary);
```

返回码包括 400 格式错误、401 令牌无效、403 主机或来源不符、404 操作不存在、413 超过 64 KiB、415 内容类型不符、422 数据或依赖不合法。服务器只绑定 127.0.0.1，未开放跨域、互联网发布、多人账号、文件读写或模型训练。正式发布前需补齐多用户隔离、速率限制、连接管理与审计。

## 3. MCP 进程

用客户端的本地进程配置指向 `node`，参数依次为 `bridge.cjs` 的绝对路径与 `--stdio`。协议固定使用 **2025-11-25**，仅声明工具能力。按 [MCP 初始化规范](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle)协商，客户端无法接受该版本时应停止。按 [stdio 传输规范](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)逐行读写 JSON-RPC。标准输出保留给协议消息。

```json
{
  "command": "node",
  "args": ["D:/WorldLab/design/bridge.cjs", "--stdio"]
}
```

上面的路径是安装位置示例。以下每行是一条客户端消息，实际使用时等待初始化响应再发送就绪通知。

```jsonl
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"lab-client","version":"1.0"}}}
{"jsonrpc":"2.0","method":"notifications/initialized"}
{"jsonrpc":"2.0","id":2,"method":"tools/list"}
{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"world_predict","arguments":{"scene":{"barrier":false,"speed":0.085,"strength":1,"damping":0.055}}}}
```

[工具清单](contracts/mcp-tools.json)与 HTTP 入口由同一张表生成。按 [MCP 工具规范](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)，成功时提供 `structuredContent` 和兼容文本。工具执行失败返回 `isError`，未知工具返回协议错误。此版本只提供工具服务端，未实现远程 MCP 传输或连接任意外部工具。

## 4. 性质探究与外部建议

用 `node` 在根目录可直接复现探究计算。HTTP 和 MCP 接受同一个 `spec` 对象。对于网页的「数据 JSON」，请取其中的 `result.spec`。接口只运行本次计算，不写入浏览器的研究记录。

```js
const {call} = require('./design/interfaces.cjs');
const spec = require('./design/contracts/example.inquiry.json');
const output = call('world_inquire', spec);
console.log(output.predictions, output.rounds, output.report);
```

「AI 探究」提供两个可选的外部语言模型入口。一个根据玩家的输入提出新的性质与公式，另一个在完成本机预测后提出复验点。本机分别使用 `Inquiry.extend`、`Inquiry.review` 检查候选，再由玩家采纳新性质或单独保存复验。见[性质提议与追问](../docs/inquiry.md)。外部接口与上述本机 HTTP、MCP 计算入口独立。

### 双氢工作流的建议接口

预测模型与语言模型用途分开。本机 RBF 负责数值推演，默认分析是按证据生成的规则说明。宿主可主动调用 `requestAdvice`。外部提供方只接收[最小请求与回复契约](contracts/ai-advice.json)，不接收整个场景库、全部历史、连接令牌或原始轨迹。用户的自由文本也在请求内，正式接入时应提供预览及授权。

```js
const lab = require('./design/engine.js');
const workflow = require('./design/contracts/example.flow.json');
const report = lab.run(workflow);

async function getNote(provider) {
  const note = await lab.requestAdvice(report, provider, AbortSignal.timeout(15000));
  return { report, externalSuggestion: note };
}
```

宿主实现 `provider(packet, signal)` 并返回一个 JSON 对象。由宿主管理地址、密钥、超时和取消，提供方需要响应取消信号。接口只接受 `hypothesis`、`evidence`、`nextTest` 三个字段。引用必须出现在本次已完成的观察项中。引用检查无法自动判断假设是否正确，界面应保留其建议身份。外部服务失败时保留原报告，禁止把文本作为命令执行。此包未配置云端模型或真实令牌。

## 5. 验收与回归

```sh
node --test tests/physics.test.js tests/hydrogen.test.js tests/integration.test.js tests/particles.test.js design/design.test.cjs tests/materials.test.js tests/inquiry.test.js
```

本命令含真实的 MCP 子进程通信和本机随机端口 HTTP 测试。测试只在回环地址发起请求，结束后关闭服务。修改数据契约后执行 `node design/interfaces.cjs` 更新六份契约文件，再执行测试确认一致。

| 场景 | 通过条件 |
| --- | --- |
| 创建草稿 | 零步骤可保存，无法直接执行。重新加载后能找回保存的副本 |
| 修改模板 | 编辑、重排、移除和导入只影响工作副本，依赖错误会阻止运行 |
| 主动探究 | 氢气模板有 4 个初始点和 5 个主动采样点。800 K 不参与拟合，报告同时保留预测与表格参考 |
| 默认复核 | 模拟为持续束缚，位置平均误差约 0.00356 Å，谐振常数模型估计约 4234.59 cm⁻¹ |
| 单变量推演 | 初速度从 0.085 改为 0.300 Å/fs，原模拟持续束缚，对照模拟相遇后分离 |
| 隔离或暂未判定 | 不给出分子现实误差。初速度为 0.233 Å/fs、其他参数默认时，明确失败分支应跳过 |
| 多端复算 | 同一版本的默认流程在浏览器与 Node.js 的结论和字段一致。按各字段本身的单位，数值绝对差小于 10⁻⁹。该容差只检查实现一致性 |
| 数据来源 | 校准输入、自定义世界、现实资料、模型误差分别标记。不存在的证据引用被拒绝 |
| 隐私与故障 | 浏览器端断网可使用。拒绝错误令牌和超限请求。存储不可用时明确提醒导出 |
