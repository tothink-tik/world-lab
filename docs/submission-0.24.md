# World Lab · 参赛平台填写稿

## 项目名称

World Lab · 世界实验室

## 一句话介绍

玩家搭建三维世界、改规则和做实验，AI 从干预结果学习，再用新样本和现实数据检验预测。

## 项目说明

World Lab 是一套三维世界模拟工具和 AI 学习环境。只看合成出的物质，很难知道哪条规则决定了结果，也很难判断从已知物质学到的规律能否用于新样本。玩家可以移动粒子、编辑受力规则、保存分子，在同一时刻分出新页，只改一个条件再运行。程序用 JavaScript、Canvas 和数值积分实时计算三维运动，记录每一步的状态与干预。当前可以用普通水的光谱校准势能，预测重水的振动，从坐标测量周期，再用两份频谱驱动相同的气缸。跨物质热容模型独立训练，先预测再揭示参考，保留误差增大的样本。实验可通过 HTTP 或 MCP 复算。

## 演示链接

[光谱校准与双缸实验](https://tothink-tik.github.io/world-lab/?v=0.24.0&scene=water&pauseAt=150&study=calibrate&fresh=1)

[公开仓库](https://github.com/tothink-tik/world-lab) · [复验手册](https://github.com/tothink-tik/world-lab/blob/main/docs/lab-0.24.md)

## 一分钟操作说明

| 时间 | 操作与观察 |
| --- | --- |
| 0–12 秒 | 打开链接，等水分子形成，第 150 步暂停。右侧「分子 → 同位素」里 A 为普通水，B 为重水。 |
| 12–32 秒 | 点「新页校准并运行」。观察三维运动和「B 校准前后」曲线，切到「A / B 质量」比较同一套受力规则下两种质量的效果。 |
| 32–45 秒 | 等第 720 步暂停，点「揭示参考值」。重水三条谱线的平均绝对误差从 149.72 降到 25.24 cm⁻¹。可展开「哪些振动改变了热容」。 |
| 45–60 秒 | 选「校准前后 · 同一 B」，点「本页装双缸」。行程差在 2.40 秒约为 6.40 mm，装缸 3 秒时为 4.47 mm。可导出曲线和报告。 |

时长为桌面设备估计，按实验步数判断进度。需要更完整的演示时，另点「排除本物质再测」，从相同初态只使用其他五种物质校准。再点「跨物质学习」，查看独立训练的热容模型和退步案例。

## 本周进度

本周由我独立完成光谱校准、原参数与新参数的独立积分、同位素盲测、跨物质热容复验、双缸追踪和接口测试。发现用原势能训练的热容修正叠加在已校准势能上会增大本组误差，因此改为并列输出两种预测。用轻样本校准后，六种重样本的 23 条模式中有 22 条改善。完全排除母体分子式后，同一组只有 17 条改善。下一步要补充新的独立测量，核对氢同位素出现光谱改善而热容退步的原因。

## 补充说明

[校准算法](https://github.com/tothink-tik/world-lab/blob/main/src/live-calibration.js) · [实时同位素实验](https://github.com/tothink-tik/world-lab/blob/main/src/live-isotope.js) · [双缸](https://github.com/tothink-tik/world-lab/blob/main/src/live-thermal-bridge.js) · [逐组验证记录](https://github.com/tothink-tik/world-lab/blob/main/examples/World-Lab-v0.24-holdout.json) · [复验脚本](https://github.com/tothink-tik/world-lab/blob/main/scripts/check-calibration.cjs)

使用 Node.js 18 以上运行 `npm run check:calibration` 即可重新计算。报告同时保留改善与退步的数据。校准采用简化分子势，气缸读数来自理想气体模拟。项目尚未通过真实装置验证。
