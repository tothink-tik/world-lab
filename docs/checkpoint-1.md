# 检查点 1 · 开工材料

**项目**　World Lab 世界实验室　·　World Model AI

[首个可运行版本](https://github.com/tothink-tik/world-lab/tree/f252d023a0537cb25f50de8b1950054bf350dd8d)　·　[固定版本 ZIP](https://github.com/tothink-tik/world-lab/archive/f252d023a0537cb25f50de8b1950054bf350dd8d.zip)　·　[当前每周进度](progress.md)

## 项目说明

World Lab 世界实验室面向想亲手验证物理假设的学生和教师。课堂动画往往只能播放一种结果，学生难以验证改变一个条件会产生什么影响。我们让玩家在三维场景中移动物体、调整边界，从同一起点重复实验，再沿时间轴比较轨迹与接触事件。项目采用原生 JavaScript、Canvas 2D 三维投影、固定时间步长的数值模拟和 Node.js 自动测试。当前已实现可离线运行的碰撞实验、几何光路和按预设规则组合粒子的流程。下一步将用双氢原子的模拟轨迹训练预测模型，让玩家比较模型预测和独立模拟的偏差。

## 提交补充说明

首个版本 `f252d02` 可以离线运行。解压后打开 `index.html`，在「碰撞实验」中添加第二块绝对平面，依次选择反弹、吸附和穿透，比较同一初始条件下的运动结果。`src/lab.js` 处理三维编辑和回放，`src/physics.js` 计算碰撞与光路，`tests/physics.test.js` 给出 8 项可复现的测试。两张实测截图见 `docs/workbench.png` 和 `docs/contact.png`。实验设计与当前阻碍分别记录在 `docs/demo-plan.md` 和 `docs/progress.md`。

## 核验路径

| 希望核对的内容 | 证据 | 首版结果 |
| --- | --- | --- |
| 项目动机、技术和已有功能 | [项目首页](../README.md) | 三维编辑、物理边界、时间轴和样本交互 |
| 操作是否改变模拟 | [默认斜面](workbench.png) · [吸附挡板](contact.png) | 默认 4 次接触，增加吸附挡板后第 3 次接触时停止 |
| 数值结果如何计算 | [计算模块](../src/physics.js) · [场景逻辑](../src/lab.js) | 由初态与平面参数计算，时间轴可回放 |
| 是否能独立复查 | [测试代码](../tests/physics.test.js) | 在仓库根目录执行 `node --test tests/physics.test.js` |
| 后续科学问题 | [设计与验收计划](demo-plan.md) | 对照隔离、相遇后分离、持续束缚三种结果 |

本页记录开工时的范围。首版轨迹由模拟器生成，粒子组合使用演示规则。后续版本的模型进展和局限见[每周进度](progress.md)。
