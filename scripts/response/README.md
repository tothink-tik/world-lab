# 复算实时响应模型

网页、离线 HTML 和 Node 测试直接使用 [live-response-data.js](../../src/live-response-data.js) 的系数。Python 只用于重新拟合或生成电子能。这里的训练数据是计算结果。它们不包含游戏轨迹、在线模型密钥或用户实验。

## v0.31 的参考模型

[实验与结果](../../docs/lab-0.31.md)提供浏览器的操作方法。运行时分开加载[拟合系数](../../src/live-reference-data.js)和[留出标签](../../src/live-reference-checks.js)。前者参与计算能量与受力。后者只用于同一构型下的复验。模型还沿用 v0.30 的 CH₂ 极化张量和可选的 Lang 均值。

### 直接用已发布的电子能重建

[原始电子能](energies.json)、[两个起点和方向分量](reference-fields.json)与[全电子对照](core-fields.json)均为数值文件，可离线读取。使用以下命令复核，无需重新跑量化计算。`--check` 不改已有文件。只需要运行网页或用 Node 复验时，不需要 Python。

```sh
npm run check:reference
python -m pip install -r scripts/response/requirements.txt
python -B scripts/response/fit.py --check
python -B scripts/response/fit_reference.py --check
python -B scripts/response/verify_reference.py
python -B scripts/response/check_core.py --check
```

`verify_reference.py` 删除整组留出构型后再拟合，校验四条 CH₂ 曲面、共同校准、N₂ 两个方向和外推方向差都不变。另行扰动非受限起点、单个横向能量和 MP2/5Z 能量，检查只有应该依赖这些输入的系数才会变化。坐标、场步或自旋态不合格时拒绝导入。

### 从坐标和电场开始计算

从仓库根目录执行。在已有 `energies.json` 基础上使用新的缓存目录 `response-031`。如需重新生成旧表，先完成下方 v0.30 流程。不要混用不同方法或版本的缓存。长任务按已完成的构型跳过，导入时核对构型、方向、基组与场步。先完成所有计算，再合并和复验。大基组步骤需要数小时甚至更长时间。

```sh
python -B scripts/response/contrast.py response-031 --nodes g00 g01 g02 g03 g04 g05 g06 g07 g08 g09 g10 g11 g12 g13 g14 g15 g16 tz2p
python -B scripts/response/singlet.py response-031
python -B scripts/response/grid.py response-031 --jobs restricted broken pure tz
python -B scripts/response/sample.py response-031 --fit --basis aug-cc-pvtz --nodes audit
python -B scripts/response/sample.py response-031 --fit --basis aug-cc-pvqz --memory 1780 --nodes n2
python -B scripts/response/sample.py response-031 --fit --basis aug-cc-pvqz --memory 1780 --nodes audit
python -B scripts/response/sample.py response-031 --fit --basis aug-cc-pvtz --level mp2 --nodes audit
python -B scripts/response/sample.py response-031 --fit --basis aug-cc-pvqz --level mp2 --nodes n2 audit
python -B scripts/response/sample.py response-031 --fit --basis aug-cc-pv5z --level mp2 --nodes n2 audit
python -B scripts/response/core_nitrogen.py response-031
python -B scripts/response/core_nitrogen.py response-031 --memory 1780 --sources hh hr46
python -B scripts/response/core_spin.py response-031 --node g00
python -B scripts/response/core_spin.py response-031 --node paper
python -B scripts/response/core_spin.py response-031 --node g15
python -B scripts/response/core_spin.py response-031 --nodes g01 g02 g03 g04 v03 v04
python -B scripts/response/fit_reference.py --samples response-031
python -B scripts/response/check_core.py --samples response-031
python -B scripts/response/verify_reference.py
npm run check:reference -- --write
npm run check:reference
```

