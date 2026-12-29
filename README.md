# 健身教练 · 增肌增力记录台

不想再用 Excel 拉表：把**周训练计划、逐组训练日志、身体围度、个人最佳（PR）和 BMI 联动计算器**合成一个暖纸风工作台。记录本身就是仓库里的一个 JSON 文件 `data/records.json`，页面在 GitHub Pages 上打开即用，本地双击 `index.html` 也能离线记录。

- 在线页面：<https://zhoujinq.github.io/fitness-coach/>
- 代码仓库：<https://github.com/zhoujinq/fitness-coach>
- 云端记录：<https://github.com/zhoujinq/fitness-coach/blob/main/data/records.json>
- 当前版本：**v0.1.4**（2026-12-29，BMI 工具写入今日体重时保留原有身体数据；MVP 首发 v0.1.0 于 2026-12-20）

## 给 Gavin 的初始档案

| 项 | 值 |
|---|---|
| 性别 / 年龄 | 男 / 22 岁 |
| 身高 | **172 cm**（你原话写的是 72 cm，按笔误建模；要改直接改 `data/records.json` 的 `profile.heightCm`，或在云端同步里导入改好的 JSON） |
| 体重 / 体脂 | 57 kg / 约 15%（偏瘦，肌肉量偏少） |
| 目标 | 增肌增力：重点上半身（胸、肩、二头、三头）+ 大腿 + 握力；每周 3 个力量日 |
| 可持续节奏 | **每天 50 个深蹲（双手各 5 kg，总 10 kg）为底线**；弯举 / 侧平举 / 握力器每天 20–30 个按体力弹性安排，深蹲连续性优先 |
| 常做动作 | 深蹲、四匹马静态深蹲、哑铃弯举、侧平举、捏握力器；偶尔仰卧起坐 |
| 补强动作 | 俯卧撑（补胸）、凳上臂屈伸（补三头）、仰卧起坐标为可选 |

**周计划（周一 / 周三 / 周六，三练全身，每次 6 个动作位 × 3–4 组）**

| 日 | 主题 | 动作 |
|---|---|---|
| 周一 | 全身 A · 推力 + 腿 | 深蹲、俯卧撑、侧平举、哑铃弯举、捏握力器、仰卧起坐（可选） |
| 周三 | 腿 + 手臂 + 握力 | 四匹马静态深蹲、深蹲、哑铃弯举、凳上臂屈伸、侧平举、捏握力器 |
| 周六 | 全身 C · 胸肩 + 腿 | 深蹲、俯卧撑、四匹马静态深蹲、侧平举、哑铃弯举、捏握力器 |

> 计划是 MVP 默认值，不是医疗或康复处方；有伤病先听医生/康复师意见。页面上的「首次 / 暂无记录」会按你真实记录逐步替换成上次成绩和下一次渐进建议。

## 页面怎么用（6 个选项卡）

1. **总览 `#overview`**：本周完成次数、周训练容量、本周 PR 突破、当前 BMI、当前体重 5 个 KPI；AI 教练简报（本周节奏 / 下次怎么练 / PR 突破 / 周容量 / 体重趋势）；本周 3 天安排；近 4 周容量柱状图；最近 PR 突破。
2. **周计划 `#plan`**：3 天计划卡，每个动作列出目标组次、上次成绩、下一次渐进建议和负重口径；可直接点「记录这一天」。
3. **训练日志 `#log`**：按周切换；逐组记录负重、次数（静态动作记秒数）；保存时自动算单组容量、周总容量、PR 基准/突破；刷新 PR 的行用浅绿底 + 左侧竖线高亮；演示记录带「演示」徽标。
4. **身体数据 `#body`**：体重、体脂、胸/肩/上臂/腰/大腿/小腿围度；体重 / 体脂 / 上臂围 / 腰围 / 大腿围折线图；围度快照与月度档案，同一天补充不同项目时合并，同一项目数值不同时另存一条。
5. **PR 榜 `#pr`**：8 个动作的 PR 总榜（最佳成绩、达成日期、突破次数、近 5 次 sparkline）与全部突破时间线。
6. **BMI 工具 `#bmi`**：从上一版单文件 `BMI联动计算器.html` 整合而来。支持自由联动、固定体重、固定身高、固定 BMI 四种模式；滑块与手动输入联动；改一个另外两个跟随，或改两个第三个跟随；支持「写入今日体重」回写身体档案（当天已有记录时合并；体重不同时另存一条），也支持按身体档案重置。

## 自动计算口径

