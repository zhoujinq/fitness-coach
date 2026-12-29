---
name: fitness-coach
description: 健身教练 Skill（fitness-coach v0.1.4）。读取并更新 GitHub 上的健身记录 JSON（data/records.json），围绕周训练计划、逐组训练日志、身体数据、PR 榜、训练容量与 BMI 给出记录与渐进建议。当用户说「记一下今天训练」「帮我更新健身记录」「今天练了什么」「看看这周练了多少」「BMI 多少」「帮我安排下次练什么」时使用。
---

# 健身教练 Skill · fitness-coach

一个「数据在 JSON、展示在工作台、规则在 core.js」的个人增肌增力教练。核心文件：

| 文件 | 作用 |
|---|---|
| `data/records.json` | 唯一云端记录（schema 1）：档案、动作、周计划、训练日志、身体数据 |
| `core.js` | 纯逻辑：种子数据、容量/PR/周汇总、教练简报、校验、GitHub Contents API（浏览器 `window.FitnessCore` / Node `require('./core.js')`） |
| `SKILL.md` | 本文件：Agent 操作规程 |
| `index.html` + `app.js` + `bmi-tool.js` | 暖纸工作台页面（6 个视图：总览 / 周计划 / 日志 / 身体 / PR / BMI） |

页面在线地址：<https://zhoujinq.github.io/fitness-coach/>。仓库：`zhoujinq/fitness-coach`（公开）。

## 1. 服务对象与默认计划（v0.1.0）

- 档案：Gavin，男，22 岁，**172 cm**（最初输入「72 cm」按笔误处理；若要修改需得到本人明确确认），57 kg，体脂约 15%，偏瘦、肌肉量偏少，目标增肌增力。
- 重点：胸 / 肩 / 二头 / 三头、大腿、握力；每周 3 个力量日（周一 / 周三 / 周六，三练全身）。
- **可持续节奏（2026-12-21 本人反馈）**：每天 50 个深蹲是底线，也是最看重的连续性指标；哑铃弯举 / 侧平举 / 握力器每天 20–30 个按体力弹性安排，其余随意。实际负重：深蹲双手各 5 kg（总 10 kg），弯举与侧平举双手各 5 kg（总 10 kg），握力器合计次数、负重 0。不要用「每天加量」压垮连续性。
- 常做动作：`squat` 深蹲、`horse_stance` 四匹马静态深蹲、`curl` 哑铃弯举、`lateral_raise` 侧平举、`gripper` 捏握力器；偶尔 `situp` 仰卧起坐；补胸/三头加了 `pushup` 俯卧撑、`bench_dip` 凳上臂屈伸。
- 初始周计划在 `records.plan`（`dayA` 周一 / `dayB` 周三 / `dayC` 周六）：深蹲 5 组 × 10–12 次（总 10 kg，每日 50 个底线），弯举/侧平举 2 组 × 10–15 次（总 10 kg，20–30 个弹性），改计划时直接改 `plan` 并校验。

> 本 Skill 提供训练记录与渐进建议，不替代医生、康复师或持证私教；出现疼痛、受伤、胸闷头晕等情况先建议停止并就医。

## 2. 数据模型（schema 1）

```json
{
  "schema": 1,
  "meta": { "app": "fitness-coach", "version": "0.1.0", "updatedAt": "ISO 时间", "demo": false, "note": "" },
  "profile": { "name": "Gavin", "sex": "male", "age": 22, "heightCm": 172, "weightKg": 57, "bodyFatPct": 15, "goal": "增肌增力", "weeklyGoal": 3 },
  "exercises": [ { "id": "squat", "name": "深蹲", "muscle": "大腿 / 臀", "type": "reps", "prMode": "e1rm" } ],
  "plan": [ { "id": "dayA", "day": "周一", "weekday": 1, "title": "全身 A · 推力 + 腿", "focus": "...", "duration": "约 40 分钟", "items": [
    { "exerciseId": "squat", "sets": 4, "repMin": 8, "repMax": 12, "restSec": 90, "loadHint": "..." }
  ] } ],
  "logs": [ { "id": "log-...", "date": "YYYY-MM-DD", "dayId": "dayA", "title": "全身 A · 推力 + 腿", "demo": false, "note": "", "exercises": [
    { "exerciseId": "squat", "sets": [ { "weight": 14, "reps": 10, "sec": 0 } ] }
  ] } ],
  "measurements": [ { "id": "m-...", "date": "YYYY-MM-DD", "demo": false, "weightKg": 57, "bodyFatPct": 15, "chest": null, "shoulder": null, "arm": null, "waist": null, "thigh": null, "calf": null, "note": "" } ],
  "settings": { "units": "metric" }
}
```

