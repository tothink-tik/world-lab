# 检查点 1 · 开工材料

**项目**　World Lab 世界实验室　·　World Model AI

[首个可运行版本](https://github.com/tothink-tik/world-lab/tree/f252d023a0537cb25f50de8b1950054bf350dd8d)　·　[固定版本 ZIP](https://github.com/tothink-tik/world-lab/archive/f252d023a0537cb25f50de8b1950054bf350dd8d.zip)　·　[当前每周进度](progress.md)

## 项目说明

World Lab（世界实验室）既是让玩家构建和干预世界的模拟工具，也是让 AI 从交互中学习世界规律的程序。要让 AI 学会预测一次操作的后果，需要知道操作前的世界状态、当时的规则，以及操作后发生了什么。玩家可以在三维空间里摆放粒子和绝对平面，改变边界或相互作用，保存合成的物质，再把它放回世界中继续实验。成功和失败的过程都能为模型提供学习数据。

目前用双氢原子测试这套方法。模拟器采用 JavaScript 和固定步长积分，Canvas 显示三维场景。一个径向基函数模型从 48 条模拟轨迹中离线学习两个原子的间距如何影响径向加速度。给定新的初态，程序先用模型推演未来，再独立运行模拟器，逐时刻比较预测与模拟的差异。当前版本不会自动用玩家的存档更新模型。

## 提交补充说明

首个版本 `f252d02` 可以离线运行。解压后打开 `index.html`，在「碰撞实验」中添加第二块绝对平面，依次选择反弹、吸附和穿透，比较同一初始条件下的运动结果。`src/lab.js` 处理三维编辑和回放，`src/physics.js` 计算碰撞与光路，`tests/physics.test.js` 给出 8 项可复现的测试。两张实测截图见 `docs/workbench.png` 和 `docs/contact.png`。实验设计与当前阻碍分别记录在 `docs/demo-plan.md` 和 `docs/progress.md`。

当前 v0.2 的 AI 学习流程可以从 [训练脚本](../scripts/train.js)、[模型权重](../src/weights.js)、[双体模拟](../src/hydrogen.js)、[预测与对照界面](../src/experiment.js) 和 [独立评估](../scripts/evaluate.js) 复核。用仓库主分支打开 `index.html`，运行「双氢实验」中的 B 组并设为对照，换到 C 组后重新运行，即可比较仅改变初速后的轨迹。详见[对照截图](hydrogen-comparison.png)和[误差截图](hydrogen-error.png)。

## 开工版本核验路径

| 希望核对的内容 | 证据 | 首版结果 |
| --- | --- | --- |
| 项目动机、技术和已有功能 | [项目首页](../README.md) | 三维编辑、物理边界、时间轴和样本交互 |
| 操作是否改变模拟 | [默认斜面](workbench.png) · [吸附挡板](contact.png) | 默认 4 次接触，增加吸附挡板后第 3 次接触时停止 |
| 数值结果如何计算 | [计算模块](../src/physics.js) · [场景逻辑](../src/lab.js) | 由初态与平面参数计算，时间轴可回放 |
| 是否能独立复查 | [测试代码](../tests/physics.test.js) | 在仓库根目录执行 `node --test tests/physics.test.js` |
| 后续科学问题 | [设计与验收计划](demo-plan.md) | 对照隔离、相遇后分离、持续束缚三种结果 |

上表记录开工版本的范围。首版轨迹由模拟器生成，粒子组合使用演示规则。后续版本的模型进展和局限见[每周进度](progress.md)。