| 指标 | 公式 / 规则 |
|---|---|
| 单组容量 | 负重 kg × 次数；自重动作负重为 0，单组容量记为 0、页面显示 `—`（俯卧撑等仍计入组数与次数） |
| 周训练容量 | 当周（周一起始）所有训练组的单组容量之和 |
| 负重口径 | 本次动作合计 kg；双手哑铃相加；自重填 0；静态动作负重可填 0 |
| PR · 重量动作 | Epley 估算 1RM = 负重 × (1 + 次数 ÷ 30)，保留 1 位小数，取该动作历史最高 |
| PR · 自重动作 | 单组最多次数（负重为 0 时） |
| PR · 静态动作 | 单组最长秒数（四匹马静态深蹲） |
| 基准 / 突破 | 第一次有效成绩标记 `PR 基准`；之后严格高于此前最佳才标记 `PR ↑ +差值`；打平不算突破 |
| 双渐进建议 | 重量动作先保持重量把次数推到区间上限，下次加 2 kg 回到下限；静态动作到单组时长上限后加 5 秒；自重动作冲次数 +2 或加 1 组 |
| BMI | 体重 ÷ 身高²；正常范围 18.5–23.9；按 172 cm 增肌目标约 60.6–63.6 kg（BMI 20.5–21.5） |

## 演示数据与正式记录

首次打开自带 **6 条演示训练日志**（2026-12-07 ~ 2026-12-19）和 **2 条演示月度围度**（2026-10-20、11-20），用于展示容量、周汇总和 PR 高亮；它们都带 `"demo": true`，页面顶部有黄色演示横幅与「清空演示数据，开始正式记录」按钮。

- 保存第一条真实训练日志或真实身体数据时，会**自动清空所有演示训练与演示围度**，再保存本次记录（保留 2026-12-20 的真实基线档案），避免演示数据污染你的 PR。
- 也可以先手动点顶部「清空演示数据，开始正式记录」。清空后本周变成 0/3、PR 榜等待你的第一条记录。
- 记录只保存在你自己的浏览器 `localStorage`，直到你配置 Token 上传到 GitHub。离线打开时用 `core.js` 的种子数据兜底，联网再尝试读取 GitHub 上的 `data/records.json`。

## 云端同步：本质就是一个 JSON 文件

默认配置：

| 项 | 值 |
|---|---|
| 仓库 | `zhoujinq/fitness-coach` |
| 分支 | `main` |
| 路径 | `data/records.json` |
| 读取 | 公开仓库，不需要 Token（GitHub Contents API） |
| 写入 | 需要 Fine-grained PAT，权限只勾 **Contents: Read and write**，且只授权给 `zhoujinq/fitness-coach` |

配置步骤：

1. 页面右上角点「云端同步」。
2. 到 GitHub → Settings → Developer settings → Fine-grained personal access tokens 新建 Token：Repository access 只选 `zhoujinq/fitness-coach`；Permissions → Contents 选 Read and write。
3. 把 Token 粘贴到「访问 Token」输入框，点「保存设置并连接」。Token 只存浏览器 `localStorage`，**不会写进 `data/records.json`、不会写进仓库，也不会出现在导出的 JSON 里**。
4. 首次连接后云端已有同名 JSON，点「从云端拉取」或「上传当前记录」；之后每次保存训练/身体数据，约 1.5 秒防抖后自动推送。
5. 多端同时改导致云端 sha 变化时，会弹出「同步冲突」：可选「从云端拉取」覆盖本机，或「用本机覆盖云端」；不会静默覆盖。
6. 「导出 JSON」可随时备份；「导入 JSON」会校验 schema 后替换本机记录（不自动上传，需手动点「上传当前记录」）。

**隐私边界（务必知道）**：`zhoujinq/fitness-coach` 是公开仓库，因此 `data/records.json` 里的体重、体脂、围度、训练记录任何人都能读到；仓库代码里不包含 Token。若不想公开身体数据，把 Token 指向你自己的**私有数据仓库**并在同步弹窗改仓库名即可（GitHub Pages 免费版要求代码仓库公开，但数据可以放私有仓库）。

## 数据文件结构（`schema: 1`）

```json
{
  "schema": 1,
  "meta": { "app": "fitness-coach", "version": "0.1.0", "updatedAt": "2026-12-20T00:00:00.000Z", "demo": true, "note": "..." },
  "profile": { "name": "Gavin", "sex": "male", "age": 22, "heightCm": 172, "weightKg": 57, "bodyFatPct": 15, "goal": "...", "level": "新手", "weeklyGoal": 3, "focus": ["..."], "note": "..." },
  "exercises": [ { "id": "squat", "name": "深蹲", "muscle": "大腿 / 臀", "type": "reps", "prMode": "e1rm", ... } ],
  "plan": [ { "id": "dayA", "day": "周一", "weekday": 1, "title": "全身 A · 推力 + 腿", "items": [ { "exerciseId": "squat", "sets": 4, "repMin": 8, "repMax": 12, "restSec": 90 } ] } ],
  "logs": [ { "id": "log-...", "date": "2026-12-19", "dayId": "dayC", "title": "全身 C · 胸肩 + 腿", "demo": true, "note": "", "exercises": [ { "exerciseId": "squat", "sets": [ { "weight": 14, "reps": 10, "sec": 0 } ] } ] } ],
  "measurements": [ { "id": "m-...", "date": "2026-12-20", "demo": false, "weightKg": 57, "bodyFatPct": 15, "chest": null, "shoulder": null, "arm": null, "waist": null, "thigh": null, "calf": null, "note": "..." } ],
  "settings": { "units": "metric" }
}
```