动作类型与 PR 口径：

| `id` | 名称 | `type` | `prMode` | 组字段 |
|---|---|---|---|---|
| `squat` | 深蹲 | reps | e1rm | `weight` kg 总负重、`reps`、`sec: 0` |
| `horse_stance` | 四匹马静态深蹲 | hold | hold | `weight`、`reps: 0`、`sec` 秒 |
| `curl` | 哑铃弯举 | reps | e1rm | `weight` 双手相加、`reps` |
| `lateral_raise` | 侧平举 | reps | e1rm | `weight` 双手相加、`reps` |
| `gripper` | 捏握力器 | reps | reps | `weight: 0`、`reps` |
| `pushup` | 俯卧撑 | reps | reps | `weight: 0`、`reps`；负重可填额外负重 |
| `bench_dip` | 凳上臂屈伸 | reps | reps | `weight: 0`、`reps`；负重可填额外负重 |
| `situp` | 仰卧起坐（可选） | reps | reps | `weight: 0`、`reps` |

规则：

- **负重口径**：本次动作合计 kg；双手哑铃相加；自重填 `0`；静态动作负重可填 0 或额外负重。
- **单组容量**：`weight × reps`；自重动作负重为 0 → 容量 0，但仍计入组数与次数。静态动作不计入容量。
- **周汇总**：`Core.summarizeWeek(records, weekStart, pr)`，周起始为周一（`Core.startOfWeek`）。
- **PR**：
  - `e1rm`：Epley `weight × (1 + reps / 30)`，保留 1 位小数；取该动作历史最高。
  - `reps`：单组最多次数（负重为 0 时按自重；有额外负重时取该模式最高套）。
  - `hold`：单组最长秒数。
  - 第一次有效成绩为 `baseline` 基准；之后严格高于历史最佳才是 `breakthrough`；打平或更低不算。
- **双渐进建议**（`Core.suggestNext`）：到 `repMax` 下次加 2 kg 回 `repMin`，否则同重量次数 +1；静态到 `targetSecMax` 加 5 秒；自重到 `repMax` 冲 `reps + 2` 或加 1 组。
- **BMI**：`weightKg / (heightCm/100)^2`；正常 18.5–23.9；按 172 cm 增肌目标 60.6–63.6 kg（BMI 20.5–21.5）。

## 3. 操作流程：帮用户记录一次训练

1. **读取最新数据**：先取 GitHub 最新 `data/records.json`（Contents API `GET /repos/zhoujinq/fitness-coach/contents/data/records.json?ref=main`，需要 `sha`）；读不到时再退回用户上传的 JSON 或页面导出备份。不要基于过期副本覆盖云端。
2. **对齐用户口述**：只记录用户实际说的动作、负重、次数/秒数；没说到的不要编造。若用户只说了动作名，先追问哪一天、每组重量与次数（或秒数）。自重动作未说额外负重默认 `weight: 0`。
3. **构造日志对象**：`id` 用 `Core.makeId('log')` 风格（`log-<时间戳>-<随机>`），`date` 用 `YYYY-MM-DD`，`dayId` 匹配 `plan`；`note` 只写用户提到的备注。静态动作 `sec > 0`、`reps: 0`；其他动作 `reps > 0`、`sec: 0`。空组不要写入。
4. **演示数据清理**：若 `Core.hasDemoData(records)` 为真，首次写真实记录前调用 `Core.clearDemoData(records)`，避免演示数据污染 PR（与页面行为一致）。
5. **写入并校验**：
   ```js
   const C = require('./core.js');
   const check = C.validateRecords(records);
   if (!check.ok) throw new Error(check.error);
   C.recomputeDemoFlag(records);
   C.touchRecords(records); // 更新 meta.updatedAt 与 schema/version
   ```
