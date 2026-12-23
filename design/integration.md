# World Lab · 接入与验收

[软件设计](README.md)　·　[工作台](../index.html)　·　[可导入示例](contracts/example.flow.json)

使用 Node.js 24 验证，无需安装第三方运行依赖。下文命令从同时包含 `design` 和 `src` 的目录执行。只使用浏览器工作台时无需启动服务。

## 1. 共用契约

| 操作 | HTTP | MCP 工具 | 请求与返回 |
| --- | --- | --- | --- |
| 案例计算 | `POST /v1/model` | `world_model` | 传入案例编号、数值与可选参数。返回结果、公式、适用条件和可比的参考值 |
| 宏观力学 | `POST /v1/macro` | `world_macro` | 逐帧输出球心运动、动量、非接触合力、弹簧力、接触冲量、系统能量与仪器事件 |
| 三维积分 | `POST /v1/integrate` | `world_integrate` | 输入三维初态和粒子编号。返回逐帧位置、速度、搭档、组成和事件 |
| 性质探究 | `POST /v1/inquire` | `world_inquire` | 直接传入[性质定义](contracts/example.inquiry.json)。返回预测、复验值、现实对照、训练数据、逐轮问题和 Markdown 报告 |
| 列模板 | `GET /v1/templates` | `world_templates` | 空参数，返回四份可复制的流程 |
| 检查草稿 | `POST /v1/validate` | `world_validate` | 传入 `{workflow}`，返回 `valid` 及 `problems`。结构错误直接拒绝，业务依赖不全时列出问题 |
| 独立预测 | `POST /v1/predict` | `world_predict` | 传入 `{scene}`，返回模型名、结局、采样间隔与 401 个核间距值 |
| 执行任务 | `POST /v1/run` | `world_run` | 传入 `{workflow}`，返回冻结的流程、执行记录、证据和所选节点的结果 |
| 局部学习 | `POST /v1/study` | `world_study` | 输入 `{scene,lo,hi}`，返回 33 点扫描的训练和验证数据。服务端不读取浏览器的私人档案 |
| 粒子资料 | `POST /v1/particle` | `world_particle` | 输入 `{"kind":"e"}` 或 `{"kind":"p"}`。每条记录包含单位、不确定度、关系符、来源及限制 |
| 瞬时观测 | `POST /v1/observe` | `world_observe` | 输入粒子导出中的 `initial`。位置为 Å、速度为 Å/fs、磁场为 T，Z 轴自旋投影用 ℏ 表示。返回力、能量和动量等 |

`scene` 支持三维快照 `layout: "pair/2"`，含两颗 H、最多六块可旋转的绝对平面及作用强度和耗散。自制 H 的子结构可以带速度、自旋和制备磁场。来源 ID 仅作引用，不会赋予外部工具读取本地记录的能力。

旧版 `scene` 保留四个可变参数。速度为第一颗原子的 X 轴分量，范围 −0.5 到 0.5 Å/fs。第二颗固定 −0.085 Å/fs。初始坐标为 (−1.9, 0, 1.6) 和 (1.9, 0, 1.6) Å。平面位于 x = −0.55 Å。强度系数为 0.4 到 1.6，耗散为 0 到 0.15 fs⁻¹。其余参数由版本固定。

```json
{"scene":{"barrier":false,"speed":0.085,"strength":1,"damping":0.055}}
```

工作流文件本身是一份[草稿对象](contracts/workflow.schema.json)。提交运行时在外层加 `workflow` 字段。版本号是玩家的流程版本，`format` 决定怎样解析。契约不接受脚本、任意网址、文件路径字段或额外命令。问句只作文本处理。字段的合法性和节点之间的先后关系都需要验证。

### 复算三维实验与独立案例

以下请求可直接作为 HTTP 请求体或 MCP 工具的 arguments。使用 `world_model` 时，`x` 对应[案例](../src/casebook.js)里的主输入。例如 C07 取 10 s、初始浓度 16 mmol/L、速率常数 0.15 s⁻¹。额外参数只允许所选模型使用的字段。

```json
{"id":"C07","x":10,"params":{"initial":16,"rate":0.15}}
```

使用 `world_macro` 可直接复算[宏观力学](../docs/live.md#宏观力学)。输入 1 至 12 个均匀实心球、0 至 8 个绝对平面和 1 至 200 步。每个球必须有 `x,y,z,massKg`。其余参数见 [OpenAPI](contracts/openapi.json)。坐标、质量、时间、外力使用 m、kg、s、N，平面角度用度，角速度用 rad/s。重力向量为 (gx, gy, −gravity)，默认 (0, 0, −9.81)。`air` 为介质密度，默认 0。每步 0.05 s，首帧保留输入。下例在一秒时球心为 (1, 0, 5.095) m。

```json
{"steps":20,"balls":[{"x":0,"y":0,"z":10,"massKg":2,"fx":4}],"environment":{"gravity":9.81},"planes":[{"z":0,"ry":0}]}
```

协议 1.6 的 `world_macro` 还支持最多 12 件 `instruments` 和 48 根 `springs`。球从 1 开始编号，依次分配平面和仪器编号。弹簧参数 `a,b` 是两个球的编号，`length,stiffness,damping` 分别为原长、刚度、阻尼，单位为 m、N/m、N·s/m。同一对球最多连接一次。

```json
{"steps":20,"environment":{"gravity":0},"balls":[{"x":-1.5,"y":0,"z":1.3,"massKg":1},{"x":1.5,"y":0,"z":1.3,"massKg":2}],"springs":[{"a":1,"b":2,"length":2.2,"stiffness":6,"damping":0.08}],"instruments":[{"kind":"timer","x":-1.2,"y":0,"z":1.3,"ry":90,"rad":0.6,"direction":"positive"}]}
```

此例两端起始受力为 +4.8 N 和 −4.8 N，弹簧初始势能 1.92 J。仪器可选方向光电门 `timer` 或球形探针 `probe`。每帧 `system.energy` 含弹性势能，单球 `energy` 仅含球本身的动能和重力势能。`stepReading` 给出整帧平均接触力及加速度，初态为 null。帧内穿越和碰撞时刻见 `events[].seconds`。两球碰撞的 `before`、`after` 和 `masses` 按事件中的 `id,target` 排列。响应顶层的 `substeps` 是基础子步数，实际子步数以各帧为准。`incomplete` 为 true 时应检查该帧是否达到接触或事件上限。

使用 `world_integrate` 时，每行按类型和 XYZ 输入，可附速度三分量。按顺序从 1 编号，H 的组分可用 `H1.1e` 等标识。每步 0.1 fs，每步内含 5 个小步，允许 1 至 200 步。结果的第 0 帧是设置环绕参数后的初态。下例跟踪第 2 行的电子。

```json
{"rows":"p,0,0,1.25\ne,.529,0,1.25","follow":"2","steps":10,"rules":{"fieldY":0.01},"orbit":{"radius":0.529,"factor":1,"inclination":58,"node":28,"phase":120,"radial":0,"reverse":false}}
```

当可相互作用的粒子恰为两个质子和一个电子时，每帧的 `ion` 附带[双中心计算](../docs/mechanics.md)的核间距、重叠、成键与反键能量和力。其他构型返回 null。独立计算不会修改浏览器中的实验或读取本地存档。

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
