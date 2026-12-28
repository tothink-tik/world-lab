# 复算实时响应模型

网页、离线 HTML 和 Node 测试直接使用 [live-response-data.js](../../src/live-response-data.js) 的系数。Python 只用于重新拟合或生成电子能。这里的训练数据是计算结果。它们不包含游戏轨迹、在线模型密钥或用户实验。

## 三种复验深度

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

## 电子能及拟合方法

[原始能量表](energies.json)中的电子总能已包含核与电场的作用，单位为 Hartree。f = 0.001 原子单位。冻结 C 的一个或 N₂ 的两个 1s 芯轨道。PySCF 使用球谐基，`fit` 选项启用密度拟合。D、T、Q、5 对应 aug-cc-pVXZ 的四个基组大小。含 `f` 的键是密度拟合结果。`cc` 对应 CCSD 和微扰三激发校正，`ucc` 是独立的非受限对照。文件中的末项 `ccsdt` 表示 CCSD(T) 总能，不含迭代三激发。

- 永久偶极分量取 [U(−f) − U(+f)] / (2f)，用 2.541746473 D 换算一个原子单位。极化率取 [2U(0) − U(f) − U(−f)] / f²，用 (0.529177210544 Å)³ 换算。反演或镜面对称时两侧能量相等。联合 xz 扰动的曲率减去 xx 和 zz 后除二，得到非对角分量。
- CH₂ 使用两根 C–H 单位向量的和与差定义局部 z、x 轴。输入是归一化平均键长 x、键角 y 和半键差 z。交换两个 H 时，局部横向偶极及 αxz 为奇函数，其余分量为偶函数。对 14 个几何点拟合 DZ 响应，再用 g00、g01、g02、g03、g04、g09 的 TZ 与 DZ 差拟合常数、两个一阶项和三个平方项，横向校正取 g09 的奇项。极化张量独立使用 MP2/TZ 的 14 个几何点。
- 只在 g00 用 HF/5Z 和相关部分 T、Q 两点的 X⁻³ 外推估计基组极限。将该点的外推值减去 TZ 结果，作为整块局部曲面沿角平分线的统一修正。这个修正对变化较大的构型可能失准。paper、scene、tz2p、g14–g16 的偶极与极化率没有进入拟合。paper 的高阶复算只用于核对。非受限分支在相同坐标、基组和步长下以相反方向混合前沿轨道，检查参考行列式的自旋污染。该分支的读数也不参与拟合。
- N₂ 的静态均值单独使用下方数据。固定去掉 1.750、2.070 和 2.600 bohr 后，在剩余 24 行内部做逐点留一，按均方根误差在二至五次多项式中选阶。两端是外推，中间是插值。这是同一数据来源内的检验。开发时已知三个复验距离及历史误差。
- N₂ 的方向差 Δα = α∥ − α⊥ 单独取自 8 个间距的受限 CCSD(T)/aug-cc-pVTZ 有限场能量。利用反演对称性，按 −2[U(+z)−U(+x)]/f² 估计。1.725、1.850、1.975、2.100、2.225、2.350、2.475、2.625 a₀ 的样本拟合四次多项式。三处留出间距的有限场能量只参与检验。另保留 MP2/TZ 加同基组 DZ 内 CCSD(T) 与 MP2 之差的对照。运行时 α∥ = ᾱ + 2Δα/3，α⊥ = ᾱ − Δα/3。三个方向中两个为横向，取迹除三恢复均值。均值的文献不确定度不能套用到单个方向上。
- 另把 24 行均值按间距划分为 8 个连续区段，每段 3 行。每轮重新在其余 21 个样本内留一选阶并拟合。查看[分段留出记录](../../examples/World-Lab-v0.30-nitrogen-blocks.csv)。这一结果和三处固定留出均用于检验几何变化，不能解释为跨物质预测能力。

## 数据出处与许可

[Jakub Lang、Giovanni Garberoglio、Michał Przybytek、Michał Lesiuk 的补充材料](https://doi.org/10.5281/zenodo.22662189)以 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 发布。[lang-static.csv](lang-static.csv) 从 `cauchy_coeff_r.dat` 提取前三列，保留全部 27 行和原子单位，改写了列名与分隔符。原文件 MD5 为 `2acdc5d8fce4533b6f1857ce56cc426b`。浏览器系数为本项目对其中 24 行的拟合。详情见 [Lang 等的表 I](https://arxiv.org/pdf/2607.21261#page=8)，表中数值经过舍入。这里的直接复验使用补充数据保留的位数。

CH₂ 文献构型由 [Traoré 等补充材料表 I](https://www.lct.jussieu.fr/pagesperso/toulouse/publications/TraTouGin-JCP-22-sup.pdf#page=3) 的坐标幅值重建。该表两行 H 的横向符号重复，程序采用一正一负的对称摆放，C 到 H 的纵向距离为 0.6936 Å，横向幅值为 0.8623 Å。RHF/aug-cc-pVDZ 有限场得到 0.748769 原子单位，与其表 VIII 的 0.74877 一致。这一推断应与原始输入文件区分。其它对照和限制见[实验说明](../../docs/lab-0.30.md)。

计算采用 [PySCF](https://pyscf.org/) 的独立安装。网页运行时不加载 Python 或 PySCF。