网页模型名中的 `r` 和 `u` 分别对应受限和破缺对称起步。原始的受限、非受限耦合簇计算直接以各自参考为起点。对多组态对照，单独生成 RHF 轨道和由破缺对称 UHF 产生的自然轨道，独立优化六电子六轨道的 [CASSCF](https://pyscf.org/user/mcscf.html)，每个场方向都检查初始差异、最终 ⟨S²⟩、占据和两次能量。自旋纯求解器为 `direct_spin0`。若常规牛顿步未收敛或两次落在不同根上，保留各自起点，先缩步做轨道预优化再尝试。未通过时停止。额外计算的 [SC-NEVPT2](https://pyscf.org/user/mrpt.html) 仅作敏感性对照。

CH₂ 的局部输入为两键平均长度、夹角和半键差。39 个训练构型由 14 个原始点与 `e00–e24` 组成。对角平分线方向使用半键差的偶次项，横向用奇次项。每种起点各自求最小二乘。用原始 14 点的受限 CCSD(T)/TZ 与 RHF 起步 CASSCF/DZ 之差，拟合共同的低阶校准。随后只沿角平分线加上 `g00` 处的基组修正。相同修正只影响绝对标度，不能令两条不同的曲面强制相等。`paper`、`scene`、`tz2p`、`g14–g16` 和 `v00–v05` 都不参与拟合。全电子计算用于单独的参考态校准和文献构型对照，场步为 0.0001 a.u.，碳采用 cc-pCVXZ 增加相应 aug-cc-pVXZ 的弥散原函数，氢采用 aug-cc-pVXZ。

**两种参考态的全电子修正**　每种起点各自使用 `g00–g04` 的全电子计算。用 δₓ 表示 CCSD(T) 与 HF 在同一基组的偶极差。按 HF₅ + (27δ₃ − 8δ₂)/19 估计全电子偶极。从中减去同一构型、同一起点的冻结芯层 DZ 偶极，得到角平分线分量的修正。五个训练点分别为中心、两种对称伸缩、两种弯曲。拟合 c₀ + c₁x + c₂y + c₃x² + c₄y²，x 为归一化平均键长，y 为归一化键角。横向分量没有全电子修正。场力里既有修正量对几何的偏导，也有局部坐标系的转动。非受限参考中的自旋混合仍然存在。

`paper`、`g15`、`v03`、`v04` 四个复验构型只用于评估，四组原始数据单独保存在 `core-fields.json`。开发时已观察到前两个位置的偏差，后两个构型的全电子结果在确定修正形式之后计算。为避免因大基组虚轨道次序变化而失去破缺对称解，大基组非受限计算把双ζ自旋轨道按重叠矩阵投影到目标基组并重新归一化，再独立收敛。

全电子层的相关修正均使用正负 0.0001 a.u. 的电场。`g00`、`paper` 和 `g15` 的 HF/5Z 也使用这对场值。余下六组在零场直接从收敛的 HF 电子密度计算核电荷一阶矩减电子一阶矩，并与 [PySCF 的 dip_moment 实现](https://pyscf.org/_modules/pyscf/scf/hf.html#dip_moment)交叉检查。`CH2-core.csv` 里五ζ的 `field_au=0` 表示零场期望值。这两种取导方式只用于独立的 HF 项。

N₂ 分别对 TZ、QZ 下的 α∥ 和 α⊥ 做同基组拟合。每个分量只在八个训练距离上逐点留一，在二到五次多项式中按均方根误差选阶。分量单位为 Å³。N₂ 有反演对称性，正负场等能，故每个间距只需零场、轴向正场和横向正场三次计算。对每个方向计算 2[U(0) − U(+f)] / f²。符号和单位见下节。可选的混合模型保留 Lang 的迹均值，并使用 QZ 方向差或下列外推方向差。

**方向差外推**　在每个训练距离分别对两方向的计算值做分步外推。令 Mₓ = MP2ₓ − HFₓ，Cₓ = CCSD(T)ₓ − MP2ₓ。计算 HF₅ + (125 M₅ − 64 M₄)/61 + (64 C₄ − 27 C₃)/37，取两方向之差再做训练集内留一选阶。浏览器用该差和 Lang 均值重建对角分量及其导数。此项参考了 [Zhu 与 Xu 的分步处理](https://doi.org/10.1021/acs.jctc.3c00025)，这里全程使用冻结芯层的增广价电子基组，采用 X⁻³ 近似，和论文的芯价及更高阶方案有差异。`n2-limit` 仅代表这种估计。十处留出的外推方向差只检验拟合对该定义的再现程度。

外推方向差单独在 10 个未参与方向拟合的间距复算。只有 1.750、2.070 和 2.600 a₀ 同时具有留出的文献均值。在这些位置用均值和复算方向差重建两个分量。其余位置的分量参考留空。组合参考只能检验这两个数据来源的组合，实际精度另对照下节两组理论结果。工作台的方向实验默认采用 `n2-core`，在两个可比的外部构型上，四个方向分量相对 v0.30 的绝对偏差都减小。对固定核均值建议单独选择 `n2-limit`，尤其是在较大核间距下。两个外部构型用于选择默认模式，没有用来拟合多项式。

**CH₂ 复验点 v04 的收敛**　v04 的非受限 D 基组在正向场的第一次求解达到 280 次迭代，未收敛，未写入能量表。对该构型的 D、T 基组和两个场方向使用缩放的 DIIS。只调整迭代历史向量的数值尺度，外推后还原，耦合簇方程和收敛阈值保持不变。每个场分别从 MP2 初值和零振幅求解，历史空间分别为 14 和 10，缩放因子分别为 1024 和 4096。要求能量变化小于 10⁻¹² Eₕ，振幅变化和额外固定点残差小于 5×10⁻⁹，两次求解的 CCSD 及 CCSD(T) 总能各自相差不超过 2×10⁻¹¹ Eₕ。保留第一组能量和两组诊断，见 `core-fields.json` 的 `repeats`。这是相同电子结构方法的数值复核。

**双向外推与芯层修正**　`n2-core` 在上述 HF、MP2 和高阶相关分步外推的两个分量上，分别加上芯层相关增量。对每个方向都用同一核构型、同一常规 RHF 解和 aug-cc-pwCVTZ 基组，分别计算全电子 MP2 相关能和冻结两个 1s 轨道的 MP2 相关能。令两者之差为 ΔU(f)。增量为 [2ΔU(0) − ΔU(f) − ΔU(−f)] / f²。用两倍场强检查有限差分截断，同时单独检查反向场等能。此组计算不使用密度拟合。能量表的 `cv` 下，`hf` 是 HF 总能，`ae`、`fc` 是全电子与冻结芯层的 MP2 **相关能**。两个方向各在八个训练距离内留一选阶，不使用文献均值。十个检验距离独立重算各项，内部误差反映复合计算的拟合精度。

[Hait 与 Head-Gordon 的计算方法](https://escholarship.org/content/qt5gc590cq/qt5gc590cq.pdf#page=2)使用全电子相关处理。这里仅在 MP2 层级估计芯层增量，仍采用受限轨道以及小于文献的芯价基组。在大幅拉伸区，轨道参考、基组极限估计和截断高阶项都可能使偏差变大。

`--sources hh hr46` 在额外两个文献坐标下分别运行 T 和 Q 的 CCSD(T)、T、Q 和 5 的 MP2 及常规芯层增量。仅把几何作为输入，记录在 `reference-fields.json` 的 `sources`，不属于八个训练距离或十个常规复验距离。两处均按原始 Å 值换算为 a₀ 后求解，不舍入至网格。参数与模型选择已经固定，再以这两个复算结果区分拟合误差和电子计算方法差异。命令不读取文献极化率。

对 CH₂ 的六个新增形变点计算 HF/5Z 零场期望值时，先尝试用密度拟合生成初始轨道，再用直接积分收敛。PySCF 主迭代的轨道梯度阈值设为 10⁻⁸，采用其默认的额外收敛检查。仅使用收敛后的密度。该步骤的能量阈值设为 10⁻¹¹ Eₕ，CH₂ 全电子能量差分步骤设为 10⁻¹³ Eₕ。

### 文献几何及使用范围

- [Hait 与 Head-Gordon 的补充数据](https://doi.org/10.1021/acs.jctc.7b01252.s001)中 `CH2-s.txt` 给出两颗 H 互为相反的横坐标，C 与 H 的纵向坐标分别为 0.1734 和 −0.5202 Å。该几何与下方重建值一致。这里使用坐标核对，未分发文献附件。
- [Brakestad 等的复现数据](https://doi.org/10.18710/KLQVOK)中 `001_ALL_GEOMETRIES.xyz` 和 `hg_data.yaml` 分别给出 N₂ 间距和 [Hait 与 Head-Gordon](https://doi.org/10.1039/C8CP03569E) 的方向分量。原数据以 CC0 发布，取 z 为分子轴。数据文件 MD5 分别为 `bebea36982e2503a70b350114e4fae26` 和 `c435f7a9a9deb152afcddfcc39f517e7`。
- [Zhu 与 Xu 表 S1、S2](https://doi.org/10.1021/acs.jctc.3c00025.s001)的 HR46 氮分子按[补充数据](https://doi.org/10.1021/acs.jctc.3c00025.s002)的 `HR46-geom/nitrogen.xyz` 摆放。原分子轴为 x，核间距为 2.23661922 − 1.12684078 Å。由均值与各向异性换算两方向，按原始张量的大小关系取正差。同附件 `HR45-CCSDt-components.csv` 可对照 Q-Chem 在 TZ、QZ 下得到的单独分量。仅在该构型作交叉核对。程序、有限场、收敛和密度拟合设置不同，数值差同时包含这些因素。

## v0.30 的原始响应模型

### 三种复验深度

在仓库根目录运行 `npm run check:adiabatic`。它在原子初态上独立积分实时、固定参数和零场三条路径，检查能量导数、电子数及 CSV，随后对照理论值。加上 `-- --full` 还会从同一文献几何重跑 v0.29 的限制性求解器和双组接口。加上 `-- --write` 会重建 examples 中的本版结果文件。

如果要重拟合，可在独立 Python 环境运行下面的命令。发布验证使用 CPython 3.14。`fit.py` 读取随仓库提供的能量和静态极化率数据，重建浏览器系数。不同数学库的最末位可能不同。

```sh
python -m pip install -r scripts/response/requirements.txt
python scripts/response/fit.py --check
python scripts/response/fit.py
npm run check:adiabatic
```

如果要从原子坐标重算有限场电子能，在同一环境安装完整依赖并依次执行下列命令。此步骤需要较长 CPU 时间和本机临时空间，可将 OMP_NUM_THREADS 设为 2、OPENBLAS_NUM_THREADS 设为 1。每个构型完成后写入一个文件，重复执行会跳过已完成的文件。如改变算法请换一个新的输出目录。

```sh
python -B scripts/response/sample.py response-samples --nodes ch2 n2
python -B scripts/response/sample.py response-samples --level mp2 --fit --basis aug-cc-pvtz --nodes n2
python -B scripts/response/sample.py response-samples --level mp2 --fit --basis aug-cc-pvtz --tensor --nodes ch2
python -B scripts/response/sample.py response-samples --fit --basis aug-cc-pvtz --nodes ch2 n2
python -B scripts/response/sample.py response-samples --fit --basis aug-cc-pvqz --memory 1580 --nodes g00 paper
python -B scripts/response/sample.py response-samples --level mp2 --fit --basis aug-cc-pv5z --nodes g00 paper scene
python -B scripts/response/contrast.py response-samples --nodes paper scene
python -B scripts/response/fit.py --collect response-samples
npm run check:adiabatic -- --full --write
```

`--check` 在内存中重拟合，核对已发布系数和八段交叉检验结果，保持文件不变。`--collect` 先核对 20 个 CH₂ 构型、11 个 N₂ 间距及所需方向和计算层级。若缺失样本则停止，不会用中间结果覆盖能量表。N₂ 已指定间距的 CCSD(T)/TZ 复算比较耗时，可分批使用 `--nodes n1725 n1850` 等参数生成。所有脚本只写计算数据和系数，不需要外部服务或模型密钥。

### 电子能及拟合方法

[原始能量表](energies.json)中的电子总能已包含核与电场的作用，单位为 Hartree。f = 0.001 原子单位。冻结 C 的一个或 N₂ 的两个 1s 芯轨道。PySCF 使用球谐基，`fit` 选项启用密度拟合。D、T、Q、5 对应 aug-cc-pVXZ 的四个基组大小。含 `f` 的键是密度拟合结果。`cc` 对应 CCSD 和微扰三激发校正，`ucc` 是独立的非受限对照。文件中的末项 `ccsdt` 表示 CCSD(T) 总能，不含迭代三激发。

- 永久偶极分量取 [U(−f) − U(+f)] / (2f)，用 2.541746473 D 换算一个原子单位。极化率取 [2U(0) − U(f) − U(−f)] / f²，用 (0.529177210544 Å)³ 换算。反演或镜面对称时两侧能量相等。联合 xz 扰动的曲率减去 xx 和 zz 后除二，得到非对角分量。
- CH₂ 使用两根 C–H 单位向量的和与差定义局部 z、x 轴。输入是归一化平均键长 x、键角 y 和半键差 z。交换两个 H 时，局部横向偶极及 αxz 为奇函数，其余分量为偶函数。对 14 个几何点拟合 DZ 响应，再用 g00、g01、g02、g03、g04、g09 的 TZ 与 DZ 差拟合常数、两个一阶项和三个平方项，横向校正取 g09 的奇项。极化张量独立使用 MP2/TZ 的 14 个几何点。
- 只在 g00 用 HF/5Z 和相关部分 T、Q 两点的 X⁻³ 外推估计基组极限。将该点的外推值减去 TZ 结果，作为整块局部曲面沿角平分线的统一修正。这个修正对变化较大的构型可能失准。paper、scene、tz2p、g14–g16 的偶极与极化率没有进入拟合。paper 的高阶复算只用于核对。非受限分支在相同坐标、基组和步长下以相反方向混合前沿轨道，检查参考行列式的自旋污染。该分支的读数也不参与拟合。
- N₂ 的静态均值单独使用下方数据。固定去掉 1.750、2.070 和 2.600 bohr 后，在剩余 24 行内部做逐点留一，按均方根误差在二至五次多项式中选阶。两端是外推，中间是插值。这是同一数据来源内的检验。开发时已知三个复验距离及历史误差。
- N₂ 的方向差 Δα = α∥ − α⊥ 单独取自 8 个间距的受限 CCSD(T)/aug-cc-pVTZ 有限场能量。利用反演对称性，按 −2[U(+z)−U(+x)]/f² 估计。1.725、1.850、1.975、2.100、2.225、2.350、2.475、2.625 a₀ 的样本拟合四次多项式。三处留出间距的有限场能量只参与检验。另保留 MP2/TZ 加同基组 DZ 内 CCSD(T) 与 MP2 之差的对照。运行时 α∥ = ᾱ + 2Δα/3，α⊥ = ᾱ − Δα/3。三个方向中两个为横向，取迹除三恢复均值。均值的文献不确定度不能套用到单个方向上。
- 另把 24 行均值按间距划分为 8 个连续区段，每段 3 行。每轮重新在其余 21 个样本内留一选阶并拟合。查看[分段留出记录](../../examples/World-Lab-v0.30-nitrogen-blocks.csv)。这一结果和三处固定留出均用于检验几何变化，不能解释为跨物质预测能力。

### 数据出处与许可

[Jakub Lang、Giovanni Garberoglio、Michał Przybytek、Michał Lesiuk 的补充材料](https://doi.org/10.5281/zenodo.22662189)以 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 发布。[lang-static.csv](lang-static.csv) 从 `cauchy_coeff_r.dat` 提取前三列，保留全部 27 行和原子单位，改写了列名与分隔符。原文件 MD5 为 `2acdc5d8fce4533b6f1857ce56cc426b`。浏览器系数为本项目对其中 24 行的拟合。详情见 [Lang 等的表 I](https://arxiv.org/pdf/2607.21261#page=8)，表中数值经过舍入。这里的直接复验使用补充数据保留的位数。

CH₂ 文献构型由 [Traoré 等补充材料表 I](https://www.lct.jussieu.fr/pagesperso/toulouse/publications/TraTouGin-JCP-22-sup.pdf#page=3) 的坐标幅值重建。该表两行 H 的横向符号重复，程序采用一正一负的对称摆放，C 到 H 的纵向距离为 0.6936 Å，横向幅值为 0.8623 Å。RHF/aug-cc-pVDZ 有限场得到 0.748769 原子单位，与其表 VIII 的 0.74877 一致。这一推断应与原始输入文件区分。其它对照和限制见[实验说明](../../docs/lab-0.30.md)。

计算采用 [PySCF](https://pyscf.org/) 的独立安装。网页运行时不加载 Python 或 PySCF。
