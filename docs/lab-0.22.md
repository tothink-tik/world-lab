# 电子结构、多体反应与材料推演 · v0.22

[三体碰撞](https://tothink-tik.github.io/world-lab/?v=0.22.1&scene=exchange&pauseAt=280&fresh=1)　·　[氢与电子](https://tothink-tik.github.io/world-lab/?v=0.22.1&scene=dihydrogen&pauseAt=150&fresh=1)　·　[水与双缸](https://tothink-tik.github.io/world-lab/?v=0.22.1&scene=water&pauseAt=150&study=material&fresh=1)　·　[轴向试样](https://tothink-tik.github.io/world-lab/?v=0.22.1&scene=water&pauseAt=150&study=fiber&fresh=1)　·　[甲醛](https://tothink-tik.github.io/world-lab/?v=0.22.1&scene=formaldehyde&pauseAt=150&fresh=1)　·　[自建空白页](https://tothink-tik.github.io/world-lab/?v=0.22.1)

这些链接在本机创建可继续修改的实验页。切换「分子」下的标签只改变观察方式。任意时刻都可以暂停、拖动物体、改参数、继续运行。要复查数值，请先保持默认参数。若停在第 0 步，点「继续计算」。当浏览器已经恢复旧场景，可用「分子」面板选择新页实验并指定暂停步数。

![同一套代码重新计算的换键、热容、气缸与试样记录](structure-0.22.svg)

## 先做一组单变量对照

1. 打开[多体换键](https://tothink-tik.github.io/world-lab/?v=0.22.1&scene=exchange&pauseAt=280&fresh=1)。O1 与 H2 初始相距 0.96 Å，N3 入射速度 0.090 Å/fs。这里的数字是物体编号。氢还是原来的那颗，只有连接对象发生变化。
2. 看橙色竞争线、氢受到的力和两条有效键级曲线。第 8 步确认 O–H，第 199 步记录断开，第 206 步确认 N–H。将时间轴移到这些步骤附近，逐步检查两个原子对。一次成键或断键事件只记录判断结果。
3. 点 **对照 · 0.065** 另开一页。偏移保持 0.05 Å，其他设置保持一致。第 280 步，O–H 仍连接。可在两页中分别点「导出竞争轨迹」保存数据。
4. 回到原组，点 **价电子** 选择不同轨道，旋转相机观察两种相位。要单独研究 NH，选择它保存分子，在空白页从样本库再放入。也可回到第 20 步保存尚未换伴的 OH。

[原实验页](../examples/World-Lab-v0.22-exchange.json) · [低速对照](../examples/World-Lab-v0.22-control.json) · [两组逐步受力和事件](../examples/World-Lab-v0.22-exchange.csv)

### 氢的两层表示

[氢实验](https://tothink-tik.github.io/world-lab/?v=0.22.1&scene=dihydrogen&pauseAt=150&fresh=1)从两对质子和电子开始。第 5 步生成两个保留原粒子身份的氢原子，第 121 步确认 H–H。用「微观」编辑内部粒子，用「原子」分别操作两个原子。旧实验的紧凑 H₂ 可以选中后展开并启用多体规则。展开会保留原子内的粒子编号、位置和速度。新页可独立选择是否采用多体规则。

### 电子读数与力从哪里来

- [轨道计算](../src/live-valence.js)按接触关系分组。每个 H 提供 1s，每个 C、N、O 提供 2s 和三个 2p 方向。分别计入 1、4、5、6 个价电子。采用[两中心方向余弦构造](https://repository.dl.itc.u-tokyo.ac.jp/record/2001843/files/A35672.pdf#page=69)，距离和方向改变耦合。对实对称矩阵做 Jacobi 对角化，简并子空间平均分配占据。能级和跃迁参数是本程序的有效参数。
- 密度矩阵 P 由占据和轨道系数组成。每原子的部分电荷为价电子数减所属对角元之和，两原子间的电子键指标为跨原子矩阵元的平方和。分开的团簇独立填充。轨道图的两色表示波函数符号。它使用所选特征向量和 Slater 型显示函数，按三维网格生成[等值面](../src/live-orbital-surface.js)。不把单个经典粒子位置解释为量子测量。
- [运动方程](../src/live-chemistry.js)使用可调径向势、弯曲项、短程排斥和适用的平面约束。开启多体时，设一条候选键两端在计入这条键后超出容量的量为 a、b，其余邻居按距离平滑计权。吸引项乘以 `1 / √(1 + λ(a² + b²))`。求力时也计算相邻原子距离对该因子的导数。有效键级是通道阶数、距离权重和此因子的乘积，和电子密度矩阵给出的键指标分开显示。配位影响吸引项的思路可对照[键级势](https://docs.lammps.org/pair_tersoff.html)，本项目独立设定了函数和参数。
- 电子力包含两中心增量和竞争通道的三中心项。在相同三个位置的同一基组中计算 `E(p,q) − E(p,0) − E(0,q) + E(0,0)`，p、q 表示共享一个中心的两条耦合。沿[能量对坐标的导数](https://qm.qft.org/approximation/hellmann-feynman-theorem/)施力。默认配位竞争 2.3、电子力权重 0.025、跃迁倍率 1。把电子权重改成 0 可以单独观察配位项。
- 受控检查关闭阻尼后运行 420 步，总能量最大漂移约 3.48 × 10⁻⁵ eV。这里检查的是该有效势和积分器。换伴事件有连接阈值和持续时间要求，无法从一次轨迹推出实际反应速率、产率或过渡态。未处理自旋多重度、电子关联与一般离子反应。团簇超过 32 个价轨道时不显示全团簇轨道。全页超过 12 个中性原子时，跳过电子力修正并保留其余作用。

## 从一个分子得到振动、热容与检验

[打开水实验](https://tothink-tik.github.io/world-lab/?v=0.22.1&scene=water&pauseAt=150&study=material&fresh=1)，在第 150 步选择氧或任一相连的氢。进入「材料推演」。

- **计算振动** 只在副本中弛豫。程序取力对位移的中心差分构造势能 Hessian，按质量加权后投影掉整体平动和转动。线形分子保留 3N−5 个内部自由度，非线形为 3N−6。选取分子上限 12 个原子。无连接、无法收敛、扰动引起拓扑变化或存在不稳定内部模式时会说明原因。
- **沿所选模式注入能量** 会改变原场景的速度。按当前几何再次投影，将指定动能加入所选振型，并保持质心动量和角动量。后续积分允许能量转移和断裂。要复查下面的热容与气缸，请从未注能的第 150 步开始。
- **跨物质学习** 从其他标准物质的初态各自推演 180 步，再求振动。水被整种排除，余下五种物质在 500、600、700、800、900、1000 K 提供 30 个训练点。可查看逐一再排除一种训练物质时的变化范围。这个范围只反映训练集敏感性。
- **揭示参考值** 才显示水的热容与振动光谱偏差。点「导出推演」可保留原始样本、训练条件、拟合参数、参考值与装缸读数。使用时间轴返回到取样前另作干预，后续推演记录会随分支更新。

### 使用自己的测量

在「用我的热容测量训练」中粘贴三列，点学习。下面只是检查导入格式的示例数值。请用自己的测量替换。

```csv
formula,T_K,cp_J_molK
CH4,700,64.1
NH3,800,51.0
```

只接受训练池物质在六个温度点上的正值，单位 J/(mol·K)，上限 300。替换对应行，其余点使用 NIST 表。重复行、目标物质和网格外温度会被拒绝。清空输入并重新学习可恢复默认值。样本、输入的测量和实验数据都可随导出的档案保存。分享档案前请检查这些内容。

### 热容和光谱分别核对

[气相热力学](../src/live-gas-law.js)采用刚性转子与谐振子近似，参考 [NIST 的理想气体热力学计算说明](https://www.nist.gov/mml/csd/chemical-informatics-group/products-and-services/program-computing-ideal-gas-thermodynamic)。设 `x = hcν̄/(kT)`，每个模式对 Cᵥ 的贡献为 `R x² exp(−x) / (1−exp(−x))²`。线形分子平动和转动贡献 5R/2，非线形为 3R。Cₚ = Cᵥ + R。

[学习器](../src/live-transfer.js)用常数、氢参与率、弯曲分量、平均绝对部分电荷与相对波数预测每个模式的对数修正。以 `0.4 tanh(β·x / 0.4)` 限幅，用 BFGS 最小化训练点热容残差平方和加 `12‖β‖²`。不把目标物质的热容或任何参考光谱传入优化器。已参与设计的有效势和已知几何仍提供先验信息。以下是开发集复验，不能视为前瞻盲测。

每个物质六个温度点。数字均为平均绝对误差，热容用 J/(mol·K)，波数用 cm⁻¹。分子式链接为 NIST Chemistry WebBook 气相 Shomate 系数表。右栏链接为 NIST CCCBDB 振动数据，按简并度展开，独立对原始、学习和参考波数排序，比较同一排序位置。该比较不能确定对称性或唯一指认振型。基频包含非谐效应，谐振参考更便于核对力常数。

| 物质 | 组别 | 热容原始 → 学习 | 热容改善 | 基频偏差原始 → 学习 | 谐振偏差原始 → 学习 | 光谱来源 |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [H2O](https://webbook.nist.gov/cgi/cbook.cgi?ID=C7732185&Mask=1&Type=JANAFG&Table=on) | 逐种留出 | 0.85182 → 0.26056 | 6/6 | 186.59 → 78.92 | 289.26 → 217.59 | [CCCBDB](https://cccbdb.nist.gov/exp2x.asp?casno=7732185) |
| [CH4](https://webbook.nist.gov/cgi/cbook.cgi?ID=C74828&Mask=1&Type=JANAFG&Table=on) | 逐种留出 | 6.45355 → 0.18379 | 6/6 | 248.08 → 52.48 | 缺值 | [CCCBDB](https://cccbdb.nist.gov/exp2x.asp?casno=74828) |
| [NH3](https://webbook.nist.gov/cgi/cbook.cgi?ID=C7664417&Mask=1&Type=JANAFG&Table=on) | 逐种留出 | 3.59235 → 0.42731 | 6/6 | 318.76 → 209.78 | 缺值 | [CCCBDB](https://cccbdb.nist.gov/exp2x.asp?casno=7664417) |
| [CO2](https://webbook.nist.gov/cgi/cbook.cgi?ID=C124389&Mask=1&Type=JANAFG&Table=on) | 逐种留出 | 0.21271 → 0.12163 | 5/6 | 156.14 → 41.29 | 169.89 → 31.54 | [CCCBDB](https://cccbdb.nist.gov/exp2x.asp?casno=124389) |
| [O2](https://webbook.nist.gov/cgi/cbook.cgi?ID=C7782447&Mask=1&Type=JANAFG&Table=on) | 逐种留出 | 0.45659 → 0.43168 | 6/6 | 171.75 → 164.63 | 195.75 → 188.63 | [CCCBDB](https://cccbdb.nist.gov/exp2x.asp?casno=7782447) |
| [N2](https://webbook.nist.gov/cgi/cbook.cgi?ID=C7727379&Mask=1&Type=JANAFG&Table=on) | 逐种留出 | 0.01009 → 0.36087 | 0/6 | 29.25 → 174.63 | 58.25 → 145.63 | [CCCBDB](https://cccbdb.nist.gov/exp2x.asp?casno=7727379) |
| [CH2O](https://webbook.nist.gov/cgi/cbook.cgi?ID=C50000&Mask=1&Type=JANAFG&Table=on) | 额外 | 1.45022 → 2.06561 | 2/6 | 147.49 → 246.10 | 缺值 | [CCCBDB](https://cccbdb.nist.gov/exp2x.asp?casno=50000) |
| [HO](https://webbook.nist.gov/cgi/cbook.cgi?ID=C3352576&Mask=1&Type=JANAFG&Table=on) | 额外 | 0.34494 → 0.39025 | 0/6 | 94.33 → 183.17 | 73.67 → 15.17 | [CCCBDB](https://cccbdb.nist.gov/exp2x.asp?casno=3352576) |
| [NH](https://webbook.nist.gov/cgi/cbook.cgi?ID=C13774920&Mask=1&Type=JANAFG&Table=on) | 额外 | 0.24443 → 0.26628 | 0/6 | 107.01 → 133.64 | 49.99 → 23.36 | [CCCBDB](https://cccbdb.nist.gov/exp2x.asp?casno=13774920) |
| [H2](https://webbook.nist.gov/cgi/cbook.cgi?ID=C1333740&Mask=1&Type=JANAFG&Table=on) | 额外 | 0.30214 → 0.29170 | 6/6 | 196.88 → 156.51 | 43.12 → 83.49 | [CCCBDB](https://cccbdb.nist.gov/exp2x.asp?casno=1333740) |

逐种留出六种物质时，热容 29/36 点改善，平均绝对误差 1.92952 → 0.29764。另选四种训练表外结构，8/24 点改善，平均绝对误差 0.58543 → 0.75346。甲烷和氨的改善幅度较大，氮气的原始误差已小，修正反而让六点都变差。训练表外的结构种类仍少，性能不能外推到任意分子。

同一组十种结构相对 33 个基频的平均绝对偏差由 206.48 降到 134.01 cm⁻¹。可单独对照的 12 个谐振值由 164.01 降到 102.93 cm⁻¹。一个反例是 H₂，六个温度下热容都更接近参考，谐振波数的绝对偏差却由 43.12 增至 83.49 cm⁻¹。热容汇总了多个贡献，拟合准确不保证微观参数正确。

[电子与振动](../examples/World-Lab-v0.22-spectrum.csv) · [全部 60 个热容点](../examples/World-Lab-v0.22-cp.csv) · [全部 33 个光谱点](../examples/World-Lab-v0.22-vibrations.csv)。气相热容采用各物质有效区间内的 A–E 系数。O₂ 从 700 K、NH 从 800 K 起用高温段，N₂ 使用 500–2000 K 段。程序只在 500–1000 K 且结构已匹配时给出热容参考分数。

## 宏观实验一 · 负载和变热容气缸

[在线实验](https://tothink-tik.github.io/world-lab/?v=0.22.1&scene=water&pauseAt=150&study=material&fresh=1) · [可导入实验页](../examples/World-Lab-v0.22-pistons.json) · [逐步数据](../examples/World-Lab-v0.22-pistons.csv)

在同一取样时刻，点 **双缸对照**。第一次装入时会封存原始频谱和学到的修正频谱。之后移动源分子不会回写已经装入的气体。设置 700 K、20 mmol、0.6 L、外压 101.325 kPa、负载 22 kg。暂停步数为 20，设成 0 则持续计算。默认在无其他障碍的空场中对照。气室卡片和图例统一采用绿色代表原始频谱、橙色代表学习频谱。用「双缸曲线」切换两缸温度、温差、行程差、气体做功差或压强差。差值始终按学习组减原始组计算。若同时放入多组，请选中相应气室或负载。「导出推演」中的 `pairedTrace` 保存当前对照组从装入到此刻的记录。整组复制时，两个气室在副本内重新配对，工作时钟从复制时刻起算，原分子的取样时间仍然保留。单独复制的气室不会与原组配对。

| 装缸后 1 秒 | 原始频谱 | 学习频谱 |
| --- | ---: | ---: |
| 气体温度 K | 576.43684 | 580.94582 |
| 气体压强 kPa | 84.05600 | 84.48216 |
| 行程 m | 0.675467 | 0.679371 |
| 气体做功 J | 67.99711 | 68.53952 |
| 扣背压净功 J | 13.24375 | 13.46975 |

两个气缸从相同压强 194.00413 kPa 启动。定容热容较大时，相近的膨胀功对应较小的降温。压强随体积和温度更新，活塞在惯性、压差力、阻尼和行程限位下运动。扣背压净功仍包含阻尼消耗，不能全部归为负载动能。

[气缸](../src/pneumatics.js)用 `PV = nRT`。每个绝热子步求解 `∫(Cᵥ(T)/T)dT + R ln(V₂/V₁) = 0`，气体做功为 `n(U₁−U₂)`。密度、比热、声速和绝热体积模量分别使用 `PM/(RT)`、`Cₚ/M`、`√(γRT/M)` 和 `γP`，γ = Cₚ/Cᵥ，换算到一致单位。参见 [NASA 可压缩流动关系式](https://www.nasa.gov/wp-content/uploads/2023/03/equations-tables-charts-compressibleflow-report-1135.pdf#page=5)。材料表按指定外压评估，装缸读数按缸内即时压强评估。

这是指定物质的量和封存频谱下的理想干气体。当前不计算冷凝、相平衡或气缸内部化学反应。分子运动每步 0.1 fs，机械装置每步 0.05 s。两套时钟通过取样相连。程序没有逐颗模拟 20 mmol 中的全部分子。

## 宏观实验二 · 定向分子链的受力

[在线试样](https://tothink-tik.github.io/world-lab/?v=0.22.1&scene=water&pauseAt=150&study=fiber&fresh=1) · [可导入实验页](../examples/World-Lab-v0.22-fiber.json) · [十种结构的刚度](../examples/World-Lab-v0.22-elastic.csv) · [拉伸和压缩轨迹](../examples/World-Lab-v0.22-stress.csv)

1. 在「轴向试样」选 H6 与 H7 两端，点 **测算刚度**。默认连接刚度 80 N/m，连接长度 2 Å，单链截面 16 Å²，排布占比 0.78，标距 10 mm，试样截面 0.1 mm²。
2. 设轴向应变 +1%，点 **弛豫并装夹**。装夹先恢复平衡结构，保留质心平移，移除内部转动和振动。夹具通过真实参与积分的端点力施加载荷。绿色曲线是即时应力，橙色是小应变估计。
3. 观察 180 步后改为 −0.25%，点 **更新加载**，再运行 180 步。振动使即时应力在平衡值附近变化。改变排布和截面可区分模量、应力与总拉力。点 **卸下夹具** 后外加端点力消失。结构失效时夹具也会卸下。

[轴向模型](../src/live-fiber.js)把质量归一的振动位移投影到端距，用 `Σ |n·(uᵦ−uₐ)|² / ω²` 求柔度，取倒数并换算为分子刚度。与无质量的连接弹簧串联得到 `1/k = 1/k分子 + 1/k连接`。设重复单元长度 ℓ、单链截面 A、排布占比 φ，则杨氏模量 `E = kℓφ/A`，密度 `ρ = mφ/(Aℓ)`，小应变应力 `σ = Eε`，细杆纵波速度 `c = √(E/ρ)`。相关原理见[局域振动与柔度](https://lmodea-nano.readthedocs.io/en/latest/theory.html)、[串联弹簧](https://kirkmcd.princeton.edu/examples/Ph205/ph205l21.pdf#page=10)和[细杆纵波](https://courses.physics.illinois.edu/phys406/sp2017/Lecture_Notes/Vibrating_Rod/Longitudinally_Vibrating_Singing_Rod.pdf#page=2)。

[独立数值检查](../src/live-modes.js)分别对 ±0.025% 的两个副本施加端距约束，重新最小化原非线性势与夹具势，再以应力差分求斜率。水分子作为重复单元时，默认模型给出 94.79651 GPa，双向核对得到 94.79653 GPa。两者一致仅说明这套人为指定的连接与排列模型在小应变下自洽。这个数值不能当成液态水、冰或真实纤维的模量，不包含晶格、缺陷、温度软化、塑性或断裂强度。

## 本地运行与复验

浏览器可以直接打开仓库中的 `index.html` 或离线单页。需要命令行验证时，在仓库根目录使用 Node.js 18 及以上版本，发布复验使用 Node.js 24。无需安装第三方运行依赖。

```sh
npm start
npm test
npm run check:structure
npm run check:lab
npm run bundle -- ../World-Lab-v0.22.1.html --material
```

`npm start` 会保持服务运行，后续命令可在另一个终端运行。离线打包参数可替换成 `--exchange`、`--dihydrogen` 或 `--formaldehyde`。检查脚本从初态计算，最后才把结果与仓库表格比对。用于验证的 JSON 可导入场景，带 `request` 的 JSON 用于接口。

[HTTP 与 MCP](../design/integration.md) · [水与试样请求](../examples/World-Lab-v0.22-request.json) · [换键请求](../examples/World-Lab-v0.22-exchange-request.json) · [核对脚本](../scripts/check-structure.cjs) · [专项测试](../tests/spectrum.test.js) · [返回主页](../README.md)