6. **提交云端**：GitHub Contents API `PUT /repos/zhoujinq/fitness-coach/contents/data/records.json`，body `{ message: 'chore(records): 记录训练 YYYY-MM-DD', content: base64(JSON 2 空格缩进 + 换行), sha, branch: 'main' }`。若返回 409（sha 冲突），重新读取最新 JSON 合并后再提交；不要强行覆盖他人新记录。
7. **回报**：给出本次每条动作的最佳组、总容量（`C.setVolume` 求和）、周汇总（`C.summarizeWeek`）、新增 PR 突破（`C.analyzePRs(records).flags`）与下一次建议（`C.suggestNext`）。写操作后给出 GitHub commit sha。

> Token 只在执行环境密钥/用户本地使用，绝不写入 `data/records.json`、README、代码或聊天回复。没有写入 Token 时，改为把更新后的 JSON 内容和 diff 交给用户，由页面「云端同步」或本地上传完成。

## 4. 操作流程：记录身体数据

- 同一天补充身体数据：若 `date` 相同且已填项目没有冲突，合并到该天最近一条记录，未提供的字段保留原值；若同一项目已有不同数值，页面会另存一条同日记录，保留双方数值。
- 体重/体脂范围：体重 20–400 kg、体脂 2–70%；围度 10–250 cm（`validateRecords` 口径以页面为准）。
- 写入后 `profile.weightKg` / `bodyFatPct` 可保持档案基线不改；页面用「最近 measurement」覆盖展示（`Core.effectiveProfile`）。如果用户要求修改长期档案，直接改 `profile` 并说明。
- 写完调用 `C.touchRecords` 并推送；提醒用户页面里的 BMI 工具会按最新身体数据重置/同步。

## 5. 操作流程：读取与教练建议

- 周汇总 / 容量趋势：`C.weeklySummaries(records, pr)` 或 `C.summarizeWeek(records, weekStart, pr)`（`weekStart` 用 `C.startOfWeek('YYYY-MM-DD')`）。
- 教练简报：`C.buildCoachInsights(records, weekStart, pr)` 返回 `{ tone, tag, title, text }[]`。
- 下次怎么练：`C.nextPlanDay(records, weekStart)` 找到下一个未完成计划日；对每个 item 调 `C.suggestNext(records, item.exerciseId, item)`。
- 沟通风格：简洁、具体到重量/次数/组数，不空泛鼓励；遵守用户目标（增肌增力、上半身 + 大腿 + 握力，每周 3 练）。

## 6. BMI 工具的口径（与 `bmi-tool.js` 一致）

- 四模式：自由联调、固定体重（改身高算 BMI 或反算）、固定身高（改体重算 BMI 或反算）、固定 BMI（改身高算体重 / 改体重算身高）；页面通过滑块或输入框驱动，改一到两个量，其余自动跟随。
- 反算公式：BMI 固定时 `weight = BMI × 身高²`，`height = sqrt(weight / BMI)`；身高 100–250 cm、体重 20–300 kg、BMI 10–60。
- 页面按钮「写入今日体重」写入当天 `measurements.weightKg` 并清空演示数据；当天已有身体数据时按第 4 节的同日规则合并，体重不同时另存一条，已有备注和其他字段保留；「按身体档案重置」回到 `profile` 的当前值。

## 7. 命令与验证

```powershell
# 核心逻辑单测（12 项）
npm test
# 语法检查
npm run check
# Chrome 无头 E2E（82 项断言；需本机 Chrome，可用 CHROME_PATH 覆盖）
npm run test:e2e
```

Agent 在本地改动 `data/records.json` 后至少跑 `npm test` 与一个节点校验脚本确认 JSON 可解析、`C.validateRecords` 通过、PR 口径无异常，再提交云端。

## 8. 边界与禁止项

- 不编造训练日志、体重、体脂、围度、PR 或日期；用户未提供的数据写 `null` 或留空，不补假值。
- 不把演示数据当成用户真实成绩；页面与 JSON 中演示条目标 `demo: true`，一旦写入真实记录须清掉演示训练与演示围度，保留真实基线。
- 不输出或提交 Token；不把 PAT 写进仓库、README、JSON 导出或日志。
- 公开仓库的 `data/records.json` 对身体数据可见；提醒用户知情，必要时换私有数据仓库。
- 医疗/伤病问题不硬扛：建议停下并咨询医生/康复师；不提供极端节食、类固醇或超负荷训练方案。
- 不擅自修改用户没有要求改的 `plan`、`profile` 或历史记录。