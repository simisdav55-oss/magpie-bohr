# 玻尔·科学空间 · magpie 插件

把玻尔·科学空间（Bohrium）模型网关接进 magpie。

## 安装

```bash
magpie plugin add github:simisdav55-oss/magpie-bohr
```

## 使用

- 登录：`magpie plugin login bohr`，支持浏览器登录、从本机导入、粘贴 `cpa_` Key。
- 聊天：`https://open.bohrium.com/openapi/model-gateway/v1`，OpenAI 兼容，支持流式、工具调用、推理档位与图片输入。
- 自动签到：`checkin` 自动执行每日任务、新手任务（会员场景 7 项）、桌面端首登 10000 光子、学术写作 20000 光子与邀请活跃档。
- 选项：供应商编辑器里的 `邀请活动` 开关。

## 模型与计费

- 46 条模型目录：文本/视觉、图片、嵌入、rerank、语音、视频与决策模型。
- 额度显示本月套餐额度与额外光子；无套餐时显示光子余额。
- 每账号并发 `maxConcurrency = 24`（1/2/4/8/16/24 实测通过）。

## 已知限制

- 仅 API Key 登录读不到光子余额、任务与邀请。
- 决策模型 `/systemone` 已实现；宿主 `/v1/decisions` 暂只路由内置渠道。
- 新手任务会员场景 7 项已可通过动作上报完成；默认场景 5 项为旧任务集，业务接口成功但任务不计数。
- 邀请活跃档依赖平台核验（6/6 账号幂等已验证，0→6 增量未在未完成账号实测）。
- `docs/` 仅本地保留，不推送 GitHub。

## 许可

MIT

基于 baijiu666/magpie-bohr（MIT）修改，邀请码已换为维护者自己的。
