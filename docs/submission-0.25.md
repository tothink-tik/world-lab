# 参赛平台填写稿 · v0.25

## 项目名称

World Lab · 世界实验室

## 一句话介绍

一个可实时搭建和干预的三维世界，让 AI 从其他物质学习，再用实验核对它对新物质的预测。

## 项目说明

World Lab 是供玩家搭建实验、也供 AI 学习规律的三维世界模拟工具。只看合成结果，很难判断哪条规则起了作用，也很难知道模型换一种物质后还能否预测。玩家可以移动原子、修改受力参数、保存分子，从同一时刻另开一页只改一个条件。程序用 JavaScript、Canvas 和数值积分实时计算三维运动，保留状态、输入和干预记录。当前版本能先排除目标物质及其同位素，从其他分子的光谱和热容学习，再推演目标的振动、热容、定压终温和电场响应。玩家能删掉单个训练样本重算，揭示现实参考值，查看误差和适用范围。实验可在本机离线运行，也可经 HTTP 或 MCP 复验。

## 演示链接

[在线实验 · 先留出 NH₂ 再推演](https://tothink-tik.github.io/world-lab/?v=0.25.0&scene=amino&pauseAt=150&study=transfer&fresh=1)

[公开仓库](https://github.com/tothink-tik/world-lab)

## 一分钟操作

1. 打开链接，等第 150 步暂停，点「新页学习并推演」。A 保留原参数，B 在同质量下采用由其他物质学到的受力，两组实时振动。
2. 切到「电学探针」，点「换轴」「反向」，观察不同原子的电荷变化。在「定压推演」查看加热 150 J 后的终温，试着把它改成 100 J。
3. 改回 150 J，点「揭示参考值」「训练依据」。默认 NH₂ 的终温预测为 889.54 K，参考热容换算为 889.23 K。三条谱线的平均绝对误差从 181.40 降到 47.69 cm⁻¹。键角仍有 3.30° 的偏差。
4. 在「训练依据」选 H₂O，点「移除后复验」。场景另开一页，重新学习得到 888.65 K。原训练页保留，可切回去对照，或从「测振与双缸」接入活塞实验。

## 本周进度

2026 年 12 月 21 日至 27 日，由我独立完成程序开发、实验设计、测试和文档。新增按分子结构迁移受力、单个训练样本移除、定压正反求解和电荷探针，整理了 32 组可重算的对照。主要难点是样本少、部分自由基的平衡几何偏差明显。先保存预测再接入参考的 CH₂ 和 CH₃ 中，CH₂ 的终温仍偏高约 8 K。下一步优先验证碳中心的电子态和键角，并在未参与调参的新分子上重新核对。

## 补充说明

可从 [README](https://github.com/tothink-tik/world-lab/blob/main/README.md) 查看运行方式和项目进展。[实验手册](https://github.com/tothink-tik/world-lab/blob/main/docs/lab-0.25.md) 给出操作、数据来源和失败案例。[逐种复验](https://github.com/tothink-tik/world-lab/blob/main/examples/World-Lab-v0.25-holdout.json) 和 [固定预测](https://github.com/tothink-tik/world-lab/blob/main/examples/World-Lab-v0.25-forecast.json) 可用 `npm run check:transfer` 重算。[周报](https://github.com/tothink-tik/world-lab/blob/main/docs/progress.md) 记录每次变化及待解决问题。当前为小分子、固定组成气体的简化模型，结果只用于模拟和学习验证。
