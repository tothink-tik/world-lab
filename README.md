# World Lab · 世界实验室

**世界模拟工具与 AI 学习环境**　[打开在线实验室](https://tothink-tik.github.io/world-lab/?v=0.38.0&build=researchlab) · [多阶段实验](https://tothink-tik.github.io/world-lab/?v=0.38.0&build=sequence) · [从空白推演](https://tothink-tik.github.io/world-lab/?v=0.38.0&build=free) · [自由摆放粒子](https://tothink-tik.github.io/world-lab/?v=0.38.0&build=micro) · [宏观实验台](https://tothink-tik.github.io/world-lab/?v=0.38.0&build=blank) · [迁移与复验](docs/lab-0.38.md) · [API 与 MCP](design/integration.md)

<details><summary>更多实验入口</summary>

[自由基电子态](https://tothink-tik.github.io/world-lab/?v=0.31.0&scene=methylene&pauseAt=150&study=electronic&fresh=1) · [跨物质学习](https://tothink-tik.github.io/world-lab/?v=0.31.0&scene=amino&pauseAt=150&study=transfer&fresh=1) · [光谱校准实验](https://tothink-tik.github.io/world-lab/?v=0.31.0&scene=water&pauseAt=150&study=calibrate&fresh=1) · [同位素与双缸](https://tothink-tik.github.io/world-lab/?v=0.31.0&scene=water&pauseAt=150&study=isotope&fresh=1) · [分子与双缸](https://tothink-tik.github.io/world-lab/?v=0.31.0&scene=water&pauseAt=150&study=material&fresh=1) · [三体换键](https://tothink-tik.github.io/world-lab/?v=0.31.0&scene=exchange&pauseAt=280&fresh=1) · [电子与轨道](https://tothink-tik.github.io/world-lab/?v=0.31.0&scene=dihydrogen&pauseAt=150&fresh=1) · [轴向加载](https://tothink-tik.github.io/world-lab/?v=0.31.0&scene=water&pauseAt=150&study=fiber&fresh=1) · [自由搭建](https://tothink-tik.github.io/world-lab/?v=0.31.0) · [操作手册](docs/lab-0.29.md) · [本周进度](docs/progress.md)

</details>

## 项目说明

World Lab 是一套可编辑的三维世界模拟工具与 AI 学习环境。玩家可以摆放粒子、组装实验装置、修改世界规则，保存并复用合成的物质。多步实验失败时，只看成品很难判断是哪一步改变了结果。实验室从问题中提取目标和限制，在空白场景中逐件搭建装置。JavaScript 求解器逐步计算运动与反应，Canvas 显示实时状态。后段未达标时，本地规划器会检查交接时的位置、速度、物料与能量，回到允许修改的前段重新设计。局部模型用历史试算和本次读数估计调节量，所有提议都要经过实际积分、逐项撤回和从零步连续复验。

## v0.38.0 · 换了物质和装置，预测还准吗

[打开实时实验室](https://tothink-tik.github.io/world-lab/?v=0.38.0&build=researchlab)，点击 **学习并迁移**。默认实验先用弹性拉伸器对 CO 做 5 组试算，再给 H₂ 施加 7 eV/Å 的恒力。目标只有测量时间和载荷。系统把预测登记在实算之前，按每步真实状态绘制间距和误差。拖动曲线下方的滑条，可同时读取三项模型、含电子响应的模型与模拟器的差异。

| 想做的事 | 操作 | 可核对的结果 |
| --- | --- | --- |
| 比较 NH、CH 与 H₂ | 展开 **定载批量盲测**，勾选后点 **AI 设计来源**，再点 **运行批量盲测** | 自动排除这三种物质，选 OH 作来源。各目标只读同一份来源和本组基线。可逐行检查 12 组曲线，[下载条件](examples/World-Lab-v0.38-matrix.json) |
| 让质子在磁场中到达指定坐标 | 选 **质子 · 磁场导航**，编辑磁场方向、终点或时间 | 由电子的单轴响应推算三轴控制量，关断电场后继续偏转。可展开冲量和做功核对 |
| 让 AI 处理装置上限 | 选 **月球 · 驱动重排**，再试一次把末句改成“禁止调整驱动顺序” | 原顺序下 Z 向需求超过 12 N。允许重排时，系统比较 6 种时序并从第一段实算新方案。禁止时保留失败条件 |
| 复现更严格的预测标准 | [导入 H₂ 条件](examples/World-Lab-v0.38-h2-7.json)，按[复验指南](docs/lab-0.38.md)调整容差 | 区分“场景能从零复算”和“预测落在容差内”，保存未通过的读数 |

**验收数据**　同载荷、同基线下，原有 27 组与追加 54 组共 81 组定载核间距预测，三项模型有 68 组符合 0.01 Å 容差，加入电子响应后有 81 组符合。另测 7 个三维任务，目标试算从 87 组降至 23 组，来源标定另计。可查看[逐项结果与原始问题](examples/World-Lab-v0.38-verification.json)和[留出题结果](examples/World-Lab-v0.38-evaluation.json)。

**模型范围**　这里的 AI 是本机的任务规划、参数学习与约束求解。预测器和模拟器共享近似势能形式、材料参数和时间尺度，结果衡量模拟器内部一致性。定载预测需要目标物质的一档基线。测得距离不保证仍有化学键，界面另列连接与断键事件。

**运行**　直接打开 `index.html`，从“搭建实验”进入“多阶段实验”，选择“跨实验迁移”。也可在 Node.js 24 下运行 `npm start`，打开[本机实验室](http://127.0.0.1:4173/?build=researchlab)。浏览器本地学习无需密钥或第三方运行依赖。

```sh
npm run check:transfer-lab
npm run check:generalization
npm run check:previous
npm test
npm run bundle -- ../World-Lab-v0.38.html --researchlab
```

### v0.37 历史对照

[上一版本的实验步骤](docs/lab-0.37.md)保留了三项受力模型的失败案例。可在“本机学习库”关闭“单独学习电子响应”，重新运行[轻分子纠偏](examples/World-Lab-v0.37-light.json)。即便末间距达标，仍需单独核对断键状态。

## v0.36.0 · 后段失败时，回到哪一步

打开[在线实验室](https://tothink-tik.github.io/world-lab/?v=0.36.0&build=adaptive)，点击 **AI 运行并优化**。默认小球在零重力下运动 3 秒，原方案只走了 3 米。第二段只允许观察，系统回到第一段安装推力器，以约 4 N 推动 0.5 秒，最后到达 5.75 米。展开 **原因与交接状态** 可查看撤回推力后的实算。点击 **新建并运行** 可把复验通过的初态和干预指令带回三维实验室。

**亲手测试历史学习**　将默认问题末尾的 `5.75米` 改为 `4.1米`，点击 **同题对照**。第一次从空学习库完成原题后，这个新目标独立求解用 4 组试算，参考历史用 2 组。两组都从同一初态积分。问题和场景可单独保存，学习库只保留数字样本，可关闭、导出或清空。

| 想验证的行为 | 观察与反例 | 可导入的问题 |
| --- | --- | --- |
| 多阶段同时调参 | 联合调节电子初速和后段电场，分别撤回后检查位置与速度 | [两项约束](examples/World-Lab-v0.36-velocity.json) · [保持速度](examples/World-Lab-v0.36-hold.json) |
| 装置时序 | 推力或电场只在指定步数内作用，之后沿真实初态滑行 | [关机滑行](examples/World-Lab-v0.36-coast.json) · [断电漂移](examples/World-Lab-v0.36-drift.json) |
| 物质和化学装置 | 前段按缺口补氢，或给已成键的 CO 加载，卸下拉伸器后观测断键 | [按核种补料](examples/World-Lab-v0.36-feed.json) · [卸载断键](examples/World-Lab-v0.36-unload.json) |
| 失败处理 | 匀速运动的可行区间冲突会给出范围。预算用尽时保留已通过的前段 | [约束冲突](examples/World-Lab-v0.36-protected.json) · [回溯预算](examples/World-Lab-v0.36-budget.json) |

**复验结果**　[31 组问题](examples/World-Lab-v0.36-checks.json)中 23 组完成，8 组按预期受阻。在五类相同装置的 20 个新目标上，参考历史后 18 组试算减少，2 组持平，合计 83 组降至 44 组。这个小样本验证的是同类实验调整目标的能力。粒子和 H、C、N、O 成键使用近似模型，结果仅在当前模型和给定条件下成立。详见[操作方法、试算口径和模型边界](docs/lab-0.36.md)。

**本机运行**　可直接打开 `index.html`，在搭建实验中点 **多阶段实验**。也可使用 Node.js 18 及以上版本运行 `npm start`，进入[本机实验室](http://127.0.0.1:4173/?build=adaptive)。无第三方运行依赖。

```sh
npm run check:backtrack
npm run check:protocol
npm test
npm run bundle -- ../World-Lab-v0.36.html --adaptive
```

## v0.35.1 · 从失败读数到下一次实验

打开[多阶段实验](https://tothink-tik.github.io/world-lab/?v=0.35.1&build=sequence)，点 **新建空白**，可直接输入下面的问题。也可以改写任意示例。默认在本机规划，无需密钥。

> 用一个氧正离子、一个电子和一个氢原子制备 OH，初始俘获耗散为 0，允许恢复耗散。希望诱导偶极达到 0.009 e·Å，调节电场 X 0 到 0.24 V/Å。

1. 点 **拆解问题**。检查俘获、投料成键、测量响应三个阶段。点 **编辑步骤** 可增删条件、改变时长和顺序。
2. 点 **AI 运行并优化**。第一段最初只有 7 个束缚电子，恢复耗散后有 8 个。第二段追踪同一组原子能否保持连通 2 fs，第三段才调节电场。点击左侧阶段，可查看失败证据、观测曲线、试算与撤回效果。
3. 点 **新建并运行**。新页从零步开始，仅保存初始场景和定时干预。回到初态改动电子速度，后面的状态会重新计算。同一页还可继续拖动、测量、导出和回溯。

| 想验证的行为 | 观察与反例 | 可导入的问题 |
| --- | --- | --- |
| 从质子和电子构建水 | 自主拆出俘获、持续成键和外场测量阶段，核对同一批原子核及电子 | [从两对质子和电子开始](examples/World-Lab-v0.35-auto-water.json) |
| 发现原料不足 | 先检测到零个水分子，获准后只补一个中性氢，复算并撤回检查 | [允许补料](examples/World-Lab-v0.35-supplement.json) · [禁止补料](examples/World-Lab-v0.35-strict-feed.json) |
| 根据后续任务补测 | 后段要用 Y 速度，前段会提前采集。只许记录 X 位置时不会额外采集 | [提前测量](examples/World-Lab-v0.35-infer-motion.json) · [限制通道](examples/World-Lab-v0.35-strict-measure.json) |
| 带电粒子到分子 | 关闭耗散时中和失败，允许修复后再投料、加场 | [离子](examples/World-Lab-v0.35-ion.json) · [禁止修复](examples/World-Lab-v0.35-no-repair.json) |
| 化学装置重试 | 氧原子没有进入作用范围，只调整新投料位置，再用原来的核做拉伸实验 | [错位投料](examples/World-Lab-v0.35-feed.json) · [锁定投料](examples/World-Lab-v0.35-fixed-feed.json) |
| 宏观装置诊断 | 按主对象改接仪表，在门面内校正探测孔，再同步优化通过时间与高度 | [光电门](examples/World-Lab-v0.35-gate.json) · [锁定接线](examples/World-Lab-v0.35-locked.json) |
| 能量与保持时间 | 封闭热浴达不到目标时验证能量上界。另一组检查余热导致的温度漂移 | [有限热浴](examples/World-Lab-v0.35-bath.json) · [隔热](examples/World-Lab-v0.35-stability.json) |
| 局部学习与复验 | 第一次调参失败后，按授权延长观察，再逐步核对撤场后的速度 | [重试](examples/World-Lab-v0.35-replan.json) · [限时](examples/World-Lab-v0.35-short.json) |

**复验结果**　[37 组问题](examples/World-Lab-v0.35-checks.json)中，27 组完成，10 组按预期拦截，共 71 个通过的阶段、38 次撤回检查。复算检验模型内部一致性。粒子采用有效质量，成键限于 H、C、N、O 的近似模型，宏观和微观各自使用独立量纲。详见[适用范围与复验方法](docs/lab-0.35.md)。

**本机运行**　直接打开 `index.html`，在搭建实验中点 **多阶段实验**。也可用 Node.js 18 及以上版本执行 `npm start`，进入[本地多阶段实验](http://127.0.0.1:4173/?build=sequence)。无第三方运行依赖。

```sh
npm run check:protocol
npm test
npm run bundle -- ../World-Lab-v0.35.1.html --sequence
```

## v0.34.1 · 让 AI 从零件开始搭建

1. 打开[空白推演](https://tothink-tik.github.io/world-lab/?v=0.34.1&build=free)，点 **AI 搭建并优化**。初态包含一个氧原子、两个质子和两个电子，化学键数为零。可以替换问题、改动各粒子的位置和速度，或手动绑定测量对象。
2. 展开 **装置校验**，查看对象、接线、几何和单位。在三维试算中观察电子俘获和成键。默认问题在第 130 步观察两条 O–H 键、107° 键角和 0.99 Å 平均键长。这些是设定的瞬时目标。改变目标但保持初态不变，模拟轨迹保持一致。
3. 在 **逐轮记录** 对照模型预估与逐步积分。点 **新建并运行 B 组** 将候选条件放入新页，可继续拖动、施加干预和存档。试试把观察时间改成 15 fs，或将电荷作用设为 0。

| 观察什么 | 可以改变什么 | 复验材料 |
| --- | --- | --- |
| 质子和电子形成氢，继续与氧作用 | 初始夹角、入射速度、外场、成键耗散 | [微观初态](examples/World-Lab-v0.34-free.json) |
| 氧正离子俘获电子，再与氢成键 | 同时调节两个粒子的 Y 向初速度，核对同一中心的两次事件 | [逐件坐标](examples/World-Lab-v0.34-sequence.json) |
| 自由电子偏转、离子俘获和中性原子响应 | 三维速度、电场、磁场、电子数 | [电子](examples/World-Lab-v0.34-magnet.json) · [离子](examples/World-Lab-v0.34-ion.json) · [键场](examples/World-Lab-v0.34-polar.json) |
| 指定第二颗球过门、浮力与换热、碰撞上限 | 传感器编号、质量、换热系数、恢复系数 | [过门](examples/World-Lab-v0.34-gate.json) · [液浴](examples/World-Lab-v0.34-bath.json) · [对撞](examples/World-Lab-v0.34-limit.json) |

**验证范围**　[13 组问题](examples/World-Lab-v0.34-checks.json)都能复算，10 组达到全部目标。其余三组说明碰撞上限、搜索范围与观察时间会限制结果。原子核由输入指定。微观采用有效质量与 H、C、N、O 近似力场，液体采用球冠排量与集中热容模型。详细参数、适用范围和反例见[实验手册](docs/lab-0.34.md)。

**本机运行**　可直接打开 `index.html` 或在 Node.js 18 及以上环境执行 `npm start`，进入[本地空白搭建器](http://127.0.0.1:4173/?build=free)。浏览器版本无需安装依赖或填写 API 密钥。执行 `npm run check:blank` 重算上述问题，`npm test` 运行回归检查，`npm run bundle -- ../World-Lab-v0.34.1.html --free` 生成离线单文件。

## v0.33 · 在逆风中越过挡板，落到 6 米处

1. [打开联合实验](https://tothink-tik.github.io/world-lab/?v=0.33.0&build=ai)，点 **AI 搭建并优化**。问题指定球重 500 g、半径 5 cm、逆风 2 m/s。实验室会放入球、地面、障碍板、光电门和仪表，只在指定范围内改变发射速度和仰角。
2. 看 **逐轮记录**。原始组过门后碰到板顶，首次落点约 5.05 m。候选组越过板顶，首次落在 6.00 m，飞行 1.10 s，净空约 0.485 m。最高离地约 2.14 m，低于 2.8 m 的限制。
3. 点 **建 A / B 两页**，分别继续计算。也可以选 **沿用 B 组追问**，输入“把落点改到 6.5 米，逆风改为 3 m/s”，查看新条件能否同时达标。

本机使用近邻分类、单位与条件解析、在线拟合和实际积分。遇到未识别的条件，请核对面板。选接语言模型时，仅在主动发送后提交问题和器材目录。模拟重现只能验证当前模型内的一致性。

`npm run check:planner` 从问题重建实验、运行优化、复算正式页面并检查存档。`npm run bundle -- ../World-Lab-v0.33.html --ai` 生成单文件离线版。参见[操作手册](docs/lab-0.33.md)、[可导入的越障预设](examples/World-Lab-v0.33-hurdle.json)和[对照数据](examples/World-Lab-v0.33-checks.json)。

## v0.32 · 从问题搭建可运行的实验

**月球上从 2 米高处释放 500 克的小球，怎样让它第一次反弹到 0.8 米？**

1. [打开搭建器](https://tothink-tik.github.io/world-lab/?v=0.32.0&build=moon)，检查球、绝对平面、仪表和单位。改动输入后点 **生成方案**，也可以直接选装置或从空白页添加器材。
2. 点 **试跑一次** 看真实积分的轨迹。点 **搜索参数**，本例固定重力、初始高度与质量，只改变恢复系数。候选值逐个从第 0 步计算。
3. 点 **建 A / B 两页**，分别继续计算。第 80 步暂停时原条件和优化条件的首次反弹高度约为 0.8493 m 和 0.8000 m。两页都能独立修改、导出与复验。

**取本页初态** 会复制装置和连接。**保存预设** 留在本机，**我的预设** 支持 JSON 导入和导出。文字识别使用本地规则，未匹配的条件应手动核对。搜索结果只说明当前模型和取样条件下的表现。

浏览器可直接打开 `index.html`。用 Node.js 18+ 运行 `npm start` 可启动本地服务器，`npm run check:setup` 可复算 [5 份预设、9 张独立实验页](examples/World-Lab-v0.32-checks.json)。`npm run bundle -- ../World-Lab-v0.32.html --builder` 生成带搭建入口的单文件离线版。运行主程序和这些命令均无第三方运行依赖。

## v0.31 · 改变参考方法，比较两条实时轨迹

想直接核对误差，可以从 [CH₂ 的同一文献构型](https://tothink-tik.github.io/world-lab/?v=0.31.0&scene=methylene&study=live&point=paper)、[N₂ 的 1.0976 Å](https://tothink-tik.github.io/world-lab/?v=0.31.0&scene=nitrogen&study=live&point=hh) 或 [N₂ 的 1.10977844 Å](https://tothink-tik.github.io/world-lab/?v=0.31.0&scene=nitrogen&study=live&point=hr46) 开始。这三个入口把原子放在对应坐标，停在第 0 步。点 **导出本帧对照 JSON** 留下所有方法的读数，再点 **继续计算** 观察受力和运动。

1. 在 [CH₂ 实验](https://tothink-tik.github.io/world-lab/?v=0.31.0&scene=methylene&study=live&wave=cosine&fresh=1)里展开 **同构型自旋对照**，点 **对照两篇文献**。观察受限与非受限参考的差别。切换到[非受限 · 全电子修正](https://tothink-tik.github.io/world-lab/?v=0.31.0&scene=methylene&study=live&curve=ch2-core-u&fresh=1)再设文献构型，对照对应的理论值。点 **不等键长 → 交换键长**，横向偶极反号。
2. 在 [N₂ 实验](https://tothink-tik.github.io/world-lab/?v=0.31.0&scene=nitrogen&study=live&fresh=1)里展开 **同间距方向对照**，依次点 **检查 2.160 a₀**、**沿轴加场** 和 **横向加场**。点击 **扫描 86 个间距**，选点应用到当前场景。还可选 [TZ 模型](https://tothink-tik.github.io/world-lab/?v=0.31.0&scene=nitrogen&study=live&curve=n2-tz&fresh=1)或[文献均值与外推方向差](https://tothink-tik.github.io/world-lab/?v=0.31.0&scene=nitrogen&study=live&curve=n2-limit&fresh=1)，对照两个外部理论构型。
3. 展开 **同初态双轨迹**，选择另一种模型并点 **释放**。两边的原子从相同初态分别运动。导出的双轨迹 JSON 包含场景与测量，可从顶栏导入，按操作和外场重新计算。详见[操作与验收](docs/lab-0.31.md)。

| 检验 | 可复算的结果 |
| --- | --- |
| CH₂ 的自旋起点 | 51 个构型分别从受限轨道与非受限自然轨道求解同一单重态，CASSCF 的最大偶极矢量差为 8.310×10⁻¹⁰ D。[12 个留出构型](examples/World-Lab-v0.31-CH2-reference.csv) |
| CH₂ 的两种理论参考 | 在同一文献构型，受限和非受限模型分别修正基组与芯层偏差，得到 1.69160 D 和 1.49108 D，与各自参考相差 +0.00108 D 和 −0.00312 D。[全电子对照](examples/World-Lab-v0.31-CH2-core.csv) |
| N₂ 的外部对照 | 两个核间距共四个分量。新默认模式最大绝对偏差从 0.005455 减至 0.003153 Å³。四个分量的偏差均减小。2.600 a₀ 处均值与留出文献值仍差 0.023773 Å³。[四个方向读数](examples/World-Lab-v0.31-N2-external.csv) |
| N₂ 默认模型的 10 个留出间距 | 同方法复算中，轴向最大绝对差 0.0005164 Å³，横向 0.0002187 Å³。相较旧版有 19 / 20 个分量改善，退步位置见[逐间距对照](docs/lab-0.31.md)。 |
| N₂ 的同基组复验 | 10 个留出间距的最大绝对误差分别为 TZ 的 0.0002048、0.0001779 Å³ 和 QZ 的 0.0002450、0.0001569 Å³。[逐距离结果](examples/World-Lab-v0.31-N2-tensor.csv) |
| 同初态下的运动 | 12 组对照，每组 241 帧。另用能量差分检查 6972 个核坐标导数。[完整验收数据](examples/World-Lab-v0.31-reference.json) |

自旋纯模型默认按受限目标校准。两套全电子修正保留参考态差异，非受限分支仍含自旋混合。N₂ 的两处外部理论值用于选择默认模式，同基组复验衡量拟合表现。这里的结果限于这两种分子及其局部几何区间，未验证跨物质泛化或实验精度。

## v0.30 · 边调场，边看电子结构与原子运动

1. 打开 [CH₂ 单重态实验](https://tothink-tik.github.io/world-lab/?v=0.30.0&scene=methylene&study=live&fresh=1)，点 **查看密度差**。选 **文献构型** 固定位置，再依次点 **反向**、**清零**。零场时密度差、诱导偶极和外场力归零，永久偶极仍在。改一根 C–H 键长后点 **释放**。
2. 打开 [N₂ 核间距实验](https://tothink-tik.github.io/world-lab/?v=0.30.0&scene=nitrogen&study=live&fresh=1)，拖动 R 或输入任意范围内的数值。点 **扫描 86 个间距**，再导出 CSV。N₂ 没有永久偶极，极化率仍随 R 变化，均匀场能对两端施加等大反向的沿键力。
3. 想在原页操作，可在 **分子 → 价电子** 中对已有、构型适用的 CH₂ 或 N₂ 加场。**研究工具** 可快速新建实验页。精算与 A、B 两组对照保留在 **分子 → 同位素**。旧存档沿用原来的固定参数设置。
4. 直接进入 [CH₂ 交变场](https://tothink-tik.github.io/world-lab/?v=0.30.0&scene=methylene&study=live&wave=cosine&fresh=1)，把显示方向改为 **诱导偶极**。观察电场过零与反向，再切到 **单次脉冲**。脉冲结束后，外场力和诱导偶极归零，原子仍带着先前获得的位移与速度继续运动。点 **重新触发** 可在当前构型上再做一次。

| 可复验的问题 | v0.30 的结果 | 证据 |
| --- | --- | --- |
| CH₂ 单重态永久偶极 | 同一文献几何下，旧版 1.66344 D，新版 1.68896 D。[理论基准](https://www.lct.jussieu.fr/pagesperso/toulouse/publications/TraTouGin-JCP-22.pdf#page=4)为 1.69052 D | [六个构型](examples/World-Lab-v0.30-methylene.csv) |
| N₂ 的平均静态极化率 | 训练时排除 1.750、2.070、2.600 a₀。三个位置与[同一研究保留的理论值](https://doi.org/10.5281/zenodo.22662189)的留出比较最大绝对误差为 0.0000123 Å³ | [按间距复验](examples/World-Lab-v0.30-nitrogen.csv) |
| N₂ 轴向与横向极化率 | 与本地额外计算的三个 CCSD(T)/TZ 构型相比，方向差最大绝对偏差为 0.000230 Å³，单个分量最大偏差仍有 0.02745 Å³ | [分量与局限](docs/lab-0.30.md#方向分量要另作比较) |
| 电子响应是否改变运动 | 每个样本从同一初态积分 65 fs，检查实时、固定参数、无场三条轨迹及 405 个核坐标导数 | [受力与运动](examples/World-Lab-v0.30-dynamics.json) |
| 核间距缺失一整段时 | 在上述 24 点中每轮再移除 3 个相邻距离，重新选阶和拟合共 8 次，均值最大绝对误差为 0.0000581 Å³ | [逐段留出](examples/World-Lab-v0.30-nitrogen-blocks.csv) |
| 外场随模拟时间变化时 | 两种分子分别接受余弦场与单脉冲，每次核对 161 帧、外场功率和势能变化，重新导入后逐帧复算 | [功与能量](examples/World-Lab-v0.30-waveforms.json) |

实时价轨道由紧束缚近似求解。外场力来自随构型变化的响应能。高阶量子化学计算用于离线建模和指定构型复核。N₂ 用同种分子的其他距离校准均值，跨物质留出测试单独保留。[模型与局限](docs/lab-0.30.md) · [数据与算法](scripts/response/README.md) · [周报](docs/progress.md)

## v0.29 · 固定参数双组对照

复现本节历史结果时，将「响应精度」设为「固定 · v0.29 精算」。

1. 打开 [CH₂ 单重态](https://tothink-tik.github.io/world-lab/?v=0.29.1&scene=methylene&pauseAt=150&study=electronic&spin=1&fresh=1)。等第 150 步暂停，选择「固定 · v0.29 精算」，点 **计算电子态并运行**。
2. 在「电子态 → 电场与运动」选择 **A、B 反向**。要即时干预，点 **对 A、B 反向 加场并运行**。要复现下方读数，展开 **新页复验 65 fs**，点 **新页应用三轴场**。新页从初态求解，第 1 步加场，第 651 步暂停。原页可继续编辑。
3. 青线和橙线分别表示每组相对自身无场轨迹的均方根位移（RMS）。紫线显示 B 减 A。固定输入下，CH₂ 在终点分别约为 **0.08877 和 0.08874 Å**。用 **导出受力轨迹 CSV** 保存逐原子证据。v0.29.1 的实验分析报告还会列出两组各自的受力结果、峰值与发生时刻。
4. 试试 [CO₂](https://tothink-tik.github.io/world-lab/?v=0.29.1&scene=carbon&pauseAt=150&study=electronic&fresh=1) 的同向场，或打开 [N₂](https://tothink-tik.github.io/world-lab/?v=0.29.1&scene=nitrogen&pauseAt=150&study=electronic&fresh=1) 的「多物质留出复验」。选择 **N₂ · 改变核间距**，点 **开始复验**。等三点计算完成，再点 **揭示参考值**。精算可能需要几分钟。

| 复验项目 | 前一结果 | 本次结果 | 对照依据 |
| --- | ---: | ---: | --- |
| 单重态 CH₂ 永久偶极 | 1.74191 D | 1.69646 D | [Traoré 等](https://www.lct.jussieu.fr/pagesperso/toulouse/publications/TraTouGin-JCP-22.pdf#page=4) 约 1.69052 D。与 [Hait 等](https://arxiv.org/pdf/1709.05075#page=8) 的 1.4942 D 仍相差 0.20226 D |
| CO₂ 横向极化率体积 | 1.88363 Å³ | 1.89058 Å³ | [W4 表 IX](https://api.research-repository.uwa.edu.au/ws/portalfiles/portal/9219610/1.3489113.pdf#page=15) 约 1.88936 Å³ |
| N₂ 64 组重训的平均绝对误差 | 0.000453 Å³ | 0.000425 Å³ | 对 [NIST 所列 1.710 Å³](https://cccbdb.nist.gov/pollistx.asp) 计分。若参考值下移 0.0005 Å³，排名会反转 |
| N₂ 拉伸至 2.600 bohr | 常规张量 2.06346 Å³ | 单点复合推演 2.18961 Å³ | [Lang 等表 I](https://arxiv.org/pdf/2607.21261#page=8) 的固定核值约 2.20143 Å³。本行比较本版的两种方法 |

前三行以 v0.28 为基准。核间距复验独立于训练，三个点的误差都缩小，但都在文献给出的扩展不确定度之外。常规运动使用冻结电荷与随姿态旋转的响应张量。复合推演仅用于固定核间距复核。

[复验方法与局限](docs/lab-0.29.md) · [三组运动数据](examples/World-Lab-v0.29-results.json) · [核间距结果](examples/World-Lab-v0.29-distance.csv) · [512 组重训](examples/World-Lab-v0.29-stability.csv) · [HTTP 与 MCP](design/integration.md) · [项目介绍与进度](docs/submission-0.29.md)

<details>
<summary>v0.28 操作与历史基准</summary>

要在当前版本重做本节实验，请先选择「标准 · v0.28」。

## v0.28 · 亲手改变一次运动

1. 打开 [CH₂ 单重态实验](https://tothink-tik.github.io/world-lab/?v=0.29.1&scene=methylene&pauseAt=150&study=electronic&spin=1&fresh=1)。等原子在第 150 步暂停，点 **计算电子态并运行**。本机求解后出现 A、B 两组，默认用自旋纯电子对计算单重态永久偶极。
2. 在「电子态 → 电场与运动」点 **对 B 加场并运行**。金色箭头标出每个原子的电场力，青色圆圈标出另一份 B 在同一时刻的无场坐标。改变「无场对照」倍率只放大差值线。实时曲线显示对应原子位置的均方根差。
3. 在「方向响应」反向或归零，或点 **调整探针电场** 填写 X、Y、Z。启用施力后，每次确认都从当前坐标与速度重新建立对照。要保留上一段，请先点 **导出受力轨迹 CSV**。点 **停止施力** 会保留当前速度。若浏览器未保存，可在底部点 **重新下载** 或 **复制内容**，取回最近一次导出时的原始数据。
4. 想复现下表的运动数值，先暂停双组，打开时间轴回看第 1 步，三轴依次填 `0.015 / 0.019 / 0.012` V/Å，回到电子态加场，运行至第 651 步或更晚再回看第 651 步。CH₂ 经 65 fs 后位移差约 **0.09106 Å**。对照副本与受力 B 的质量和原子间作用相同，A 仍保留原实验参数。

[操作和模型边界](docs/lab-0.28.md) · [五组运动与梯度核对](examples/World-Lab-v0.28-motion.csv) · [逐原子样本](examples/World-Lab-v0.28-motion-trace.csv) · [HTTP 与 MCP](design/integration.md) · [参赛文案](docs/submission-0.28.md)

## 预测改进和仍存在的偏差

| 核对量 | v0.27 | v0.28 | 如何判断 |
| --- | ---: | ---: | --- |
| CH₂ 单重态默认永久偶极所用的 〈S²〉 | 0.71327 | 约 0 | 两套基组含正负扰动场的最大绝对值小于 5×10⁻¹⁵，旧 UMP2 仍可显式选作对照 |
| CH₂ 单重态永久偶极 | 1.49131 D | 1.74191 D | 对 [TZ2P FCI](https://vergil.chemistry.gatech.edu/static/pdfs/sherrill_1998_ch2_tz2p.pdf#page=3) 的偏差缩至 +0.03131 D，对 [Hait 等的 CCSD(T)](https://arxiv.org/pdf/1709.05075#page=8) 的偏差增至 +0.24771 D |
| [CO₂ 横向极化率体积](https://tothink-tik.github.io/world-lab/?v=0.29.1&scene=carbon&pauseAt=150&study=electronic&fresh=1) | 1.83353 Å³ | 1.88363 Å³ | 相对 [W4 理论分量](https://api.research-repository.uwa.edu.au/ws/portalfiles/portal/9219610/1.3489113.pdf#page=15) 1.88936 Å³，绝对偏差缩小约 90%。气相标量仍为 2.50705 Å³ |
| [N₂ 固定构型重训](https://tothink-tik.github.io/world-lab/?v=0.29.1&scene=nitrogen&pauseAt=150&study=electronic&fresh=1) | 0.001542 Å³ | 0.000453 Å³ | 64 套供体组合中对 [NIST](https://cccbdb.nist.gov/pollistx.asp) 的平均绝对误差降低约 71% |
| N₂ 每次重建场景并同时留出 CO₂ | 0.001144 Å³ | 0.000382 Å³ | 22 种组合的平均绝对误差降低约 67% |

[512 次固定构型重训](examples/World-Lab-v0.28-stability.csv)覆盖 8 种目标，48 次改善、464 次持平。[44 次双目标复验](examples/World-Lab-v0.28-sensitivity.csv)中 15 次改善、29 次持平。不同拆分会复用同一种物质，部分结果因限幅相同。以上是已知数据集内的复验，不能据此声称已解决任意新分子的预测。外场使用中性小分子、冻结电荷与取向响应的近似，电子态按需重算。

[四项性质与不同参考值](examples/World-Lab-v0.28-focus.csv) · [纵横分量](examples/World-Lab-v0.28-axes.csv) · [全部留出结果](examples/World-Lab-v0.28-validation.json) · [上一版复验](docs/lab-0.27.md)

</details>

## 本机运行和验收

双击 `index.html` 或使用 Node.js 18 及以上版本运行下列命令。运行时无需安装第三方依赖。

```sh
npm start
# 浏览器打开 http://127.0.0.1:4173/
```

```sh
npm test
npm run check:lab
npm run check:reference
npm run check:adiabatic
npm run check:adiabatic -- --full
npm run check:response
npm run check:field
npm run check:motion
npm run check:stability
npm run check:sensitivity
npm run bundle -- ../World-Lab-v0.31.html --live
```

用 `npm run check:reference -- --file 双轨迹.json` 从导出的场景逐帧复算。用 `node scripts/check-field.cjs 文件路径` 核对自己的受力 CSV、几何扫描 CSV、双轨迹或电子态 JSON。如果复现 v0.29 固定参数实验，请将 CH₂ 反向场导出文件命名为 `motion.csv`，在仓库根目录执行 `npm run check:response -- --motion-only "methylene=motion.csv"` 可从头计算并核对 651 帧。旧版的五组单独施力基准由 `npm run check:motion` 保留。

## v0.25 复验 · 隔离目标后，还能预测 NH₂ 吗？

1. [打开 NH₂ 实验](https://tothink-tik.github.io/world-lab/?v=0.25.0&scene=amino&pauseAt=150&study=transfer&fresh=1)。第 150 步暂停后，在右侧点 **新页学习并推演**。两组原子的质量相同，A 组保留原受力，B 组采用从其他物质学到的参数。
2. 切到 **电学探针**，点 **换轴** 和 **反向**，查看每个原子的电荷变化。切回 **定压推演**，保持 700 K、20 mmol 和 150 J，结构路径得到 **889.54 K**。可以改热量，也可用 **反向求解** 指定终温。
3. 点 **揭示参考值** 和 **训练依据**。NH₂ 的三条谱线平均绝对误差由 181.40 降到 47.69 cm⁻¹。查看哪种训练物质对热容影响最大。
4. 在 **测振与双缸** 检查 720 步的坐标投影。两组的轨迹测振分别约为 1778.35 和 1452.98 cm⁻¹。点 **本页装双缸**，继续看微观频谱如何影响气缸行程。
5. 在原来的 NH₂ 结果页回到 **训练依据**，选择 H₂O，点 **移除后复验**。新页从其余 9 个样本重新学习，终温变为 888.65 K。

| 开发复验，平均绝对误差 | 原参数 | 新版对应路径 | 范围 |
| --- | ---: | ---: | --- |
| 振动波数，cm⁻¹ | 206.58 | 119.75 | 十种轮流留出，33 条模式 |
| 摩尔热容，J/(mol·K) | 1.3929 | 0.2032 | 十种各 6 个温度，推荐路径 |
| 极化率体积，Å³ | 0.5236 | 0.1397 | 有表值的八种，六种改善 |
| 定压终温，K | 12.81 | 5.29 | [先固定预测](examples/World-Lab-v0.25-forecast.json)的 [CH₂](https://tothink-tik.github.io/world-lab/?v=0.25.0&scene=methylene&pauseAt=150&study=transfer&fresh=1) 和 [CH₃](https://tothink-tik.github.io/world-lab/?v=0.25.0&scene=methyl&pauseAt=150&study=transfer&fresh=1) |

前两组用于开发，CH₂、CH₃ 在保存预测后才接入评分。两种新样本上，推荐路径的热容误差仍高于单独的联合模型。甲烷和甲醛的极化率修正也有退步。热力学变化来自同一条热容曲线，电学是独立的电子响应估计。数据规模很小，模型只近似固定组成气体，不预测自由基寿命、反应安全性或未知物质的真实可用性。

[实验手册与数据出处](docs/lab-0.25.md) · [逐种得分](examples/World-Lab-v0.25-holdout.json) · [可重放输入](examples/World-Lab-v0.25-request.json) · [实验报告](examples/World-Lab-v0.25-result.json) · [参赛填写稿](docs/submission-0.25.md)

## 一分钟上手 · 普通水的光谱，能预测重水吗？

1. [打开校准实验](https://tothink-tik.github.io/world-lab/?v=0.24.0&scene=water&pauseAt=150&study=calibrate&fresh=1)，等第 **150 步** 暂停。右侧 **分子 → 同位素** 默认 A 为普通水，B 为重水。保持「仅用轻样本 A」「基频 · 等效校准」「深度与弯曲」，点 **新页校准并运行**。
2. 看原子位移和右侧曲线。**B 校准前后** 比较同一份重水在两套参数下的轨迹。切到 **A / B 质量**，看同一套受力规则下换核质量的影响。这两个视图共享一条实时运行的时间轴。
3. 第 **720 步** 暂停后点 **揭示参考值**。重水最低模式从坐标测得的波数为 1369.82 → 1161.80 cm⁻¹。[NIST 重水基频](https://cccbdb.nist.gov/exp2x.asp?casno=7789200&charge=0)中的最低一条为 1178 cm⁻¹。**哪些振动改变了热容** 可展开看逐项贡献。
4. 保持「校准前后 · 同一 B」，点 **本页装双缸**。两缸用同一种气体、相同的初温、气量和负载。行程差在 2.40 s 达到 6.404 mm，3 s 时为 4.466 mm。这里的读数来自理想气体装置模拟。
5. 点 **排除本物质再测**，同一初态只用其他分子的谱线拟合。也可点 **跨物质学习**，独立训练热容模型，用 **导出报告** 保存观测、误差和训练来源。顶栏 **导出** 可保存整页并重新打开。

**复验范围**　用轻样本拟合时，六种重样本中有 22/23 条谱线更接近参考。把整个母体分子式也排除后，同一批谱线只有 17/23 条改善。计数含简并模式，两组使用同一批目标。另有十种轻样本的跨物质实验，其中五种的全谱平均绝对误差下降。原有案例参与过开发，指标只反映本次复算。

[实验手册与局限](docs/lab-0.24.md) · [请求](examples/World-Lab-v0.24-request.json) · [计算报告](examples/World-Lab-v0.24-result.json) · [三路轨迹](examples/World-Lab-v0.24-motion.csv) · [气缸曲线](examples/World-Lab-v0.24-cylinders.csv) · [逐组复验](examples/World-Lab-v0.24-holdout.json) · [参赛说明](docs/submission-0.24.md) · [在本机运行](#在本机运行)

## v0.23 对照 · 只换两个氢，活塞会怎样动？

1. [进入同位素实验](https://tothink-tik.github.io/world-lab/?v=0.24.0&scene=water&pauseAt=150&study=isotope&fresh=1)，让氧原子、质子和电子在场景中运动。第 150 步自动暂停后，在右侧 **分子 → 同位素** 点 **新页运行双样本**。原页保留，A 用轻水，B 把两个氢换成氘。两份分子各接受一次 0.003 eV 激发。
2. 看原子的位移箭头和两条实时曲线。点 **跨物质学习**，再点 **揭示参考值**。第 720 步，程序从坐标测得两组波数约为 3594.73 和 2633.91 cm⁻¹。模型预期降幅为 26.728%，由运动轨迹测得的降幅为 26.729%。两者共用势能参数，吻合程度只能检查模型内部的一致性。
3. 保持 **原始频谱**，点 **本页装双缸**。两缸初压相同，膨胀时的降温幅度不同。装缸后 3 秒，切到 **行程差 · mm**，B 比 A 多走 22.50 mm，气体多做功 2.35 J。用 **导出双缸 CSV** 核对每一步。选 **全部轻核** 再开双样本，可检验两组是否回到零差。
4. 也可以从当前分子逐个选择核素，点 **本页替换为 B → 保存分子**，在新页从样本库重新放入。导出整个实验请使用顶栏 **导出**。用 **导出报告** 保留目标、预测、已揭示的参考和观测数据。

**学习效果**　新增的验证加权在已研究的 60 个热容点上，将平均绝对误差从 0.480 降至 0.289 J/(mol·K)。在 HD、D₂、D₂O 的 18 个新增点上，误差从 0.304 升至 0.312。保留两种结果，方便检查哪些物质会退步。所有气缸读数来自模拟。

[完整操作和局限](docs/lab-0.23.md) · [实验输入](examples/World-Lab-v0.23-request.json) · [振动轨迹](examples/World-Lab-v0.23-isotope-trace.csv) · [双缸序列](examples/World-Lab-v0.23-isotope-pistons.csv) · [热容复验](examples/World-Lab-v0.23-validation.csv) · [参赛说明](docs/submission-0.23.md) · [本机运行](#在本机运行)

## v0.22 对照 · 分子振动会改变气缸行程吗？

1. [打开水实验](https://tothink-tik.github.io/world-lab/?v=0.24.0&scene=water&pauseAt=150&study=material&fresh=1)。等第 150 步自动暂停，在 **分子 → 材料推演** 点 **跨物质学习**。程序会弛豫这颗分子的副本，计算三个振动模式，用另外五种物质的 30 个热容点训练。
2. 点 **揭示参考值**。700 K 下，定压摩尔热容原始值为 36.55657，学习值为 37.80273，[NIST 参考值](https://webbook.nist.gov/cgi/cbook.cgi?ID=C7732185&Mask=1&Type=JANAFG&Table=on)为 37.50185，单位均为 J/(mol·K)。
3. 点 **双缸对照**。保留默认气量、体积和负载，仅改变振动频谱。装入后 1 秒，两缸温差为 4.509 K，学习组多走约 3.90 mm。将「双缸曲线」切换为「行程差 · mm」即可放大查看。改负载再试，观察温度、压力和气体做功如何变化。两缸都是模型计算结果。
4. 另开[三体换键](https://tothink-tik.github.io/world-lab/?v=0.24.0&scene=exchange&pauseAt=280&fresh=1)，等到第 280 步，点 **对照 · 0.065**。只降低氮原子入射速度，观察氢原子在两页分别与谁连接。还可用[轴向试样](https://tothink-tik.github.io/world-lab/?v=0.24.0&scene=water&pauseAt=150&study=fiber&fresh=1)直接给分子施加应变。

[![逐步记录换键、热容误差、双缸温差和轴向应力](docs/structure-0.22.svg)](docs/lab-0.22.md)

**旧版热容学习的泛化边界**　逐种排除六种训练物质，36 点中有 29 点改善，平均绝对误差从 1.92952 降至 0.29764 J/(mol·K)。另测四种训练表外的物质，仅 8/24 点改善，平均误差从 0.58543 升至 0.75346。可[直接试甲醛](https://tothink-tik.github.io/world-lab/?v=0.24.0&scene=formaldehyde&pauseAt=150&fresh=1)或查看[全部 60 点](examples/World-Lab-v0.22-cp.csv)。

[逐步碰撞](examples/World-Lab-v0.22-exchange.csv) · [双缸实算](examples/World-Lab-v0.22-pistons.csv) · [试样刚度](examples/World-Lab-v0.22-elastic.csv) · [接口](design/integration.md) · [参赛说明](docs/submission-0.22.md) · [更新记录](CHANGELOG.md)

## 一分钟上手 · 同一条键，拉伸多少才会断？

1. [打开水实验](https://tothink-tik.github.io/world-lab/?v=0.21&scene=water&pauseAt=150)。两对质子与电子靠近一个氧原子。切换 **微观 / 原子**，看成键后仍能单独移动的三个原子。第 150 步会自动暂停。若已恢复旧页，可在分子面板选水，把「新页暂停步数」设为 150，再点「新页实验」。若第 0 步处于暂停状态，点 **继续计算**。
2. 出现 H₂O 后，点 **分子 → 拉伸实验 ↓**，保留实算 9 eV、对照 2 eV 和 8 fs，点 **AI 预测**。程序暂停当前页，在副本里试探不同能量，先显示预测和五个留出点的误差。
3. 点 **施加拉伸并核对**。看青色实算曲线和橙色对照曲线何时分开。点 **另页运行对照** 可在视口中操作另一组。也可以 **从拉伸前另开一页**，只改观察窗再预测。
4. 在仍连接的分子上点 **保存分子**，从 **样本库** 放入新页。展开 **跨层级取样 · 宏观受力**，点 **同力对照 · 1× / 2×** 后继续计算，观察两个球的加速度。

**可复查的结果**　固定在水实验第 150 步拉伸 O1–H6。9 eV 组在 2.5 fs 后断开，2 eV 组在随后的 8 fs 内仍连接。手动开始的时刻会影响结果。下图取自[逐步实算数据](examples/World-Lab-v0.21-stretch.csv)，[操作页面](https://tothink-tik.github.io/world-lab/?v=0.21&scene=water)会按你的输入重新计算。

[![水分子两组拉伸的键长变化和六组初态的学习核对](docs/chemistry-0.21.svg)](docs/lab-0.21.md)

[氢氧初态](examples/World-Lab-v0.21-water.json) · [已保存的水分子](examples/World-Lab-v0.21-specimen.json) · [拉伸现场](examples/World-Lab-v0.21-stretch.json) · [六种分子对照](examples/World-Lab-v0.21-geometry.csv) · [接口示例](design/integration.md) · [参赛文案](docs/submission-0.21.md)

### 在本机运行

直接用浏览器打开 [index.html](index.html)，可在「实验推荐」中换实验。需要本地服务或复算时，使用 Node.js 18 以上版本，在项目根目录执行下列命令。无需安装第三方依赖。

```sh
npm start
```

在另一个终端按需执行以下命令，分别运行测试、复算单项实验、核对完整实验集、生成离线单页。

```sh
npm test
npm run check:transfer
npm run check:calibration
npm run check:isotope
npm run check:structure
npm run check:chemistry
npm run check:lab
npm run bundle -- ../World-Lab-v0.30.html --live
```

## 一分钟上手 · 用一半数据学到的重力可靠吗？

1. [打开钢球实验](https://tothink-tik.github.io/world-lab/?v=0.20&scene=fall)，点右侧 **预测并实时运行**。两球从 1.2 m 静止释放。金色刻度随时钟标出已核对的高度，青色短线标出模拟值。若打开的是历史状态，可从「实验推荐」新建同名实验。
2. 查看 **外部对照** 和 **自由落体 · 估计重力**。从前五个读数估计重力，后五个留作验证。钢球 1 的验证集高度平均绝对差从 **2.136 mm 降到 1.230 mm**。
3. 点 **对照钢球 2**。只切换读数，世界保持不变。第二组误差从 **1.796 mm 增到 2.572 mm**。点 **按估计重力新开对照页**，检查这次调整对两颗球的轨迹和着地时刻有什么影响。
4. 展开 **外部测量对照 · CSV**，查看每个测量时刻，或填入自己的读数。下载报告和场景后可以继续复查。

数据来自 [ČVUT 公开教学实验样例第 2.3 节](https://aldebaran.feld.cvut.cz/vyuka/fyzika_1_oi/Labs/02-Free_Fall_sample.pdf#page=1)。每颗球十次独立释放，表中标尺分度为 1 cm，计时分度为 1 ms。上面的毫米数是拟合偏差，无法单凭这组资料确定仪器或模拟器的绝对精度。反弹部分没有外部读数。

[![两颗钢球的独立验证、连续碰撞和氢分子成键误差](docs/precision-0.20.svg)](docs/lab-0.20.md)

### 两个可以继续改动的实验

- [七体连锁装置](https://tothink-tik.github.io/world-lab/?v=0.20&scene=cascade)　点「预测并实时运行」。保留标定分辨率 0.0001，点「查看短接触 · 33 步」。球 1 与方块 4 在同一步内，快速预测报 2 次，同步预测报 3 次，宏观子步加密后报 4 次，主模拟记录 3 次。点「返回最新一步」再选「移开光电门 10 · 新页」，观察挡板和小车的变化。
- [成键到活塞](https://tothink-tik.github.io/world-lab/?v=0.20&scene=transducer)　点「预测并实时运行」，再点「查看能量 · 180 步」。快速模型少计了 0.1 fs，取样晚一个宏观步。新版力模型与主模拟均在第 259 步取样。微观每步 0.1 fs，宏观每步 0.05 s，取样量单独设置。

这两组实验测量模型与主模拟的一致性。预测路径共享力学与成键规则，接触参数由探测读数拟合。三条路径同时保留，便于查清快慢、事件数和位置误差的取舍。

### 钢球、氢气活塞与七体装置复验

`npm run check:precision` 会核对三组数据，`npm run evaluate:refined` 可查看双氢模型误差。

[实验手册](docs/lab-0.20.md) · [钢球初态](examples/World-Lab-v0.20-fall.json) · [气缸初态](examples/World-Lab-v0.19-transducer.json) · [七体初态](examples/World-Lab-v0.19-cascade.json) · [接口示例](examples/World-Lab-v0.20-request.json) · [评审说明](docs/submission-0.20.md) · [本周进度](docs/progress.md)

要复验 [v0.19 的对照数据](docs/lab-0.19.md)，新一轮选择「快速预测」，分辨率设为 0.01。也可直接运行 `npm run check:chain`。

## 一分钟复验 · 只改平面作用，预测会怎样？

1. [打开斜面实验](https://tothink-tik.github.io/world-lab/?v=0.19&scene=incline)，等小球在第 5 步暂停。若已打开旧实验，点「实验推荐 → 斜面碰撞与 AI 辨识」另建一页。启用减少动态效果的设备可点「继续计算」到第 5 步。
2. 在「力学 → AI 碰撞」点「开始自主探测」。默认材料下，模型从 3 次探测估计组合恢复系数 **0.74** 和摩擦系数 **0.140712**，再用 4 次不同方向和自转的碰撞检查。
3. 点「冻结预测并在本页运行」。紫色虚线是预测，球的位置由求解器逐步计算。到第 22 步，17 次速度向量误差的平均值为 **0.008004 m/s**，终点位置偏差为 **6.76 mm**。
4. 点「同初态另页 · 只改为放行」。新页从第 5 步重新算，原预测保持不变。小球穿过平面，位置偏差增至 **4.773 m**。此时无接触模型更接近模拟结果。点「两轨同框」看两个终点，点「数据 CSV」核对每步读数。

[![模型在碰撞前后预测的法向速度与两次实时模拟对照](docs/contact-0.18.svg)](docs/lab-0.18.md)

**复现与范围**　直接打开 [index.html](index.html)，或用 Node.js 18 及以上版本执行 `npm start`。无需安装第三方依赖。执行 `npm run check:contact` 会从初态重算这张图和两份 CSV。图中显示沿平面法线的速度，指标使用三维速度差的模。数据来自模拟，实物对照需要另行提供独立观测。

[操作与公式](docs/lab-0.18.md) · [可导入初态](examples/World-Lab-v0.18-incline.json) · [反弹 CSV](examples/World-Lab-v0.18-bounce.csv) · [放行 CSV](examples/World-Lab-v0.18-pass.csv) · [参赛文案](docs/submission-0.18.md) · [每周进度](docs/progress.md) · [API 和 MCP](design/integration.md)

## 一分钟复验 · 模型怎样从一次预测失败中学习

**[直接运行落体与反弹](https://tothink-tik.github.io/world-lab/?v=0.19&scene=forecast)**　·　[四轮驱动](https://tothink-tik.github.io/world-lab/?v=0.19&scene=drive)　·　[氢气推动活塞](https://tothink-tik.github.io/world-lab/?v=0.19&scene=piston)　·　[偏心撞击](https://tothink-tik.github.io/world-lab/?v=0.19&scene=spin)

1. 从「实验推荐 → 落体预测与反弹」开始。球心初始高度 2 m，速度仪表每 0.05 s 取数。第 10 步自动暂停。如果浏览器保留上一次实验，重新点推荐即可另开一页。
2. 点击「从仪表预测并继续」。模型先用已记录的速度冻结 12 个新预测，模拟器再推进。0.60 s 时球已经反弹，预测仍指向下方。到第 22 步，后续速度的平均绝对误差约 9.678 m/s。
3. 点击「学习反弹并换高度复验」。模型根据速度跳变估计组合恢复系数约 0.802。在新的 3 m 初态中，两种预测与相同的 25 次采样比较，速度平均绝对误差从 **5.811 降至 0.0125 m/s**。可以编辑新高度，或回原页把平面改为放行，检查误差出现的原因。

[![两米学习和三米独立模拟对照](docs/rebound.svg)](docs/verification-0.17.md)

**本地运行**　用桌面浏览器打开 [index.html](index.html)，或使用 Node.js 18 及以上版本，在仓库根目录执行 `npm start`，打开 [本机实验台](http://127.0.0.1:4173/)。无需第三方依赖、账户或 API 密钥。用 `npm test` 回归，`npm run check:lab` 从头核对示例，`npm run bundle -- ../World-Lab-v0.29.1.html --singlet` 生成离线单文件。

**结果范围**　这里的 AI 是在本机拟合观测数据的数值模型。新高度验证使用独立运行的同一模拟器。接触假设由程序提供，重力加速度和恢复系数由读数估计。另有氢气热容的参考表留出验证。两者均不能代替实物测量。

[四轮车、气缸与落体操作指南](docs/lab-0.17.md) · [计算与复验记录](docs/verification-0.17.md) · [逐步 CSV](examples/World-Lab-v0.17-rebound.csv) · [落体实验材料](docs/submission-0.17.md) · [接口与 MCP](design/integration.md)

## 同一张实验台，换一种实验

| 想验证的问题 | 可以如何干预 | 观测量 |
| --- | --- | --- |
| 把装置移到别处，还能按原来的方式运转吗？ | 在「编辑」选中装置，复制整组并调整角度或位置 | 连接对象、仪表指向、受力与角速度 |
| 摩擦改变时哪种预测更接近？ | 保存材料，应用到球或平面，重新探测或保留旧预测复验 | 接触冲量、滑动、位置与自转误差 |
| 四轮都转，车就会前进吗？ | 改轮轴转速、制动，或只将地面摩擦调为 0 | 轮缘与车架速度、两门通过时间、系统动量 |
| 同样的撞击为何发生旋转？ | 把球心偏移从 0.2 m 改成 0 | 冲量、转动能、质心系角动量 |
| 微观做出的样本能继续使用吗？ | 让四粒子形成 H₂，气室引用结构，气量从 33 改为 24 mmol | 样本来源、气压、负载行程、净功 |
| 自己设计的性质可以学习吗？ | 粘贴输入与观测，指定留出点，编辑或新建空白工作流 | 选点顺序、模型比较、独立对照、误差与报告 |

## v0.14 · 自己搭小车，观察它何时离开斜坡

打开 [index.html](index.html)，点「实验推荐 → 小车下坡」。用「测量」改坡角、载荷和 X 推力。也可以在空白页依次添加有限板、小车和绝对平面，用「定长杆」拆装，再把自制结构存进样本库跨页放置。

默认 18° 斜坡上，四个滚动球依次从全部接触变成两个接触、全部离板，随后接触下方地面。只把载荷的 X 推力从 0 N 改为 3 N，首次触地由约 1.860 s 提前到 1.615 s。测量面板用纯滚动公式核对沿坡加速度。两组结果都来自宏观求解器，尚未用真实小车测量验证。双氢 AI 模型的训练范围保持不变。

[搭建和核对步骤](docs/live.md#有限板与自制结构) · [初态 JSON](examples/World-Lab-v0.14-cart.json) · [结构测试](tests/structure.test.js) · [接口说明](design/integration.md)

## 一分钟看懂双氢对照

**[打开双氢对照，直接查看两组结果](https://tothink-tik.github.io/world-lab/?v=0.19&view=compare)**　·　[一分钟图文说明](docs/checkpoint-3.md)　·　[每周进度与个人分工](docs/progress.md)

1. **看结果**　只将第一颗氢原子的 X 初速度从 0.085 改为 0.300 Å/fs。40 fs 后，B 组两核相距 0.6992 Å，持续束缚。C 组相距 5.8669 Å，相遇后分离。
2. **验证原因**　点「与 B 组相同」，两条核间距曲线重合。点「恢复 0.300」，再拖动时间轴至 27.1 fs。B 组的位置误差在此达到峰值，约 0.017322 Å。
3. **保存报告**　点「[AI 探究与存档](https://tothink-tik.github.io/world-lab/?v=0.19&view=inquiry)」，保留氢气模板和 800 K，点「运行并存档」。刷新后到「物质与数据」按编号打开同一份报告。

[![双氢对照。左图是两组实验的核间距，右图是各组 AI 预测和模拟之间的平均位置误差。](docs/hydrogen-pair.svg)](https://tothink-tik.github.io/world-lab/?v=0.19&view=compare)

两组实验的结局不同。每组内，AI 与模拟器对结局的判断一致，具体位置存在偏差。以上数据用于检验简化世界中的预测，氢气物性留出验证另行运行。

**本地复现**　直接打开 [index.html](index.html)，点「研究工具 → 双氢对照」。命令行使用 Node.js 18 或更高版本，无第三方运行依赖。[package.json](package.json) 中的 `npm start` 启动本地服务，`npm run compare` 复算图中数值，`npm test` 运行测试，`npm run train` 重新拟合并写入权重。详见[运行测试](#运行测试)。

## 三维实验台

**[迎面对撞](https://tothink-tik.github.io/world-lab/?v=0.19&scene=duel) · [弹簧双球](https://tothink-tik.github.io/world-lab/?v=0.19&scene=spring) · [抛体与碰撞](https://tothink-tik.github.io/world-lab/?v=0.19&scene=macro) · [轻重球对照](https://tothink-tik.github.io/world-lab/?v=0.19&scene=mass)**　选择碰撞球，输入质量、三轴初速度和重力。点「仅应用」可逐个布置，点「应用并演算」查看结果。「跟随小球」可跨过原点继续观察，「复制初态」可保留原实验再做对照。详见[宏观力学和定量复验](docs/live.md#宏观力学)。

在「控制面板」可以按编号追踪每颗质子和电子，逐颗调整所属方、配对目标、位置与速度。选中一颗电子，可同时查看它与同页多颗质子的作用和距离。按 **L** 切换微观与原子视图，材料和仪器可以在推演中直接拖动。通过「实验总结」查看干预、组成变化、键长变化范围及预测偏差。

**[三维工作台操作说明](docs/live.md)**　·　[逐步核对与模型边界](docs/mechanics.md)　·　[三维双氢初态](examples/World-Lab-v0.11-spatial.json)　·　[竞争重配初态](examples/World-Lab-v0.11-exchange.json)　·　[22 例结果与分析](examples/World-Lab-v0.5-cases.md)　·　[15 次留出预测](examples/World-Lab-v0.5-holdout.csv)　·　[625 组参数扫描](examples/World-Lab-v0.5-scan.csv)　·　[全部结果 JSON](examples/World-Lab-v0.5-results.json)　·　[控制面板的测试](tests/controls.test.js)

## 试一场能改动的对撞 · v0.13

1. 本地直接打开 `index.html`，点「实验推荐 → 迎面对撞」。推荐只提供初态，选择后在独立新页开始实时计算。随时能拖开一颗球，试试能否让两球错过。
2. 首次接触发生在 0.88 s，打开「测量」看两球的速度变化。点「另页复验」，第二颗球的 Y 坐标增加 0.4 m。两球会偏转，原来的轨迹留在原页。「实验总结」给出冲量、速度变化和动能核算。
3. 换到「连续传撞」追踪四颗球，再试「弹簧双球」。拖住一端时另一端仍会加速。也可从空白页放入球、光电门和绝对平面，自己连接弹簧。详见[六个实验的初态和检验方法](docs/live.md#实验推荐与相互作用)。

普通入口首次从两颗质子和两颗电子开始。离线单文件 `World-Lab-v0.13.html` 用下方的 `--duel` 命令生成，首次从对撞初态开始，点「继续计算」启动。若浏览器已有工作区，会优先恢复存档。点「新建页」可以从空白环境开始。

**管理场景页**　点击页签右侧的 × 或左下角「删除页」，确认后移除此页及其时间轴。删除最后一页会新建空白页。误删后可在刷新或下一次删除前，从「研究工具 → 恢复上次删除的页」找回。

**边填边算**　选一个对象，在右侧填位置、速度、设备参数或世界规则。琥珀色虚线显示输入后的短时推演。「应用并演算」将同一批修改一起写入当前帧，允许撤销。打开「批量添加」可粘贴表格。

**观察三维轨迹**　在「研究工具 → 三维双氢」新建一页。选中 e⁻ 2，打开「环绕初态」，平面选 3D，设置倾角、升交点、相位和径向速度。改动的是初态，之后每个小步都由受力决定。点进视口后用 WASD、Q/E 移动镜头，方向键环绕。G 抓取选中对象，X、Y、Z 限制移动轴，方向键微调，回车确认，Esc 取消。

**观察电子重配**　从「研究工具 → 竞争重配」新建一页，打开右侧「公式与逐步核对」。保留初态，点五次「实算一步」，查看同一编号的电子如何换到第二颗质子。关掉「允许竞争重配」从头重算，比较事件和轨迹。页面同时按当前核间距算出 H₂⁺ 双中心近似的两条能量及密度截面，该对照不会修改经典运动。[查看公式、条件和限制](docs/mechanics.md)

**调用模型**　「模型与公式 → 当前场景」根据所选对象显示可用计算。「独立输入」可运行 22 个案例，其中 16 个也有场景读数或参考属性的对应计算。需要独立给定的反应初值和氢气留出样本会单列。可让探针每次命中按指定增量改变一个输入，另可记录或导出结果。

**更改粒子归属**　在左侧「场景对象」点选 e⁻ 2，进入右侧「属性 → 粒子归属」。填写「所属方」并点「保存」可给这颗电子分组。点质子列表里的 p⁺ 3 或按住 Shift 点选场景里的 p⁺ 3，再点「应用」，双方会限制为只与彼此配对。已有冲突的组合会先拆开，再按实时条件重新判定。详见[逐颗调整电子和质子](docs/live.md#逐颗调整电子和质子)。

![同一个空间中的粒子、光路、隔板和实时时间轴](docs/live-scene.png)

## 实现方法与适用范围

**要解决的问题**　World Lab 是一套世界模拟工具，也是供 AI 学习世界规律的程序。只记录一次合成的成品，AI 很难学到哪些条件决定了结果。我们希望让玩家从基本规则出发构建世界，让 AI 从每次干预前后的状态变化中学习，预测改变一个条件后会发生什么。

**实现方法**　玩家在三维空间里摆放粒子和绝对平面，调整初速度、相互作用强度和环境耗散。在双氢实验中，AI 先预测运动轨迹，模拟器再从同一初态独立计算，逐时刻对照两者的差异。合成的物质能收入材料库继续使用。即使合成失败，也可以导出运动轨迹进行分析。

**使用的技术**　用 JavaScript 和 Canvas 实现三维交互，用固定步长积分推进模拟。双氢实验采用径向基函数回归，从 48 条模拟轨迹中离线学习原子间距与径向加速度的关系。

**当前进度**　玩家可输入规则或样本，本机模型主动选择需要核对的点，先预测，再和有来源的现实数据比较。外部语言模型可提议新性质和复验问题。v0.5 增加 9 个物理案例、10 个化学案例、2 个 AI 留出案例及 1 组组合扫描。每例展示条件、可观察结果、计算依据、误差来源和复验方法。物质档案按组成、制备路径和样本量说明现实中能看到什么、如何测量和能做什么。

**三维实验**　已能从一颗电子和一颗质子出发，保存氢原子及其制备状态，验证两个氢原子的束缚情况。收录氢分子后，可以按可调数量生成气样，构建宏观气室，推演等温变容、气液平衡和理想膜扩散。「物质与数据」能按来源回看样本、物性检查、推理记录、训练批次和留出误差。当前只打通氢体系的示范路线，尚未实现任意物质生成。

## 本周进度

**2026 年 12 月 28 日 · v0.29**　加入双组场力、自动定时复验、双步长偶极和双基组方向响应。新增核间距独立对照、删样和参考值敏感性分析。[本周进度](docs/progress.md) · [操作步骤](docs/lab-0.29.md)

**2026 年 12 月 27 日 · v0.28**　将电场力写入实时积分，加入独立无场对照、单重态自旋检查、方向响应与删样重训复验。[本周进度](docs/progress.md) · [复验入口](docs/lab-0.28.md)

**2026 年 12 月 27 日 · v0.27**　新增双基组键长与角度优化、可切换的单重态偶极、方向加场和训练库删样复验。[操作与限制](docs/lab-0.27.md) · [完整结果](examples/World-Lab-v0.27-validation.json)

**2026 年 12 月 27 日 · v0.26.1**　新增训练集敏感性复验和极化率校正依据。[操作与结果](docs/lab-0.26.md) · [脚本](scripts/check-sensitivity.cjs)

**2026 年 12 月 27 日 · v0.26**　新增自旋和空间对称性、键角受力、偶极与极化率复算、分子留出和采样导出。[复验说明](docs/lab-0.26.md) · [对照脚本](scripts/check-electronic.cjs) · [完整数值](examples/World-Lab-v0.26-validation.json)

**2026 年 12 月 26 日 · v0.25**　从其他分子的光谱、热容和电响应训练。新增同质量受力对照、定压双向求解、三轴电学探针与两份先固定再评分的预测。[手册](docs/lab-0.25.md) · [复验脚本](scripts/check-transfer.cjs)

**2026 年 12 月 26 日 · v0.24**　校准势能后从原初态再次积分。新增整组排除母体的光谱复验、按振型拆分热容和双缸峰值记录。[本周记录](docs/progress.md) · [复验脚本](scripts/check-calibration.cjs)

**2026 年 12 月 24 日 · v0.20**　接入外部时间序列和钢球落体对照，新增三路推演、连续碰撞核对、双氢计时和可复训的 RBF-72-X 模型。[复验方法](docs/lab-0.20.md) · [自动核对](scripts/check-precision.cjs)

**2026 年 12 月 24 日 · v0.19**　新增多体预测、历史分支、独立干预对照和氢气取样到活塞行程的逐步核对。[复验方法](docs/lab-0.19.md) · [自动核对](scripts/check-chain.cjs)

**2026 年 12 月 24 日 · v0.18**　新增装置整组编辑、受力核对、材料复用、AI 斜面碰撞和外部记录对照。[复验方法](docs/lab-0.18.md) · [自动核对](scripts/check-contact.cjs)

**2026 年 12 月 24 日 · v0.15 至 v0.17**　加入轮轴、碰撞、气室负载、仪表与学习档案。现在可以从失准数据估计反弹，再到另一个高度核对。附[四组对照和七个高度的复验](docs/verification-0.17.md)。

**2026 年 12 月 24 日 · v0.14**　新增有限板的连续碰撞、定长杆传力与组合结构复用。验证了改推力后的落地时间、结构重新放置和跨页对照。[测试和已知限制](docs/live.md#有限板与自制结构)

**2026 年 12 月 24 日 · 双氢对照与实验存档**　个人独立开发。将原先需要切换场景的两组实验放到[同一页](https://tothink-tik.github.io/world-lab/?v=0.19&view=compare)，支持调速、同速复验和逐帧导出。已验证报告刷新后能从档案读回。[验证用例](tests/pair-review.test.js) · [进度与阻碍](docs/progress.md)

**2026 年 12 月 23 日 · v0.13**　增加[两球碰撞与弹簧复算](tests/interaction.test.js)、[光电门和受力测量](tests/measure.test.js)及跨页曲线对照。可分别导出事件与逐帧 CSV。宏观实验按力学方程实时推进，推荐初态由项目提供。双氢学习模型的适用范围保持不变。

**2026 年 12 月 23 日 · v0.12**　[宏观求解器](src/macro-physics.js)支持均匀实心球、三轴重力、外力、风阻、接触和自转。相同水平外力下，1 kg 与 2 kg 球在真空中同时落地，水平加速度相差一倍。附[复算测试](tests/macro.test.js)和[本机 HTTP / MCP 接口](design/integration.md)。

**2026 年 12 月 23 日 · v0.11.1**　加入[场景页删除与恢复](docs/live.md#管理场景页)。[页面测试](tests/pages.test.js)覆盖同名页、不同删除位置、旧时间轴恢复和空白场景持久化。各版本的功能与复验入口已汇总到[更新记录](CHANGELOG.md)。

**2026 年 12 月 22 日 · v0.11**　[三维力学](src/mechanics.js)支持任意初始轨道平面、三轴电场和 H₂⁺ 能量对照。[逐步核对](src/live-audit.js)记录积分中间量与真实读数。[案例匹配](src/live-models.js)和[本机接口](design/integration.md)共用计算函数。[复验](tests/mechanics.test.js)包含旧存档、独立公式核对、隔离作用和重配时的连续性。

**2026 年 12 月 22 日 · v0.10**　[控制面板](src/live-console.js)支持逐项填写和表格粘贴。[输入校验与预演](src/live-controls.js)按稳定编号定位对象，用模拟器在场景副本上演算 0.5 至 10 fs。调整环绕半径、平面、方向与起速后，轨迹由同一求解器实时更新。

**2026 年 12 月 22 日 · 本地 v0.9**　[相互作用与配对](docs/live.md#电子与多颗质子的相互作用)支持查看多颗质子的贡献，预选另一颗质子后可指定配对。[对照测试](tests/charge-coupling.test.js)覆盖自由粒子对称受力、H₂ 内部轨迹、跨组作用、隔离平面、配对转移及旧场景复算。

**2026 年 12 月 22 日 · 本地 v0.8**　[粒子编辑器](src/live-particle-editor.js)分别显示当前归属和配对目标。所属方随粒子保存，改变目标会记入干预历史。[逐粒子测试](tests/particle-edit.test.js)覆盖重新配对、单颗位置与速度修改、取出、光致电离、复制和场景恢复。

**2026 年 12 月 22 日 · 本地 v0.7**　[组分状态](src/atomic-scale.js)保留电子与质子的身份及相对运动。[时间轴](src/live-notebook.js)记录每次拖动，运行时选中对象、拖动、查看总结和导出都可以继续计算。[新增测试](tests/scale.test.js)覆盖各类对象、分子转动、组分拆取和跨时段复算。

**2026 年 12 月 22 日 · v0.6**　[统一推演模块](src/live-dynamics.js)在同一场景计算运动、碰撞、粒子束缚、光线命中、探针读数和气室状态。玩家可以组合对象、修改条件、编排事件和回溯分支。[场景记录](src/live-notebook.js)保存干预、生成依据及可供复算的初态，样本可以跨页取用。

**2026 年 12 月 22 日 · v0.5**　[逐例计算](src/casebook.js)复用粒子、双氢和宏观实验模块。[现实观察与用途](src/reality.js)区分单分子、气样、气室及有条件的工程用途。若缺少组成证据，玩家可以另存候选对应物，保留原样本和来源。详见[逐例复验说明](docs/casebook.md)。

**2026 年 12 月 22 日 · v0.4**　完成[自设性质与主动选点](src/inquiry.js)、[AI 探究工作台](src/inquiry-view.js)和存档复算。用同一套算法处理两种任务，一种从氢气样本中推测留出的温度点，另一种从电子变体的荷质比继续推演电场中的运动。[操作和验证方法](docs/inquiry.md)写明了两者的不同证据来源。

**2026 年 12 月 22 日 · 检查点 1 开工记录**　这周搭好了[三维实验台](src/lab.js)，完成了[模型离线训练](scripts/train.js)和[双氢模拟](src/hydrogen.js)。在[两组对照实验](docs/hydrogen-comparison.png)中，我们只把第一颗原子的 X 轴初速度从 0.085 提高到 0.300 Å/fs，结果就从持续束缚变为相遇后分离。预测与模拟曲线重合时很难看出偏差，因此增加了逐时刻的[位置误差图](docs/hydrogen-error.png)。首版通过了 16 项自动测试，当时只在模拟数据上验证预测精度。

[检查点 1 · 文件与复现步骤](docs/checkpoint-1.md) · [每周进度与阻碍](docs/progress.md) · [代码提交记录](https://github.com/tothink-tik/world-lab/commits/main/)

## 世界如何变化，AI 如何学习

| 环节 | 双氢实验中的例子 |
| --- | --- |
| 构建世界 | 放入两颗自制氢原子，设定位置、速度和环境耗散，放置一块绝对平面。 |
| 干预世界 | 保持两个原子的初态不变，把平面的作用从隔离切换到穿透。再单独提高一颗原子的速度。 |
| 学习与预测 | [训练脚本](scripts/train.js)从轨迹中的速度变化拟合相互作用。[模型权重](src/weights.js)与边界和耗散规则共同决定下一步位置与速度。 |
| 检验预测 | [模拟器](src/hydrogen.js)从同一初态独立计算。对照逐帧位置误差，检查两颗原子会被隔开、持续束缚还是相遇后分离。 |
| 复用结果 | 达到束缚判据后可收录 H₂。无论是否形成 H₂，都可以导出轨迹，保留这次操作的后果。 |

长期目标是让 AI 能从多次实验中学习，预测在新规则下物质如何交互、会产生什么成品，并结合现实数据追溯偏差。氢原子、碰撞和光路是用来验证不同交互的起点。

## 安装与启动

解压完整源码包后，使用桌面版 Chrome 或 Edge 打开根目录的 [`index.html`](index.html)。浏览器端可离线运行，无需账号、密钥或安装依赖。

如果希望通过本机服务访问，安装 Node.js 18 或更高版本后，在项目根目录运行 `npm start`，打开终端显示的本机地址。按 Ctrl+C 停止。浏览器应用和命令行工具均无第三方运行依赖，命令见 [package.json](package.json)。`private` 用于防止误发到 npm，和 GitHub 仓库的可见性无关。

### 公开版复验

打开[在线 Demo](https://tothink-tik.github.io/world-lab/?v=0.20)，进入「研究工具 → AI 探究」，保留默认的氢气热容和 800 K 目标，点击「运行并存档」。刷新页面后到「物质与数据」按记录编号打开同一份报告，核对预测值、参考值和选点过程。记录存于当前浏览器。

### 实时实验

1. 首次打开 v0.20 普通入口时保留初态运行。0.5 fs 形成两对束缚组分，微观视图仍可看到电子与质子。按 L 切到原子层级，观察两个 H。25.9 fs 左右形成 H₂。旧存档继续采用保存的初态。
2. 拖标签移动整件对象。也可以直接拖出一颗 H 或一颗电子。切换观察层级只改变显示，拖出组分会改变世界状态。
3. 点击「实验总结」，边移动仪器边观察更新。点「时间轴」可定位历史帧。继续计算会从当前帧重新推演，想保留原实验可先复制页。
4. 物体位置、键长和相对速度由简化模型计算。直接拖出组分会记录为手动干预，不能用来测量键能或电离能。

### 让一个事件改变下一步

点「导入」，选择 `examples/World-Lab-v0.6-scene.json`。这个文件只含初态和三条联动。点「推演未来」看预测，点「继续计算」检验。在副本里回到第 0 帧，删掉「平面放行」，再运行。两页的房间、物体和规则都能继续改。进入「研究工具」可以打开物质档案、AI 探究、校验数据和原有的双氢专项工具。

### 从实验结果查看现实用途

1. 进入「研究工具」→「校验数据」，选择 C02，比较 0.085、0.2375 和 0.300 Å/fs 三条双氢轨迹。观察最后 8 fs 的束缚判定。换到 P05 检查振动波数与现实光谱常数的差异。
2. 在 P08 把体积倍率设成 1.25，查看压力表读数。切换「微观信号」「样品物性」「装置读数」「工程应用」查看各尺度需要哪些证据。页内可下载单例或全部 22 例的当前参数报告。
3. 在「物质与数据」打开自己的样本，核对其实际制备记录和数量。若使用自设性质，可在「AI 探究」点「运行并存档」和「保存为粒子样本」，再从样本档案展开「补充现实对应物与用途」。手填假设单独保存，可追溯到原样本。
4. 在 C05 核对溶解度的文献换算。改变氢分压后，页面撤下不再同条件的误差。C06 至 C09 展示给定模型或反应式下的结果，未实现任意化学反应预测。

![20 mmol 氢气的等温变容曲线与理论电功估算](docs/reality-example.png)

### 从自定义性质到粒子档案

1. 打开「AI 探究」并点「运行并存档」。氢气模板不把 800 K 目标行放入样本池。两套核回归模型从 4 行开始，逐轮挑出 5 个温度，重新学习热容和熵。点性质名可以切换曲线。
2. 查看「AI 追问与复验」。本次热容预测从 29.93369 变为 29.65120 J/(mol·K)，[NIST-JANAF 的 H₂ 参考表](https://janaf.nist.gov/tables/H-050.html)在同温度与 0.1 MPa 下给出 29.624 J/(mol·K)。这次留出检验反映同一张表内的插值表现。
3. 切换「电子 · 质量变体」或「新建空白」。填写自己的规则或样本。在规则模式中可以让外部模型提议一项性质，预览公式和推算结果，再选择是否采纳。无账号时可以使用[离线示例提议](docs/example.property.json)，操作见[探究说明](docs/inquiry.md)。
4. 点「保存为粒子样本」后，在新方案的「固定参数」里选「从档案引用一项数值」。预测值会带上来源。保存的变体供研究使用，三维求解器继续使用标准粒子常数。
5. 可下载 Markdown 报告、JSON 结果及 CSV 训练明细。若要保留跨实验的上下游关系，在「物质与数据」导出本步与来源或全部档案。

![AI 选择额外观测点，并将预测与氢气参考表比较](docs/inquiry-example.png)

### 从粒子到宏观物品

1. 点「新建页」，分别放入一颗质子和一颗电子。满足俘获条件后，H 自动进入样本库。按 L 可切换观察层级。
2. 用空白页放入两份 H，或直接让第一张场景页的两颗 H 继续运动。满足持续束缚条件后 H₂ 自动存档。点「物质档案与现实用途」可沿档案制作气样。也可以直接在当前场景放入活塞气室，引用 H₂ 配方。
3. 选物质的量，点击「推演并保存」。从气样制作气室时，可以先「训练并留出验证」，再改容积，查看模型预测，保存后核对独立计算值。原料档案保留，可以从同一份原料派生多个分支。
4. 在气室上选「物理 · 等温变容」或「化学 · 气液平衡」。由后者取得水相，继续做「生物物理 · 双室扩散」。点开任一上游记录查看输入、来源和误差，或补充同条件实测值。

[粒子与物性计算说明](docs/materials.md) · [推理工作流和软件设计](design/README.md) · [本地 API 与 MCP](design/integration.md)

![从自由电子与质子的制备状态开始，紫色箭头表示瞬时合力方向](docs/particle-example.png)

### 保存推理与训练数据

- 「推理工作流」可以从四个模板或空白流程开始。工作流独立保存版本。运行时冻结双氢初态，报告可导出 JSON、总结和包含 401 帧的学习轨迹。
- 「AI 学习」扫描 33 个初速，使用局部最近邻模型。可单独保存预测、复验并重新学习。已参与学习的速度从留出验证中移除。该模型与离线 RBF 轨迹模型分别记录。
- 「物质与数据」用 IndexedDB 保存本机实验记录。选择「导出本步与来源」可带出完整上游记录。「导出全部」包含各次训练的拟合样本、留出集、模型与预测误差。桌面浏览器本地文件的存储隔离因浏览器而异，请固定浏览器和文件路径，并主动备份。研究档案 JSON 可离线复核。「AI 探究」可从单项报告、粒子样本或全部档案中提取一份定义重新计算，不会批量写回旧记录。

![双室扩散的逐步性质检验、分支来源和预测误差](docs/macro-example.png)

### 旧版双氢实验

以下专项工具通过「研究工具」→「旧版档案回放」进入，用于复核旧记录。

1. 点击「双氢实验」和「B 穿透」。蓝色虚线是运行前的模型预测。点击「运行模拟」，等到 40 fs，绿色实线显示独立计算的轨迹。点击「查看误差」检查两条曲线接近时的差异。
2. 点击「设为对照」，切换至「C 高速」并运行。只有第一颗原子的 X 初速度从 0.085 改为 0.300 Å/fs，结局由持续束缚变为相遇后分离。
3. 切换至「A 隔离」。相对于 B，只有平面改变了作用。两颗原子保持在各自一侧。也可拖动边界或修改耗散，观察预测如何变化。

![C 高速组与 B 穿透组的核间距曲线对照](docs/hydrogen-comparison.png)

### 合成后如何保存

- **保存 H 与 H₂**　连续场景自动保留生成前一帧、父对象、距离和相对能量。在「样本库」点选或拖入。原有双氢档案仍可单独回放、核对和收录。
- **保存范围**　场景和样本使用浏览器本地存储。请用相同浏览器和打开路径访问。清除站点数据或使用隐私窗口可能导致记录丢失。「导出 CSV」保存 401 个采样时刻的数值，供外部分析，当前不支持从 CSV 还原样本。

## 旧版档案回放中的专项工具

[实验设计与开发计划](docs/demo-plan.md) · [物理计算](src/physics.js) · [自动测试](tests/physics.test.js)

![默认斜面实验，界面显示场景、可移动的三轴操纵器、模拟轨迹和属性设置](docs/workbench.png)

### 一分钟复现碰撞实验

先选择「碰撞实验」。若浏览器记住了上次修改，点击底部的「初始场景」回到起点。

1. 在「碰撞实验」中点击「开始实验」，观察小球在斜面上的接触点。
2. 点击左上角「＋ 绝对平面」，保留新增竖直挡板的默认位置。再次运行。
3. 保持其他条件不变，依次将第二块平面设为「接触后吸附」和「自由穿透」。用时间轴查看小球在哪一刻改变轨迹。

| 第二块平面 | 默认参数下的接触次数 | 可观察结果 |
| --- | ---: | --- |
| 未放置 | 4 | 小球沿初始斜面反弹 |
| 碰撞与反弹 | 5 | 运动方向受挡板影响 |
| 接触后吸附 | 3 | 约 2.08 秒时停在挡板处 |
| 自由穿透 | 4 | 轨迹与未放置挡板时重合 |

![吸附实验，球在第三次接触后停在竖直平面处，轨迹、时间和速度可见](docs/contact.png)

## 当前功能

- **场景编辑**　拖动空白区域环绕观察，滚轮缩放，右键拖动平移。通过三轴操纵器、数值输入或游标调整对象。用 `Shift + A` 选择平面朝向，`G` 移动，`R` 旋转。键盘操作可接轴名和增量，如 `G Z 0.2 Enter`。
- **碰撞实验**　设置球的初始位置、速度与半径。每块平面独立设置位置、旋转、恢复系数和摩擦系数。平面在模拟中无限延伸，网格边线只标记可视范围。
- **光路实验**　移动光源、小孔板和接收屏。切换平面的镜面反射、吸收和透射，检查光路变化。
- **粒子组合**　质子与电子按简化规则组成 H。两颗 H 进入双氢模拟，只有达到判据才可以收录 H₂。电子云是位置示意，当前未求解完整量子动力学。
- **实验记录**　保留起始场景和近期编辑，可从旧节点继续操作。浏览器允许本地存储时会保存场景。浏览器数据不会上传。

## 模型边界与下一步

电子态实验对小分子的固定核构型做近似求解。经典电子轨迹、紧束缚电荷、后台求解的电子态是三种不同的观测。轨迹每步积分，电子态在制备时、连续采样或手动复算时更新。详见[电子态与外场模型边界](docs/lab-0.28.md)。

双氢实验将学习到的径向加速度与已知的边界、耗散规则组合，逐步预测两个原子的位置和速度。参考模拟独立使用 Morse 势，预测步长为 0.1 fs，参考步长为 0.02 fs。最后 8 fs 内的所有采样同时满足核间距小于 1.9 Å、相对能量低于 −0.01 eV，才标为持续束缚。该判据仅适用于当前双体近似模型。隔离平面阻断跨面作用，反射由几何规则处理。

模型使用 48 条合成轨迹的 63,896 个速度差分样本，拟合 40 个径向基函数的系数。在另外 48 组无隔离墙的初态上，每个时刻先平均两个核的位置欧氏误差，再对所有时刻和场景平均，结果约为 **0.00973 Å**。匀速外推约为 1.60348 Å。该测试衡量对同一套简化动力学的复现能力，未做现实精度验证。模型输入超出训练间距范围时应谨慎解读。

![B 组随时间变化的位置误差及收录入口](docs/hydrogen-error.png)

三维台每个宏观步为 0.05 s，内部再分接触子步。工具栏的「推演未来」沿用场景规则。「AI 学习」的自由运动与反弹预测使用训练参数，屏幕会标注来源。旧版独立力学实验仍以 5 ms 为步长，最多预演 3 秒。光学实验使用几何光线，最多追踪 10 次反射。[开发计划与验收条件](docs/demo-plan.md)包含尚未实现的研究目标。

## 运行测试

已用 Node.js 24 验证。无需执行 `npm install`。在仓库根目录执行以下命令可完成测试与评估。

```sh
npm test
npm run evaluate
```

完整发布包的 `examples` 目录含本次离线运行导出的模拟数据。也可以将下列输入路径换成自己在「物质与数据」导出的记录。CSV 输出需使用尚未存在的文件名。

```sh
node scripts/verify-research.cjs examples/World-Lab-v0.3-simulation.json
node scripts/verify-research.cjs examples/World-Lab-v0.4-research.json
node scripts/training-data.cjs examples/World-Lab-v0.4-research.json exported.csv
npm run check:lab
npm run bundle -- ../World-Lab-v0.30.html --live
```

执行 `node scripts/casebook.cjs` 将重算并覆盖 `examples` 下的四份 v0.5 默认示例，不读取玩家存档。可在命令后加一个目录名另存结果。以上命令生成的单文件首次打开进入 CH₂ 单重态实验。用 `--electronic` 可改为自动比较多重度。打包时也可选 `--transfer`、 `--calibrate`、 `--transducer`、`--incline`、`--drive`、`--forecast`、`--piston`、`--spin`、`--cart`、`--duel`、`--cases`。使用 `--default` 保留普通入口。

如需从头拟合，执行 `npm run train`（即 `node scripts/train.js`）将重新生成 `src/weights.js`。网页已包含训练权重。测试覆盖碰撞、光路、双氢对照、能量漂移、训练复现、留出目标隔离、受限公式、提议检查、粒子档案、现实对应、组合扫描、HTTP 和 MCP。