- 动作：`squat` 深蹲、`horse_stance` 四匹马静态深蹲、`curl` 哑铃弯举、`lateral_raise` 侧平举、`gripper` 捏握力器、`pushup` 俯卧撑、`bench_dip` 凳上臂屈伸、`situp` 仰卧起坐（可选）。
- 静态动作（`horse_stance`）的组用 `sec` 表示秒数；其余动作使用 `reps`。
- 每次改动会更新 `meta.updatedAt`；云端合并判断优先看版本哈希，冲突时由用户选拉取或覆盖。

## 本地运行与测试

```powershell
# 直接双击 index.html 即可离线使用；也可起本地静态服务
python -m http.server 8080

# 单元测试（12 项）
npm test

# 语法检查
npm run check

# 真实 Chrome 无头 E2E（82 项断言，含桌面 1440×900 / 移动 390px 溢出检查 / 截图）
# 可用环境变量覆盖：CHROME_PATH、FC_E2E_PORT、FC_OUT
npm run test:e2e
```

E2E 会自动做：加载页面 → 校验总览 5 KPI 与演示数据 → 切换 6 个视图 → 日志弹窗改值实时预览容量 / 加动作 / 加删组 / 沿用上次 / 保存并清演示 → 身体数据新增 / 编辑 / 校验 / 删除 → BMI 写回体重与固定体重联动 → 云端同步弹窗与导出 JSON → 移动端 390px 各视图无横向溢出。

## 目录

```
index.html              页面壳 + 完整暖纸主题 CSS + 6 个视图 / 4 个 dialog
core.js                 纯逻辑（浏览器全局 FitnessCore，Node require）：种子数据、容量/PR/周汇总、教练建议、日期、校验、GitHub Contents API
bmi-tool.js             BMI 四模式联动模块（仪表盘 + 曲线 + 写回体重）
app.js                  渲染层、localStorage、训练/身体/同步弹窗、自动同步与冲突处理
data/records.json       云端记录（初始种子数据，含演示标注）
assets/fonts/           Maple Mono（等宽数字）+ Noto Sans SC（中文），含 LICENSE
tests/core.test.js      node:test 核心逻辑测试 12 项
tests/e2e.mjs           Chrome CDP 端到端验收脚本
SKILL.md                健身教练 Agent Skill：数据读写 / 渐进 / PR 规则
docs/需求依赖矩阵.md    需求 → 实现 → 验收映射与依赖关系
docs/验收记录.md        测试环境、结果、已知限制
CHANGELOG.md            版本记录
```

## 设计风格

延续 `model-cutline`、`po-wan-juan`、`industry-fast-learn` 等仓库的视觉：暖纸底 `#F4F3EE` / `#F7F3EC`、米白卡片 `#FCFBF7`、墨色 `#202721`、森林绿 `#235446`、等宽数字 Maple Mono、中文 Noto Sans SC、细灰绿分隔线、克制圆角、密集单屏工作台。字体文件来自 `customer-commitment-ledger` 仓库的 `assets/fonts`，许可文件已一并放入。

## 已知边界（v0.1.0）

- 初始档案是在页面上只读展示的；要改姓名 / 身高 / 体重基线 / 体脂，请直接编辑 `data/records.json` 的 `profile` 后导入或让 Agent 更新（v0.2 会增加档案编辑弹窗）。
- 周计划是默认模板，暂不支持在页面内改动作顺序或组次；可直接改 JSON 的 `plan` 字段（v0.2 会增加计划编辑器）。
- 公开仓库上的 JSON 可公开读取，写入依赖你本机浏览器保存的 Fine-grained PAT；不经过任何第三方服务器。
- 未在真实多端并发写入场景下长期验证冲突处理；冲突逻辑有单元测试与模拟 409 测试。

## 版本

- **v0.1.4**（2026-12-29）：BMI 工具写入今日体重时合并到当天记录，体重不同时另存一条；编辑身体数据时保留未修改数值的原始精度。

- **v0.1.3**（2026-12-29）：编辑训练时保留原有标题和额外字段；同一天新增身体数据时合并或另存，不再覆盖原有内容；修正缺少日期时的默认周、「沿用上次」和无效负重的处理。

- **v0.1.2**（2026-12-29）：统一每周目标口径；修复同一次训练中同一动作分成多块时的 PR 标记、训练建议和编辑错误；身体记录只填部分项目时保留各项最近一次测量值。

- **v0.1.1**（2026-12-26）：修复负数、非数字、极值、无效日期和损坏本地数据导致的计算错误或页面空白，补充键盘切换标签与离线回归测试。
- **v0.1.0**（2026-12-20）：MVP 首发。详见 [CHANGELOG.md](CHANGELOG.md)。